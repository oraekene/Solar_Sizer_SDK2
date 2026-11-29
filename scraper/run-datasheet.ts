// The datasheet leg of the enrichment ladder (docs/scraper-design.md 4.4).
// It reads the candidates that still miss a required field, looks for the
// official page of the brand on the web, and writes the values it finds onto
// the candidate's offers. The next merge run reads the offers, so the values
// outrank every seller statement and the candidate names the page it used.
//
// Run it with: node --experimental-strip-types scraper/run-datasheet.ts

import { randomUUID } from 'node:crypto';
import {
  fetchBrowserHtml,
  officialResults,
  readDatasheetPage,
  readDatasheetPdf,
  searchDatasheets,
} from './datasheet.ts';
import { fetchText, requestReport, resetRequestState } from './http.ts';
import { DATASHEET_FIELDS, missingSpecs } from './rules.ts';
import { loadWatchlist } from './watchlist.ts';
import { WorkerClient } from './worker-client.ts';
import type { WorkerCandidateRow, WorkerOfferRow } from './worker-client.ts';

const CANDIDATE_CEILING = 25;
const PAGE_CEILING = 3;

// The candidate row names the fields the calculator reads. The offers use the
// name the adapter gave them.
const BATTERY_FIELD_NAMES: Record<string, string> = { voltage: 'voltage_v', type: 'battery_type' };

// The shop that is the official distributor keeps the manufacturer file on
// its product page, so that file is the first place to look.
const SHOP = 'https://solarshopnigeria.com';

function offerFields(productType: string, fields: string[]): string[] {
  if (productType !== 'battery') return fields;
  return fields.map((field) => BATTERY_FIELD_NAMES[field] ?? field);
}

function candidateName(candidate: WorkerCandidateRow): string {
  const data = candidate.proposed_data ?? {};
  const name = typeof data.name === 'string' ? data.name : '';
  const brand = typeof data.brand === 'string' ? data.brand : '';
  const model = typeof data.model === 'string' ? data.model : '';
  return (name || `${brand} ${model}`.trim()).slice(0, 200);
}

// The manufacturer file that the official shop keeps on its product page.
function shopDatasheetUrl(
  candidate: WorkerCandidateRow,
  offersById: Map<string, WorkerOfferRow>,
): string | null {
  for (const offerId of candidate.offer_ids ?? []) {
    const offer = offersById.get(offerId);
    const path = offer?.trading_signals?.datasheet_path;
    if (typeof path === 'string' && path.startsWith('/')) return `${SHOP}${path}`;
  }
  return null;
}

async function readPage(
  name: string,
  url: string,
  wanted: string[],
  aliases: Record<string, string[]>,
): Promise<Record<string, unknown> | null> {
  const page = await fetchText(url);
  if (page.status === 200 && page.html) {
    const specs = readDatasheetPage({ name, html: page.html, wanted, aliases });
    if (specs) return specs;
  }
  // Many product pages build their table in the browser, so the page is
  // rendered before the page is given up on.
  const rendered = await fetchBrowserHtml(url);
  if (!rendered) return null;
  return readDatasheetPage({ name, html: rendered, wanted, aliases });
}

async function main(): Promise<void> {
  const workerUrl = process.env.WORKER_URL;
  const adminKey = process.env.ADMIN_PASSWORD;
  if (!workerUrl || !adminKey) {
    throw new Error('WORKER_URL and ADMIN_PASSWORD must be set.');
  }

  const startedAt = new Date().toISOString();
  const runId = randomUUID();
  const maxCandidates = Number(process.env.DATASHEET_MAX ?? CANDIDATE_CEILING);

  const client = new WorkerClient(workerUrl, adminKey);
  const watchlist = await loadWatchlist();
  resetRequestState();

  const [offers, candidates] = await Promise.all([client.listOffers(), client.listCandidates()]);
  const enriched = new Set(
    offers
      .filter((offer) => typeof offer.trading_signals?.datasheet_url === 'string')
      .map((offer) => offer.id),
  );
  const offersById = new Map(offers.map((offer) => [offer.id, offer]));

  const todo: Array<{ candidate: WorkerCandidateRow; wanted: string[]; fields: string[] }> = [];
  for (const candidate of candidates) {
    if (['rejected', 'duplicate', 'published'].includes(candidate.status)) continue;
    if (candidate.product_type !== 'panel' && candidate.product_type !== 'battery') continue;
    const missing = missingSpecs(candidate.product_type, candidate.proposed_data ?? {});
    if (missing.length === 0) continue;
    const offerIds = candidate.offer_ids ?? [];
    if (offerIds.length > 0 && offerIds.every((id) => enriched.has(id))) continue;
    todo.push({
      candidate,
      wanted: offerFields(candidate.product_type, missing),
      fields: DATASHEET_FIELDS[candidate.product_type] ?? [],
    });
  }

  // The candidate that misses the most fields comes first, so a small batch
  // still does the most work.
  todo.sort((left, right) => right.wanted.length - left.wanted.length);

  const found: Array<{
    id: string;
    url: string;
    fields: string[];
    missing: string[];
    offers: number;
  }> = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  const failed: Array<{ id: string; error: string }> = [];

  for (const { candidate, wanted, fields } of todo.slice(0, maxCandidates)) {
    const name = candidateName(candidate);
    if (!name) {
      skipped.push({ id: candidate.id, reason: 'the candidate has no name' });
      continue;
    }

    try {
      // The manufacturer file that the official shop keeps on its product
      // page comes first, because it is the file the brand itself wrote.
      const shopFile = shopDatasheetUrl(candidate, offersById);
      const urls: string[] = shopFile ? [shopFile] : [];
      const results = await searchDatasheets(name);
      for (const result of officialResults(name, results, watchlist.aliases).slice(0, PAGE_CEILING)) {
        urls.push(result.url);
      }

      // Every page is read, and the page that fills the most missing fields
      // wins.
      let best: { url: string; picked: Record<string, unknown>; score: number } | null = null;
      for (const url of urls) {
        // The page must state a field of this product, which is what shows
        // that it is the page of the product and not a shop page.
        const specs = /\.pdf($|\?)/i.test(url)
          ? await readDatasheetPdf({ name, url, wanted: fields, aliases: watchlist.aliases })
          : await readPage(name, url, fields, watchlist.aliases);
        if (!specs) continue;

        // The datasheet outranks the seller statement for the same field.
        const picked: Record<string, unknown> = {};
        for (const field of fields) {
          if (specs[field] !== undefined) picked[field] = specs[field];
        }
        if (Object.keys(picked).length === 0) continue;

        const score = wanted.filter((field) => picked[field] !== undefined).length;
        if (!best || score > best.score) best = { url, picked, score };
      }

      if (best) {
        const count = await client.applyDatasheet(candidate.id, best.url, best.picked);
        found.push({
          id: candidate.id,
          url: best.url,
          fields: Object.keys(best.picked),
          missing: wanted.filter((field) => best?.picked[field] !== undefined),
          offers: count,
        });
      } else {
        skipped.push({ id: candidate.id, reason: 'no official page stated a field of this product' });
      }
    } catch (error) {
      failed.push({ id: candidate.id, error: error instanceof Error ? error.message : String(error) });
    }
  }

  const report = {
    candidates: candidates.length,
    eligible: todo.length,
    checked: Math.min(todo.length, maxCandidates),
    found,
    skipped,
    failed,
    requests: requestReport(),
  };

  await client.reportRun({
    run_id: runId,
    kind: 'datasheet',
    status: failed.length > 0 ? 'partial' : 'ok',
    sources: ['datasheet'],
    report,
    started_at: startedAt,
    finished_at: new Date().toISOString(),
  });

  console.log(JSON.stringify({ run_id: runId, ...report }, null, 2));
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

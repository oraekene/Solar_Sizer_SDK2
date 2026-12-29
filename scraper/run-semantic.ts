// The AI-first semantic runner. It reads the candidates that still carry a
// semantic brand or model flag, asks the host gateway model for a brand or
// model with a confidence, and writes only high-confidence resolutions onto
// the offers. The next rebuild then resolves the identity without a human.
// Below the confidence floor nothing is written and the flags stay for the
// review queue. It runs on this machine, beside the gateway, like the
// dedupe runner.
//
// Run it with: node --experimental-strip-types scraper/run-semantic.ts

import { randomUUID } from 'node:crypto';
import { readUnifiedKey } from './host/unified-key.mjs';
import { loadWatchlist } from './watchlist.ts';
import { WorkerClient } from './worker-client.ts';
import { buildSemanticPrompt, parseSemanticVerdict, shouldApplySemantic } from './semantic.ts';
import type { SemanticVerdict } from './semantic.ts';
import { offerKey, rebuildAndPublish, rowToPayload } from './run-common.ts';
import type { OfferPayload } from './run-common.ts';

const GATEWAY_URL = (process.env.GATEWAY_URL ?? 'http://127.0.0.1:3001').replace(/\/$/, '');
const MODEL = process.env.SEMANTIC_MODEL ?? 'auto:SolarSizer';
const LIMIT = Math.max(1, Math.floor(Number(process.env.SEMANTIC_LIMIT ?? 40) || 40));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function ask(
  unifiedKey: string,
  input: { title: string; currentBrand: string | null; sellerName: string | null; specs: Record<string, unknown> },
): Promise<SemanticVerdict | null> {
  try {
    const response = await fetch(`${GATEWAY_URL}/v1/chat/completions`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${unifiedKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        model: MODEL,
        temperature: 0,
        max_tokens: 200,
        response_format: { type: 'json_object' },
        messages: [{ role: 'user', content: [{ type: 'text', text: buildSemanticPrompt(input) }] }],
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { choices?: Array<{ message?: { content?: string } }> };
    return parseSemanticVerdict(body.choices?.[0]?.message?.content ?? '');
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const workerUrl = process.env.WORKER_URL;
  const adminKey = process.env.ADMIN_PASSWORD;
  if (!workerUrl || !adminKey) throw new Error('WORKER_URL and ADMIN_PASSWORD must be set.');
  const unifiedKey = process.env.UNIFIED_KEY?.trim() || readUnifiedKey();
  if (!unifiedKey) throw new Error('the gateway has no unified key yet');

  const startedAt = new Date().toISOString();
  const runId = randomUUID();
  const client = new WorkerClient(workerUrl, adminKey);
  const watchlist = await loadWatchlist();
  const candidates = await client.listCandidates(2000);
  const flagged = candidates.filter((candidate) =>
    (candidate.risk_flags ?? []).some(
      (flag) => flag === 'semantic brand review' || flag === 'semantic model review',
    ),
  );
  console.log(`flagged candidates ${flagged.length}, limit ${LIMIT}`);

  const offers = await client.listOffers();
  const offerById = new Map(offers.map((offer) => [offer.id, offer]));
  const updated: OfferPayload[] = [];
  let asked = 0;
  let applied = 0;

  for (const candidate of flagged) {
    if (asked >= LIMIT) break;
    const rows = (candidate.offer_ids ?? [])
      .map((id) => offerById.get(id))
      .filter((row): row is NonNullable<typeof row> => row !== undefined);
    if (rows.length === 0) continue;
    const lead = rows[0];
    const specs = lead.stated_specs ?? {};
    const verdict = await ask(unifiedKey, {
      title: String(specs.name ?? candidate.proposed_data?.name ?? ''),
      currentBrand: typeof specs.brand === 'string' ? specs.brand : null,
      sellerName: lead.seller_name,
      specs,
    });
    asked += 1;
    await sleep(1000);
    if (!shouldApplySemantic(verdict) || !verdict) continue;

    for (const row of rows) {
      const payload = rowToPayload(row);
      const stated = { ...payload.stated_specs };
      const signals = { ...(payload.trading_signals ?? {}) };
      if (verdict.brand) stated.brand = verdict.brand;
      if (verdict.model) stated.resolved_model = verdict.model;
      signals.semantic_brand_source = 'model_suggested';
      signals.semantic_confidence = verdict.confidence;
      signals.semantic_reason = verdict.reason.slice(0, 200);
      payload.stated_specs = stated;
      payload.trading_signals = signals;
      updated.push(payload);
    }
    applied += 1;
  }

  let rebuilt: { candidates: number; published: number } = { candidates: 0, published: 0 };
  if (updated.length > 0) {
    await client.saveOffers(updated);
    const changedKeys = new Set(updated.map((offer) => offerKey(offer)));
    const pool: OfferPayload[] = [
      ...offers.filter((row) => !changedKeys.has(row.id)).map(rowToPayload),
      ...updated,
    ];
    const result = await rebuildAndPublish(client, {
      aliases: watchlist.aliases,
      changed: updated,
      pool,
      previous: offers,
      fx: null,
    });
    rebuilt = result;
  }

  console.log(`asked ${asked}, applied ${applied}, offers updated ${updated.length}`);
  await client.reportRun({
    run_id: runId,
    kind: 'semantic',
    status: 'ok',
    sources: ['jiji', 'jumia', 'solarshopnigeria'],
    report: { asked, applied, offers_updated: updated.length, candidates: rebuilt.candidates },
    started_at: startedAt,
    finished_at: new Date().toISOString(),
  });
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exit(1);
});

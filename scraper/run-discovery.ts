// The weekly discovery crawl. It walks the watchlist paths, opens the product
// pages it finds and adds the new offers to the pool.
//
// Run it with: node --experimental-strip-types scraper/run-discovery.ts

import { randomUUID } from 'node:crypto';
import { adapterFor } from './adapters/index.ts';
import { loadFxRate } from './fx.ts';
import { configureRequestBudgets, requestReport, resetRequestState } from './http.ts';
import { envNumber, offerKey, rebuildAndPublish, rowToPayload, selectedSources } from './run-common.ts';
import type { OfferPayload } from './run-common.ts';
import { allDiscoveryPaths, isBlocked, loadWatchlist } from './watchlist.ts';
import { WorkerClient } from './worker-client.ts';

const PAGE_CEILING = 200;
const FRONT_PAGES = Math.max(1, Math.floor(Number(process.env.SCRAPER_FRONT_PAGES ?? 2) || 2));

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

async function main(): Promise<void> {
  const workerUrl = process.env.WORKER_URL;
  const adminKey = process.env.ADMIN_PASSWORD;
  if (!workerUrl || !adminKey) {
    throw new Error('WORKER_URL and ADMIN_PASSWORD must be set.');
  }

  const startedAt = new Date().toISOString();
  const runId = randomUUID();
  const sources = selectedSources(process.env.SCRAPER_SOURCES);
  const pageBudget = envNumber('SCRAPER_PAGE_BUDGET');
  const pagesAllowed = Number.isFinite(pageBudget) ? pageBudget : PAGE_CEILING;
  const productsPerPathSetting = envNumber('SCRAPER_PRODUCTS_PER_PATH');
  const productsPerPath = Number.isFinite(productsPerPathSetting) ? productsPerPathSetting : 20;
  const delaySetting = envNumber('SCRAPER_START_DELAY_MS');
  const delayMax = Number.isFinite(delaySetting) ? delaySetting : 15 * 60 * 1000;

  if (delayMax > 0) await sleep(Math.floor(Math.random() * delayMax));

  const client = new WorkerClient(workerUrl, adminKey);
  const watchlist = await loadWatchlist();
  const previous = await client.listOffers();
  const fx = await loadFxRate();
  const overrideBudget = envNumber('SCRAPER_SOURCE_REQUEST_BUDGET');
  const fallbackBudget = Number.isFinite(overrideBudget) ? overrideBudget : 100;
  const sourceBudgets = watchlist.source_budgets?.discovery ?? {
    jumia: fallbackBudget,
    jiji: fallbackBudget,
    solarshopnigeria: fallbackBudget,
  };
  resetRequestState();
  configureRequestBudgets(
    Number.isFinite(overrideBudget)
      ? { jumia: overrideBudget, jiji: overrideBudget, solarshopnigeria: overrideBudget }
      : sourceBudgets,
  );
  const paths = allDiscoveryPaths(watchlist).filter(
    (path) => !sources || sources.has(path.site),
  );
  const known = new Set(previous.map((row) => row.source_url));
  const thresholds = await client.thresholds();
  const storedCursor = await client.getSetting<Record<string, number>>('discovery_page_cursor');
  const cursor: Record<string, number> =
    storedCursor && typeof storedCursor === 'object' ? { ...storedCursor } : {};
  const cursorBefore = JSON.stringify(cursor);

  const changed: OfferPayload[] = [];
  const skipped: Array<{ id: string; reason: string }> = [];
  const deadPaths: Array<{ id: string; reason: string }> = [];
  // Brand slugs already named by the watchlist, from its paths and aliases.
  // A harvested slug outside this set is a candidate for promotion, never an
  // automatic watchlist edit.
  const knownSlugs = new Set<string>();
  for (const brand of [
    ...(watchlist.brand_paths?.jumia_panels ?? []),
    ...(watchlist.brand_paths?.jumia_batteries ?? []),
  ]) {
    knownSlugs.add(brand.brand.toLowerCase().replace(/[^a-z0-9]+/g, '-'));
    for (const pattern of brand.paths && brand.paths.length > 0 ? brand.paths : [brand.path]) {
      for (const part of pattern.split('/')) if (part) knownSlugs.add(part);
    }
  }
  for (const canonical of Object.keys(watchlist.aliases ?? {})) knownSlugs.add(canonical);
  const discoveredBrands = new Map<string, { slug: string; facet_url: string; root_url: string }>();
  let pages = 0;

  for (const path of paths) {
    if (isBlocked(watchlist, path.site, path.url)) {
      skipped.push({ id: path.url, reason: 'the path is blocked by the site rules' });
      continue;
    }
    const adapter = adapterFor(path.site);
    if (!adapter) {
      skipped.push({ id: path.url, reason: `no adapter for ${path.site}` });
      continue;
    }

    let productsForPath = 0;
    type PageOutcome = 'complete' | 'partial' | 'end' | 'dead' | 'error';
    const visitPage = async (page: number): Promise<PageOutcome> => {
      const category = await adapter.crawlCategory(path.url, { page });
      pages += 1;
      for (const slug of category.brandSlugs ?? []) {
        if (knownSlugs.has(slug)) continue;
        const key = `${path.site}:${slug}`;
        if (!discoveredBrands.has(key)) {
          discoveredBrands.set(key, {
            slug,
            facet_url: `${new URL(path.url).origin}${new URL(path.url).pathname}${slug}/`,
            root_url: `${new URL(path.url).origin}/${slug}/`,
          });
        }
      }
      if (!category.value) {
        if (category.status === 404) {
          deadPaths.push({ id: path.url, reason: category.error ?? `status ${category.status}` });
          return 'dead';
        }
        skipped.push({ id: path.url, reason: category.error ?? `status ${category.status}` });
        return 'error';
      }
      // An empty feed page is the end of the category.
      if (category.value.length === 0) return 'end';

      let pageComplete = true;
      for (const listing of category.value) {
        if (pages >= pagesAllowed) {
          skipped.push({ id: listing.source_url, reason: 'the page budget was spent' });
          pageComplete = false;
          break;
        }
        if (known.has(listing.source_url)) continue;
        if (isBlocked(watchlist, listing.source_site, listing.source_url)) {
          skipped.push({ id: listing.source_url, reason: 'the path is blocked by the site rules' });
          continue;
        }
        // A wide category holds hundreds of listings. The cap gives the next
        // path a turn inside the source budget, and the next run continues
        // where this one stopped.
        if (productsForPath >= productsPerPath) {
          skipped.push({
            id: path.url,
            reason: `the path product cap of ${productsPerPath} was reached`,
          });
          pageComplete = false;
          break;
        }

        const result = await adapter.crawlProduct(listing.source_url, {
          imageUrl: listing.image_url,
          thresholds,
        });
        pages += 1;
        productsForPath += 1;
        if (!result.value) {
          skipped.push({ id: listing.source_url, reason: result.error ?? `status ${result.status}` });
          continue;
        }
        known.add(listing.source_url);
        changed.push(result.value);
      }
      return pageComplete ? 'complete' : 'partial';
    };

    if (!adapter.paged) {
      if (pages >= pagesAllowed) {
        skipped.push({ id: path.url, reason: 'the page budget was spent' });
        continue;
      }
      await visitPage(1);
      continue;
    }

    const stored = Math.floor(Number(cursor[path.url]) || 0);
    const backlogStart = Math.max(FRONT_PAGES + 1, stored > 0 ? stored : FRONT_PAGES + 1);
    let nextPage = backlogStart;
    let feedEnded = false;
    let frontOutcome: PageOutcome | 'partial' = 'complete';

    // Every run scans the newest pages from page one, then resumes the deeper
    // backlog. The new adverts stay visible even when the cursor is deep.
    for (let page = 1; page <= FRONT_PAGES; page += 1) {
      if (pages >= pagesAllowed) {
        skipped.push({ id: path.url, reason: 'the page budget was spent' });
        frontOutcome = 'partial';
        break;
      }
      const outcome = await visitPage(page);
      if (outcome === 'end') {
        feedEnded = true;
        nextPage = 1;
        break;
      }
      if (outcome !== 'complete') {
        frontOutcome = outcome;
        break;
      }
    }

    if (!feedEnded && frontOutcome === 'complete') {
      for (let page = backlogStart; ; page += 1) {
        if (pages >= pagesAllowed) {
          skipped.push({ id: path.url, reason: 'the page budget was spent' });
          nextPage = page;
          break;
        }
        const outcome = await visitPage(page);
        if (outcome === 'end') {
          nextPage = 1;
          break;
        }
        nextPage = page;
        if (outcome !== 'complete') break;
        nextPage = page + 1;
        if (productsForPath >= productsPerPath) break;
      }
    }
    cursor[path.url] = nextPage;
  }

  if (JSON.stringify(cursor) !== cursorBefore) {
    await client.saveSetting('discovery_page_cursor', cursor);
  }

  const discoveredList = [...discoveredBrands.values()].sort((a, b) => a.slug.localeCompare(b.slug));
  if (discoveredList.length > 0) {
    await client.saveSetting('discovered_brand_paths', {
      at: new Date().toISOString(),
      brands: discoveredList,
    });
  }

  const changedKeys = new Set(changed.map((offer) => offerKey(offer)));
  const pool: OfferPayload[] = [
    ...previous.filter((row) => !changedKeys.has(row.id)).map(rowToPayload),
    ...changed,
  ];

  const rebuilt = await rebuildAndPublish(client, {
    aliases: watchlist.aliases,
    changed,
    pool,
    previous,
    fx,
  });

  let purged = 0;
  let purgeError: string | null = null;
  try {
    purged = await client.purgeOldOffers();
  } catch (error) {
    purgeError = error instanceof Error ? error.message : String(error);
  }

  const report = {
    pages,
    found: changed.length,
    skipped,
    dead_paths: deadPaths,
    discovered_brand_paths: discoveredList,
    candidates: rebuilt.candidates,
    published: rebuilt.published,
    excluded: rebuilt.excluded,
    collapsed: rebuilt.excluded.filter((entry) => entry.reason_code === 'duplicate_of_existing_offer').length,
    cross_posts: rebuilt.cross_posts,
    fx,
    requests: requestReport(),
    purged,
    purge_error: purgeError,
    publish_errors: rebuilt.publish_errors,
  };

  await client.reportRun({
    run_id: runId,
    kind: 'discovery',
    status:
      skipped.length > 0 || rebuilt.publish_errors.length > 0 || purgeError
        ? 'partial'
        : 'ok',
    sources: [...new Set(paths.map((path) => path.site))],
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

// The client for the Worker admin routes. Every call carries the admin key
// in the x-admin-key header, the same header the browser review screen uses.

import type { HardwareRow } from './merge.ts';
import { DEFAULT_THRESHOLDS, readThresholds } from './rules.ts';
import type { Thresholds } from './rules.ts';

export type WorkerOfferRow = {
  id: string;
  source_site: string;
  source_listing_id: string;
  source_url: string;
  seller_id: string | null;
  seller_name: string | null;
  price: number | null;
  currency: string;
  price_ngn: number | null;
  price_ngn_rounded: number | null;
  fx_rate: number | null;
  fx_rate_date: string | null;
  fx_source: string | null;
  price_kind: string;
  unit_basis: string | null;
  unit_quantity: number | null;
  condition: string;
  in_stock: string;
  trust_tier: string;
  stated_specs: Record<string, unknown>;
  trading_signals: Record<string, unknown>;
  raw_payload: Record<string, unknown>;
  raw_payload_at: string | null;
  image_hash: string | null;
  image_phash: string | null;
  status: string;
  reason_code: string | null;
  not_found_strikes: number;
  last_checked: string | null;
  canonical_id: string | null;
  bucket_key: string | null;
};

export type WorkerCandidateRow = {
  id: string;
  canonical_id: string;
  product_type: string | null;
  status: string;
  proposed_data: Record<string, unknown>;
  offer_ids: string[];
  source_urls: string[];
  provenance: Array<Record<string, unknown>>;
  risk_flags: string[];
};

export type RunReport = {
  run_id: string;
  kind: 'sweep' | 'discovery' | 'datasheet' | 'semantic';
  status: 'ok' | 'partial' | 'failed';
  sources: string[];
  report: Record<string, unknown>;
  started_at: string;
  finished_at: string;
};

export class WorkerClient {
  private readonly workerUrl: string;
  private readonly adminKey: string;

  constructor(workerUrl: string, adminKey: string) {
    this.workerUrl = workerUrl;
    this.adminKey = adminKey;
  }

  private async request(path: string, init: RequestInit = {}): Promise<unknown> {
    const response = await fetch(`${this.workerUrl}${path}`, {
      ...init,
      headers: {
        'x-admin-key': this.adminKey,
        'content-type': 'application/json',
        ...(init.headers ?? {}),
      },
      signal: init.signal ?? AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
      const body = (await response.text()).slice(0, 300);
      throw new Error(`Worker ${path} failed with status ${response.status}. ${body}`);
    }
    return response.json();
  }

  /** The trust and review numbers, stored in the Worker settings. */
  async thresholds(): Promise<Thresholds> {
    try {
      return readThresholds(await this.request('/api/scraper/thresholds'));
    } catch {
      // A Worker that does not know the route keeps the code defaults.
      return DEFAULT_THRESHOLDS;
    }
  }

  /** A stored setting, or null when the Worker has no value for the key. */
  async getSetting<T = unknown>(key: string): Promise<T | null> {
    try {
      return (await this.request(`/api/settings/${encodeURIComponent(key)}`)) as T | null;
    } catch {
      return null;
    }
  }

  async saveSetting(key: string, value: unknown): Promise<void> {
    await this.request(`/api/settings/${encodeURIComponent(key)}`, {
      method: 'POST',
      body: JSON.stringify({ value }),
    });
  }

  async listOffers(pageSize = 1000): Promise<WorkerOfferRow[]> {
    const rows: WorkerOfferRow[] = [];
    for (let offset = 0; ; offset += pageSize) {
      const page = (await this.request(
        `/api/scraper/offers?limit=${pageSize}&offset=${offset}`,
      )) as WorkerOfferRow[];
      rows.push(...page);
      // A short page is the last page, so the list has no 5000 row ceiling.
      if (page.length < pageSize) return rows;
    }
  }

  async saveOffers(offers: unknown[]): Promise<void> {
    for (let start = 0; start < offers.length; start += 12) {
      await this.request('/api/scraper/offers', {
        method: 'POST',
        body: JSON.stringify({ offers: offers.slice(start, start + 12) }),
      });
    }
  }

  async saveCandidates(candidates: unknown[]): Promise<void> {
    for (let start = 0; start < candidates.length; start += 40) {
      await this.request('/api/scraper/candidates', {
        method: 'POST',
        body: JSON.stringify({ candidates: candidates.slice(start, start + 40) }),
      });
    }
  }

  /**
   * The candidate ids this run still holds. Every other row that waits for a
   * human was replaced, so it leaves the queue and stops showing the flags it
   * carried when it was last proposed. The Worker expands the list inside
   * SQLite, so any number of ids travels in one request.
   */
  async supersedeCandidates(ids: string[]): Promise<number> {
    if (ids.length === 0) return 0;
    const response = (await this.request('/api/scraper/candidates/supersede', {
      method: 'POST',
      body: JSON.stringify({ ids }),
    })) as { superseded?: number };
    return response.superseded ?? 0;
  }

  /** The merge decisions stored on the Worker, so a run keeps them. */
  async mergeDecisions(): Promise<Map<string, string>> {
    try {
      const response = (await this.request('/api/scraper/dedupe')) as {
        merges?: Record<string, string>;
      };
      return new Map(Object.entries(response.merges ?? {}));
    } catch {
      // A Worker with no decisions, or one that does not know the route, keeps
      // the identity rules exactly as they are.
      return new Map<string, string>();
    }
  }

  /** Writes the decisions the host model made, so the next run keeps them. */
  async saveMergeDecisions(
    decisions: Array<{ loser_key: string; survivor_key: string; confidence: number; reason: string }>,
  ): Promise<number> {
    if (decisions.length === 0) return 0;
    const response = (await this.request('/api/scraper/dedupe', {
      method: 'POST',
      body: JSON.stringify({ decisions }),
    })) as { stored?: number };
    return response.stored ?? 0;
  }

  async listCandidates(limit = 2000): Promise<WorkerCandidateRow[]> {
    return (await this.request(`/api/scraper/candidates?limit=${limit}`)) as WorkerCandidateRow[];
  }

  // The datasheet values are written onto the candidate's offers, so the next
  // merge run keeps them and they outrank every seller statement.
  async applyDatasheet(
    candidateId: string,
    url: string,
    specs: Record<string, unknown>,
  ): Promise<number> {
    const response = (await this.request(
      `/api/scraper/candidates/${encodeURIComponent(candidateId)}/datasheet`,
      {
        method: 'POST',
        body: JSON.stringify({ url, specs }),
      },
    )) as { count?: number };
    return response.count ?? 0;
  }

  async enqueueImages(items: Array<{ offer_id: string; image_url: string; image_hash: string }>): Promise<void> {
    for (let start = 0; start < items.length; start += 100) {
      await this.request('/api/scraper/queue', {
        method: 'POST',
        body: JSON.stringify({ items: items.slice(start, start + 100) }),
      });
    }
  }

  async purgeOldOffers(): Promise<number> {
    const response = (await this.request('/api/scraper/offers/purge', {
      method: 'POST',
      body: JSON.stringify({}),
    })) as { purged?: number };
    return response.purged ?? 0;
  }

  async publishCandidate(candidateId: string): Promise<void> {
    await this.request(`/api/scraper/candidates/${encodeURIComponent(candidateId)}/publish`, {
      method: 'POST',
      body: JSON.stringify({ reviewer: 'auto-publish' }),
    });
  }

  async listHardware(): Promise<HardwareRow[]> {
    const response = await fetch(`${this.workerUrl}/api/hardware`, {
      headers: { 'x-admin-key': this.adminKey },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`Worker /api/hardware failed with status ${response.status}.`);
    const rows = (await response.json()) as Array<Record<string, unknown>>;
    return rows.map((row) => {
      const data = (row.data ?? {}) as Record<string, unknown>;
      return {
        id: String(row.id ?? ''),
        type: String(row.type ?? ''),
        price: typeof data.price === 'number' ? data.price : null,
        price_source: typeof row.price_source === 'string' ? row.price_source : 'manual',
        data,
      };
    });
  }

  async reportRun(run: RunReport): Promise<void> {
    await this.request('/api/scraper/run', {
      method: 'POST',
      body: JSON.stringify(run),
    });
  }
}

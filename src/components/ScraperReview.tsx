// The scraper review queue. It sits in the admin Database tab. The list shows
// every candidate that waits for a human, the detail modal shows the offers
// behind the price, and the actions approve, reject, edit, merge and publish.
// See docs/scraper-design.md section 6.2.

import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, ClipboardList, Link2, Pencil, RefreshCw, X } from 'lucide-react';
import { missingSpecs, REQUIRED_SPECS } from '../../scraper/rules.ts';

type Candidate = {
  id: string;
  canonical_id: string | null;
  bucket_key: string | null;
  current_hardware_row: string | null;
  product_type: string;
  status: string;
  proposed_data: Record<string, unknown>;
  proposed_price: number | null;
  current_price: number | null;
  offer_ids: string[];
  source_urls: string[];
  provenance: Array<Record<string, unknown>>;
  risk_flags: string[];
  updated_at: string;
};

type Offer = {
  id: string;
  source_site: string;
  source_url: string;
  seller_name: string | null;
  price: number | null;
  unit_basis: string | null;
  condition: string;
  in_stock: string;
  trust_tier: string;
  last_checked: string | null;
  status: string;
  reason_code: string | null;
  collapsed_count: number;
  image_thumb?: string | null;
  trading_signals: Record<string, unknown>;
};

export type MergeTarget = { id: string; name: string; type: string };

const naira = (value: number | null | undefined) =>
  value === null || value === undefined ? '-' : `₦${Math.round(value).toLocaleString('en-NG')}`;

const ago = (value: string | null) => {
  if (!value) return 'never';
  const hours = Math.round((Date.now() - Date.parse(value)) / 3600000);
  if (!Number.isFinite(hours)) return 'unknown';
  if (hours <= 0) return 'just now';
  if (hours < 24) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
};

const specLine = (data: Record<string, unknown>) => {
  if (typeof data.watts === 'number') return `${data.watts} W`;
  if (typeof data.voltage === 'number' && typeof data.capacity_ah === 'number') {
    return `${data.voltage} V, ${data.capacity_ah} Ah`;
  }
  return 'no size yet';
};

export default function ScraperReview({
  adminKey,
  targets,
  onPublished,
}: {
  adminKey: string;
  targets: MergeTarget[];
  onPublished?: () => void;
}) {
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [selectedOffers, setSelectedOffers] = useState<Offer[]>([]);
  const [filter, setFilter] = useState('pending_review');
  const [open, setOpen] = useState(false);
  const [selected, setSelected] = useState<Candidate | null>(null);
  const [checked, setChecked] = useState<string[]>([]);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [editData, setEditData] = useState<Record<string, string>>({});
  const [mergeId, setMergeId] = useState('');
  const [discoveredBrands, setDiscoveredBrands] = useState<
    Array<{ slug: string; facet_url: string; root_url: string }>
  >([]);
  const [dedupeRows, setDedupeRows] = useState<
    Array<{ loser_key: string; survivor_key: string; confidence: number; reason: string }>
  >([]);
  const [runs, setRuns] = useState<
    Array<{
      run_id: string;
      kind: string;
      status: string;
      started_at: string;
      sources: string[];
      report: Record<string, unknown>;
    }>
  >([]);
  const [thresholds, setThresholds] = useState<Record<string, number>>({});
  const [archivedOffers, setArchivedOffers] = useState<Offer[]>([]);
  const [spotSample, setSpotSample] = useState<
    Array<{ id: string; source_site: string; price: number | null; stated_specs: Record<string, unknown> }>
  >([]);
  const [spotMarks, setSpotMarks] = useState<Record<string, { price: boolean; brand: boolean; model: boolean }>>({});

  const load = useCallback(async () => {
    const headers = { 'x-admin-key': adminKey };
    const candidateResponse = await fetch('/api/scraper/candidates?limit=2000', { headers });
    if (!candidateResponse.ok) {
      setMessage('The Worker refused the request. Unlock admin mode again.');
      return;
    }
    setCandidates(await candidateResponse.json());
    const brandsResponse = await fetch('/api/settings/discovered_brand_paths', { headers });
    if (brandsResponse.ok) {
      const stored = (await brandsResponse.json()) as { brands?: Array<{ slug: string; facet_url: string; root_url: string }> } | null;
      setDiscoveredBrands(stored?.brands ?? []);
    }
    const dedupeResponse = await fetch('/api/scraper/dedupe', { headers });
    if (dedupeResponse.ok) {
      const body = (await dedupeResponse.json()) as {
        detail?: Array<{ loser_key: string; survivor_key: string; confidence: number; reason: string }>;
      };
      setDedupeRows(body.detail ?? []);
    }
    const runsResponse = await fetch('/api/scraper/runs?limit=30', { headers });
    if (runsResponse.ok) {
      const body = (await runsResponse.json()) as { runs?: typeof runs };
      setRuns(body.runs ?? []);
    }
    const thresholdsResponse = await fetch('/api/scraper/thresholds', { headers });
    if (thresholdsResponse.ok) {
      setThresholds((await thresholdsResponse.json()) as Record<string, number>);
    }
    const archivedResponse = await fetch('/api/scraper/offers?status=excluded&limit=50', { headers });
    if (archivedResponse.ok) {
      setArchivedOffers((await archivedResponse.json()) as Offer[]);
    }
  }, [adminKey]);

  // The spot-check sample is drawn once on open, so the marks stay attached
  // to the same thirty offers while the owner scores them.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const response = await fetch('/api/scraper/dashboard?sample=30', {
        headers: { 'x-admin-key': adminKey },
      });
      if (!response.ok || cancelled) return;
      const body = (await response.json()) as {
        sample?: Array<{ id: string; source_site: string; price: number | null; stated_specs: Record<string, unknown> }>;
      };
      setSpotSample(body.sample ?? []);
    })();
    return () => {
      cancelled = true;
    };
  }, [adminKey]);

  useEffect(() => {
    load();
  }, [load]);

  // The offers of the open candidate are fetched by id when it opens. A
  // whole-pool fetch carried every payload and left most candidates without
  // their offers, because only a window of the pool fit in one response.
  const loadOffers = useCallback(
    async (candidate: Candidate) => {
      const ids = candidate.offer_ids.slice(0, 200);
      if (ids.length === 0) {
        setSelectedOffers([]);
        return;
      }
      const response = await fetch(`/api/scraper/offers?ids=${encodeURIComponent(ids.join(','))}`, {
        headers: { 'x-admin-key': adminKey },
      });
      if (!response.ok) {
        setSelectedOffers([]);
        return;
      }
      setSelectedOffers(await response.json());
    },
    [adminKey],
  );

  const pending = candidates.filter((candidate) => candidate.status === 'pending_review');
  const visible = filter === 'all' ? candidates : candidates.filter((candidate) => candidate.status === filter);

  const deadPathRows = (() => {
    const byPath = new Map<string, { path: string; reason: string; runs: number }>();
    for (const run of runs) {
      const dead = (run.report?.dead_paths ?? []) as Array<{ id?: string; reason?: string }>;
      for (const entry of dead) {
        if (!entry.id) continue;
        const existing = byPath.get(entry.id);
        if (existing) existing.runs += 1;
        else byPath.set(entry.id, { path: entry.id, reason: entry.reason ?? '', runs: 1 });
      }
    }
    return [...byPath.values()].sort((a, b) => b.runs - a.runs);
  })();

  const thresholdFields: Array<[string, string]> = [
    ['price_band', 'Price band'],
    ['price_outlier_share', 'Outlier share'],
    ['not_found_strikes', 'Not-found strikes'],
    ['unverified_after_days', 'Unverified days'],
    ['perceptual_hash_distance', 'Hash distance'],
    ['seller_min_rating', 'Seller min rating'],
    ['seller_min_reviews', 'Seller min reviews'],
    ['seller_min_years', 'Seller min years'],
  ];

  const review = async (ids: string[], status: 'approved' | 'rejected' | 'duplicate', reason?: string) => {
    const response = await fetch('/api/scraper/candidates/review', {
      method: 'POST',
      headers: { 'x-admin-key': adminKey, 'content-type': 'application/json' },
      body: JSON.stringify({ ids, status, reviewer: 'admin', reason }),
    });
    if (!response.ok) {
      setMessage('The review action failed.');
      return false;
    }
    await load();
    setSelected((current) =>
      current && ids.includes(current.id) ? { ...current, status } : current,
    );
    return true;
  };

  const removeDedupe = async (loserKey: string) => {
    if (!confirm(`Remove this merge decision?\n${loserKey}`)) return;
    const response = await fetch('/api/scraper/dedupe/remove', {
      method: 'POST',
      headers: { 'x-admin-key': adminKey, 'content-type': 'application/json' },
      body: JSON.stringify({ loser_key: loserKey }),
    });
    setMessage(response.ok ? 'Merge decision removed.' : 'The merge decision could not be removed.');
    if (response.ok) await load();
  };

  const saveThresholds = async () => {
    const response = await fetch('/api/scraper/thresholds', {
      method: 'POST',
      headers: { 'x-admin-key': adminKey, 'content-type': 'application/json' },
      body: JSON.stringify({ value: thresholds }),
    });
    if (!response.ok) {
      setMessage('The thresholds could not be saved.');
      return;
    }
    setThresholds((await response.json()) as Record<string, number>);
    setMessage('Thresholds saved.');
  };

  const promoteOffer = async (offerId: string) => {
    const response = await fetch('/api/scraper/offers/promote', {
      method: 'POST',
      headers: { 'x-admin-key': adminKey, 'content-type': 'application/json' },
      body: JSON.stringify({ offer_id: offerId }),
    });
    setMessage(response.ok ? 'Offer promoted to the review queue.' : 'The offer could not be promoted.');
    if (response.ok) await load();
  };

  const saveSpotCheck = async () => {
    const rows = spotSample.map((row) => ({
      id: row.id,
      ...(spotMarks[row.id] ?? { price: false, brand: false, model: false }),
    }));
    const count = (key: 'price' | 'brand' | 'model') => rows.filter((row) => row[key]).length;
    const summary = {
      at: new Date().toISOString(),
      sample: rows.length,
      price: count('price'),
      brand: count('brand'),
      model: count('model'),
    };
    const response = await fetch('/api/settings/spotcheck_latest', {
      method: 'POST',
      headers: { 'x-admin-key': adminKey, 'content-type': 'application/json' },
      body: JSON.stringify({ value: { summary, rows } }),
    });
    setMessage(
      response.ok
        ? `Spot check saved: price ${summary.price}/${summary.sample}, brand ${summary.brand}/${summary.sample}, model ${summary.model}/${summary.sample}.`
        : 'The spot check could not be saved.',
    );
  };

  // The edit and the merge both write the candidate back. The Worker keeps a
  // decided status, so an edit never sends a rejected candidate back to the
  // queue.
  const saveCandidate = async (
    candidate: Candidate,
    changes: { proposed_data?: Record<string, unknown>; proposed_price?: number | null; current_hardware_row?: string | null },
  ) => {
    const response = await fetch('/api/scraper/candidates', {
      method: 'POST',
      headers: { 'x-admin-key': adminKey, 'content-type': 'application/json' },
      body: JSON.stringify({
        candidates: [
          {
            id: candidate.id,
            canonical_id: candidate.canonical_id,
            bucket_key: candidate.bucket_key,
            current_hardware_row: changes.current_hardware_row ?? candidate.current_hardware_row,
            product_type: candidate.product_type,
            status: candidate.status,
            proposed_data: changes.proposed_data ?? candidate.proposed_data,
            proposed_price: changes.proposed_price ?? candidate.proposed_price,
            current_price: candidate.current_price,
            offer_ids: candidate.offer_ids,
            source_urls: candidate.source_urls,
            provenance: candidate.provenance,
          },
        ],
      }),
    });
    if (!response.ok) {
      setMessage('The candidate could not be saved.');
      return false;
    }
    await load();
    return true;
  };

  const publish = async (candidate: Candidate, acceptManual = false) => {
    const response = await fetch(`/api/scraper/candidates/${encodeURIComponent(candidate.id)}/publish`, {
      method: 'POST',
      headers: { 'x-admin-key': adminKey, 'content-type': 'application/json' },
      body: JSON.stringify({ reviewer: 'admin', accept_manual: acceptManual }),
    });
    if (response.status === 409) {
      const body = (await response.json()) as {
        error?: string;
        message?: string;
        current_price?: number | null;
        proposed_price?: number | null;
      };
      if (body.error === 'manual-row') {
        const replace = confirm(
          `This row has a manual price of ${naira(body.current_price)}. Replace it with the scraped median of ${naira(body.proposed_price)}?`,
        );
        if (replace) await publish(candidate, true);
        return;
      }
      setMessage(body.message ?? 'The candidate could not be published.');
      return;
    }
    if (!response.ok) {
      setMessage('The publish failed.');
      return;
    }
    setMessage(`Published ${candidate.id}.`);
    setSelected(null);
    await load();
    onPublished?.();
  };

  const startEdit = (candidate: Candidate) => {
    const values: Record<string, string> = {};
    for (const field of ['name', 'price', ...(REQUIRED_SPECS[candidate.product_type] ?? [])]) {
      const value = candidate.proposed_data[field];
      values[field] = value === undefined || value === null ? '' : String(value);
    }
    setEditData(values);
    setMergeId(candidate.current_hardware_row ?? '');
  };

  const saveEdit = async (candidate: Candidate) => {
    const fields = REQUIRED_SPECS[candidate.product_type] ?? [];
    const data = { ...candidate.proposed_data };
    for (const field of ['name', ...fields]) {
      const raw = (editData[field] ?? '').trim();
      if (raw === '') {
        delete data[field];
        continue;
      }
      if (field !== 'name' && field !== 'type' && !Number.isFinite(Number(raw))) {
        setMessage(`${field} must be a number.`);
        return;
      }
      data[field] = field === 'name' || field === 'type' ? raw : Number(raw);
    }

    const priceRaw = (editData.price ?? '').trim();
    const price = priceRaw === '' ? null : Number(priceRaw);
    if (price !== null && !Number.isFinite(price)) {
      setMessage('The price must be a number.');
      return;
    }
    if (price !== null) data.price = price;

    const saved = await saveCandidate(candidate, {
      proposed_data: data,
      proposed_price: price,
    });
    if (saved) setMessage('The candidate was updated.');
  };

  const saveMerge = async (candidate: Candidate) => {
    if (!mergeId) return;
    const saved = await saveCandidate(candidate, { current_hardware_row: mergeId });
    if (saved) setMessage(`The candidate now points at ${mergeId}.`);
  };

  const representatives = selectedOffers.filter(
    (offer) => offer.reason_code !== 'duplicate_of_existing_offer',
  );
  const modalOffers = representatives.length > 0 ? representatives : selectedOffers;
  // The proposed price is the median of the qualified offers, so the modal
  // names the pool the number came from instead of showing a bare figure.
  const qualifiedPrices = modalOffers
    .filter((offer) => offer.status === 'qualified' && typeof offer.price === 'number')
    .map((offer) => offer.price as number);
  const priceSellers = new Set(
    modalOffers
      .filter((offer) => offer.status === 'qualified')
      .map((offer) => offer.seller_name ?? offer.id),
  ).size;

  // The calculator reads these fields, so a row without them never goes live.
  const selectedMissing = selected ? missingSpecs(selected.product_type, selected.proposed_data) : [];
  // Every value that was derived instead of read from the seller, with its source.
  const estimatedFields = (selected?.provenance ?? []).filter(
    (entry) => entry.kind !== 'stated' && entry.kind !== 'datasheet',
  );
  // The values read from the official page are kept beside the seller
  // statement, so the reviewer sees the number and the page it came from.
  const datasheetFields = new Map<string, { value: unknown; url: string | null }>();
  for (const entry of (selected?.provenance ?? []).filter((row) => row.kind === 'datasheet')) {
    datasheetFields.set(String(entry.field), {
      value: entry.value,
      url: typeof entry.url === 'string' ? entry.url : null,
    });
  }
  for (const offer of modalOffers) {
    const signals = offer.trading_signals ?? {};
    const specs = signals.datasheet_specs;
    if (!specs || typeof specs !== 'object') continue;
    const url = typeof signals.datasheet_url === 'string' ? signals.datasheet_url : null;
    for (const [field, value] of Object.entries(specs as Record<string, unknown>)) {
      if (!datasheetFields.has(field)) datasheetFields.set(field, { value, url });
    }
  }
  const datasheetEntries = [...datasheetFields.entries()];

  const bulkApprove = async () => {
    if (checked.length === 0) return;
    const groups = new Set(checked.map((id) => candidates.find((c) => c.id === id)?.canonical_id));
    if (groups.size > 1 && !confirm('The selected candidates are not the same product. Approve them all?')) {
      return;
    }
    setBusy(true);
    const done = await review(checked, 'approved');
    setBusy(false);
    if (done) {
      setChecked([]);
      setMessage(`${checked.length} candidates approved.`);
    }
  };

  const reject = async (candidate: Candidate) => {
    const reason = prompt('Why is this candidate rejected?');
    if (reason === null) return;
    setBusy(true);
    await review([candidate.id], 'rejected', reason);
    setBusy(false);
    setSelected(null);
  };

  return (
    <div className="bg-white rounded-3xl border border-stone-200 overflow-hidden">
      <div className="p-4 flex items-center gap-3 flex-wrap">
        <button
          onClick={() => setOpen(!open)}
          className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold bg-stone-900 text-white hover:bg-stone-800 transition-all"
        >
          <ClipboardList className="w-4 h-4" /> Scraper review
        </button>
        {pending.length > 0 && (
          <span className="px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 text-xs font-bold">
            {pending.length} waiting
          </span>
        )}
        {open && (
          <>
            <select
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              className="px-3 py-2 rounded-xl text-sm border border-stone-200 bg-stone-50"
            >
              <option value="pending_review">Waiting for review</option>
              <option value="suggested">Suggested</option>
              <option value="approved">Approved</option>
              <option value="published">Published</option>
              <option value="rejected">Rejected</option>
              <option value="duplicate">Duplicate</option>
              <option value="all">All</option>
            </select>
            <button
              onClick={load}
              className="px-3 py-2 rounded-xl text-sm font-bold bg-stone-100 text-stone-700 hover:bg-stone-200 transition-all flex items-center gap-2"
            >
              <RefreshCw className="w-4 h-4" /> Refresh
            </button>
            {checked.length > 0 && (
              <button
                onClick={bulkApprove}
                disabled={busy}
                className="px-3 py-2 rounded-xl text-sm font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition-all disabled:opacity-50"
              >
                Approve {checked.length} selected
              </button>
            )}
          </>
        )}
        {message && <span className="text-xs text-stone-500">{message}</span>}
      </div>

      {open && discoveredBrands.length > 0 && (
        <div className="border-t border-stone-100 px-4 py-3">
          <p className="text-xs font-bold uppercase tracking-wider text-stone-500">
            Discovered brand paths awaiting promotion ({discoveredBrands.length})
          </p>
          <p className="mt-1 text-xs text-stone-500">
            Promotion is a watchlist edit after the root-store check. This list is read-only.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {discoveredBrands.slice(0, 40).map((brand) => (
              <span key={brand.slug} className="rounded-full bg-stone-100 px-2.5 py-1 text-xs text-stone-700">
                <a className="font-bold underline" href={brand.root_url} target="_blank" rel="noreferrer">{brand.slug}</a>
                {' · '}
                <a className="underline" href={brand.facet_url} target="_blank" rel="noreferrer">facet</a>
              </span>
            ))}
          </div>
        </div>
      )}

      {open && dedupeRows.length > 0 && (
        <div className="border-t border-stone-100 px-4 py-3">
          <p className="text-xs font-bold uppercase tracking-wider text-stone-500">
            Host-model merge decisions ({dedupeRows.length})
          </p>
          <p className="mt-1 text-xs text-stone-500">Remove a wrong decision and the next rebuild keeps the two products apart again.</p>
          <ul className="mt-2 space-y-1.5">
            {dedupeRows.map((row) => (
              <li key={row.loser_key} className="flex items-start gap-2 text-xs text-stone-700">
                <span className="min-w-0 flex-1">
                  <span className="font-mono break-all">{row.loser_key}</span>
                  {' → '}
                  <span className="font-mono break-all">{row.survivor_key}</span>
                  {` · ${Math.round(row.confidence * 100)}%`}
                  {row.reason ? <span className="block text-stone-500">{row.reason}</span> : null}
                </span>
                <button
                  onClick={() => removeDedupe(row.loser_key)}
                  className="shrink-0 rounded-lg bg-red-50 px-2 py-1 font-bold text-red-700 hover:bg-red-100"
                >
                  Remove
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {open && runs.length > 0 && (
        <div className="border-t border-stone-100 px-4 py-3">
          <p className="text-xs font-bold uppercase tracking-wider text-stone-500">Recent runs and dead paths</p>
          <ul className="mt-2 space-y-1 text-xs text-stone-700">
            {runs.slice(0, 10).map((run) => (
              <li key={run.run_id}>
                <span className="font-bold">{run.kind}</span> · {run.status} · {run.started_at} · {(run.sources ?? []).join(', ')}
              </li>
            ))}
          </ul>
          {deadPathRows.length > 0 && (
            <ul className="mt-2 space-y-1 text-xs text-red-700">
              {deadPathRows.slice(0, 20).map((dead) => (
                <li key={dead.path}>
                  <span className="font-mono break-all">{dead.path}</span> · {dead.runs} run(s) · {dead.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {open && (
        <div className="border-t border-stone-100 px-4 py-3">
          <p className="text-xs font-bold uppercase tracking-wider text-stone-500">Scraper thresholds</p>
          <div className="mt-2 flex flex-wrap items-end gap-2">
            {thresholdFields.map(([key, label]) => (
              <label key={key} className="text-xs text-stone-600">
                {label}
                <input
                  type="number"
                  step="any"
                  value={thresholds[key] ?? ''}
                  onChange={(event) =>
                    setThresholds((current) => ({ ...current, [key]: Number(event.target.value) }))
                  }
                  className="mt-1 block w-28 rounded-lg border border-stone-200 px-2 py-1.5 text-sm"
                />
              </label>
            ))}
            <button
              onClick={saveThresholds}
              className="rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-stone-800"
            >
              Save thresholds
            </button>
          </div>
        </div>
      )}

      {open && archivedOffers.length > 0 && (
        <div className="border-t border-stone-100 px-4 py-3">
          <p className="text-xs font-bold uppercase tracking-wider text-stone-500">
            Archived offers ({archivedOffers.length} shown)
          </p>
          <ul className="mt-2 space-y-1.5">
            {archivedOffers.slice(0, 20).map((offer) => (
              <li key={offer.id} className="flex items-start gap-2 text-xs text-stone-700">
                <span className="min-w-0 flex-1">
                  <span className="font-bold">{offer.source_site}</span> · {naira(offer.price)} · {offer.reason_code ?? offer.status}
                  <span className="block truncate text-stone-500">{offer.source_url}</span>
                </span>
                <button
                  onClick={() => promoteOffer(offer.id)}
                  className="shrink-0 rounded-lg bg-emerald-50 px-2 py-1 font-bold text-emerald-700 hover:bg-emerald-100"
                >
                  Promote
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {open && spotSample.length > 0 && (
        <div className="border-t border-stone-100 px-4 py-3">
          <p className="text-xs font-bold uppercase tracking-wider text-stone-500">
            Spot check ({spotSample.length} offers) — tick what matches the source page
          </p>
          <div className="mt-2 max-h-72 space-y-1.5 overflow-y-auto pr-1">
            {spotSample.map((row) => (
              <div key={row.id} className="flex items-start gap-2 text-xs text-stone-700">
                <span className="min-w-0 flex-1">
                  <span className="font-bold">{row.source_site}</span> · {naira(row.price)} ·{' '}
                  {String(row.stated_specs?.name ?? row.id)}
                  <span className="block text-stone-500">
                    brand: {String(row.stated_specs?.brand ?? 'none')}
                  </span>
                </span>
                {(['price', 'brand', 'model'] as const).map((key) => (
                  <label key={key} className="flex shrink-0 items-center gap-1">
                    <input
                      type="checkbox"
                      checked={spotMarks[row.id]?.[key] ?? false}
                      onChange={(event) =>
                        setSpotMarks((current) => ({
                          ...current,
                          [row.id]: { price: false, brand: false, model: false, ...current[row.id], [key]: event.target.checked },
                        }))
                      }
                    />
                    {key}
                  </label>
                ))}
              </div>
            ))}
          </div>
          <button
            onClick={saveSpotCheck}
            className="mt-2 rounded-lg bg-stone-900 px-3 py-1.5 text-xs font-bold text-white hover:bg-stone-800"
          >
            Save spot check
          </button>
        </div>
      )}

      {open && (
        <div className="border-t border-stone-100 overflow-x-auto">
          {visible.length === 0 ? (
            <p className="p-6 text-sm text-stone-500">No candidate with this status.</p>
          ) : (
            <table className="w-full text-sm">
              <thead className="bg-stone-50 text-left text-xs uppercase tracking-wider text-stone-500">
                <tr>
                  <th className="p-3 w-8"></th>
                  <th className="p-3">Product</th>
                  <th className="p-3">Size</th>
                  <th className="p-3">Proposed price</th>
                  <th className="p-3">Sources</th>
                  <th className="p-3">Checked</th>
                  <th className="p-3">Flags</th>
                  <th className="p-3"></th>
                </tr>
              </thead>
              <tbody>
                {visible.map((candidate) => {
                  // The sites come from the stored source urls, so the column
                  // never depends on an offer lookup that can miss.
                  const sources = [...new Set(candidate.source_urls.map((url) => {
                    try {
                      return new URL(url).hostname.replace(/^www\./, '');
                    } catch {
                      return url;
                    }
                  }))];
                  return (
                    <tr key={candidate.id} className="border-t border-stone-100">
                      <td className="p-3">
                        <input
                          type="checkbox"
                          checked={checked.includes(candidate.id)}
                          onChange={(event) =>
                            setChecked((previous) =>
                              event.target.checked
                                ? [...previous, candidate.id]
                                : previous.filter((id) => id !== candidate.id),
                            )
                          }
                        />
                      </td>
                      <td className="p-3">
                        <div className="font-bold text-stone-800">
                          {String(candidate.proposed_data.name ?? candidate.canonical_id)}
                        </div>
                        <div className="text-xs text-stone-500">{candidate.id}</div>
                      </td>
                      <td className="p-3 text-stone-600">{specLine(candidate.proposed_data)}</td>
                      <td className="p-3 font-bold">{naira(candidate.proposed_price)}</td>
                      <td className="p-3 text-stone-600">
                        {/* The count comes first, because a single site is the
                            common case and the reader is looking for how many
                            sellers back the price, not which site it is. */}
                        <span className="font-bold text-stone-800">{sources.length || '-'}</span>
                        {sources.length > 1 && (
                          <span className="block text-xs text-stone-500">{sources.join(', ')}</span>
                        )}
                        {sources.length === 1 && (
                          <span className="block text-xs text-stone-500">{sources[0]}</span>
                        )}
                      </td>
                      <td className="p-3 text-stone-600">{ago(candidate.updated_at)}</td>
                      <td className="p-3">
                        <div className="flex flex-wrap gap-1">
                          {(candidate.risk_flags ?? []).map((flag) => (
                            <span
                              key={flag}
                              className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-700 text-[10px] font-bold"
                            >
                              {flag}
                            </span>
                          ))}
                        </div>
                      </td>
                      <td className="p-3">
                        <button
                          onClick={() => {
                            startEdit(candidate);
                            setSelected(candidate);
                            loadOffers(candidate);
                          }}
                          className="px-3 py-1.5 rounded-lg bg-stone-100 text-stone-700 text-xs font-bold hover:bg-stone-200 transition-all"
                        >
                          Open
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40 backdrop-blur-sm overflow-y-auto">
          <div className="bg-white w-full max-w-3xl rounded-3xl shadow-2xl overflow-hidden">
            <div className="p-6 border-b border-stone-100 flex items-start justify-between gap-4">
              <div>
                <h3 className="font-bold text-xl">{String(selected.proposed_data.name ?? selected.id)}</h3>
                <p className="text-xs text-stone-500">
                  {selected.id} · {selected.product_type} · {specLine(selected.proposed_data)}
                </p>
              </div>
              <button
                onClick={() => setSelected(null)}
                className="p-2 hover:bg-stone-100 rounded-full"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5 max-h-[60vh] overflow-y-auto">
              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                <div className="bg-stone-50 rounded-xl p-3">
                  <div className="text-xs uppercase tracking-wider text-stone-500">Proposed</div>
                  <div className="font-bold">{naira(selected.proposed_price)}</div>
                </div>
                <div className="bg-stone-50 rounded-xl p-3">
                  <div className="text-xs uppercase tracking-wider text-stone-500">Current row</div>
                  <div className="font-bold">{naira(selected.current_price)}</div>
                </div>
                <div className="bg-stone-50 rounded-xl p-3">
                  <div className="text-xs uppercase tracking-wider text-stone-500">Status</div>
                  <div className="font-bold">{selected.status}</div>
                </div>
                <div className="bg-stone-50 rounded-xl p-3">
                  <div className="text-xs uppercase tracking-wider text-stone-500">Row</div>
                  <div className="font-bold text-xs break-all">{selected.current_hardware_row ?? 'new'}</div>
                </div>
              </div>

              <p className="text-xs text-stone-600">
                {qualifiedPrices.length > 0
                  ? `The proposed price is the median of ${qualifiedPrices.length} qualified offer${qualifiedPrices.length === 1 ? '' : 's'} from ${priceSellers} seller${priceSellers === 1 ? '' : 's'}, whose prices run ${naira(Math.min(...qualifiedPrices))} to ${naira(Math.max(...qualifiedPrices))}.`
                  : 'No qualified offer of this candidate could be loaded, so the price evidence below may be incomplete.'}
              </p>

              {selected.source_urls?.length > 0 && (
                <div>
                  <h4 className="font-bold text-sm mb-2">Sources</h4>
                  <div className="space-y-1">
                    {selected.source_urls.map((url) => (
                      <a
                        key={url}
                        href={url}
                        target="_blank"
                        rel="noreferrer"
                        className="block text-xs text-emerald-700 hover:text-emerald-800 break-all"
                      >
                        {url}
                      </a>
                    ))}
                  </div>
                </div>
              )}

              {datasheetEntries.length > 0 && (
                <div>
                  <h4 className="font-bold text-sm mb-2">Datasheet specifications</h4>
                  <p className="text-xs text-stone-500 mb-2">
                    These values came from the official page of the brand. They outrank the seller statement.
                  </p>
                  <div className="space-y-1.5">
                    {datasheetEntries.map(([field, entry]) => (
                      <div
                        key={field}
                        className="flex items-center justify-between gap-3 p-2 bg-emerald-50 border border-emerald-100 rounded-lg text-xs flex-wrap"
                      >
                        <span className="font-bold text-emerald-900">{field}</span>
                        <span className="text-stone-700">{String(entry.value ?? '')}</span>
                        {entry.url ? (
                          <a
                            href={entry.url}
                            target="_blank"
                            rel="noreferrer"
                            className="text-emerald-700 hover:text-emerald-800 font-semibold break-all"
                          >
                            {entry.url}
                          </a>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {selected.risk_flags?.length > 0 && (
                <div className="flex items-start gap-2 bg-amber-50 border border-amber-100 rounded-xl p-3 text-sm text-amber-800">
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>{selected.risk_flags.join(' · ')}</span>
                </div>
              )}

              {selectedMissing.length > 0 && (
                <div className="flex items-start gap-2 bg-red-50 border border-red-100 rounded-xl p-3 text-sm text-red-700">
                  <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" />
                  <span>Fill in {selectedMissing.join(', ')} before this row goes live.</span>
                </div>
              )}

              {estimatedFields.length > 0 && (
                <div>
                  <h4 className="font-bold text-sm mb-2">Estimated specifications</h4>
                  <p className="text-xs text-stone-500 mb-2">
                    These values were not read from the seller&apos;s page. Each one names where it came from,
                    so you can replace it with the datasheet value before the row goes live.
                  </p>
                  <div className="space-y-1.5">
                    {estimatedFields.map((entry) => (
                      <div
                        key={`${entry.field}-${String(entry.source)}`}
                        className="flex items-center justify-between gap-3 p-2 bg-amber-50 border border-amber-100 rounded-lg text-xs"
                      >
                        <span className="font-bold text-amber-900">{String(entry.field)}</span>
                        <span className="text-stone-600">{String(entry.value ?? '')}</span>
                        <span className="text-amber-700 font-semibold">
                          {String(entry.source)} · {String(entry.confidence)} confidence
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <h4 className="font-bold text-sm mb-2">Offers</h4>
                <div className="space-y-2">
                  {modalOffers.map((offer) => (
                    <div
                      key={offer.id}
                      className="flex items-center gap-3 text-sm bg-stone-50 rounded-xl px-3 py-2 flex-wrap"
                    >
                      {offer.image_thumb ? (
                        <img
                          src={offer.image_thumb}
                          alt=""
                          className="w-10 h-10 rounded-lg object-cover border border-stone-200"
                        />
                      ) : (
                        <div className="w-10 h-10 rounded-lg border border-dashed border-stone-300" />
                      )}
                      <div className="font-bold w-28">{naira(offer.price)}</div>
                      <div className="text-stone-600 w-40 truncate">{offer.seller_name ?? 'Unknown seller'}</div>
                      <div className="text-stone-500">{offer.source_site}</div>
                      <div className="text-stone-500">{offer.condition}</div>
                      <div className="text-stone-500">{offer.trust_tier}</div>
                      <div className="text-stone-500">
                        {offer.in_stock === 'true' ? 'in stock' : offer.in_stock === 'false' ? 'out of stock' : 'stock unknown'}
                      </div>
                      <div className="text-stone-500">checked {ago(offer.last_checked)}</div>
                      {offer.status !== 'qualified' && (
                        <span className="px-2 py-0.5 rounded-full bg-stone-200 text-stone-600 text-[10px] font-bold">
                          {offer.reason_code ?? offer.status}
                        </span>
                      )}
                      {offer.collapsed_count > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 text-[10px] font-bold">
                          {offer.collapsed_count} identical {offer.collapsed_count === 1 ? 'ad' : 'ads'} collapsed
                        </span>
                      )}
                      {Array.isArray(offer.trading_signals?.cross_posted_offer_ids) &&
                        offer.trading_signals.cross_posted_offer_ids.length > 0 && (
                          <span className="px-2 py-0.5 rounded-full bg-blue-50 text-blue-700 text-[10px] font-bold">
                            cross-posted
                          </span>
                        )}
                      <a
                        href={offer.source_url}
                        target="_blank"
                        rel="noreferrer"
                        className="ml-auto text-emerald-600 hover:text-emerald-700"
                        title="Open the listing"
                      >
                        <Link2 className="w-4 h-4" />
                      </a>
                    </div>
                  ))}
                  {modalOffers.length === 0 && (
                    <p className="text-sm text-stone-500">No offer is linked to this candidate.</p>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-2">
                  {['name', 'price', ...(REQUIRED_SPECS[selected.product_type] ?? [])].map((field) => (
                    <div key={field}>
                      <label className="block text-xs font-bold uppercase tracking-wider text-stone-500">
                        {field.replace(/_/g, ' ')}
                      </label>
                      <input
                        type={field === 'name' ? 'text' : 'number'}
                        value={editData[field] ?? ''}
                        onChange={(event) =>
                          setEditData((previous) => ({ ...previous, [field]: event.target.value }))
                        }
                        className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none"
                      />
                    </div>
                  ))}
                  <button
                    onClick={() => saveEdit(selected)}
                    disabled={busy}
                    className="px-3 py-2 rounded-xl text-sm font-bold bg-stone-900 text-white hover:bg-stone-800 transition-all flex items-center gap-2"
                  >
                    <Pencil className="w-4 h-4" /> Save the edit
                  </button>
                </div>
                <div className="space-y-2">
                  <label className="block text-xs font-bold uppercase tracking-wider text-stone-500">
                    Merge into an existing row
                  </label>
                  <select
                    value={mergeId}
                    onChange={(event) => setMergeId(event.target.value)}
                    className="w-full px-3 py-2 bg-stone-50 border border-stone-200 rounded-xl"
                  >
                    <option value="">New row</option>
                    {targets.map((target) => (
                      <option key={target.id} value={target.id}>
                        {target.name} ({target.type})
                      </option>
                    ))}
                  </select>
                  <button
                    onClick={() => saveMerge(selected)}
                    disabled={busy || !mergeId}
                    className="px-3 py-2 rounded-xl text-sm font-bold bg-stone-100 text-stone-800 hover:bg-stone-200 transition-all disabled:opacity-50"
                  >
                    Save the merge
                  </button>
                </div>
              </div>
            </div>

            <div className="p-6 border-t border-stone-100 flex flex-wrap gap-3">
              <button
                onClick={async () => {
                  setBusy(true);
                  await review([selected.id], 'approved');
                  setBusy(false);
                }}
                disabled={busy}
                className="px-4 py-2.5 rounded-xl text-sm font-bold bg-emerald-600 text-white hover:bg-emerald-700 transition-all disabled:opacity-50 flex items-center gap-2"
              >
                <Check className="w-4 h-4" /> Approve
              </button>
              <button
                onClick={() => publish(selected)}
                disabled={busy || selectedMissing.length > 0}
                className="px-4 py-2.5 rounded-xl text-sm font-bold bg-stone-900 text-white hover:bg-stone-800 transition-all disabled:opacity-50"
              >
                Publish
              </button>
              <button
                onClick={() => reject(selected)}
                disabled={busy}
                className="px-4 py-2.5 rounded-xl text-sm font-bold bg-stone-100 text-stone-700 hover:bg-stone-200 transition-all disabled:opacity-50"
              >
                Reject
              </button>
              <button
                onClick={async () => {
                  setBusy(true);
                  await review([selected.id], 'duplicate');
                  setBusy(false);
                  setSelected(null);
                }}
                disabled={busy}
                className="px-4 py-2.5 rounded-xl text-sm font-bold bg-stone-100 text-stone-700 hover:bg-stone-200 transition-all disabled:opacity-50"
              >
                Mark as duplicate
              </button>
              <button
                onClick={() => setSelected(null)}
                className="ml-auto px-4 py-2.5 rounded-xl text-sm font-bold bg-stone-50 text-stone-600 hover:bg-stone-100 transition-all"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

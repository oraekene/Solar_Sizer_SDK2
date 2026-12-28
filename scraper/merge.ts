// Turns the offers of one canonical product into a candidate. The median
// rules, the price outlier gate and the 15% band come from scraper/rules.ts.
// See docs/scraper-design.md sections 2.4, 3.3 and 6.

import { canonicalId, compareIdentity, identityFromHardwareData, identityOf } from './identity.ts';
import { survivorKey } from './dedupe.ts';
import type { MergePlan } from './dedupe.ts';
import type { AliasTable, Identity, ProductType } from './identity.ts';
import {
  DEFAULT_THRESHOLDS,
  hashDistance,
  medianPrice,
  withinBand,
} from './rules.ts';
import type { Thresholds } from './rules.ts';

export type MergeOffer = {
  id: string;
  source_site: string;
  source_url: string;
  price: number | null;
  raw_price?: number | null;
  currency?: string;
  status: string;
  in_stock: string;
  trust_tier: string;
  seller_id: string | null;
  unit_basis: string | null;
  unit_quantity: number | null;
  condition: string;
  image_hash?: string | null;
  /** The perceptual hash of the same picture, so a re-encoded copy collapses. */
  image_phash?: string | null;
  stated_specs: Record<string, unknown>;
  trading_signals?: Record<string, unknown>;
  last_checked: string | null;
};

export type HardwareRow = {
  id: string;
  type: string;
  price: number | null;
  price_source: string;
  data?: Record<string, unknown>;
};

export type ProvenanceEntry = {
  field: string;
  value: unknown;
  source: string;
  kind: 'stated' | 'datasheet' | 'pool' | 'model_parse' | 'class_derived';
  confidence: 'high' | 'medium' | 'low';
  /** The page the value came from, when it came from a datasheet. */
  url?: string;
};

export type Proposal = {
  id: string;
  canonical_id: string;
  bucket_key: string;
  current_hardware_row: string | null;
  product_type: ProductType;
  status: 'new' | 'suggested' | 'pending_review';
  proposed_data: Record<string, unknown>;
  proposed_price: number | null;
  current_price: number | null;
  offer_ids: string[];
  source_urls: string[];
  provenance: ProvenanceEntry[];
  low_confidence: boolean;
  risk_flags: string[];
};

export type CrossPost = {
  offer_id: string;
  existing_offer_id: string;
  image_hash: string;
};

export type MergeResult = {
  proposals: Proposal[];
  excluded: Array<{ offer_id: string; reason_code: string }>;
  cross_posts: CrossPost[];
  possible_duplicates: Array<{ left: string; right: string }>;
};

const isQualified = (offer: MergeOffer) =>
  offer.status === 'qualified' &&
  offer.in_stock === 'true' &&
  (offer.unit_basis === 'piece' || offer.unit_basis === 'derived') &&
  offer.condition !== 'used' &&
  offer.condition !== 'foreign_used' &&
  offer.condition !== 'refurbished' &&
  offer.condition !== 'open_box' &&
  typeof offer.price === 'number' &&
  offer.price > 0;

const trusted = (offer: MergeOffer) => offer.trust_tier === 'verified' || offer.trust_tier === 'established';

// The type of an offer comes from the facts that identify it. A panel needs
// its wattage and a battery needs its voltage and its capacity. The other
// values may still be missing at this point.
const productTypeOf = (specs: Record<string, unknown>): ProductType | null => {
  if (typeof specs.voltage_v === 'number' && typeof specs.capacity_ah === 'number') return 'battery';
  if (typeof specs.watts === 'number') return 'panel';
  return null;
};

const PANEL_FIELDS = ['watts', 'voc', 'isc'] as const;
const BATTERY_FIELDS = ['voltage_v', 'capacity_ah', 'battery_type', 'max_parallel_strings', 'min_c_rate'] as const;

// The energy a battery name states, together with the voltage it states. A
// Nigerian marketplace title carries "7.5kwh 48volt" far more reliably than the
// seller's amp-hour figure, because the kilowatt-hour number is the one the
// buyer quotes and the amp-hour number is the one sellers mistype by three
// orders of magnitude.
const NAME_KWH = /(\d+(?:\.\d+)?)\s*k\s*wh/i;
const NAME_VOLT = /(\d+(?:\.\d+)?)\s*v(?:olts?)?(?![a-z0-9])/i;

function nameEnergy(name: string | undefined): { kwh: number; volts: number } | null {
  if (!name) return null;
  const kwh = NAME_KWH.exec(name);
  const volts = NAME_VOLT.exec(name);
  if (!kwh || !volts) return null;
  const kwhValue = Number(kwh[1]);
  const voltValue = Number(volts[1]);
  if (!Number.isFinite(kwhValue) || !Number.isFinite(voltValue)) return null;
  if (kwhValue <= 0 || voltValue <= 0) return null;
  return { kwh: kwhValue, volts: voltValue };
}

function sourceForField(offer: MergeOffer, field: string): string | undefined {
  const fieldSources = offer.trading_signals?.spec_sources;
  if (fieldSources && typeof fieldSources === 'object') {
    const source = (fieldSources as Record<string, unknown>)[field];
    if (typeof source === 'string') return source;
  }
  const source = offer.trading_signals?.spec_source;
  return typeof source === 'string' ? source : undefined;
}

// The value for a field comes from the pool of qualified offers. A datasheet
// or an official product page wins over a seller statement, and a seller
// statement wins over a value parsed from a model name.
function fieldValue(
  field: string,
  offers: MergeOffer[],
): { value: unknown; source: MergeOffer } | null {
  const rank = (offer: MergeOffer) => {
    const source = sourceForField(offer, field);
    if (source === 'datasheet') return 5;
    if (source === 'stated') return 4;
    if (source === 'pool') return 3;
    if (source === 'model_parse') return 2;
    return 1;
  };
  const ordered = [...offers].sort(
    (a, b) => rank(b) - rank(a) || Number(trusted(b)) - Number(trusted(a)),
  );
  for (const offer of ordered) {
    const value = valueOf(offer, field);
    if (value !== undefined && value !== null && value !== '') return { value, source: offer };
  }
  return null;
}

// A datasheet value sits in its own list on the offer, so the seller
// statement is kept and the review screen can show both.
function valueOf(offer: MergeOffer, field: string): unknown {
  const datasheet = offer.trading_signals?.datasheet_specs;
  if (datasheet && typeof datasheet === 'object') {
    const value = (datasheet as Record<string, unknown>)[field];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return offer.stated_specs[field];
}

// A value read from a listing title is a model parse, so it carries a medium
// confidence. A value from a specification table is stated, so it carries a
// high confidence.
function provenanceKind(
  offer: MergeOffer,
  field: string,
): { kind: ProvenanceEntry['kind']; confidence: ProvenanceEntry['confidence'] } {
  const source = sourceForField(offer, field);
  if (source === 'datasheet') return { kind: 'datasheet', confidence: 'high' };
  if (source === 'model_parse' || source === 'image_enrichment') {
    return { kind: 'model_parse', confidence: 'medium' };
  }
  return { kind: 'stated', confidence: 'high' };
}

// Two ads from the same seller on the same platform are one offer when the
// price and the photo match. A different price is a different offer. The
// perceptual hash catches a re-encoded copy of the same photo.
function collapseIdenticalOffers(
  offers: MergeOffer[],
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
): {
  kept: MergeOffer[];
  duplicates: MergeOffer[];
  crossPosts: CrossPost[];
} {
  const seen = new Set<string>();
  const firstByPhoto = new Map<string, MergeOffer>();
  const kept: MergeOffer[] = [];
  const duplicates: MergeOffer[] = [];
  const crossPosts: CrossPost[] = [];
  const quoteKey = (offer: MergeOffer) =>
    [offer.raw_price ?? offer.price, (offer.currency ?? '').toUpperCase()].join('|');
  // The same picture under a different byte hash. Only one seller may claim
  // it, because two sellers often reuse the photo of the manufacturer.
  const samePicture = (left: MergeOffer, right: MergeOffer): boolean => {
    if (!left.image_phash || !right.image_phash) return false;
    if (left.source_site !== right.source_site) return false;
    if (left.seller_id !== right.seller_id) return false;
    return hashDistance(left.image_phash, right.image_phash) <= thresholds.perceptual_hash_distance;
  };
  for (const offer of offers) {
    if (!offer.image_hash || !offer.seller_id || typeof offer.price !== 'number') {
      kept.push(offer);
      continue;
    }
    const key = [offer.source_site, offer.seller_id, quoteKey(offer), offer.image_hash].join('|');
    if (seen.has(key)) {
      duplicates.push(offer);
      continue;
    }

    const photoKey = [offer.source_site, offer.seller_id, offer.image_hash].join('|');
    const first = firstByPhoto.get(photoKey);
    const samePhoto = first ?? kept.find((entry) => samePicture(entry, offer));
    if (samePhoto && quoteKey(samePhoto) !== quoteKey(offer)) {
      crossPosts.push({
        offer_id: offer.id,
        existing_offer_id: samePhoto.id,
        image_hash: offer.image_hash ?? '',
      });
    } else if (!first) {
      firstByPhoto.set(photoKey, offer);
    }

    if (samePhoto && quoteKey(samePhoto) === quoteKey(offer)) {
      // The same seller, the same price and the same picture is one listing
      // that was saved twice.
      duplicates.push(offer);
      continue;
    }

    seen.add(key);
    kept.push(offer);
  }
  return { kept, duplicates, crossPosts };
}

// The median is checked twice. The second pass uses the median after the
// first set of bait prices has been removed.
function removePriceOutliers(
  offers: MergeOffer[],
  thresholds: Thresholds = DEFAULT_THRESHOLDS,
): { kept: MergeOffer[]; outliers: MergeOffer[] } {
  let kept = offers;
  const outliers = new Map<string, MergeOffer>();
  for (let pass = 0; pass < 2; pass += 1) {
    const reference = medianPrice(kept);
    if (reference.price === null) break;
    const floor = reference.price * thresholds.price_outlier_share;
    const next = kept.filter((offer) => {
      const isOutlier = (offer.price as number) < floor;
      if (isOutlier) outliers.set(offer.id, offer);
      return !isOutlier;
    });
    if (next.length === kept.length) break;
    kept = next;
  }
  return { kept, outliers: [...outliers.values()] };
}

// The peer table for a panel wattage. A guessed open-circuit voltage is
// biased upward and a guessed short-circuit current is biased downward, so
// the highest voltage and the lowest current of the peers are used.
type PanelPeers = { vocs: number[]; iscs: number[] };

function peerTable(offers: MergeOffer[]): Map<string, PanelPeers> {
  const table = new Map<string, PanelPeers>();
  for (const offer of offers) {
    if (!isQualified(offer)) continue;
    const watts = offer.stated_specs.watts;
    if (typeof watts !== 'number') continue;
    const peers = table.get(String(watts)) ?? { vocs: [], iscs: [] };
    const voc = offer.stated_specs.voc;
    const isc = offer.stated_specs.isc;
    if (typeof voc === 'number') peers.vocs.push(voc);
    if (typeof isc === 'number') peers.iscs.push(isc);
    table.set(String(watts), peers);
  }
  return table;
}

export function proposeCandidates(
  offers: MergeOffer[],
  options: {
    aliases: AliasTable;
    hardware: HardwareRow[];
    thresholds?: Thresholds;
    /** The ids a semantic merge already folded, so the merge is kept. */
    merges?: MergePlan;
  },
): MergeResult {
  const thresholds = options.thresholds ?? DEFAULT_THRESHOLDS;
  const merges = options.merges ?? new Map<string, string>();
  const excluded: Array<{ offer_id: string; reason_code: string }> = [];
  const crossPosts: CrossPost[] = [];
  const proposals: Proposal[] = [];

  // Group the offers by their family and model. The group key leaves out the
  // facts that only one source states, so two listings of the same panel land
  // in one group even when one of them carries an extra field.
  const groups = new Map<string, { identity: Identity; offers: MergeOffer[] }>();
  for (const offer of offers) {
    const productType = productTypeOf(offer.stated_specs);
    if (!productType) continue;
    const identity = identityOf(productType, offer.stated_specs, offer.stated_specs.name as string | undefined, options.aliases);
    // A member a semantic merge already folded takes the survivor's key, so
    // the two ids stay one candidate on every run and not only the run that
    // decided it.
    const ownKey = `${identity.family_key}|${identity.model ?? '*'}`;
    const groupKey = merges.size > 0 ? survivorKey(ownKey, merges) : ownKey;
    const existing = groups.get(groupKey);
    if (existing) existing.offers.push(offer);
    else groups.set(groupKey, { identity, offers: [offer] });
  }

  // The catalogue rows that the scraper can attach to.
  const hardwareIdentities = options.hardware
    .map((row) => ({ row, identity: identityFromHardwareData(row.type, row.data ?? {}, options.aliases) }))
    .filter((entry): entry is { row: HardwareRow; identity: Identity } => entry.identity !== null);

  const peersByWatts = peerTable(offers);
  const proposalByGroup = new Map<string, Proposal>();

  for (const [groupKey, group] of groups) {
    const qualified = group.offers.filter(isQualified);
    const collapsed = collapseIdenticalOffers(qualified, thresholds);
    crossPosts.push(...collapsed.crossPosts);
    for (const offer of collapsed.duplicates) {
      excluded.push({ offer_id: offer.id, reason_code: 'duplicate_of_existing_offer' });
    }

    const pricePool = removePriceOutliers(collapsed.kept, thresholds);
    for (const offer of pricePool.outliers) {
      excluded.push({ offer_id: offer.id, reason_code: 'price_outlier' });
    }
    const kept = pricePool.kept;

    const median = medianPrice(kept);
    if (median.price === null) continue;

    const productType = group.identity.product_type;
    const fields = productType === 'panel' ? PANEL_FIELDS : BATTERY_FIELDS;
    const provenance: ProvenanceEntry[] = [];
    const proposedData: Record<string, unknown> = {};
    const riskFlags: string[] = [];
    // Rows the deterministic parser cannot name cleanly stay flagged for the
    // human and host-model semantic fallback instead of being guessed.
    if (group.identity.brand_kind !== 'manufacturer') riskFlags.push('semantic brand review');
    if (!group.identity.model) riskFlags.push('semantic model review');

    const selectedFields = new Map<string, NonNullable<ReturnType<typeof fieldValue>>>();
    for (const field of fields) {
      const found = fieldValue(field, kept);
      if (!found) {
        riskFlags.push(`missing ${field}`);
        continue;
      }
      selectedFields.set(field, found);
      if (sourceForField(found.source, field) === 'image_enrichment') {
        riskFlags.push(`image-enriched ${field}`);
      }

      const selectedValue = found.value;
      // The flag is about the sellers, so their own numbers are compared. A
      // datasheet settles the value but does not hide the disagreement.
      if (typeof selectedValue === 'number') {
        const values = kept
          .map((offer) => offer.stated_specs[field])
          .filter((value): value is number => typeof value === 'number');
        const lowest = Math.min(...values);
        const highest = Math.max(...values);
        const scale = Math.max(Math.abs(highest), Math.abs(lowest));
        if (values.length > 1 && scale > 0 && (highest - lowest) / scale > 0.01) {
          riskFlags.push(`sellers disagree on ${field}`);
        }
      }
    }

    for (const field of fields) {
      const found = selectedFields.get(field);
      if (!found) continue;
      proposedData[field] = found.value;
      const { kind, confidence } = provenanceKind(found.source, field);
      const datasheetUrl = found.source.trading_signals?.datasheet_url;
      provenance.push({
        field,
        value: found.value,
        source: found.source.source_site,
        kind,
        confidence,
        ...(kind === 'datasheet' && typeof datasheetUrl === 'string' ? { url: datasheetUrl } : {}),
      });
    }

    // A panel with no stated voltage or current takes the safe value of its
    // peers. The row then carries the estimated-specs marker.
    if (productType === 'panel') {
      const peers = peersByWatts.get(String(group.identity.facts.watts));
      if (peers) {
        if (proposedData.voc === undefined && peers.vocs.length > 0) {
          const voc = Math.max(...peers.vocs);
          proposedData.voc = voc;
          provenance.push({ field: 'voc', value: voc, source: 'peer-pool', kind: 'class_derived', confidence: 'low' });
          const index = riskFlags.indexOf('missing voc');
          if (index >= 0) riskFlags.splice(index, 1);
          riskFlags.push('estimated specs');
        }
        if (proposedData.isc === undefined && peers.iscs.length > 0) {
          const isc = Math.min(...peers.iscs);
          proposedData.isc = isc;
          provenance.push({ field: 'isc', value: isc, source: 'peer-pool', kind: 'class_derived', confidence: 'low' });
          const index = riskFlags.indexOf('missing isc');
          if (index >= 0) riskFlags.splice(index, 1);
          riskFlags.push('estimated specs');
        }
      }
    }

    const nameOffer = [...kept].sort((a, b) => Number(trusted(b)) - Number(trusted(a)))[0];
    const name = (nameOffer.stated_specs.name as string | undefined) ?? group.identity.brand;
    proposedData.name = name;

    // The battery row uses the shape in src/types.ts.
    if (productType === 'battery') {
      if (proposedData.battery_type !== undefined) {
        proposedData.type = proposedData.battery_type;
        delete proposedData.battery_type;
      }
      if (proposedData.voltage_v !== undefined) {
        proposedData.voltage = proposedData.voltage_v;
        delete proposedData.voltage_v;
      }

      // The name and the number fields must describe the same battery. When the
      // name states an energy and the fields state a different one, the row is
      // held for a human instead of publishing a number that cannot be right.
      const stated = nameEnergy(name);
      const voltage = proposedData.voltage;
      const capacity = proposedData.capacity_ah;
      if (stated && typeof voltage === 'number' && typeof capacity === 'number' && voltage > 0) {
        const voltsAgree = Math.abs(voltage - stated.volts) <= Math.max(1, stated.volts * 0.05);
        const impliedKwh = (voltage * capacity) / 1000;
        const energyAgrees = Math.abs(impliedKwh - stated.kwh) <= Math.max(0.2, stated.kwh * 0.1);
        if (!voltsAgree || !energyAgrees) {
          riskFlags.push(
            `specs disagree with the name: ${voltage}V x ${capacity}Ah is ${impliedKwh.toFixed(2)}kWh, the name says ${stated.volts}V ${stated.kwh}kWh`,
          );
        }
      }
    }

    const canonical = canonicalId(group.identity);
    const row =
      options.hardware.find((entry) => entry.id === canonical) ??
      hardwareIdentities.find((entry) => compareIdentity(entry.identity, group.identity) === 'same')?.row ??
      null;

    // A weaker match with a catalogue row never merges on its own. It is
    // flagged so a human decides.
    const duplicateOf = hardwareIdentities.find(
      (entry) => compareIdentity(entry.identity, group.identity) === 'possible_duplicate',
    );

    // A row that already exists is the golden record. A sweep may move the
    // price, but it must not overwrite a field that an admin corrected by hand.
    if (row) {
      for (const [field, value] of Object.entries(row.data ?? {})) {
        if (field === 'id' || field === 'price') continue;
        proposedData[field] = value;
      }
    }

    const currentPrice = row?.price ?? null;
    const isManual = row?.price_source === 'manual';

    let status: Proposal['status'] = 'new';
    if (row) {
      if (isManual) {
        status = 'pending_review';
        riskFlags.push('manual price');
      } else if (currentPrice !== null && withinBand(median.price, currentPrice, thresholds.price_band)) {
        status = 'suggested';
      } else {
        status = 'pending_review';
        riskFlags.push(`price outside the ${Math.round(thresholds.price_band * 100)}% band`);
      }
    }
    if (
      riskFlags.some(
        (flag) =>
          flag.startsWith('missing ') ||
          flag.startsWith('sellers disagree') ||
          flag.startsWith('image-enriched ') ||
          flag.startsWith('specs disagree with the name'),
      )
    ) {
      status = 'pending_review';
    }
    if (median.low_confidence) {
      riskFlags.push('low confidence price');
      status = 'pending_review';
    }
    if (median.seller_count < 2) riskFlags.push('one seller only');
    if (duplicateOf) {
      riskFlags.push(`possible duplicate of ${duplicateOf.row.id}`);
      status = 'pending_review';
    }

    const proposal: Proposal = {
      id: `candidate:${canonical}`,
      canonical_id: canonical,
      bucket_key: group.identity.family_key,
      current_hardware_row: row?.id ?? null,
      product_type: productType,
      status,
      proposed_data: { ...proposedData, price: median.price },
      proposed_price: median.price,
      current_price: currentPrice,
      offer_ids: group.offers.map((offer) => offer.id),
      source_urls: group.offers.map((offer) => offer.source_url),
      provenance,
      low_confidence: median.low_confidence,
      risk_flags: riskFlags,
    };
    proposals.push(proposal);
    proposalByGroup.set(groupKey, proposal);
  }

  // Two groups that share a brand and a family are a possible duplicate. The
  // design says a weaker match is never merged on its own, so both sides
  // carry the flag and a human decides. The pair list is also returned for
  // the run report.
  const possibleDuplicates: Array<{ left: string; right: string }> = [];
  const entries = [...groups.entries()];
  for (let a = 0; a < entries.length; a += 1) {
    for (let b = a + 1; b < entries.length; b += 1) {
      const left = entries[a][1];
      const right = entries[b][1];
      if (compareIdentity(left.identity, right.identity) !== 'possible_duplicate') continue;
      possibleDuplicates.push({ left: entries[a][0], right: entries[b][0] });
      const leftProposal = proposalByGroup.get(entries[a][0]);
      const rightProposal = proposalByGroup.get(entries[b][0]);
      if (leftProposal && rightProposal) {
        if (!leftProposal.risk_flags.includes(`possible duplicate of ${rightProposal.canonical_id}`)) {
          leftProposal.risk_flags.push(`possible duplicate of ${rightProposal.canonical_id}`);
        }
        if (!rightProposal.risk_flags.includes(`possible duplicate of ${leftProposal.canonical_id}`)) {
          rightProposal.risk_flags.push(`possible duplicate of ${leftProposal.canonical_id}`);
        }
      }
    }
  }

  return { proposals, excluded, cross_posts: crossPosts, possible_duplicates: possibleDuplicates };
}

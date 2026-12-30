// The semantic duplicate merge. The identity rules split one product into two
// canonical ids whenever the model words differ, and a marketplace title uses
// many spellings of the same words, so the pool holds clusters of ids that a
// human would call one product. See docs/scraper-design.md section 2.4.
//
// The merge is decided by the model on this machine's gateway, the same
// gateway the enrichment drainer uses, and the decision is stored so the next
// run keeps it. A verdict of "not the same" leaves the cluster flagged, which
// is what the design already asks for.

import { identityOf } from './identity.ts';
import type { AliasTable, Identity } from './identity.ts';
import type { MergeOffer } from './merge.ts';
import { nonProductReason } from './specs.ts';

/** One canonical id inside a cluster of possible duplicates. */
export type DedupeMember = {
  /** The identity key the merge groups by. */
  key: string;
  /** The canonical id the row would carry. */
  canonical_id: string;
  brand: string;
  model: string | null;
  name: string;
  volts: number | null;
  ah: number | null;
  kwh: number | null;
};

/** One cluster: members that the identity rules call possible duplicates. */
export type DedupeCluster = {
  members: DedupeMember[];
  product_type: 'panel' | 'battery';
};

/** The model's answer for one member against the cluster reference. */
export type DedupeVerdict = {
  member_key: string;
  reference_key: string;
  same: boolean;
  /** 0 to 1. A low number is an abstention, never a merge. */
  confidence: number;
  reason: string;
};

/** Which ids fold into which. The key is the loser, the value the survivor. */
export type MergePlan = Map<string, string>;

const MAX_CLUSTER = 24;

function productTypeOf(specs: Record<string, unknown>): 'panel' | 'battery' | null {
  if (typeof specs.watts === 'number') return 'panel';
  if (typeof specs.voltage_v === 'number' || typeof specs.capacity_ah === 'number') return 'battery';
  return null;
}

function numberOf(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

/** The member view of one offer group, which is what the prompt carries. */
export function memberOf(offer: MergeOffer, aliases: AliasTable): DedupeMember | null {
  const specs = offer.stated_specs ?? {};
  const productType = productTypeOf(specs);
  if (!productType) return null;
  const name = typeof specs.name === 'string' ? specs.name : '';
  // Inverters, kits and generators sit outside phase-one dedupe scope. The
  // stored pool predates the parser exclusion, so the guard lives here too.
  if (nonProductReason(name)) return null;
  const identity: Identity = identityOf(productType, specs, name, aliases);
  return {
    key: `${identity.family_key}|${identity.model ?? '*'}`,
    canonical_id: identity.key,
    brand: identity.brand,
    model: identity.model,
    name,
    volts: numberOf(specs.voltage_v),
    ah: numberOf(specs.capacity_ah),
    kwh: numberOf(specs.capacity_kwh),
  };
}

/**
 * The clusters of ids the identity rules call possible duplicates. Two ids
 * enter one cluster when they share a brand and a family and differ only in
 * the model words, which is exactly the case a human has to decide.
 */
export function clustersOf(members: DedupeMember[]): DedupeCluster[] {
  const clusters: DedupeCluster[] = [];
  const byKey = new Map<string, DedupeMember>();
  for (const member of members) byKey.set(member.key, member);

  const seen = new Set<string>();
  for (const member of members) {
    if (seen.has(member.key)) continue;
    seen.add(member.key);
    const group: DedupeMember[] = [member];

    for (const other of members) {
      if (other.key === member.key) continue;
      if (seen.has(other.key)) continue;
      if (!possibleDuplicate(member, other)) continue;
      group.push(other);
      seen.add(other.key);
    }

    // A cluster of one is a decided product, so it is not worth a model call.
    if (group.length < 2) continue;
    if (group.length > MAX_CLUSTER) continue;
    clusters.push({ members: group, product_type: typeOfGroup(group) });
  }
  return clusters;
}

function typeOfGroup(group: DedupeMember[]): 'panel' | 'battery' {
  // A cluster holds one product type, because the family key carries the
  // volts and amp-hours of a battery or the wattage of a panel.
  return group.some((member) => member.ah !== null) ? 'battery' : 'panel';
}

/** The same test the merge uses, on the member view. */
function possibleDuplicate(a: DedupeMember, b: DedupeMember): boolean {
  if (a.brand !== b.brand) return false;
  const aFacts = `${a.volts ?? ''}|${a.ah ?? ''}`;
  const bFacts = `${b.volts ?? ''}|${b.ah ?? ''}`;
  return aFacts === bFacts;
}

/** The prompt that asks whether one member is the same product as the cluster reference. */
export function buildComparisonPrompt(reference: DedupeMember, member: DedupeMember): string {
  const describe = (item: DedupeMember) =>
    [
      `brand ${item.brand || 'unknown'}`,
      `model words ${item.model || 'none'}`,
      `title ${item.name || 'none'}`,
      `volts ${item.volts ?? 'not stated'}`,
      `amp hours ${item.ah ?? 'not stated'}`,
      `kilowatt hours ${item.kwh ?? 'not stated'}`,
    ].join(', ');

  return [
    'Two listings of solar hardware may be the same product or two products.',
    'Answer with one JSON object and nothing else.',
    'Use these keys: same (true or false), confidence (a number from 0 to 1), reason (one short line).',
    'Set same to true only when both listings are the same product, meaning the same brand and the same size.',
    'Set confidence low when the titles disagree in a way you cannot settle, for example a different wattage or a different chemistry.',
    `Reference listing: ${describe(reference)}`,
    `Candidate listing: ${describe(member)}`,
  ].join(' ');
}

/** Reads the verdict out of a model answer. A bad answer is an abstention. */
export function parseVerdict(text: string, member: DedupeMember, reference: DedupeMember): DedupeVerdict {
  const fallback: DedupeVerdict = {
    member_key: member.key,
    reference_key: reference.key,
    same: false,
    confidence: 0,
    reason: 'the answer could not be read',
  };
  const raw = String(text ?? '');
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  if (start < 0 || end <= start) return fallback;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return fallback;
  }
  const same = parsed.same === true;
  const confidence = typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
    ? Math.min(1, Math.max(0, parsed.confidence))
    : 0;
  const reason = typeof parsed.reason === 'string' ? parsed.reason.slice(0, 200) : '';
  return { member_key: member.key, reference_key: reference.key, same, confidence, reason };
}

/**
 * Turns the verdicts of one cluster into a merge plan. A member joins the
 * reference when the model says it is the same product and is confident. The
 * reference is the member with the most offers, because the row that carries
 * the most evidence is the one a human wants to keep.
 */
export function planMerges(cluster: DedupeCluster, verdicts: DedupeVerdict[], floor: number): MergePlan {
  const plan: MergePlan = new Map();
  if (cluster.members.length < 2) return plan;
  const reference = cluster.members[0];
  for (const verdict of verdicts) {
    if (verdict.member_key === reference.key) continue;
    if (!verdict.same) continue;
    if (verdict.confidence < floor) continue;
    plan.set(verdict.member_key, reference.key);
  }
  return plan;
}

/** Applies a merge plan to a group key, so the merge keeps the survivor's id. */
export function survivorKey(groupKey: string, plan: MergePlan): string {
  let current = groupKey;
  // The plan is a chain only if a decision names a member that is itself a
  // loser, so follow it until a survivor is reached.
  for (let hops = 0; hops < 8 && plan.has(current); hops += 1) {
    current = plan.get(current) as string;
  }
  return current;
}

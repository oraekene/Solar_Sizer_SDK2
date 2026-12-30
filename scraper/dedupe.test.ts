import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildComparisonPrompt,
  clustersOf,
  memberOf,
  parseVerdict,
  planMerges,
  survivorKey,
} from './dedupe.ts';
import type { DedupeMember, DedupeVerdict, MergePlan } from './dedupe.ts';
import type { MergeOffer } from './merge.ts';

const offer = (overrides: Record<string, unknown> = {}): MergeOffer =>
  ({
    id: 'jiji:1',
    source_site: 'jiji',
    source_url: 'https://jiji/1',
    price: 1_000_000,
    status: 'qualified',
    in_stock: 'true',
    trust_tier: 'verified',
    seller_id: 'jiji:seller:a',
    unit_basis: 'piece',
    unit_quantity: null,
    condition: 'new',
    stated_specs: {
      name: 'Felicity 10kwh 48v Lithium Ion Battery',
      brand: 'Felicity',
      voltage_v: 48,
      capacity_ah: 200,
      capacity_kwh: 10,
      battery_type: 'lithium',
    },
    last_checked: '2026-11-13T02:00:00.000Z',
    ...overrides,
  }) as MergeOffer;

const member = (key: string, name: string, brand = 'Felicity'): DedupeMember => ({
  key,
  canonical_id: key,
  brand,
  model: key.split('|')[1],
  name,
  volts: 48,
  ah: 200,
  kwh: 10,
});

const verdict = (member_key: string, same: boolean, confidence: number): DedupeVerdict => ({
  member_key,
  reference_key: 'ref',
  same,
  confidence,
  reason: 'the model answered',
});

test('the prompt carries the facts the model needs and asks for one object', () => {
  const reference = member('ref|10kwh', 'Felicity 10kwh 48v Lithium Ion Battery');
  const other = member('other|48v-200ah', 'Felicity Solar 48v 200ah 10kwh Lithium Ion battery');
  const prompt = buildComparisonPrompt(reference, other);
  assert.match(prompt, /same \(true or false\)/);
  assert.match(prompt, /confidence/);
  assert.match(prompt, /brand Felicity/);
  assert.match(prompt, /volts 48/);
  assert.match(prompt, /amp hours 200/);
  assert.match(prompt, /kilowatt hours 10/);
  assert.match(prompt, /Candidate listing/);
});

test('a readable verdict is taken as written', () => {
  const found = parseVerdict(
    '{"same": true, "confidence": 0.9, "reason": "same brand and size"}',
    member('a|x', 'a'),
    member('b|y', 'b'),
  );
  assert.equal(found.same, true);
  assert.equal(found.confidence, 0.9);
  assert.equal(found.reason, 'same brand and size');
});

test('an unreadable answer is an abstention and never a merge', () => {
  for (const text of ['', 'no json here', '{broken', '{"same":"yes"}']) {
    const found = parseVerdict(text, member('a|x', 'a'), member('b|y', 'b'));
    assert.equal(found.same, false, text);
    assert.equal(found.confidence, 0, text);
  }
});

test('a confident same verdict folds the member into the reference', () => {
  const cluster = {
    members: [member('ref|10kwh', 'reference'), member('a|48v-200ah', 'a')],
    product_type: 'battery' as const,
  };
  const plan = planMerges(cluster, [verdict('a|48v-200ah', true, 0.85)], 0.7);
  assert.equal(plan.get('a|48v-200ah'), 'ref|10kwh');
});

test('a low confidence or a refusal leaves the cluster split', () => {
  const cluster = {
    members: [member('ref|10kwh', 'reference'), member('a|48v-200ah', 'a'), member('b|10kwh-tg2', 'b')],
    product_type: 'battery' as const,
  };
  const plan = planMerges(
    cluster,
    [verdict('a|48v-200ah', true, 0.4), verdict('b|10kwh-tg2', false, 0.95)],
    0.7,
  );
  assert.equal(plan.size, 0);
});

test('a survivor key follows the chain to the end', () => {
  const plan: MergePlan = new Map([
    ['c', 'b'],
    ['b', 'a'],
  ]);
  assert.equal(survivorKey('c', plan), 'a');
  assert.equal(survivorKey('a', plan), 'a');
  assert.equal(survivorKey('unrelated', plan), 'unrelated');
});

test('members of one brand and one family form a cluster', () => {
  const members = [
    member('ref|10kwh', 'Felicity 10kwh 48v Lithium Ion Battery'),
    member('a|48v-200ah', 'Felicity Solar 48v 200ah 10kwh Lithium Ion battery'),
    member('other-brand|10kwh', 'Cworth 10kwh 48v', 'Cworth'),
  ];
  const clusters = clustersOf(members);
  assert.equal(clusters.length, 1);
  assert.equal(clusters[0].members.length, 2);
  assert.equal(clusters[0].product_type, 'battery');
});

test('a member with no family facts is not clustered', () => {
  const lonely: DedupeMember = {
    key: 'lonely',
    canonical_id: 'lonely',
    brand: 'Felicity',
    model: null,
    name: 'Felicity Battery',
    volts: null,
    ah: null,
    kwh: null,
  };
  assert.equal(clustersOf([lonely]).length, 0);
});

test('an inverter or kit offer is never a dedupe member', () => {
  const inverter = offer({
    stated_specs: {
      name: 'Itel 6000W Hybrid Inverter With Inbuilt MPPT Controller',
      brand: 'itel',
      watts: 6000,
    },
  });
  assert.equal(memberOf(inverter, {}), null);
  const kit = offer({
    stated_specs: {
      name: 'Haisic 8kWh Solar Package Kit With Installation',
      brand: 'haisic',
      watts: 650,
      voltage_v: 48,
      capacity_ah: 200,
    },
  });
  assert.equal(memberOf(kit, {}), null);
});

test('a real offer becomes a member that carries the electrical facts', () => {
  const found = memberOf(offer(), {});
  assert.ok(found);
  assert.equal(found.brand, 'felicity');
  assert.equal(found.volts, 48);
  assert.equal(found.ah, 200);
  assert.equal(found.kwh, 10);
  assert.ok(found.key.includes('|'));
});

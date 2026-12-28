// Tests for the identity rules and the candidate proposal. They use plain
// objects, so they never touch the network.

import assert from 'node:assert/strict';
import test from 'node:test';
import { brandKey, canonicalId, compareIdentity, identityOf, modelFromName } from './identity.ts';
import { proposeCandidates } from './merge.ts';
import type { MergeOffer } from './merge.ts';
import { applyFxRate } from './fx.ts';
import { applyCrossPostSignals } from './run-common.ts';
import type { OfferPayload } from './run-common.ts';

const aliases = {
  '9solar': ['9solar', 'nine solar', 'nine solar energy', '9 solar'],
  cworth: ['cworth', 'cworth energy'],
  jinko: ['jinko', 'jinko solar', 'jinkosolar'],
  generic: ['generic', 'general', 'unbranded', 'no name', 'noname'],
};

const panel = (overrides: Partial<MergeOffer> = {}): MergeOffer => ({
  id: 'jumia:1',
  source_site: 'jumia',
  source_url: 'https://jumia/1',
  price: 100_000,
  status: 'qualified',
  in_stock: 'true',
  trust_tier: 'verified',
  seller_id: 'jumia:seller:a',
  unit_basis: 'piece',
  unit_quantity: null,
  condition: 'new',
  stated_specs: {
    name: '9Solar 550W Mono Panel',
    brand: '9Solar',
    watts: 550,
    voc: 49.9,
    isc: 14,
  },
  last_checked: '2026-11-13T02:00:00.000Z',
  ...overrides,
});

const panelId = canonicalId(identityOf('panel', panel().stated_specs, '9Solar 550W Mono Panel', aliases));

test('the brand folds the alias spellings', () => {
  assert.deepEqual(brandKey('Nine Solar Energy', aliases), { brand: '9solar', kind: 'manufacturer' });
  assert.deepEqual(brandKey('Cworth Energy', aliases), { brand: 'cworth', kind: 'manufacturer' });
  assert.deepEqual(brandKey('Generic', aliases), { brand: 'generic', kind: 'generic' });
  assert.deepEqual(brandKey('Solar', aliases), { brand: 'generic', kind: 'generic' });
  assert.deepEqual(brandKey('', aliases), { brand: 'unbranded', kind: 'unbranded' });
});

test('a known title brand wins over a generic or wrong page brand field', () => {
  const brandAliases = {
    ...aliases,
    deye: ['deye'],
    felicity: ['felicity', 'felicity solar', 'felicitysolar'],
    ecolion: ['ecolion'],
  };
  const deye = identityOf(
    'battery',
    { brand: 'SMS', voltage_v: 48, capacity_ah: 200, name: 'Deye 5kwh 48v Lithium Battery' },
    'Deye 5kwh 48v Lithium Battery',
    brandAliases,
  );
  assert.equal(deye.brand, 'deye');
  const felicity = identityOf(
    'battery',
    { brand: 'Solar', voltage_v: 24, capacity_ah: 100, name: 'Felicity Solar Lithium Ion Battery' },
    'Felicity Solar Lithium Ion Battery',
    brandAliases,
  );
  assert.equal(felicity.brand, 'felicity');
  const ecolion = identityOf(
    'battery',
    { brand: 'Ecotech', voltage_v: 48, capacity_ah: 300, name: '16kwh Ecolion 48v Lithium Batteries' },
    '16kwh Ecolion 48v Lithium Batteries',
    brandAliases,
  );
  assert.equal(ecolion.brand, 'ecolion');
});

test('a dollar price is converted with the stored daily rate', () => {
  const rate = { rate: 1400, date: '2026-11-14T08:45:01.000Z', source: 'nairadaily.net' };
  const dollar = applyFxRate(
    {
      price: 100,
      currency: 'USD',
      status: 'qualified',
      reason_code: null,
    },
    rate,
  );
  assert.equal(dollar.status, 'qualified');
  assert.equal(dollar.price_ngn, 140_000);
  assert.equal(dollar.price_ngn_rounded, 140_000);
  assert.equal(dollar.fx_source, 'nairadaily.net');
});

test('the model drops the brand and the electrical tokens', () => {
  assert.equal(modelFromName('9Solar 550W Mono Panel', '9solar'), 'mono');
  assert.equal(modelFromName('Jinko Tiger Neo 625W N-type Bifacial Solar Panel', 'jinko'), 'tiger neo n type bifacial');
});

test('a pack listing keeps the model of the single product', () => {
  assert.equal(
    modelFromName('Jinko Solar Eagle 535W Bifacial Solar Module Full Pallet 27 Pieces', 'jinko'),
    'eagle bifacial',
  );
});

test('two listings of the same product share an identity key', () => {
  const left = identityOf('panel', panel().stated_specs, '9Solar 550W Mono Panel', aliases);
  const right = identityOf(
    'panel',
    { ...panel().stated_specs, brand: 'Nine Solar Energy' },
    'Nine Solar Energy 550W Mono',
    aliases,
  );

  assert.equal(left.key, right.key);
  assert.equal(compareIdentity(left, right), 'same');
  assert.equal(canonicalId(left), canonicalId(right));
});

test('a different model with the same wattage is a possible duplicate', () => {
  const left = identityOf('panel', panel().stated_specs, '9Solar 550W Mono Panel', aliases);
  const right = identityOf(
    'panel',
    { ...panel().stated_specs, name: '9Solar 550W Half Cut Panel' },
    '9Solar 550W Half Cut Panel',
    aliases,
  );

  assert.equal(compareIdentity(left, right), 'possible_duplicate');
});

test('a different brand is a different product', () => {
  const left = identityOf('panel', panel().stated_specs, '9Solar 550W Mono Panel', aliases);
  const right = identityOf(
    'panel',
    { ...panel().stated_specs, brand: 'Cworth' },
    'Cworth 550W Mono Panel',
    aliases,
  );

  assert.equal(compareIdentity(left, right), 'different');
});

test('the median uses the qualified offers that are in stock', () => {
  const offers = [
    panel({ id: 'a', price: 100_000, trust_tier: 'verified', seller_id: 's1' }),
    panel({ id: 'b', price: 110_000, trust_tier: 'established', seller_id: 's2' }),
    panel({ id: 'c', price: 10_000, in_stock: 'false', trust_tier: 'verified', seller_id: 's3' }),
    panel({ id: 'd', price: 90_000, trust_tier: 'unknown', seller_id: 's4' }),
  ];

  const { proposals } = proposeCandidates(offers, { aliases, hardware: [] });
  assert.equal(proposals.length, 1);
  assert.equal(proposals[0].proposed_price, 105_000);
  assert.equal(proposals[0].low_confidence, false);
  assert.equal(proposals[0].status, 'new');
});

test('an offer below 60% of the median is excluded as a price outlier', () => {
  const offers = [
    panel({ id: 'a', price: 100_000, trust_tier: 'verified', seller_id: 's1' }),
    panel({ id: 'b', price: 110_000, trust_tier: 'verified', seller_id: 's2' }),
    panel({ id: 'c', price: 30_000, trust_tier: 'verified', seller_id: 's3' }),
  ];

  const { proposals, excluded } = proposeCandidates(offers, { aliases, hardware: [] });
  assert.deepEqual(excluded, [{ offer_id: 'c', reason_code: 'price_outlier' }]);
  assert.equal(proposals[0].proposed_price, 105_000);
});

test('a manual row keeps its price and waits for a human', () => {
  const offers = [panel({ id: 'a', price: 100_000 })];
  const hardware = [{ id: panelId, type: 'panel', price: 95_000, price_source: 'manual' }];

  const { proposals } = proposeCandidates(offers, { aliases, hardware });
  assert.equal(proposals[0].status, 'pending_review');
  assert.equal(proposals[0].current_price, 95_000);
  assert.equal(proposals[0].proposed_price, 100_000);
  assert.ok(proposals[0].risk_flags.includes('manual price'));
});

test('a scraped row inside the 15% band publishes itself', () => {
  const offers = [panel({ id: 'a', price: 100_000 })];
  const hardware = [{ id: panelId, type: 'panel', price: 95_000, price_source: 'scraped' }];

  const { proposals } = proposeCandidates(offers, { aliases, hardware });
  assert.equal(proposals[0].status, 'suggested');
});

test('a scraped row outside the band waits for a human', () => {
  const offers = [panel({ id: 'a', price: 100_000 })];
  const hardware = [{ id: panelId, type: 'panel', price: 70_000, price_source: 'scraped' }];

  const { proposals } = proposeCandidates(offers, { aliases, hardware });
  assert.equal(proposals[0].status, 'pending_review');
  assert.ok(proposals[0].risk_flags.includes('price outside the 15% band'));
});

test('a price from unknown sellers alone carries the low confidence flag', () => {
  const offers = [panel({ id: 'a', price: 100_000, trust_tier: 'unknown' })];

  const { proposals } = proposeCandidates(offers, { aliases, hardware: [] });
  assert.equal(proposals[0].low_confidence, true);
  assert.ok(proposals[0].risk_flags.includes('low confidence price'));
});

test('a price from unknown sellers alone never auto-publishes a scraped row', () => {
  const offers = [panel({ id: 'a', price: 100_000, trust_tier: 'unknown' })];
  const hardware = [{ id: panelId, type: 'panel', price: 95_000, price_source: 'scraped' }];

  const { proposals } = proposeCandidates(offers, { aliases, hardware });
  assert.equal(proposals[0].status, 'pending_review');
  assert.ok(proposals[0].risk_flags.includes('low confidence price'));
});

test('two sources that state different fields still form one candidate', () => {
  const offers = [
    panel({ id: 'a', price: 100_000, trust_tier: 'verified', seller_id: 's1' }),
    panel({
      id: 'b',
      price: 120_000,
      trust_tier: 'established',
      seller_id: 's2',
      stated_specs: { ...panel().stated_specs, cell_type: 'P type Mono-crystalline' },
    }),
  ];

  const { proposals } = proposeCandidates(offers, { aliases, hardware: [] });
  assert.equal(proposals.length, 1);
  assert.equal(proposals[0].proposed_price, 110_000);
  assert.equal(proposals[0].offer_ids.length, 2);
});

test('an existing catalogue row matches by its facts and keeps its manual price', () => {
  const offers = [panel({ id: 'a', price: 100_000 })];
  const hardware = [
    {
      id: 'p-9',
      type: 'panel',
      price: 103_000,
      price_source: 'manual',
      data: { name: '9Solar 550W Mono', watts: 550, voc: 49.9, isc: 14 },
    },
  ];

  const { proposals } = proposeCandidates(offers, { aliases, hardware });
  assert.equal(proposals[0].current_hardware_row, 'p-9');
  assert.equal(proposals[0].status, 'pending_review');
  assert.ok(proposals[0].risk_flags.includes('manual price'));
});

test('a weaker match with a catalogue row waits for a human', () => {
  const offers = [panel({ id: 'a', price: 100_000 })];
  const hardware = [
    {
      id: 'p-9',
      type: 'panel',
      price: 103_000,
      price_source: 'manual',
      data: { name: '9Solar 550W Half Cut', watts: 550, voc: 49.9, isc: 14 },
    },
  ];

  const { proposals } = proposeCandidates(offers, { aliases, hardware });
  assert.equal(proposals[0].current_hardware_row, null);
  assert.equal(proposals[0].status, 'pending_review');
  assert.ok(proposals[0].risk_flags.includes('possible duplicate of p-9'));
});

test('a battery whose specs contradict its name is held for a human', () => {
  // The title states 7.5 kWh at 48 V, which is about 156 Ah, and the fields
  // carry 48 Ah. The row must not publish a number that cannot be right.
  const battery = (overrides = {}) => ({
    id: 'jiji:1',
    source_site: 'jiji',
    source_url: 'https://jiji/1',
    price: 1_250_000,
    status: 'qualified',
    in_stock: 'true',
    trust_tier: 'verified',
    seller_id: 'jiji:seller:a',
    unit_basis: 'piece',
    unit_quantity: null,
    condition: 'new',
    stated_specs: {
      name: 'Cworth Lithium Ion Battery 7.5kwh 48volt',
      brand: 'Cworth',
      voltage_v: 48,
      capacity_ah: 48,
      battery_type: 'lithium',
      max_parallel_strings: 4,
      min_c_rate: 0.5,
    },
    last_checked: '2026-11-13T02:00:00.000Z',
    ...overrides,
  });

  const { proposals, excluded } = proposeCandidates([battery()], {
    aliases: {},
    hardware: [],
  });
  assert.deepEqual(excluded, []);
  const proposal = proposals[0];
  const flags = proposal.risk_flags ?? [];
  const clash = flags.find((flag) => flag.startsWith('specs disagree with the name'));
  assert.ok(clash, 'the disagreement is named');
  assert.match(clash, /48V x 48Ah is 2\.30kWh, the name says 48V 7\.5kWh/);
  assert.equal(proposal.status, 'pending_review');
});

test('a battery whose specs agree with its name carries no clash flag', () => {
  // 48 V at 156 Ah is 7.5 kWh, so the name and the fields agree.
  const battery = (overrides = {}) => ({
    id: 'jiji:2',
    source_site: 'jiji',
    source_url: 'https://jiji/2',
    price: 1_250_000,
    status: 'qualified',
    in_stock: 'true',
    trust_tier: 'verified',
    seller_id: 'jiji:seller:b',
    unit_basis: 'piece',
    unit_quantity: null,
    condition: 'new',
    stated_specs: {
      name: 'Cworth Lithium Ion Battery 7.5kwh 48volt',
      brand: 'Cworth',
      voltage_v: 48,
      capacity_ah: 156,
      battery_type: 'lithium',
      max_parallel_strings: 4,
      min_c_rate: 0.5,
    },
    last_checked: '2026-11-13T02:00:00.000Z',
    ...overrides,
  });

  const { proposals } = proposeCandidates([battery()], { aliases: {}, hardware: [] });
  const flags = proposals[0].risk_flags ?? [];
  assert.ok(
    !flags.some((flag) => flag.startsWith('specs disagree with the name')),
    'a consistent battery carries no clash flag',
  );
});

test('a stored merge decision keeps two ids one candidate on the next run', () => {
  // The identity rules leave two ids for one product, and a semantic merge
  // folded one into the other. The plan travels with every later run, so the
  // product stays one candidate instead of splitting again.
  const panel = (overrides = {}) => ({
    id: 'jiji:1',
    source_site: 'jiji',
    source_url: 'https://jiji/1',
    price: 100_000,
    status: 'qualified',
    in_stock: 'true',
    trust_tier: 'verified',
    seller_id: 'jiji:seller:a',
    unit_basis: 'piece',
    unit_quantity: null,
    condition: 'new',
    stated_specs: {
      name: '9Solar 550W Half Cut',
      brand: '9Solar',
      watts: 550,
      voc: 49.9,
      isc: 14,
    },
    last_checked: '2026-11-13T02:00:00.000Z',
    ...overrides,
  });

  // The model words differ, so the identity rules keep two ids for what a
  // human calls one panel.
  const first = panel({
    id: 'jiji:one',
    stated_specs: { ...panel().stated_specs, name: '9Solar 550W Half Cut' },
  });
  const second = panel({
    id: 'jiji:two',
    stated_specs: { ...panel().stated_specs, name: '9Solar 550W Half Cell' },
  });

  const withoutPlan = proposeCandidates([first, second], { aliases: {}, hardware: [] });
  assert.equal(withoutPlan.proposals.length, 2);

  // The plan names the group key, the same string the merge groups by, so the
  // second group takes the first group's key.
  const groupKeyOf = (name: string) => {
    const specs = { ...panel().stated_specs, name };
    const identity = identityOf('panel', specs, name, aliases);
    return `${identity.family_key}|${identity.model ?? '*'}`;
  };
  const plan = new Map([
    [groupKeyOf('9Solar 550W Half Cell'), groupKeyOf('9Solar 550W Half Cut')],
  ]);
  const withPlan = proposeCandidates([first, second], {
    aliases: {},
    hardware: [],
    merges: plan,
  });
  assert.equal(withPlan.proposals.length, 1);
  assert.ok(
    withPlan.proposals[0].offer_ids.length === 2,
    'both offers belong to the one candidate',
  );
});

test('two ads with the same seller, price and image count once', () => {
  const offers = [
    panel({ id: 'a', seller_id: 'seller-1', price: 100_000, image_hash: 'photo-1' }),
    panel({ id: 'b', seller_id: 'seller-1', price: 100_000, image_hash: 'photo-1' }),
    panel({ id: 'c', seller_id: 'seller-2', price: 100_000, image_hash: 'photo-1' }),
  ];

  const { proposals, excluded } = proposeCandidates(offers, { aliases, hardware: [] });
  assert.deepEqual(excluded, [{ offer_id: 'b', reason_code: 'duplicate_of_existing_offer' }]);
  assert.equal(proposals[0].proposed_price, 100_000);
  assert.equal(proposals[0].low_confidence, false);
});

test('a re-encoded copy of one photo collapses for the same seller', () => {
  const offers = [
    panel({
      id: 'a',
      seller_id: 'seller-1',
      price: 100_000,
      image_hash: 'photo-1',
      image_phash: '0000000000000000',
    }),
    panel({
      id: 'b',
      seller_id: 'seller-1',
      price: 100_000,
      image_hash: 'photo-2',
      image_phash: '000000000000000f',
    }),
    // Another seller with the same picture is a real second offer.
    panel({
      id: 'c',
      seller_id: 'seller-2',
      price: 100_000,
      image_hash: 'photo-3',
      image_phash: '0000000000000000',
    }),
  ];

  const { excluded } = proposeCandidates(offers, { aliases, hardware: [] });
  assert.deepEqual(excluded, [{ offer_id: 'b', reason_code: 'duplicate_of_existing_offer' }]);
});

test('an official product page wins over a seller statement and the conflict is flagged', () => {
  const offers = [
    panel({
      id: 'a',
      seller_id: 'seller-1',
      trust_tier: 'verified',
      stated_specs: { ...panel().stated_specs, voc: 50 },
      trading_signals: { spec_source: 'model_parse' },
    }),
    panel({
      id: 'b',
      seller_id: 'seller-2',
      trust_tier: 'established',
      stated_specs: { ...panel().stated_specs, voc: 49 },
      trading_signals: { spec_source: 'datasheet' },
    }),
  ];

  const { proposals } = proposeCandidates(offers, { aliases, hardware: [] });
  assert.equal(proposals[0].proposed_data.voc, 49);
  assert.equal(proposals[0].provenance.find((entry) => entry.field === 'voc')?.kind, 'datasheet');
  assert.ok(proposals[0].risk_flags.includes('sellers disagree on voc'));
  assert.equal(proposals[0].status, 'pending_review');
});

test('a datasheet value wins over a seller statement and names its page', () => {
  const offers = [
    panel({
      id: 'a',
      seller_id: 'seller-1',
      trust_tier: 'verified',
      stated_specs: { ...panel().stated_specs, voc: 50 },
      trading_signals: { spec_source: 'stated' },
    }),
    panel({
      id: 'b',
      seller_id: 'seller-2',
      trust_tier: 'established',
      stated_specs: { ...panel().stated_specs, voc: 50 },
      trading_signals: {
        spec_sources: { voc: 'datasheet' },
        datasheet_specs: { voc: 49.2 },
        datasheet_url: 'https://www.felicitysolar.com/lpf',
      },
    }),
  ];

  const { proposals } = proposeCandidates(offers, { aliases, hardware: [] });
  assert.equal(proposals[0].proposed_data.voc, 49.2);
  const entry = proposals[0].provenance.find((item) => item.field === 'voc');
  assert.equal(entry?.kind, 'datasheet');
  assert.equal(entry?.url, 'https://www.felicitysolar.com/lpf');
  // The sellers agree, so no conflict is reported.
  assert.ok(!proposals[0].risk_flags.includes('sellers disagree on voc'));
});

test('the same photo at a different price records a cross-post signal', () => {
  const offers = [
    panel({ id: 'a', seller_id: 'seller-1', price: 100_000, image_hash: 'photo-1' }),
    panel({ id: 'b', seller_id: 'seller-1', price: 120_000, image_hash: 'photo-1' }),
  ];

  const { proposals, cross_posts } = proposeCandidates(offers, { aliases, hardware: [] });
  assert.equal(proposals[0].proposed_price, 110_000);
  assert.deepEqual(cross_posts, [
    { offer_id: 'b', existing_offer_id: 'a', image_hash: 'photo-1' },
  ]);
});

test('a battery keeps the shape that src/types.ts expects', () => {
  const offers: MergeOffer[] = [
    {
      ...panel({ id: 'b1', source_site: 'solarshopnigeria' }),
      stated_specs: {
        name: 'Cworth 24V 100Ah LiFePO4',
        brand: 'Cworth',
        voltage_v: 24,
        capacity_ah: 100,
        battery_type: 'lithium',
        max_parallel_strings: 16,
        min_c_rate: 0.5,
      },
    },
  ];

  const { proposals } = proposeCandidates(offers, { aliases, hardware: [] });
  const data = proposals[0].proposed_data;
  assert.equal(data.voltage, 24);
  assert.equal(data.capacity_ah, 100);
  assert.equal(data.type, 'lithium');
  assert.equal(data.max_parallel_strings, 16);
  assert.equal(data.min_c_rate, 0.5);
  assert.equal(data.voltage_v, undefined);
});

test('a singular and a plural title are one battery, not two candidates', () => {
  // The Felicity pair the owner saw: two Jiji titles that differ only by the
  // trailing word landed on two canonical ids and two review rows.
  const singular: MergeOffer[] = [
    {
      ...panel({ id: 'jiji:singular', source_site: 'jiji' }),
      stated_specs: {
        name: '17.5kwh 48v Felicity Lithium Ion Battery',
        brand: 'felicity',
        voltage_v: 48,
        capacity_ah: 350,
        battery_type: 'lithium',
      },
    },
  ];
  const plural: MergeOffer[] = [
    {
      ...panel({ id: 'jiji:plural', source_site: 'jiji', seller_id: 'jiji:seller:b', price: 105_000 }),
      stated_specs: {
        name: '17.5kwh 48v Felicity Lithium Ion Batteries',
        brand: 'felicity',
        voltage_v: 48,
        capacity_ah: 350,
        battery_type: 'lithium',
      },
    },
  ];

  const together = proposeCandidates([...singular, ...plural], { aliases, hardware: [] });
  assert.equal(together.proposals.length, 1);
  assert.equal(together.proposals[0].offer_ids.length, 2);

  // The two shapes must also agree when they are proposed on different days,
  // so the second run updates the stored candidate instead of adding one.
  const alone = proposeCandidates(plural, { aliases, hardware: [] });
  assert.equal(alone.proposals[0].canonical_id, together.proposals[0].canonical_id);
});

test('same family and different models are flagged as possible duplicates on both sides', () => {
  const offers: MergeOffer[] = [
    {
      ...panel({ id: 'a', source_site: 'jiji' }),
      stated_specs: {
        name: 'Felicity 48V 350Ah Lithium Ion Battery',
        brand: 'felicity',
        voltage_v: 48,
        capacity_ah: 350,
        battery_type: 'lithium',
      },
    },
    {
      ...panel({ id: 'b', source_site: 'jumia', seller_id: 'jumia:seller:b', price: 105_000 }),
      stated_specs: {
        name: 'Felicity Solar 17.5kWh 48V 350Ah Lithium Ion Solar Storage Battery With High Energy Capacity',
        brand: 'felicity',
        voltage_v: 48,
        capacity_ah: 350,
        battery_type: 'lithium',
      },
    },
  ];

  const { proposals, possible_duplicates } = proposeCandidates(offers, { aliases, hardware: [] });
  assert.equal(proposals.length, 2);
  assert.equal(possible_duplicates.length, 1);
  const ids = proposals.map((proposal) => proposal.canonical_id);
  assert.ok(
    proposals.every((proposal) =>
      proposal.risk_flags.some((flag) =>
        ids.some((id) => flag === `possible duplicate of ${id}` && id !== proposal.canonical_id),
      ),
    ),
  );
});

test('a cross-post signal is removed when the current pool no longer has the pair', () => {
  const offer = (id: string): OfferPayload => ({
    source_site: 'jumia',
    source_listing_id: id,
    source_url: `https://jumia/${id}`,
    seller_id: 'seller-1',
    seller_name: 'Seller One',
    price: 100_000,
    currency: 'NGN',
    price_kind: 'cash',
    unit_basis: 'piece',
    unit_quantity: null,
    condition: 'new',
    in_stock: 'true',
    trust_tier: 'verified',
    stated_specs: { watts: 550 },
    trading_signals: {
      cross_posted_image_hash: 'old-photo',
      cross_posted_offer_ids: ['other'],
    },
    raw_payload: {},
    status: 'qualified',
    reason_code: null,
    last_checked: '2026-11-14T00:00:00.000Z',
    scraped_at: '2026-11-14T00:00:00.000Z',
  });

  const result = applyCrossPostSignals([offer('a'), offer('b')], []);
  assert.deepEqual(result.pool[0].trading_signals, {});
  assert.deepEqual(result.pool[1].trading_signals, {});
  assert.deepEqual([...result.affected].sort(), ['jumia:a', 'jumia:b']);
});

test('two wattages of one panel brand get different canonical ids', () => {
  const small = identityOf('panel', { ...panel().stated_specs, watts: 450 }, '9Solar 450W Mono Panel', aliases);
  const large = identityOf('panel', { ...panel().stated_specs, watts: 550 }, '9Solar 550W Mono Panel', aliases);

  assert.notEqual(canonicalId(small), canonicalId(large));
});

test('two capacities of one battery brand get different canonical ids', () => {
  const specs = { brand: 'Cworth', battery_type: 'lithium', voltage_v: 12 };
  const small = identityOf('battery', { ...specs, capacity_ah: 100 }, 'Cworth 12V 100Ah LiFePO4', aliases);
  const large = identityOf('battery', { ...specs, capacity_ah: 200 }, 'Cworth 12V 200Ah LiFePO4', aliases);

  assert.notEqual(canonicalId(small), canonicalId(large));
});

test('a sweep keeps the admin fields of an existing row', () => {
  const offers = [panel({ id: 'a', price: 100_000 })];
  const hardware = [
    {
      id: panelId,
      type: 'panel',
      price: 95_000,
      price_source: 'scraped',
      data: { id: panelId, name: '9Solar 550W Mono Panel (admin name)', brand: '9Solar', watts: 550, price: 95_000 },
    },
  ];

  const { proposals } = proposeCandidates(offers, { aliases, hardware });
  assert.equal(proposals[0].proposed_data.name, '9Solar 550W Mono Panel (admin name)');
  assert.equal(proposals[0].proposed_data.price, 100_000);
});

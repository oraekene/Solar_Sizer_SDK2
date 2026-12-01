// The margin a product or a wiring line takes. A line that names a category
// takes that margin, and a line with no category takes the product margin.

import assert from 'node:assert/strict';
import test from 'node:test';
import { buildCombinations, marginFor } from '../src/utils/solarCalculator.ts';
import type { Device, Product, ProfitMargins, WiringItem } from '../src/types.ts';

const margins: ProfitMargins = { inverter: 10, panel: 20, battery: 30, powerstation: 40, product: 50 };

const device: Device = {
  id: 'd1',
  name: 'Fridge',
  category: 'electronics',
  qty: 1,
  watts: 100,
  ranges: [{ start: 18, end: 23 }],
};

const kit: Product = {
  id: 'p1',
  name: 'SolarOne A300 Kit',
  description: '',
  type: 'combination',
  tags: ['solar', 'kit'],
  price: 200_000,
  product_type: 'system',
  combination_data: {
    inverter: '300W Inverter',
    inverter_price: 100_000,
    inverter_w: 300,
    battery_config: '1kWh Battery',
    battery_price: 60_000,
    battery_wh: 1000,
    battery_total_wh: 1000,
    panel_config: '1x 250W Mono',
    panel_price: 40_000,
    panel_w: 250,
    array_size_w: 250,
    total_price: 200_000,
    daily_yield: 0,
    deficit: 0,
    status: 'Optimal',
    advice: '',
    log: [],
  },
};

const wire = (over: Partial<WiringItem> & { id: string }): WiringItem => ({
  id: 'w1',
  name: 'MC4 Connector Kit',
  category: 'mc4_connectors',
  type: 'mandatory',
  description: '',
  price: 10_000,
  specs: {},
  ...over,
});

test('a line with no category takes the product margin', () => {
  assert.equal(marginFor(margins, undefined), 50);
  assert.equal(marginFor(margins, 'product'), 50);
});

test('a named category takes its own margin', () => {
  assert.equal(marginFor(margins, 'battery'), 30);
  assert.equal(marginFor(margins, 'panel'), 20);
});

test('a product takes the margin it names on its headline and its parts', () => {
  const product: Product = { ...kit, margin_category: 'battery' };
  const { systems } = buildCombinations(
    'SE_SS',
    [device],
    { inverters: [], panels: [], batteries: [], powerstations: [], wiring: [] },
    'any',
    20,
    [product],
    margins
  );

  const system = systems.find((s) => s.product_id === 'p1');
  assert.ok(system);
  assert.equal(system.total_price, 200_000 * 1.3);
  assert.equal(system.battery_price, 60_000 * 1.3);
  assert.equal(system.inverter_price, 100_000 * 1.3);
  assert.equal(system.panel_price, 40_000 * 1.3);
});

test('a product with no category takes the product margin', () => {
  const { systems } = buildCombinations(
    'SE_SS',
    [device],
    { inverters: [], panels: [], batteries: [], powerstations: [], wiring: [] },
    'any',
    20,
    [kit],
    margins
  );

  const system = systems.find((s) => s.product_id === 'p1');
  assert.ok(system);
  assert.equal(system.total_price, 200_000 * 1.5);
});

test('each wiring line takes the margin it names', () => {
  const batteryWire = wire({ id: 'w-battery', margin_category: 'battery' });
  const plainWire = wire({ id: 'w-plain' });

  const { systems } = buildCombinations(
    'SE_SS',
    [device],
    { inverters: [], panels: [], batteries: [], powerstations: [], wiring: [batteryWire, plainWire] },
    'any',
    20,
    [kit],
    margins
  );

  const system = systems.find((s) => s.product_id === 'p1');
  assert.ok(system);
  // The battery wire takes 30% and the plain wire takes the product margin.
  assert.equal(system.wiring_price, Math.round(10_000 * 1.3 + 10_000 * 1.5));
});

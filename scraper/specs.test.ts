// The rules that turn a specification table into numbers. The amp-hour gate is
// checked here, because a rating that contradicts the energy must never reach
// the catalogue.

import assert from 'node:assert/strict';
import test from 'node:test';
import { nonProductReason, normalizeSpecs, parseTitleSpecs, productTypeFromTitle } from './specs.ts';

test('a rating that cannot be real is taken from the energy and the voltage', () => {
  const specs = normalizeSpecs({
    'Battery Capacity': '10000Ah',
    'Total Energy': '10kWh',
    'Nominal Voltage': '48V',
  });

  assert.equal(specs.capacity_ah, 208);
  assert.equal(specs.capacity_kwh, 10);
  assert.equal(specs.voltage_v, 48);
});

test('a rating that agrees with the energy stays', () => {
  const specs = normalizeSpecs({
    'Battery Capacity': '200Ah',
    'Total Energy': '10.24kWh',
    'Nominal Voltage': '51.2V',
  });

  assert.equal(specs.capacity_ah, 200);
});

test('a rating above two thousand amp-hours is dropped when nothing states the energy', () => {
  const specs = normalizeSpecs({ 'Battery Capacity': '15000Ah' });

  assert.equal(specs.capacity_ah, undefined);
});

test('an energy that no battery carries is dropped and the rating stays', () => {
  const specs = normalizeSpecs({
    'Battery Capacity': '220Ah',
    'Total Energy': '220kWh',
    'Nominal Voltage': '12V',
  });

  assert.equal(specs.capacity_ah, 220);
  assert.equal(specs.capacity_kwh, undefined);
});

test('the rating follows from the energy and the voltage when the table is silent', () => {
  const specs = normalizeSpecs({ 'Total Energy': '5kWh', 'Nominal Voltage': '48V' });

  assert.equal(specs.capacity_ah, 104);
});

test('a title rating that contradicts the title energy is taken from the energy', () => {
  const specs = parseTitleSpecs('48V 500Ah 2.4kWh Lithium Solar Battery');

  assert.equal(specs.capacity_ah, 50);
  assert.equal(specs.capacity_kwh, 2.4);
});

test('a title rating that agrees with the title energy stays', () => {
  const specs = parseTitleSpecs('48V 200Ah 9.6kWh Lithium Solar Battery');

  assert.equal(specs.capacity_ah, 200);
});

test('a generator or storage system is not a panel even when the title names panels', () => {
  assert.equal(productTypeFromTitle('Premium 1200W Solar Generator With 2 Solar Panels – PEC'), null);
  assert.equal(nonProductReason('Premium 1200W Solar Generator With 2 Solar Panels – PEC'), 'wrong_product_type');
  assert.equal(productTypeFromTitle('Energy Storage System 1500w Without Panels'), null);
  assert.equal(nonProductReason('Energy Storage System 1500w Without Panels'), 'wrong_product_type');
});

test('an inverter battery stays a battery', () => {
  assert.equal(nonProductReason('12V 100Ah Lithium Inverter Battery'), null);
  assert.equal(productTypeFromTitle('12V 100Ah Lithium Inverter Battery'), 'battery');
});

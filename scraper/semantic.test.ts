import assert from 'node:assert/strict';
import test from 'node:test';
import { buildSemanticMessages, parseSemanticVerdict, shouldApplySemantic } from './semantic.ts';

test('a confident brand and model verdict parses and applies', () => {
  const verdict = parseSemanticVerdict(
    '{"brand":"Deye","model":null,"confidence":0.95,"reason":"title names Deye"}',
  );
  assert.ok(verdict);
  assert.equal(verdict.brand, 'Deye');
  assert.equal(shouldApplySemantic(verdict), true);
});

test('a verdict below the floor stays for the human', () => {
  const verdict = parseSemanticVerdict(
    '{"brand":"Hyper Power","model":null,"confidence":0.7,"reason":"title only"}',
  );
  assert.ok(verdict);
  assert.equal(shouldApplySemantic(verdict), false);
});

test('an empty suggestion never applies even at full confidence', () => {
  const verdict = parseSemanticVerdict(
    '{"brand":null,"model":null,"confidence":1,"reason":"unbranded"}',
  );
  assert.ok(verdict);
  assert.equal(shouldApplySemantic(verdict), false);
});

test('a non JSON answer is an abstention', () => {
  assert.equal(parseSemanticVerdict('the brand is probably Deye'), null);
});

test('the image pass carries the image after the text prompt', () => {
  const messages = buildSemanticMessages(
    { title: '16kwh Ecolion 48v Battery', currentBrand: 'Ecotech', sellerName: 'Shop', specs: {} },
    'data:image/jpeg;base64,AAAA',
  );
  assert.equal(messages.length, 2);
  assert.equal(messages[0].type, 'text');
  assert.deepEqual(messages[1], { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,AAAA' } });
  assert.equal(buildSemanticMessages({ title: 'x', currentBrand: null, sellerName: null, specs: {} }).length, 1);
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { parseSemanticVerdict, shouldApplySemantic } from './semantic.ts';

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

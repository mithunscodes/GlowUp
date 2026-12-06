import { test } from 'node:test';
import assert from 'node:assert/strict';
import { modelCostUsd, parseRates } from '../model-cost.js';

test('prices a draft from its token usage', () => {
  assert.equal(modelCostUsd('claude-opus-5-5', { input_tokens: 10_000, output_tokens: 2_000 }), '0.0800');
  assert.equal(modelCostUsd('claude-opus-5-5', { input_tokens: 0, output_tokens: 0, cache_read_input_tokens: 100_000 }), '0.0400');
});

test('unknown models, no model, and overrides', () => {
  assert.equal(modelCostUsd('extractive (no model)', { input_tokens: 5 }), '0');
  assert.equal(modelCostUsd('claude-opus-5-5', undefined), '0');
  assert.equal(modelCostUsd('anything', { input_tokens: 1_000_000, output_tokens: 0 }, parseRates('3,15')), '3.0000');
  assert.equal(parseRates('x'), null);
  assert.equal(parseRates('-1,2'), null);
});

test('a dated model id is priced as its model, and cache writes cost a quarter more', () => {
  assert.equal(modelCostUsd('claude-opus-5-5-20261201', { input_tokens: 10_000, output_tokens: 2_000 }), '0.0800');
  assert.equal(modelCostUsd('claude-opus-5-5', { input_tokens: 0, output_tokens: 0, cache_creation_input_tokens: 100_000 }), '0.5000');
  assert.equal(parseRates(' 3 , 15 ')?.join(), '3,15');
  assert.equal(parseRates(''), null);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cached } from '../cache.js';

test('reuses an answer within the time limit and shares in-flight calls', async () => {
  let calls = 0;
  let t = 0;
  const f = cached(async (k) => { calls++; return `${k}${calls}`; }, { ttlMs: 1000, now: () => t });
  const [a, b] = await Promise.all([f('x'), f('x')]);
  assert.equal(a, 'x1');
  assert.equal(b, 'x1');
  assert.equal(await f('x'), 'x1');
  t = 1001;
  assert.equal(await f('x'), 'x2');
  assert.equal(calls, 2);
});

test('does not keep failures', async () => {
  let fail = true;
  const f = cached(async () => { if (fail) throw new Error('rpc down'); return 'ok'; });
  await assert.rejects(f('k'), /rpc down/);
  fail = false;
  assert.equal(await f('k'), 'ok');
});

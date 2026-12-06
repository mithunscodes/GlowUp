import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRateLimiter, clientKey } from '../ratelimit.js';

test('allows a burst, then refills over time', () => {
  let t = 0;
  const take = makeRateLimiter({ perMinute: 60, burst: 3, now: () => t });
  assert.equal(take('a').ok, true);
  assert.equal(take('a').ok, true);
  assert.equal(take('a').ok, true);
  const no = take('a');
  assert.equal(no.ok, false);
  assert.equal(no.retryAfter, 1);
  assert.equal(take('b').ok, true, 'other clients are not affected');
  t += 1000;
  assert.equal(take('a').ok, true);
});

test('forgets the oldest client when full', () => {
  const take = makeRateLimiter({ burst: 1, maxKeys: 2, now: () => 0 });
  take('a'); take('b'); take('c');
  assert.equal(take('a').ok, true, 'a was evicted and starts fresh');
});

test('uses X-Forwarded-For only behind a trusted proxy', () => {
  const req = { headers: { 'x-forwarded-for': '203.0.113.9, 10.0.0.1' }, socket: { remoteAddress: '127.0.0.1' } };
  assert.equal(clientKey(req, true), '203.0.113.9');
  assert.equal(clientKey(req, false), '127.0.0.1');
});

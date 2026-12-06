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

test('uses the hop our proxy added, and only behind a trusted proxy', () => {
  // The client sent its own X-Forwarded-For; Caddy appended the real address.
  const req = { headers: { 'x-forwarded-for': '1.2.3.4, 203.0.113.9' }, socket: { remoteAddress: '127.0.0.1' } };
  assert.equal(clientKey(req, true), '203.0.113.9');
  assert.equal(clientKey(req, false), '127.0.0.1');
  assert.equal(clientKey({ headers: {}, socket: { remoteAddress: '127.0.0.1' } }, true), '127.0.0.1');
});

test('IPv6 clients share one bucket per /64', async () => {
  const { bucketFor } = await import('../ratelimit.js');
  assert.equal(bucketFor('2001:db8:1:2:aaaa::1'), '2001:db8:1:2::/64');
  assert.equal(bucketFor('2001:db8:1:2:bbbb:cccc:dddd:eeee'), '2001:db8:1:2::/64');
  assert.equal(bucketFor('2001:0db8:0001:0002::9'), '2001:db8:1:2::/64');
  assert.equal(bucketFor('2001:db8::1'), '2001:db8:0:0::/64');
  assert.equal(bucketFor('[2001:db8:1:2::5]'), '2001:db8:1:2::/64');
  assert.equal(bucketFor('fe80::1%en0'), 'fe80:0:0:0::/64');
  assert.equal(bucketFor('::ffff:203.0.113.9'), '203.0.113.9');
  assert.equal(bucketFor('203.0.113.9'), '203.0.113.9');
  assert.equal(bucketFor('::1'), '0:0:0:0::/64');
});

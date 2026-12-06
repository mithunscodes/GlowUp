import { test } from 'node:test';
import assert from 'node:assert/strict';
import { settings, PRICE_HBAR } from '../config.js';

test('settings fall back to safe defaults', () => {
  const s = settings({});
  assert.equal(s.port, 8787);
  assert.equal(s.priceHbar, PRICE_HBAR);
  assert.equal(s.glowupAddress, null);
  assert.deepEqual(s.allowedOrigins, []);
});

test('settings read the environment and checksum the address', () => {
  const s = settings({ PORT: '9000', GLOWUP_ADDRESS: '0x7a7f6ad614c092d8573073035a2f8c6ad312ca73', GLOWUP_ORIGINS: 'https://a.app, https://b.app' });
  assert.equal(s.port, 9000);
  assert.equal(s.glowupAddress, '0x7a7F6Ad614c092D8573073035A2f8C6Ad312Ca73');
  assert.deepEqual(s.allowedOrigins, ['https://a.app', 'https://b.app']);
});

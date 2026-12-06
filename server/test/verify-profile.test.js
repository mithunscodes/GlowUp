import { test } from 'node:test';
import assert from 'node:assert/strict';
import { judgeProfile } from '../verify-profile.js';
import { contextHash } from '../hcs.js';
import { buildAgentContext } from '../../interview/profile.js';

const context = buildAgentContext({ name: 'h.eth', verified: { description: { text: 'Writes haiku.' }, lines: [{ section: 'does', text: 'Answered a paid test call from Glow-Up.', label: 'Verified' }] }, updated: '2026-12-06', jobRef: 'hcs:0.0.9/12' });
const key = { _type: 'ECDSA_SECP256K1', key: '03aa' };
const base = {
  name: 'h.eth',
  records: { 'agent-context': context },
  topic: { submit_key: key },
  account: { key },
  messages: [
    { type: 'job', name: 'h.eth', stage: 'drafted', sequence: 11 },
    { type: 'job', name: 'h.eth', stage: 'written', sequence: 12, at: 'now', contextHash: contextHash(context), writeTx: '0xabc' },
  ],
  write: { status: 'success', block: 5n, to: '0xRes', resolver: '0xres', genuine: true },
};

test('a profile that matches its receipt passes every check', () => {
  const r = judgeProfile(base);
  assert.equal(r.ok, true);
  assert.equal(r.receipt.sequence, 12);
  assert.ok(r.checks.every((c) => c.ok === true));
});

test('an edited profile fails the fingerprint check', () => {
  const r = judgeProfile({ ...base, records: { 'agent-context': context.replace('Writes haiku.', 'Writes the best haiku.') } });
  assert.equal(r.ok, false);
  assert.ok(r.checks.some((c) => c.ok === false && /fingerprint differs/.test(c.text)));
});

test('no receipt, or a topic anyone can post to, fails', () => {
  assert.equal(judgeProfile({ ...base, messages: [] }).ok, false);
  assert.equal(judgeProfile({ ...base, topic: {} }).ok, false);
  assert.equal(judgeProfile({ ...base, account: { key: { key: '03bb' } } }).ok, false, "someone else's key");
});

test('an older receipt without a fingerprint cannot be compared, but does not fail', () => {
  const messages = [{ ...base.messages[1], contextHash: undefined }];
  const r = judgeProfile({ ...base, messages });
  assert.equal(r.ok, true);
  assert.ok(r.checks.some((c) => c.ok === null && /older than profile fingerprints/.test(c.text)));
});

test('a name with no Glow-Up profile fails straight away', () => {
  const r = judgeProfile({ ...base, records: { description: 'haiku bot' } });
  assert.equal(r.ok, false);
  assert.equal(r.checks.length, 1);
});

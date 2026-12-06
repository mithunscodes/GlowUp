import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { makeStore } from '../store.js';

test('jobs and used payments survive a restart', () => {
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'store-')), 'data', 'jobs.json');
  const a = makeStore({ file });
  const job = a.create({ name: 'haikusmith.eth', status: 'awaiting_payment' });
  a.update(job.id, { status: 'paid' });
  assert.equal(a.claimPayment('0xABC'), true);
  a.flush();
  const b = makeStore({ file });
  assert.equal(b.get(job.id).status, 'paid');
  assert.equal(b.isUsed('0xabc'), true);
  assert.ok(JSON.parse(readFileSync(file, 'utf8')).jobs.length === 1);
});

test('a payment hash can be claimed once, and released if the check fails', () => {
  const s = makeStore();
  assert.equal(s.claimPayment('0x1'), true);
  assert.equal(s.claimPayment('0x1'), false);
  s.releasePayment('0x1');
  assert.equal(s.claimPayment('0x1'), true);
});

test('update accepts a function and ignores unknown jobs', () => {
  const s = makeStore();
  const job = s.create({ log: [] });
  s.update(job.id, (j) => { j.log.push({ text: 'hi' }); });
  assert.equal(s.get(job.id).log.length, 1);
  assert.equal(s.update('nope', {}), null);
  assert.match(job.id, /^[A-Za-z0-9_-]{12}$/);
});

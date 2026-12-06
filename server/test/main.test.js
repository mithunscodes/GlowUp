import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildServer } from '../main.js';

// Boots the real wiring with no keys and no network: the free-check-only mode.
async function boot(extra = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowup-main-'));
  const mirror = async () => { throw new Error('no network in tests'); };
  const built = await buildServer({ GLOWUP_DATA_DIR: dataDir, GLOWUP_DEMO_AGENTS: 'off', PORT: '0', ...extra }, { mirror });
  await new Promise((r) => built.server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${built.server.address().port}`;
  return { ...built, base, stop: () => new Promise((r) => { built.close(); built.server.close(r); }) };
}

test('boots without keys and reports free-check-only mode', async () => {
  const s = await boot();
  try {
    assert.match(s.describe, /free check only/);
    assert.match(s.describe, /drafting without a model/);
    const health = await fetch(`${s.base}/api/health`);
    assert.equal(health.status, 200);
    const h = await health.json();
    assert.equal(h.ok, true);
    assert.equal(h.takingJobs, false);
    assert.equal(h.model, false);
    assert.equal(h.receiptsPending, 0);
    assert.ok(s.server.keepAliveTimeout > 60_000, 'longer than Caddy keeps idle connections');
    assert.ok(s.server.requestTimeout > 0 && s.server.requestTimeout >= s.server.headersTimeout);
    assert.match(h.version, /^\d+\.\d+\.\d+/);
    // In a git checkout the running commit is reported, for check-deploy to compare.
    assert.ok(h.commit === null || /^[0-9a-f]{7,}$/.test(h.commit), h.commit);
  } finally { await s.stop(); }
});

test('health reports GLOWUP_COMMIT when it is set', async () => {
  const s = await boot({ GLOWUP_COMMIT: 'abc1234' });
  try {
    assert.equal((await (await fetch(`${s.base}/api/health`)).json()).commit, 'abc1234');
  } finally { await s.stop(); }
});

test('serves the agent card with the configured price', async () => {
  const s = await boot();
  try {
    const res = await fetch(`${s.base}/.well-known/agent-card.json`);
    assert.equal(res.status, 200);
    const card = await res.json();
    assert.ok(card.name);
    assert.match(JSON.stringify(card), /HBAR/);
  } finally { await s.stop(); }
});

test('takes no jobs without a key', async () => {
  const s = await boot();
  try {
    const res = await fetch(`${s.base}/api/jobs`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name: 'haikusmith.eth' }) });
    assert.ok(res.status >= 400, `expected a refusal, got ${res.status}`);
  } finally { await s.stop(); }
});

test('the demo agents count as team payers even when GLOWUP_TEAM_PAYERS is not set', async () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'glowup-main-'));
  const mirror = async (p) => (p.includes('0x00000000000000000000000000000000000000a1') ? { account: '0.0.555' } : null);
  const quiet = console.error; console.error = () => {};
  try {
    const built = await buildServer({ GLOWUP_DATA_DIR: dataDir, GLOWUP_DEMO_AGENTS: 'off', AGENT1_ADDRESS: '0x00000000000000000000000000000000000000a1', AGENT2_ADDRESS: '0x00000000000000000000000000000000000000a2' }, { mirror });
    assert.deepEqual(built.settings.team, ['0.0.555']);
    built.close();
  } finally { console.error = quiet; }
});

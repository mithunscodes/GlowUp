import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { makeStore } from '../store.js';
import { makeEvents } from '../events.js';
import { makeJobs } from '../jobs.js';
import { createApp } from '../app.js';

const settings = { glowupAddress: '0x7a7F6Ad614c092D8573073035A2f8C6Ad312Ca73', hederaAccountId: '0.0.11750918', priceHbar: '5', allowedOrigins: ['https://glowup.example'] };
const info = { name: 'haikusmith.eth', owner: '0x5Dc62862693CCb4Ced379Efb5a2bdA763431a7dc', resolver: '0xd6EB7Af9Db27F1B8203FAC4b2f1b334C01c972DD', resolverType: 'permissioned', genuine: true, writePath: 'delegated' };

async function serve() {
  const store = makeStore();
  const events = makeEvents(store);
  const jobs = makeJobs({ onError: () => {}, store, events, settings, deps: { checkPayment: async () => ({ ok: true, payer: '0.0.1', amountHbar: '5', link: 'l' }) } });
  const app = createApp({
    settings, jobs, events,
    inspect: async () => info,
    readRecords: async () => ({ description: 'haiku bot' }),
    freeCheck: async () => ({ found: [], needsAnswers: false, questions: [] }),
    ledger: async () => ({ revenueHbar: '0', jobs: [] }),
    writer: settings.glowupAddress,
    serveSite: async (_p, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end('<p>site</p>'); },
  });
  const server = http.createServer(app).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  return { base, store, close: () => server.close() };
}

test('free check, grant and revoke routes', async () => {
  const s = await serve();
  try {
    let r = await fetch(`${s.base}/api/names/HaikuSmith.eth`);
    let body = await r.json();
    assert.equal(body.writePath, 'delegated');
    assert.equal(body.priceHbar, '5');
    assert.deepEqual(body.records, { description: 'haiku bot' });
    r = await fetch(`${s.base}/api/names/haikusmith.eth/grant?keys=description,class`);
    body = await r.json();
    assert.deepEqual(body.keys, ['description', 'class']);
    assert.equal(body.tx.to, info.resolver);
    r = await fetch(`${s.base}/api/names/haikusmith.eth/grant?keys=url`);
    assert.equal(r.status, 400);
    r = await fetch(`${s.base}/api/names/haikusmith.eth/revoke`);
    assert.equal((await r.json()).tx.chainId, 11155111);
    r = await fetch(`${s.base}/api/names/not-a-name`);
    assert.equal(r.status, 400);
  } finally { s.close(); }
});

test('job routes: open, pay, read, unknown job', async () => {
  const s = await serve();
  try {
    let r = await fetch(`${s.base}/api/jobs`, { method: 'POST', body: JSON.stringify({ name: 'haikusmith.eth' }) });
    const job = await r.json();
    assert.equal(job.payTo, settings.glowupAddress);
    r = await fetch(`${s.base}/api/jobs/${job.id}/pay`, { method: 'POST', body: JSON.stringify({ txHash: '0x' + 'ab'.repeat(32) }) });
    assert.deepEqual(await r.json(), { ok: true, status: 'paid' });
    r = await fetch(`${s.base}/api/jobs/${job.id}`);
    assert.equal((await r.json()).status, 'paid');
    r = await fetch(`${s.base}/api/jobs/nope`);
    assert.equal(r.status, 404);
    assert.equal((await r.json()).error, 'No such job');
  } finally { s.close(); }
});

test('site, CORS preflight, health and unknown API paths', async () => {
  const s = await serve();
  try {
    assert.equal(await (await fetch(`${s.base}/job/abc`)).text(), '<p>site</p>');
    const pre = await fetch(`${s.base}/api/jobs`, { method: 'OPTIONS', headers: { origin: 'https://glowup.example' } });
    assert.equal(pre.status, 204);
    assert.equal(pre.headers.get('access-control-allow-origin'), 'https://glowup.example');
    assert.deepEqual(await (await fetch(`${s.base}/api/health`)).json(), { ok: true });
    assert.equal((await fetch(`${s.base}/api/nothing`)).status, 404);
    assert.equal((await fetch(`${s.base}/api/names/%E0%A4%A`)).status, 400);
    assert.equal((await fetch(`${s.base}/api/names/${'a'.repeat(300)}.eth`)).status, 400);
    assert.equal((await fetch(`${s.base}/api/names/not-a-name/grant?keys=description`)).status, 400);
  } finally { s.close(); }
});

test('the API answers 429 when one client asks too often', async () => {
  const { makeRateLimiter } = await import('../ratelimit.js');
  const store = makeStore();
  const events = makeEvents(store);
  const app = createApp({
    settings, events, jobs: makeJobs({ onError: () => {}, store, events, settings, deps: {} }),
    inspect: async () => info, readRecords: async () => ({}), freeCheck: async () => ({}), ledger: async () => ({}),
    serveSite: async (_p, res) => res.end('site'),
    limit: makeRateLimiter({ burst: 2, perMinute: 1 }),
  });
  const server = http.createServer(app).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    assert.equal((await fetch(`${base}/api/health`)).status, 200);
    assert.equal((await fetch(`${base}/api/health`)).status, 200);
    const third = await fetch(`${base}/api/health`);
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get('retry-after')) > 0);
    assert.equal((await fetch(`${base}/`)).status, 200, 'the website is not limited');
  } finally { server.close(); }
});

test('grant route says so when Glow-Up already has the roles', async () => {
  const store = makeStore();
  const events = makeEvents(store);
  let missing = [];
  const app = createApp({
    settings, events, jobs: makeJobs({ onError: () => {}, store, events, settings, deps: {} }),
    inspect: async () => info, readRecords: async () => ({}), freeCheck: async () => ({}), ledger: async () => ({}),
    writer: settings.glowupAddress, missingRoles: async () => missing,
    serveSite: async (_p, res) => res.end('site'),
  });
  const server = http.createServer(app).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    let r = await (await fetch(`${base}/api/names/haikusmith.eth/grant?keys=description,class`)).json();
    assert.equal(r.tx, null);
    assert.equal(r.alreadyGranted, true);
    missing = ['class'];
    r = await (await fetch(`${base}/api/names/haikusmith.eth/grant?keys=description,class`)).json();
    assert.ok(r.tx.data.startsWith('0x'));
  } finally { server.close(); }
});

test('profiles route returns a Glow-Up profile as data, or 404', async () => {
  const { contextHash } = await import('../hcs.js');
  const { buildAgentContext } = await import('../../interview/profile.js');
  const context = buildAgentContext({ name: 'haikusmith.eth', verified: { description: { text: 'Writes haiku.' }, lines: [{ section: 'does', text: 'Answered a paid test call.', label: 'Verified' }] }, updated: '2026-12-06', jobRef: 'hcs:0.0.11750936/8' });
  const store = makeStore();
  const events = makeEvents(store);
  const app = createApp({
    settings, events, jobs: makeJobs({ onError: () => {}, store, events, settings, deps: {} }),
    inspect: async () => info, freeCheck: async () => ({}),
    ledger: async () => ({ jobs: [
      { name: 'haikusmith.eth', stage: 'written', contextHash: contextHash(context), links: [{ label: 'HCS', href: 'https://hashscan.io/testnet/topic/0.0.11750936/message/8' }] },
      { name: 'edited.eth', stage: 'approved', contextHash: contextHash('what Glow-Up wrote'), links: [{ label: 'HCS', href: 'https://hashscan.io/testnet/topic/0.0.11750936/message/9' }] },
    ] }),
    readRecords: async (name) => {
      if (name === 'haikusmith.eth') return { 'agent-context': context, class: 'Agent', avatar: 'data:image/svg+xml;base64,PHN2Zy8+', glowup: 'hcs:0.0.11750936/1', 'agent-endpoint[a2a]': 'https://haiku.example.com/a2a', 'agent-endpoint[web]': 'javascript:alert(1)' };
      if (name === 'faker.eth') return { 'agent-context': context };
      if (name === 'edited.eth') return { 'agent-context': context, avatar: 'javascript:alert(1)' };
      return { description: 'haiku bot' };
    },
    serveSite: async (_p, res) => res.end('site'),
  });
  const server = http.createServer(app).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const r = await (await fetch(`${base}/api/profiles/haikusmith.eth`)).json();
    assert.equal(r.profile.description, 'Writes haiku.');
    assert.equal(r.profile.verified, 1);
    assert.equal(r.receipt, 'https://hashscan.io/testnet/topic/0.0.11750936/message/8', 'the receipt comes from the ledger, not the name\'s own glowup record');
    assert.equal(r.matchesWrite, true);
    const faked = await fetch(`${base}/api/profiles/faker.eth`);
    assert.equal(faked.status, 404, 'a profile Glow-Up never wrote is not served');
    assert.match((await faked.json()).error, /no record of writing it/);
    assert.equal(r.avatar, 'data:image/svg+xml;base64,PHN2Zy8+');
    const edited = await (await fetch(`${base}/api/profiles/edited.eth`)).json();
    assert.equal(edited.matchesWrite, false);
    assert.equal(edited.avatar, null, 'an unsafe avatar record becomes null');
    assert.deepEqual(r.endpoints, { a2a: 'https://haiku.example.com/a2a' }, 'only https endpoints are passed on');
    assert.equal((await fetch(`${base}/api/profiles/bareagent.eth`)).status, 404);
    assert.equal((await fetch(`${base}/api/profiles/nope`)).status, 400);
  } finally { server.close(); }
});

test('profiles directory lists written names that still have a Glow-Up profile', async () => {
  const { buildAgentContext } = await import('../../interview/profile.js');
  const context = buildAgentContext({ name: 'haikusmith.eth', verified: { description: { text: 'Writes haiku.' }, lines: [{ section: 'does', text: 'Answered a paid test call.', label: 'Verified' }, { section: 'price', text: 'One haiku costs 0.05 HBAR.', label: 'From the agent' }] }, updated: '2026-12-06', jobRef: 'hcs:0.0.11750936/8' });
  const store = makeStore();
  const events = makeEvents(store);
  let ledgerCalls = 0;
  const app = createApp({
    settings, events, jobs: makeJobs({ onError: () => {}, store, events, settings, deps: {} }),
    inspect: async () => info, freeCheck: async () => ({}),
    ledger: async () => {
      ledgerCalls++;
      return { jobs: [
        { name: 'haikusmith.eth', stage: 'written', at: 2 },
        { name: 'edited.eth', stage: 'written', at: 6, contextHash: 'not-the-live-one' },
        { name: 'haikusmith.eth', stage: 'written', at: 1 },
        { name: 'bareagent.eth', stage: 'drafted', at: 3 },
        { name: 'gone.eth', stage: 'written', at: 4 },
        { name: 'Bad Name', stage: 'written', at: 5 },
      ] };
    },
    readRecords: async (name) => {
      if (name === 'haikusmith.eth' || name === 'edited.eth') return { 'agent-context': context, class: 'Agent', avatar: 'https://example.com/haiku.png' };
      if (name === 'gone.eth') throw new Error('rpc down');
      return {};
    },
    serveSite: async (_p, res) => res.end('site'),
  });
  const server = http.createServer(app).listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const r = await (await fetch(`${base}/api/profiles`)).json();
    assert.deepEqual(r.profiles.map((x) => x.name), ['haikusmith.eth']);
    assert.equal(r.profiles[0].verified, 1);
    assert.equal(r.profiles[0].price, 'One haiku costs 0.05 HBAR.');
    assert.equal(r.profiles[0].profile, '/api/profiles/haikusmith.eth');
    assert.equal(r.profiles[0].avatar, 'https://example.com/haiku.png');
    assert.equal(r.profiles[0].text, undefined);
    assert.equal((await (await fetch(`${base}/api/profiles?q=HAIKU%20paid`)).json()).profiles.length, 1);
    assert.equal((await (await fetch(`${base}/api/profiles?q=weather`)).json()).profiles.length, 0);
    assert.equal(ledgerCalls, 1, 'the directory is cached for a minute');
  } finally { server.close(); }
});

test('safeAvatar passes on only image data: URIs and https URLs', async () => {
  const { safeAvatar } = await import('../profiles.js');
  for (const ok of ['data:image/svg+xml;base64,PHN2Zy8+', 'data:image/png;base64,iVBORw0KGgo=', 'data:image/jpeg;base64,/9j/4A==', 'data:image/webp;base64,UklGRg==', 'https://example.com/a.png']) {
    assert.equal(safeAvatar(ok), ok);
  }
  for (const bad of [undefined, null, 42, '', 'http://example.com/a.png', 'javascript:alert(1)', 'data:text/html;base64,PHNjcmlwdD4=', 'data:image/gif;base64,R0lGOD==',
    'data:image/svg+xml,<svg onload=alert(1)>', 'https://example.com/a.png" onerror="x', 'ipfs://bafy', 'eip155:1/erc721:0xabc/1', `data:image/png;base64,${'A'.repeat(100_001)}`]) {
    assert.equal(safeAvatar(bad), null, String(bad).slice(0, 40));
  }
});

test('mapLimit keeps order and never runs more than the limit at once', async () => {
  const { mapLimit } = await import('../app.js');
  let running = 0, peak = 0;
  const out = await mapLimit([5, 1, 4, 2, 3, 6, 7], 3, async (n) => {
    running++; peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, n));
    running--;
    return n * 10;
  });
  assert.deepEqual(out, [50, 10, 40, 20, 30, 60, 70]);
  assert.equal(peak, 3);
  assert.deepEqual(await mapLimit([], 3, async () => 1), []);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readTopic, summarize, decodeMessage } from '../ledger.js';

const enc = (o) => Buffer.from(JSON.stringify(o)).toString('base64');
const msg = (seq, o) => ({ sequence_number: seq, consensus_timestamp: '1796500257.6', message: enc(o) });

test('reads every page of the topic and skips non-JSON messages', async () => {
  const pages = {
    '/api/v1/topics/0.0.9/messages?limit=100&order=asc': { messages: [msg(1, { type: 'opening_balance' }), { sequence_number: 2, message: Buffer.from('hi').toString('base64') }], links: { next: '/p2' } },
    '/p2': { messages: [msg(3, { type: 'job', name: 'a.eth' })], links: { next: null } },
  };
  const out = await readTopic({ mirror: async (p) => pages[p], topicId: '0.0.9' });
  assert.deepEqual(out.map((m) => m.sequence), [1, 3]);
  assert.equal(decodeMessage({ message: 'bm9wZQ==' }), null);
});

test('adds up revenue, costs and margin; team jobs earn nothing', () => {
  const s = summarize([
    { type: 'opening_balance', sequence: 1 },
    { type: 'job', sequence: 2, at: '2026-12-06T01:00:00Z', name: 'fxquoter.eth', payer: '0.0.81234', revenueHbar: '5', costs: { testCallHbar: '0.09', modelUsd: '0.04' }, paymentTx: '0x1' },
    { type: 'job', sequence: 3, at: '2026-12-06T02:00:00Z', name: 'haikusmith.eth', payer: '0.0.70001', revenueHbar: '5', costs: { testCallHbar: '0.05' } },
    { type: 'job', sequence: 4, at: '2026-12-06T03:00:00Z', name: 'b.eth', payer: '0.0.81234', revenueHbar: '5', costs: {} },
  ], { topicId: '0.0.9', team: ['0.0.70001'] });
  assert.equal(s.revenueHbar, '10');
  assert.equal(s.costsHbar, '0.14');
  assert.equal(s.marginHbar, '9.86');
  assert.equal(s.outsidePayers, 1);
  assert.equal(s.jobs[0].name, 'b.eth', 'newest first');
  assert.equal(s.jobs.find((j) => j.name === 'haikusmith.eth').team, true);
  assert.equal(s.jobs.find((j) => j.name === 'fxquoter.eth').links[0].label, 'payment');
  assert.equal(s.modelUsd, '0.04');
});

test('a loss shows as a negative margin', () => {
  const s = summarize([{ type: 'job', sequence: 2, payer: '0.0.1', team: true, revenueHbar: '5', costs: { testCallHbar: '0.5' } }], { topicId: '0.0.9' });
  assert.equal(s.marginHbar, '-0.5');
});

test('a job that posts drafted, then written, counts once; agents and team are split out', () => {
  const s = summarize([
    { type: 'job', sequence: 5, job: 'j1', stage: 'drafted', via: 'x402', name: 'bareagent.eth', payer: '0.0.81234', revenueHbar: '5', costs: { testCallHbar: '0.05' } },
    { type: 'job', sequence: 6, job: 'j2', stage: 'drafted', name: 'haikusmith.eth', payer: '0.0.70001', revenueHbar: '5', costs: {} },
    { type: 'job', sequence: 7, job: 'j1', stage: 'written', via: 'x402', name: 'bareagent.eth', payer: '0.0.81234', revenueHbar: '5', costs: { testCallHbar: '0.05' }, writeTx: '0xab' },
  ], { topicId: '0.0.9', team: ['0.0.70001'] });
  assert.equal(s.jobs.length, 2);
  assert.equal(s.revenueHbar, '5');
  assert.equal(s.costsHbar, '0.05');
  assert.equal(s.outsideJobs, 1);
  assert.equal(s.teamJobs, 1);
  assert.equal(s.agentJobs, 1);
  const j1 = s.jobs.find((j) => j.name === 'bareagent.eth');
  assert.equal(j1.stage, 'written');
  assert.equal(j1.via, 'x402');
  assert.ok(j1.links.some((l) => l.label === 'ENS write'));
});

test('ledger rows carry the receipt\'s context fingerprint', async () => {
  const { summarize } = await import('../ledger.js');
  const l = summarize([{ type: 'job', job: 'j1', sequence: 1, name: 'a.eth', stage: 'written', contextHash: 'abc' }, { type: 'job', job: 'j2', sequence: 2, name: 'b.eth' }], { topicId: '0.0.1' });
  assert.deepEqual(l.jobs.map((j) => j.contextHash), [null, 'abc']);
});

test('cachedLedger shares one read, caches it, and serves the last good ledger when the mirror fails', async () => {
  const { cachedLedger } = await import('../ledger.js');
  let t = 0, reads = 0, fail = false;
  const ledger = cachedLedger(async () => {
    reads++;
    await new Promise((r) => setTimeout(r, 5));
    if (fail) throw new Error('mirror down');
    return { jobs: [reads] };
  }, { ttl: 100, now: () => t });
  await assert.rejects(async () => { fail = true; await ledger(); }, /mirror down/, 'no good ledger yet: the error shows');
  fail = false;
  const [a, b] = await Promise.all([ledger(), ledger()]);
  assert.equal(a, b);
  assert.equal(reads, 2, 'two requests at once share one read');
  await ledger();
  assert.equal(reads, 2, 'cached');
  t = 200; fail = true;
  const stale = await ledger();
  assert.equal(stale.stale, true);
  assert.deepEqual(stale.jobs, [2]);
  t = 300; fail = false;
  const fresh = await ledger();
  assert.equal(fresh.stale, undefined);
  assert.deepEqual(fresh.jobs, [4]);
});

test('the topic reader asks only for messages newer than the last one it saw', async () => {
  const { makeTopicReader } = await import('../ledger.js');
  const asked = [];
  let topic = [msg(1, { type: 'job', job: 'a' }), { sequence_number: 2, message: Buffer.from('not json').toString('base64') }];
  const mirror = async (p) => {
    asked.push(p);
    const after = Number((p.match(/sequencenumber=gt:(\d+)/) ?? [])[1] ?? 0);
    return { messages: topic.filter((m) => m.sequence_number > after), links: { next: null } };
  };
  const read = makeTopicReader({ mirror, topicId: '0.0.9' });
  assert.deepEqual((await read()).map((m) => m.sequence), [1]);
  topic = [...topic, msg(3, { type: 'job', job: 'b' })];
  assert.deepEqual((await read()).map((m) => m.sequence), [1, 3]);
  assert.deepEqual((await read()).map((m) => m.sequence), [1, 3]);
  assert.match(asked[0], /order=asc$/);
  assert.match(asked[1], /sequencenumber=gt:2$/, 'a skipped non-JSON message still counts as seen');
  assert.match(asked[2], /sequencenumber=gt:3$/);
});

test('a read that fails halfway does not skip messages next time', async () => {
  const { makeTopicReader } = await import('../ledger.js');
  let failSecondPage = true;
  const mirror = async (p) => {
    if (p === '/next') {
      if (failSecondPage) throw new Error('mirror hiccup');
      return { messages: [msg(2, { type: 'job', job: 'b' })], links: { next: null } };
    }
    // Like the real filter: only messages after the given sequence number.
    const after = Number((p.match(/gt:(\d+)/) ?? [])[1] ?? 0);
    const first = [msg(1, { type: 'job', job: 'a' })].filter((m) => m.sequence_number > after);
    return { messages: first, links: { next: after < 2 ? '/next' : null } };
  };
  const read = makeTopicReader({ mirror, topicId: '0.0.9' });
  await assert.rejects(read(), /hiccup/);
  failSecondPage = false;
  assert.deepEqual((await read()).map((m) => m.sequence), [1, 2]);
});

test('a payer on the team list counts as a test, and odd receipts cannot break the books', () => {
  const r = summarize([
    { type: 'job', job: 'a', sequence: 1, payer: '0.0.7', team: false, revenueHbar: '5.0001', costs: { testCallHbar: '0.02' }, at: '2026-12-06T10:00:00Z' },
    { type: 'job', job: 'b', sequence: 2, payer: '0.0.8', revenueHbar: 'lots', costs: { testCallHbar: '-1' }, at: '2026-12-06T11:00:00Z' },
    { type: 'note', sequence: 3, text: 'not a job' },
  ], { topicId: '0.0.1', team: ['0.0.7'] });
  assert.equal(r.teamJobs, 1);
  assert.equal(r.outsideJobs, 1);
  assert.equal(r.revenueHbar, '0');
  assert.equal(r.costsHbar, '0.02');
  assert.equal(r.marginHbar, '-0.02');
  assert.equal(r.outsidePayers, 0);
  assert.equal(r.jobs.length, 2);
  assert.equal(r.jobs[0].payer, '0.0.8', 'newest first');
});

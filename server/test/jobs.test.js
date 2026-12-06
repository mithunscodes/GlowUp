import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeStore } from '../store.js';
import { makeEvents } from '../events.js';
import { makeJobs, publicJob, pickAnswers } from '../jobs.js';

const settings = { glowupAddress: '0x7a7F6Ad614c092D8573073035A2f8C6Ad312Ca73', hederaAccountId: '0.0.11750918', priceHbar: '5', team: ['0.0.70001'] };
const HASH = '0x' + 'cd'.repeat(32);

function setup({ payment = { ok: true, payer: '0.0.81234', amountHbar: '5', txHash: HASH, link: 'https://hashscan.io/testnet/transaction/1' }, clock = 0 } = {}) {
  const store = makeStore();
  const events = makeEvents(store);
  let t = clock;
  const jobs = makeJobs({ store, events, settings, deps: { checkPayment: async () => payment }, now: () => t });
  return { store, jobs, tick: (ms) => { t += ms; } };
}

test('opening a job quotes the price and where to pay', () => {
  const { jobs } = setup();
  const out = jobs.openJob({ name: ' HaikuSmith.eth ', answers: { what: 'haiku', extra: 'dropped' } });
  assert.equal(out.name, 'haikusmith.eth');
  assert.equal(out.priceHbar, '5');
  assert.equal(out.payTo, settings.glowupAddress);
  assert.equal(out.accountId, '0.0.11750918');
  assert.throws(() => jobs.openJob({ name: 'not a name' }), /ending in \.eth/);
});

test('a good payment marks the job paid and logs it', async () => {
  const { jobs, store } = setup();
  const { id } = jobs.openJob({ name: 'fxquoter.eth' });
  assert.deepEqual(await jobs.pay(id, { txHash: HASH }), { ok: true, status: 'paid' });
  assert.equal(store.get(id).payment.payer, '0.0.81234');
  assert.equal(store.get(id).log[0].kind, 'paid');
  assert.equal(store.get(id).team, false);
});

test('a bad payment is refused and its hash can be used again', async () => {
  const { jobs, store } = setup({ payment: { ok: false, error: 'That payment did not go to Glow-Up' } });
  const { id } = jobs.openJob({ name: 'fxquoter.eth' });
  await assert.rejects(jobs.pay(id, { txHash: HASH }), (e) => e.status === 402 && /did not go/.test(e.message));
  assert.equal(store.isUsed(HASH), false);
});

test('one payment cannot pay for two jobs', async () => {
  const { jobs } = setup();
  const a = jobs.openJob({ name: 'a.eth' });
  const b = jobs.openJob({ name: 'b.eth' });
  await jobs.pay(a.id, { txHash: HASH });
  await assert.rejects(jobs.pay(b.id, { txHash: HASH }), (e) => e.status === 409);
});

test('an expired job refuses payment', async () => {
  const { jobs, tick } = setup();
  const { id } = jobs.openJob({ name: 'a.eth' });
  tick(2 * 60 * 60 * 1000);
  await assert.rejects(jobs.pay(id, { txHash: HASH }), (e) => e.status === 410);
});

test('the public view hides answers and payment details', () => {
  const view = publicJob({ id: 'x', answers: { what: 'secret' }, payment: { payer: '0.0.1', txHash: '0x', link: 'l' }, costs: {}, status: 'paid' });
  assert.equal(view.answers, undefined);
  assert.deepEqual(view.payment, { payer: '0.0.1', link: 'l' });
  assert.deepEqual(pickAnswers({ what: ' a ', who: '' }), { what: 'a' });
});

function interviewSetup({ offer = true, testOk = true, result } = {}) {
  const store = makeStore();
  const events = makeEvents(store);
  const calls = {};
  const deps = {
    checkPayment: async () => ({ ok: true, payer: '0.0.81234', amountHbar: '5', txHash: HASH, link: 'l' }),
    gather: async () => ({
      records: { description: 'haiku bot', 'agent-endpoint[a2a]': 'https://haiku.example.com/a2a' },
      sources: [{ title: 'Agent card' }],
      payment: offer ? { endpoint: 'https://haiku.example.com/a2a', offers: [{ network: 'hedera:testnet', asset: '0.0.0', amount: '5000000' }] } : null,
    }),
    testCall: async (args) => { calls.test = args; return testOk ? { ok: true, endpoint: args.endpoint, amount: '0.05 HBAR', amountHbar: '0.05', txId: '0.0.1@2.3', reply: 'ok' } : { ok: false, reason: 'no route' }; },
    runInterview: async (args) => { calls.interview = args; return result ?? { status: 'draft', verified: { lines: [], dropped: [{ text: 'x' }] }, records: { description: 'd' }, sources: [], removedFromSources: [], usage: { input_tokens: 10, output_tokens: 5 }, model: 'm' }; },
  };
  const jobs = makeJobs({ store, events, settings, deps, now: () => 0 });
  return { store, jobs, calls };
}

test('payment starts the interview: test call, draft, log', async () => {
  const { store, jobs, calls } = interviewSetup();
  const { id } = jobs.openJob({ name: 'haikusmith.eth' });
  await jobs.pay(id, { txHash: HASH });
  await jobs.start(id) ?? new Promise((r) => setTimeout(r, 10));
  await new Promise((r) => setTimeout(r, 10));
  const job = store.get(id);
  assert.equal(job.status, 'draft');
  assert.equal(calls.interview.paidTest.ok, true);
  assert.equal(job.costs.testCallHbar, '0.05');
  assert.equal(job.costs.modelTokens, 15);
  const texts = job.log.map((l) => l.text);
  assert.ok(texts.includes('Read 2 records on haikusmith.eth'));
  assert.ok(texts.some((t) => /paid 0.05 HBAR for a test call/.test(t)));
  assert.ok(texts.includes('1 line cut: no source backs it'));
});

test('a failed test call is logged and the interview goes on without it', async () => {
  const { store, jobs, calls } = interviewSetup({ testOk: false });
  const { id } = jobs.openJob({ name: 'haikusmith.eth' });
  store.update(id, { status: 'paid' });
  await jobs.interview(id);
  assert.equal(calls.interview.paidTest, undefined);
  assert.ok(store.get(id).log.some((l) => l.kind === 'warn' && /no route/.test(l.text)));
  assert.equal(store.get(id).status, 'draft');
});

test('thin names wait for the owner answers, then carry on', async () => {
  const { store, jobs, calls } = interviewSetup({ offer: false, result: { status: 'needs_answers', questions: [{ id: 'what' }] } });
  const { id } = jobs.openJob({ name: 'bareagent.eth' });
  await jobs.interview(id);
  assert.equal(store.get(id).status, 'needs_answers');
  await assert.rejects(jobs.answers(id, {}), /at least one/);
  await jobs.answers(id, { what: 'Answers questions about haiku.' });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(calls.interview.ownerAnswers, { what: 'Answers questions about haiku.' });
});

test('an error fails the job with a readable message', async () => {
  const { store, jobs } = interviewSetup();
  const { id } = jobs.openJob({ name: 'haikusmith.eth' });
  jobs.interview; // eslint quiet
  const broken = makeJobs({ store, events: makeEvents(store), settings, deps: { gather: async () => { throw new Error('Sepolia timed out'); }, runInterview: async () => ({}) }, now: () => 0 });
  await broken.interview(id);
  assert.equal(store.get(id).status, 'failed');
  assert.equal(store.get(id).error, 'Sepolia timed out');
});

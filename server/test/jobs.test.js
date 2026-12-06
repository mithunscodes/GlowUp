import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeStore } from '../store.js';
import { makeEvents } from '../events.js';
import { briefError, makeJobs, publicJob, pickAnswers, priceText } from '../jobs.js';

const settings = { glowupAddress: '0x7a7F6Ad614c092D8573073035A2f8C6Ad312Ca73', hederaAccountId: '0.0.11750918', priceHbar: '5', team: ['0.0.70001'] };
const HASH = '0x' + 'cd'.repeat(32);

function setup({ payment = { ok: true, payer: '0.0.81234', amountHbar: '5', txHash: HASH, link: 'https://hashscan.io/testnet/transaction/1' }, clock = 0 } = {}) {
  const store = makeStore();
  const events = makeEvents(store);
  let t = clock;
  const jobs = makeJobs({ store, events, settings, deps: { checkPayment: async () => payment }, now: () => t, onError: () => {} });
  return { store, jobs, tick: (ms) => { t += ms; } };
}

test('opening a job quotes the price and where to pay', () => {
  const { jobs } = setup();
  const out = jobs.openJob({ name: ' HaikuSmith.eth ', answers: { what: 'haiku', extra: 'dropped' } });
  assert.equal(out.name, 'haikusmith.eth');
  // 5 HBAR plus a tag of 1 to 99,999 tinybars that tells this job's payment apart
  const tag = Number(out.priceHbar) - 5;
  assert.ok(tag > 0 && tag < 0.001, out.priceHbar);
  assert.notEqual(jobs.openJob({ name: 'b.eth' }).priceHbar, out.priceHbar);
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

test('an expired job still takes a payment made before it expired', async () => {
  const clock = 1_700_000_000_000;
  const paidAt = (ms) => ({ ok: true, payer: '0.0.81234', amountHbar: '5', txHash: HASH, consensusAt: `${Math.floor(ms / 1000)}.000000001` });
  const early = setup({ clock, payment: paidAt(clock + 60_000) });
  const a = early.jobs.openJob({ name: 'a.eth' });
  early.tick(2 * 60 * 60 * 1000);
  assert.equal((await early.jobs.pay(a.id, { txHash: HASH })).status, 'paid');

  const late = setup({ clock, payment: paidAt(clock + 90 * 60 * 1000) });
  const b = late.jobs.openJob({ name: 'b.eth' });
  late.tick(2 * 60 * 60 * 1000);
  await assert.rejects(late.jobs.pay(b.id, { txHash: HASH }), (e) => e.status === 410);
  // The refused payment is not burned: it is released, not marked as used.
  assert.equal(late.store.claimPayment(HASH), true);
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
  const jobs = makeJobs({ onError: () => {}, store, events, settings, deps, now: () => 0 });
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
  const broken = makeJobs({ onError: () => {}, store, events: makeEvents(store), settings, deps: { gather: async () => { throw new Error('Sepolia timed out'); }, runInterview: async () => ({}) }, now: () => 0 });
  await broken.interview(id);
  assert.equal(store.get(id).status, 'failed');
  assert.equal(store.get(id).error, 'Sepolia timed out');
});

function approveSetup({ writePath = 'delegated', sig = true, hcsFails = false } = {}) {
  const store = makeStore();
  const events = makeEvents(store);
  const sent = {};
  const deps = {
    inspect: async () => ({ owner: '0x5Dc62862693CCb4Ced379Efb5a2bdA763431a7dc', resolver: '0xd6EB7Af9Db27F1B8203FAC4b2f1b334C01c972DD', writePath }),
    verifyApproval: async () => (sig ? { ok: true } : { ok: false, error: 'The signature does not match these records' }),
    ensWriter: {
      confirmGrant: async (a) => { sent.grant = a; },
      writeDelegated: async (a) => { sent.write = a; return { txHash: '0x' + '11'.repeat(32), gasUsed: 100000n, effectiveGasPrice: 2000000000n }; },
    },
    hcs: { submit: async (m) => { if (hcsFails) throw new Error('busy'); sent.hcs = m; return { sequence: 7, link: 'https://hashscan.io/testnet/topic/0.0.9/message/7', ref: 'hcs:0.0.9/7' }; } },
  };
  const jobs = makeJobs({ onError: () => {}, store, events, settings, deps, now: () => 0 });
  const { id } = jobs.openJob({ name: 'haikusmith.eth' });
  store.update(id, { status: 'draft', payment: { payer: '0.0.81234', amountHbar: '5', txHash: HASH, link: 'pay' } });
  return { store, jobs, id, sent };
}
const fields = { description: 'Writes haiku.', class: 'Agent' };
const GRANT = '0x' + '22'.repeat(32);

test('delegated approve: checks the grant, writes, posts the receipt', async () => {
  const { store, jobs, id, sent } = approveSetup();
  const out = await jobs.approve(id, { fields, mode: 'delegated', signature: '0x1', signer: '0x5Dc62862693CCb4Ced379Efb5a2bdA763431a7dc', grantTx: GRANT });
  assert.equal(out.txHash, '0x' + '11'.repeat(32));
  assert.equal(sent.grant.txHash, GRANT);
  assert.deepEqual(sent.write.fields, fields);
  assert.equal(sent.hcs.revenueHbar, '5');
  assert.equal(sent.hcs.costs.sepoliaGasEth, '0.0002');
  assert.deepEqual(sent.hcs.records, ['description', 'class']);
  const job = store.get(id);
  assert.equal(job.status, 'done');
  assert.equal(job.links.hcs, 'https://hashscan.io/testnet/topic/0.0.9/message/7');
  assert.match(job.links.write, /sepolia\.etherscan\.io\/tx\/0x11/);
  assert.equal(job.links.ens, 'https://sepolia.app.ens.domains/haikusmith.eth');
  await assert.rejects(jobs.approve(id, { fields, mode: 'delegated' }), (e) => e.status === 409);
});

test('direct approve hands back the transaction for the owner to send', async () => {
  const { store, jobs, id, sent } = approveSetup({ writePath: 'direct' });
  await assert.rejects(jobs.approve(id, { fields, mode: 'delegated', signature: '0x1', signer: '0x1', grantTx: GRANT }), /delegated write/);
  const out = await jobs.approve(id, { fields, mode: 'direct', signature: '0x1', signer: '0x1' });
  assert.equal(out.tx.to, '0xd6EB7Af9Db27F1B8203FAC4b2f1b334C01c972DD');
  assert.equal(out.tx.chainId, 11155111);
  assert.equal(store.get(id).status, 'done');
  assert.equal(sent.hcs.stage, 'approved'); // Glow-Up didn't write it, so the receipt doesn't say written
  assert.equal(store.get(id).hcs.sequence, 7);
});

test('a bad signature writes nothing', async () => {
  const { jobs, id, sent } = approveSetup({ sig: false });
  await assert.rejects(jobs.approve(id, { fields, mode: 'delegated', signature: '0x1', signer: '0x1', grantTx: GRANT }), (e) => e.status === 403);
  assert.equal(sent.write, undefined);
});

test('a Hedera hiccup does not undo a finished write', async () => {
  const { store, jobs, id } = approveSetup({ hcsFails: true });
  await jobs.approve(id, { fields, mode: 'delegated', signature: '0x1', signer: '0x1', grantTx: GRANT });
  assert.equal(store.get(id).status, 'done');
  assert.ok(store.get(id).log.some((l) => /Couldn't post the receipt/.test(l.text)));
});

test('an x402 payment opens a paid job and starts the interview', async () => {
  const { store, jobs, calls } = interviewSetup({ offer: false });
  const job = jobs.openPaidJob({ name: 'FxQuoter.eth', payment: { payer: '0.0.81234', txId: '0.0.81234@1.2', amountHbar: '5' } });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(job.via, 'x402');
  assert.equal(store.get(job.id).status, 'draft');
  assert.equal(calls.interview.name, 'fxquoter.eth');
  assert.match(store.get(job.id).log[0].text, /over x402 by 0.0.81234/);
  assert.throws(() => jobs.openPaidJob({ name: 'nope', payment: {} }), /\.eth/);
});

test('an extractive draft says so in the log', async () => {
  const { store, jobs } = interviewSetup({ offer: false, result: { status: 'draft', verified: { lines: [], dropped: [] }, records: {}, sources: [], removedFromSources: [], model: 'extractive (no model)' } });
  const { id } = jobs.openJob({ name: 'haikusmith.eth' });
  await jobs.interview(id);
  assert.equal(store.get(id).extractive, true);
  assert.match(store.get(id).log.at(-1).text, /no model on this server/);
});

test('prices read in HBAR when they are HBAR', () => {
  assert.equal(priceText({ asset: '0.0.0', network: 'hedera:testnet', amount: '5000000' }), '0.05 HBAR (Hedera testnet)');
  assert.equal(priceText({ asset: '0x036C', network: 'eip155:84532', amount: '10000' }), '10000 of 0x036C on eip155:84532');
});

test('expired unpaid jobs are swept, paid ones are kept', async () => {
  const { jobs, store, tick } = setup();
  const unpaid = jobs.openJob({ name: 'a.eth' });
  const paid = jobs.openJob({ name: 'b.eth' });
  await jobs.pay(paid.id, { txHash: HASH });
  tick(2 * 60 * 60 * 1000);
  assert.equal(jobs.sweep(), 0, 'not yet a day past expiry');
  tick(24 * 60 * 60 * 1000);
  assert.equal(jobs.sweep(), 1);
  assert.equal(store.get(unpaid.id), null);
  assert.ok(store.get(paid.id));
});

test('unpaid jobs are bounded: expired ones make room, live ones do not', () => {
  const store = makeStore();
  let t = 0;
  const jobs = makeJobs({ onError: () => {}, store, events: makeEvents(store), settings, deps: {}, now: () => t, maxUnpaid: 2 });
  jobs.openJob({ name: 'a.eth' });
  jobs.openJob({ name: 'b.eth' });
  assert.throws(() => jobs.openJob({ name: 'c.eth' }), (e) => e.status === 503);
  t += 2 * 60 * 60 * 1000; // both quotes have expired
  jobs.openJob({ name: 'c.eth' });
  assert.equal(store.all().filter((j) => j.status === 'awaiting_payment').length, 1);
});

test('a finished interview posts a drafted receipt, so the payment is on the ledger before approval', async () => {
  const store = makeStore();
  const events = makeEvents(store);
  const posted = [];
  const deps = {
    gather: async () => ({ records: {}, sources: [] }),
    runInterview: async () => ({ status: 'draft', verified: { lines: [], dropped: [] }, records: { description: 'd' }, sources: [], removedFromSources: [], model: 'm' }),
    hcs: { submit: async (r) => { posted.push(r); return { sequence: 9, link: 'https://hashscan.io/testnet/topic/0.0.9/message/9' }; } },
  };
  const jobs = makeJobs({ onError: () => {}, store, events, settings, deps, now: () => 0 });
  const job = store.create({ name: 'bareagent.eth', status: 'paid', via: 'x402', log: [], payment: { payer: '0.0.81234', amountHbar: '5', txHash: '0.0.1@2.3' } });
  await jobs.interview(job.id);
  assert.equal(store.get(job.id).status, 'draft');
  assert.equal(posted.length, 1);
  assert.equal(posted[0].stage, 'drafted');
  assert.equal(posted[0].via, 'x402');
  assert.equal(posted[0].revenueHbar, '5');
  assert.equal(store.get(job.id).hcsDrafted.sequence, 9);
});

test('after a restart, cut-short interviews carry on without paying the agent twice', async () => {
  const { store, jobs, calls } = interviewSetup();
  const paid = { ok: true, endpoint: 'https://haiku.example.com/a2a', txId: '0.0.1@2.3', amount: '0.05 HBAR', reply: 'ok' };
  const a = store.create({ name: 'haikusmith.eth', status: 'interviewing', log: [], testCall: paid });
  const b = store.create({ name: 'fxquoter.eth', status: 'writing', log: [] });
  const c = store.create({ name: 'done.eth', status: 'done', log: [] });
  assert.equal(jobs.recover(), 2);
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(calls.test, undefined);
  assert.equal(calls.interview.paidTest, paid);
  assert.equal(store.get(a.id).status, 'draft');
  assert.equal(store.get(b.id).status, 'draft');
  assert.match(store.get(b.id).log.at(-1).text, /approve again/);
  assert.equal(store.get(c.id).status, 'done');
});

test('a paid test call is kept on the job, with its reply', async () => {
  const { store, jobs } = interviewSetup();
  const job = store.create({ name: 'haikusmith.eth', status: 'paid', log: [] });
  await jobs.interview(job.id);
  assert.deepEqual(store.get(job.id).testCall, { ok: true, endpoint: 'https://haiku.example.com/a2a', txId: '0.0.1@2.3', amount: '0.05 HBAR', reply: 'ok' });
});

test('a receipt that failed to post is posted again on the next start', async () => {
  const store = makeStore();
  const events = makeEvents(store);
  let fail = true;
  const posted = [];
  const hcs = { submit: async (r) => { if (fail) throw new Error('Hedera busy'); posted.push(r); return { sequence: 12, link: 'l' }; } };
  const deps = {
    gather: async () => ({ records: {}, sources: [] }),
    runInterview: async () => ({ status: 'draft', verified: { lines: [], dropped: [] }, records: {}, sources: [], removedFromSources: [], model: 'm' }),
    hcs,
  };
  const jobs = makeJobs({ onError: () => {}, store, events, settings, deps, now: () => 0 });
  const job = store.create({ name: 'a.eth', status: 'paid', log: [], payment: { payer: '0.0.81234', amountHbar: '5' } });
  await jobs.interview(job.id);
  assert.equal(store.get(job.id).receiptPending, 'drafted');
  fail = false;
  const again = makeJobs({ onError: () => {}, store, events, settings, deps, now: () => 0 });
  assert.equal(again.recover(), 1);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(posted.length, 1);
  assert.equal(posted[0].stage, 'drafted');
  assert.equal(store.get(job.id).receiptPending, undefined);
  assert.equal(store.get(job.id).hcsDrafted.sequence, 12);
});

test('the interview keeps today\'s records and the write path for the review page', async () => {
  const store = makeStore();
  const events = makeEvents(store);
  const deps = {
    gather: async () => ({ records: { description: 'haiku bot' }, sources: [] }),
    inspect: async () => ({ writePath: 'delegated' }),
    runInterview: async () => ({ status: 'draft', verified: { lines: [], dropped: [] }, records: {}, sources: [], removedFromSources: [], model: 'm' }),
  };
  const jobs = makeJobs({ onError: () => {}, store, events, settings, deps, now: () => 0 });
  const job = store.create({ name: 'haikusmith.eth', status: 'paid', log: [] });
  await jobs.interview(job.id);
  const out = jobs.get(job.id);
  assert.equal(out.writePath, 'delegated');
  assert.deepEqual(out.before, { description: 'haiku bot' });
});

test('delegated approve without a grant transaction, when Glow-Up already holds the roles', async () => {
  const { store, jobs, id, sent } = approveSetup();
  await jobs.approve(id, { fields, mode: 'delegated', signature: '0x12', signer: '0x5Dc62862693CCb4Ced379Efb5a2bdA763431a7dc' });
  assert.equal(sent.grant, undefined);
  assert.ok(sent.write);
  assert.equal(store.get(id).status, 'done');
  assert.ok(store.get(id).log.some((l) => /already has permission/.test(l.text)));
  const again = approveSetup();
  await assert.rejects(again.jobs.approve(again.id, { fields, mode: 'delegated', signature: '0x12', signer: '0x5Dc62862693CCb4Ced379Efb5a2bdA763431a7dc', grantTx: 'nope' }), (e) => e.status === 400);
});

test('a failed paid job can be tried again, up to 3 times, without paying again', async () => {
  const store = makeStore();
  const events = makeEvents(store);
  let fail = true;
  const deps = {
    gather: async () => { if (fail) throw new Error('Sepolia timed out'); return { records: {}, sources: [] }; },
    runInterview: async () => ({ status: 'draft', verified: { lines: [], dropped: [] }, records: {}, sources: [], removedFromSources: [], model: 'm' }),
  };
  const jobs = makeJobs({ onError: () => {}, store, events, settings, deps, now: () => 0 });
  const job = store.create({ name: 'a.eth', status: 'paid', log: [], payment: { payer: '0.0.81234', amountHbar: '5' } });
  await jobs.interview(job.id);
  assert.equal(store.get(job.id).status, 'failed');
  for (let i = 0; i < 3; i++) {
    jobs.retry(job.id);
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.throws(() => jobs.retry(job.id), (e) => e.status === 429);
  store.update(job.id, { retries: 0 });
  fail = false;
  jobs.retry(job.id);
  await new Promise((r) => setTimeout(r, 5));
  assert.equal(store.get(job.id).status, 'draft');
  assert.throws(() => jobs.retry(job.id), (e) => e.status === 409);
  const unpaid = store.create({ name: 'b.eth', status: 'failed', log: [] });
  assert.throws(() => jobs.retry(unpaid.id), /never paid/);
});

test('latestReceipt finds the newest written job for a name', () => {
  const store = makeStore();
  const jobs = makeJobs({ onError: () => {}, store, events: makeEvents(store), settings, deps: {} });
  store.create({ name: 'a.eth', status: 'done', createdAt: 1, hcs: { link: 'old' } });
  store.create({ name: 'a.eth', status: 'done', createdAt: 2, hcs: { link: 'new' } });
  store.create({ name: 'a.eth', status: 'draft', createdAt: 3, hcsDrafted: { link: 'draft' } });
  assert.equal(jobs.latestReceipt('a.eth'), 'new');
  assert.equal(jobs.latestReceipt('b.eth'), null);
});

test('two approvals sent at the same moment write only once', async () => {
  const { jobs, id, store } = approveSetup();
  const body = { fields, mode: 'delegated', signature: '0x1', signer: '0x5Dc62862693CCb4Ced379Efb5a2bdA763431a7dc' };
  const results = await Promise.allSettled([jobs.approve(id, body), jobs.approve(id, body)]);
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  const failed = results.find((r) => r.status === 'rejected');
  assert.equal(failed.reason.status, 409);
  assert.match(failed.reason.message, /already being approved/);
  assert.equal(store.get(id).status, 'done');
});

test('a receipt Hedera refused is posted later by retryReceipts, once', async () => {
  const store = makeStore();
  const events = makeEvents(store);
  let fail = true, submits = 0;
  const hcs = { submit: async () => {
    submits++;
    await new Promise((r) => setTimeout(r, 5));
    if (fail) throw new Error('busy');
    return { sequence: 9, link: 'https://hashscan.io/testnet/topic/0.0.9/message/9', ref: 'hcs:0.0.9/9' };
  } };
  const jobs = makeJobs({ onError: () => {}, store, events, settings, deps: { hcs }, now: () => 0 });
  const { id } = jobs.openJob({ name: 'haikusmith.eth' });
  store.update(id, { status: 'done', receiptPending: 'written', payment: { payer: '0.0.81234', amountHbar: '5' } });
  assert.equal(await jobs.retryReceipts(), 0);
  assert.equal(store.get(id).receiptPending, 'written');
  fail = false;
  const [a, b] = await Promise.all([jobs.retryReceipts(), jobs.retryReceipts()]);
  assert.equal(a + b, 1, 'two retries at once post it once');
  assert.equal(submits, 2);
  assert.equal(store.get(id).receiptPending, undefined);
  assert.equal(store.get(id).hcs.sequence, 9);
  assert.equal(await jobs.retryReceipts(), 0);
});

test('chain errors are shown as one short line', () => {
  const viemLike = Object.assign(new Error('The contract function "setText" reverted.\n\nContract Call:\n  address: 0x…\n\nDocs: https://viem.sh\nVersion: viem@2'), { shortMessage: 'The contract function "setText" reverted.' });
  assert.equal(briefError(viemLike), 'The contract function "setText" reverted.');
  assert.equal(briefError(new Error('\n  first line\nsecond')), 'first line');
  assert.equal(briefError(new Error('x'.repeat(400))).length, 298);
  const timeout = Object.assign(new Error('Request timed out.'), { name: 'APIConnectionTimeoutError' });
  assert.equal(briefError(timeout), 'it took too long to answer');
  assert.match(briefError(new DOMException('The operation timed out.', 'TimeoutError')), /took too long/);
  assert.equal(briefError(new Error('Request failed')), 'Request failed');
  assert.equal(briefError(undefined), 'unknown error');
});

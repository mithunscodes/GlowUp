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

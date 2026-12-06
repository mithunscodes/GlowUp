import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader, decodePaymentResponseHeader } from '@x402/core/http';
import { makeSeller } from '../x402-seller.js';

function fakeRes() {
  return { status: 0, headers: {}, body: null, writeHead(s, h) { this.status = s; Object.assign(this.headers, h); }, end(b) { this.body = JSON.parse(b); } };
}
const req = { x402Version: 2, scheme: 'exact', network: 'hedera:testnet', asset: '0.0.0', amount: '500000000', payTo: '0.0.11750918', maxTimeoutSeconds: 120, extra: { feePayer: '0.0.11750918' } };

function fakeServer({ valid = true, settles = true } = {}) {
  const seen = {};
  return {
    seen,
    async buildPaymentRequirements(cfg) { seen.cfg = cfg; return [req]; },
    async createPaymentRequiredResponse(accepts, resource, error) { return { x402Version: 2, accepts, resource, error }; },
    findMatchingRequirements(reqs, payload) { return payload.accepted?.amount === reqs[0].amount ? reqs[0] : undefined; },
    async verifyPayment() { return { isValid: valid, invalidReason: valid ? undefined : 'insufficient_funds' }; },
    async settlePayment() { return settles ? { success: true, payer: '0.0.81234', transaction: '0.0.81234@1.2', network: 'hedera:testnet' } : { success: false, errorReason: 'transaction_failed' }; },
  };
}

const sellerWith = (server, paidLog = []) => makeSeller({
  server, payTo: '0.0.11750918', priceHbar: '5', resource: 'https://glowup.example/api/x402/glowup', description: 'ENS profile',
  prepare: async (body) => (body.name ? { ok: true, name: body.name } : { ok: false, status: 400, error: 'Give a name' }),
  onPaid: async ({ ready, payment }) => { paidLog.push(payment); return { jobId: 'j1', name: ready.name }; },
});

test('no payment header: 402 with the price in HBAR tinybars', async () => {
  const server = fakeServer();
  const res = fakeRes();
  await sellerWith(server)({ headers: {} }, res, { name: 'fxquoter.eth' });
  assert.equal(res.status, 402);
  assert.equal(server.seen.cfg.price.amount, '500000000');
  assert.equal(server.seen.cfg.price.asset, '0.0.0');
  const required = decodePaymentRequiredHeader(res.headers['payment-required']);
  assert.equal(required.accepts[0].network, 'hedera:testnet');
});

test('a refused request never asks for money', async () => {
  const res = fakeRes();
  await sellerWith(fakeServer())({ headers: {} }, res, {});
  assert.equal(res.status, 400);
  assert.equal(res.headers['payment-required'], undefined);
});

test('a valid payment settles, runs the job and returns the receipt header', async () => {
  const paid = [];
  const res = fakeRes();
  const header = encodePaymentSignatureHeader({ x402Version: 2, accepted: req, payload: { transaction: 'abc' } });
  await sellerWith(fakeServer(), paid)({ headers: { 'payment-signature': header } }, res, { name: 'fxquoter.eth' });
  assert.equal(res.status, 200);
  assert.deepEqual(res.body, { jobId: 'j1', name: 'fxquoter.eth' });
  assert.equal(paid[0].payer, '0.0.81234');
  assert.equal(decodePaymentResponseHeader(res.headers['payment-response']).transaction, '0.0.81234@1.2');
});

test('wrong amount, invalid or unsettled payments are refused', async () => {
  const cheap = encodePaymentSignatureHeader({ x402Version: 2, accepted: { ...req, amount: '1' }, payload: {} });
  let res = fakeRes();
  await sellerWith(fakeServer())({ headers: { 'payment-signature': cheap } }, res, { name: 'a.eth' });
  assert.equal(res.status, 402);
  const good = encodePaymentSignatureHeader({ x402Version: 2, accepted: req, payload: {} });
  res = fakeRes();
  await sellerWith(fakeServer({ valid: false }))({ headers: { 'payment-signature': good } }, res, { name: 'a.eth' });
  assert.match(res.body.error, /insufficient_funds/);
  res = fakeRes();
  await sellerWith(fakeServer({ settles: false }))({ headers: { 'payment-signature': good } }, res, { name: 'a.eth' });
  assert.match(res.body.error, /did not settle/);
});

test('if the work fails after the money moved, the payer still gets the settlement', async () => {
  const seller = makeSeller({
    server: fakeServer(), payTo: '0.0.11750918', priceHbar: '5', resource: 'r', description: 'd',
    prepare: async () => ({ ok: true, name: 'a.eth' }),
    onPaid: async () => { throw new Error('disk full'); },
  });
  const res = fakeRes();
  const header = encodePaymentSignatureHeader({ x402Version: 2, accepted: req, payload: { transaction: 'abc' } });
  const quiet = console.error; console.error = () => {};
  try { await seller({ headers: { 'payment-signature': header } }, res, {}); } finally { console.error = quiet; }
  assert.equal(res.status, 500);
  assert.equal(res.body.transaction, '0.0.81234@1.2');
  assert.match(res.body.error, /payment went through/);
  assert.equal(decodePaymentResponseHeader(res.headers['payment-response']).transaction, '0.0.81234@1.2');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capPolicy, guardedFetch, makeTestCaller } from '../testcall.js';

const offer = { scheme: 'exact', network: 'hedera:testnet', asset: '0.0.0', amount: '5000000', payTo: '0.0.5' };

test('the policy keeps only testnet HBAR offers under the cap', () => {
  const keep = capPolicy(50_000_000n)(2, [
    offer,
    { ...offer, amount: '60000000' },
    { ...offer, network: 'hedera:mainnet' },
    { ...offer, asset: '0.0.429274' },
    { ...offer, amount: 'lots' },
  ]);
  assert.deepEqual(keep, [offer]);
});

test('guardedFetch turns safeFetch results into Responses', async () => {
  const safe = async (url, init) => ({ status: 402, headers: new Headers({ 'payment-required': 'abc' }), text: `${init.method} ${url}`, url });
  const res = await guardedFetch(safe)('https://agent.example/a2a', { method: 'POST' });
  assert.equal(res.status, 402);
  assert.equal(res.headers.get('payment-required'), 'abc');
  assert.equal(await res.text(), 'POST https://agent.example/a2a');
});

test('pays, keeps the reply and the settlement transaction', async () => {
  const header = Buffer.from(JSON.stringify({ success: true, transaction: '0.0.11750918@1796525251.1', network: 'hedera:testnet' })).toString('base64');
  const payFetch = async () => new Response('five seven five', { status: 200, headers: { 'payment-response': header } });
  const out = await makeTestCaller({ payFetch })({ endpoint: 'https://agent.example/a2a', offer });
  assert.equal(out.ok, true);
  assert.equal(out.amountHbar, '0.05');
  assert.equal(out.reply, 'five seven five');
  assert.equal(out.txId, '0.0.11750918@1796525251.1');
});

test('skips offers it must not pay, and reports failures without throwing', async () => {
  const payFetch = async () => { throw new Error('no route'); };
  const call = makeTestCaller({ payFetch, capHbar: '0.5' });
  assert.match((await call({ endpoint: 'https://a', offer: { ...offer, amount: '100000000' } })).reason, /above Glow-Up's 0.5 HBAR/);
  assert.match((await call({ endpoint: 'https://a', offer: { ...offer, network: 'eip155:8453' } })).reason, /only pays HBAR/);
  const failed = await call({ endpoint: 'https://a', offer });
  assert.equal(failed.ok, false);
  assert.equal(failed.reason, 'no route');
});

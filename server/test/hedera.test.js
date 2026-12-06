import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkPayment, waitForPayment, longZero, accountFromLongZero, hbarToTinybar, tinybarToHbar } from '../hedera.js';

const GLOWUP = '0x7a7F6Ad614c092D8573073035A2f8C6Ad312Ca73';
const HASH = '0x' + 'ab'.repeat(32);
const ok = { result: 'SUCCESS', to: GLOWUP.toLowerCase(), from: '0x0000000000000000000000000000000000b352be', amount: 500000000, timestamp: '1796525251.324056104' };
const mirrorOf = (map) => async (path) => map[path] ?? null;
const args = (result, extra = {}) => ({ mirror: mirrorOf({ [`/api/v1/contracts/results/${HASH}`]: result }), txHash: HASH, payTo: GLOWUP, payToAccountId: '0.0.11750918', minHbar: '5', ...extra });

test('HBAR and tinybar conversions are exact', () => {
  assert.equal(hbarToTinybar('5'), 500000000n);
  assert.equal(hbarToTinybar('0.05'), 5000000n);
  assert.equal(tinybarToHbar(5000000n), '0.05');
  assert.equal(tinybarToHbar(500000000n), '5');
  assert.throws(() => hbarToTinybar('1.000000001'));
});

test('long-zero addresses map to account ids both ways', () => {
  assert.equal(longZero('0.0.11750918'), '0x0000000000000000000000000000000000b34e06');
  assert.equal(accountFromLongZero('0x0000000000000000000000000000000000b352be'), '0.0.11752126');
  assert.equal(accountFromLongZero(GLOWUP), null);
});

test('accepts a successful payment of the price to Glow-Up', async () => {
  const out = await checkPayment(args(ok));
  assert.equal(out.ok, true);
  assert.equal(out.payer, '0.0.11752126');
  assert.equal(out.amountHbar, '5');
  assert.match(out.link, /hashscan\.io\/testnet\/transaction\//);
});

test('accepts payment to the long-zero form of the account', async () => {
  assert.equal((await checkPayment(args({ ...ok, to: '0x0000000000000000000000000000000000b34e06' }))).ok, true);
});

test('rejects short, misdirected, failed, reused and malformed payments', async () => {
  assert.match((await checkPayment(args({ ...ok, amount: 400000000 }))).error, /4 HBAR; the price is 5/);
  assert.match((await checkPayment(args({ ...ok, to: '0x' + '11'.repeat(20) }))).error, /did not go to Glow-Up/);
  assert.match((await checkPayment(args({ ...ok, result: 'CONTRACT_REVERT_EXECUTED' }))).error, /failed/);
  assert.match((await checkPayment(args(ok, { isUsed: () => true }))).error, /already used/);
  assert.match((await checkPayment(args(ok, { txHash: 'nope' }))).error, /not a transaction hash/);
});

test('waits while the mirror node has not caught up', async () => {
  let calls = 0;
  const mirror = async () => (++calls < 3 ? null : ok);
  const out = await waitForPayment({ ...args(ok), mirror }, { sleep: async () => {} });
  assert.equal(out.ok, true);
  assert.equal(calls, 3);
});

test('HashScan links accept Hedera transaction ids, hashes and timestamps', async () => {
  const { hashscanTx } = await import('../hedera.js');
  assert.equal(hashscanTx('0.0.11755669@1796526030.748221167'), 'https://hashscan.io/testnet/transaction/0.0.11755669-1796526030-748221167');
  assert.equal(hashscanTx('1796525251.324056104'), 'https://hashscan.io/testnet/transaction/1796525251.324056104');
  assert.equal(hashscanTx('0xabc'), 'https://hashscan.io/testnet/transaction/0xabc');
});

test('with an exact amount, only the payment for this job counts', async () => {
  const mine = { ...ok, amount: 500012345 };
  assert.equal((await checkPayment(args(mine, { exactHbar: '5.00012345' }))).ok, true);
  // Someone else's public 5-HBAR payment (or another job's) can't be claimed for this job.
  assert.match((await checkPayment(args(ok, { exactHbar: '5.00012345' }))).error, /asks exactly 5.00012345 HBAR/);
  assert.match((await checkPayment(args({ ...ok, amount: 500099999 }, { exactHbar: '5.00012345' }))).error, /asks exactly/);
});

test('HBAR amounts that are not plain decimals are refused', () => {
  for (const bad of ['-1', '1e3', '0x10', ' 5', 'five', '']) assert.throws(() => hbarToTinybar(bad), /Bad HBAR amount/, bad);
  assert.equal(hbarToTinybar('5.'), 500000000n);
  assert.equal(tinybarToHbar(505602200n), '5.056022');
  assert.equal(tinybarToHbar(1n), '0.00000001');
  assert.equal(tinybarToHbar(0n), '0');
});

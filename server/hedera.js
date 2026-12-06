// Hedera testnet: check a customer's HBAR payment by its MetaMask transaction hash,
// using only the public mirror node. No trust in what the browser says it paid.
import { getAddress } from 'viem';
import { HEDERA } from './config.js';

// An account 0.0.N also answers to the "long-zero" EVM address 0x000…N.
export function longZero(accountId) {
  const num = BigInt(String(accountId).split('.').pop());
  return `0x${num.toString(16).padStart(40, '0')}`;
}

export function accountFromLongZero(address) {
  const a = String(address).toLowerCase();
  if (!/^0x0{24}[0-9a-f]{16}$/.test(a)) return null;
  return `0.0.${BigInt(a)}`;
}

// HashScan takes an EVM hash or a consensus timestamp as is, but a Hedera
// transaction id written 0.0.5@1712.34 must become 0.0.5-1712-34.
export function hashscanTx(id) {
  const m = String(id).match(/^(\d+\.\d+\.\d+)@(\d+)\.(\d+)$/);
  return `${HEDERA.hashscan}/transaction/${m ? `${m[1]}-${m[2]}-${m[3]}` : id}`;
}

export function hbarToTinybar(hbar) {
  const [whole, frac = ''] = String(hbar).split('.');
  if (!/^\d+$/.test(whole) || !/^\d*$/.test(frac) || frac.length > 8) throw new Error(`Bad HBAR amount: ${hbar}`);
  return BigInt(whole) * HEDERA.tinybarPerHbar + BigInt(frac.padEnd(8, '0'));
}

export function tinybarToHbar(tinybar) {
  const t = BigInt(tinybar);
  const whole = t / HEDERA.tinybarPerHbar;
  const frac = (t % HEDERA.tinybarPerHbar).toString().padStart(8, '0').replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : `${whole}`;
}

export function makeMirror({ fetchImpl = fetch, base = HEDERA.mirror } = {}) {
  return async function mirror(path) {
    const res = await fetchImpl(`${base}${path}`, { headers: { accept: 'application/json' } });
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(`Hedera mirror node said ${res.status}`);
    return res.json();
  };
}

/**
 * Check one payment. The mirror node can lag a few seconds behind consensus,
 * so callers retry while the result is { pending: true }.
 */
export async function checkPayment({ mirror, txHash, payTo, payToAccountId, minHbar, exactHbar, isUsed = () => false }) {
  if (!/^0x[0-9a-fA-F]{64}$/.test(String(txHash))) return { ok: false, error: 'That is not a transaction hash' };
  if (await isUsed(txHash.toLowerCase())) return { ok: false, error: 'That payment was already used for another job' };
  const result = await mirror(`/api/v1/contracts/results/${txHash}`);
  if (!result) return { ok: false, pending: true, error: 'Hedera has not recorded that payment yet' };
  if (result.result !== 'SUCCESS') return { ok: false, error: `The payment failed on Hedera (${result.result})` };
  const to = String(result.to ?? '').toLowerCase();
  const accepted = [payTo && getAddress(payTo).toLowerCase(), payToAccountId && longZero(payToAccountId)].filter(Boolean);
  if (!accepted.includes(to)) return { ok: false, error: 'That payment did not go to Glow-Up' };
  const paid = BigInt(result.amount ?? 0);
  // exactHbar ties a payment to one job: each web job asks a slightly different amount,
  // so nobody can claim another customer's public payment for their own job.
  if (exactHbar != null && paid !== hbarToTinybar(exactHbar)) return { ok: false, error: `That payment was ${tinybarToHbar(paid)} HBAR; this job asks exactly ${exactHbar} HBAR` };
  const need = hbarToTinybar(exactHbar ?? minHbar);
  if (paid < need) return { ok: false, error: `That payment was ${tinybarToHbar(paid)} HBAR; the price is ${minHbar} HBAR` };
  const payer = accountFromLongZero(result.from) ?? result.from;
  return {
    ok: true,
    txHash: txHash.toLowerCase(),
    payer,
    payerEvm: result.from,
    amountHbar: tinybarToHbar(paid),
    consensusAt: result.timestamp,
    link: hashscanTx(result.timestamp),
  };
}

export async function waitForPayment(args, { tries = 10, delayMs = 2000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let last;
  for (let i = 0; i < tries; i++) {
    last = await checkPayment(args);
    if (!last.pending) return last;
    await sleep(delayMs);
  }
  return last;
}

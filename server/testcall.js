// Glow-Up's paid test call: pay the agent's own x402 price (HBAR on Hedera
// testnet only, capped) and keep its reply as "Verified" evidence.
import { wrapFetchWithPayment, x402Client, decodePaymentResponseHeader } from '@x402/fetch';
import { createClientHederaSigner } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';
import { PrivateKey } from '@hiero-ledger/sdk';
import { makeSafeFetch } from '../interview/safe-fetch.js';
import { hbarToTinybar, tinybarToHbar } from './hedera.js';
import { TEST_CALL_CAP_HBAR } from './config.js';

export const NETWORK = 'hedera:testnet';
export const HBAR = '0.0.0';

// Only plain HBAR on testnet, and never more than the cap.
export function capPolicy(capTinybar) {
  return (_version, reqs) => reqs.filter((r) => r.network === NETWORK && r.asset === HBAR
    && /^\d+$/.test(String(r.amount ?? r.maxAmountRequired)) && BigInt(r.amount ?? r.maxAmountRequired) <= capTinybar);
}

// Give x402's fetch wrapper a real Response, while every hop still goes through
// the private-address guard, timeout and size cap of safeFetch.
export function guardedFetch(safeFetch) {
  return async function fetchLike(input, init = {}) {
    let url = input;
    let opts = init;
    if (typeof Request !== 'undefined' && input instanceof Request) {
      url = input.url;
      opts = { method: input.method, headers: Object.fromEntries(input.headers), body: ['GET', 'HEAD'].includes(input.method) ? undefined : await input.text(), ...init };
    }
    const r = await safeFetch(String(url), opts);
    const bodyless = [101, 204, 205, 304].includes(r.status);
    return new Response(bodyless ? null : r.text, { status: r.status, headers: r.headers });
  };
}

export function makeTestCaller({ accountId, privateKey, capHbar = TEST_CALL_CAP_HBAR, safeFetch = makeSafeFetch({ timeoutMs: 30_000 }), payFetch }) {
  const cap = hbarToTinybar(capHbar);
  let pay = payFetch;
  if (!pay) {
    const signer = createClientHederaSigner(accountId, PrivateKey.fromStringECDSA(String(privateKey).replace(/^0x/, '')), { network: NETWORK });
    const client = new x402Client()
      .register(NETWORK, new ExactHederaScheme(signer))
      .registerPolicy(capPolicy(cap));
    client.setSpendControls?.({ maxAmountPerPayment: false, allowedAssets: [{ network: NETWORK, asset: HBAR, maxAmountPerPayment: cap.toString() }] });
    pay = wrapFetchWithPayment(guardedFetch(safeFetch), client);
  }

  return async function testCall({ endpoint, offer, prompt = 'Glow-Up test call: please reply with one short example of your work.' }) {
    if (offer && (offer.network !== NETWORK || offer.asset !== HBAR)) return { ok: false, skipped: true, reason: `Glow-Up only pays HBAR on Hedera testnet (asked: ${offer.asset} on ${offer.network})` };
    if (offer && BigInt(offer.amount ?? 0) > cap) return { ok: false, skipped: true, reason: `Its price is above Glow-Up's ${capHbar} HBAR test-call cap` };
    try {
      const res = await pay(endpoint, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/json, text/plain' },
        body: JSON.stringify({ message: prompt }),
      });
      const reply = (await res.text()).slice(0, 4000);
      const header = res.headers.get('payment-response') ?? res.headers.get('x-payment-response');
      let settlement = null;
      try { settlement = header ? decodePaymentResponseHeader(header) : null; } catch { /* unreadable header */ }
      if (!res.ok) return { ok: false, endpoint, status: res.status, reason: `It answered ${res.status} after payment`, reply };
      return {
        ok: true,
        endpoint,
        amount: offer ? `${tinybarToHbar(BigInt(offer.amount))} HBAR` : undefined,
        amountHbar: offer ? tinybarToHbar(BigInt(offer.amount)) : '0',
        txId: settlement?.transaction ?? null,
        reply,
      };
    } catch (e) {
      return { ok: false, endpoint, reason: e.message };
    }
  };
}

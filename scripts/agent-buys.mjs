// An agent hires Glow-Up over x402, with no website: it POSTs to
// /api/x402/glowup, gets the 402 price, signs an HBAR payment, and follows the job.
//   GLOWUP_ENV=../ETH/glowup-setup/.env node scripts/agent-buys.mjs --name bareagent.eth \
//     [--server http://localhost:8797] [--payer AGENT2] [--what "…" --who "…" --hire "…"]
import { wrapFetchWithPayment, x402Client, decodePaymentResponseHeader } from '@x402/fetch';
import { createClientHederaSigner } from '@x402/hedera';
import { ExactHederaScheme } from '@x402/hedera/exact/client';
import { PrivateKey } from '@hiero-ledger/sdk';
import { loadEnv, required } from '../server/env.js';
import { makeMirror } from '../server/hedera.js';
import { capPolicy } from '../server/testcall.js';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const server = opt('--server', 'http://localhost:8797');
const name = opt('--name', 'bareagent.eth');
const payer = opt('--payer', 'AGENT2');
const answers = Object.fromEntries(['what', 'who', 'hire'].map((k) => [k, opt(`--${k}`)]).filter(([, v]) => v));
const env = loadEnv();

const evm = required(env, `${payer}_ADDRESS`);
const account = (await makeMirror()(`/api/v1/accounts/${evm}?transactions=false`))?.account;
if (!account) throw new Error(`${payer} has no Hedera account yet`);
const signer = createClientHederaSigner(account, PrivateKey.fromStringECDSA(required(env, `${payer}_PRIVATE_KEY`).replace(/^0x/, '')), { network: 'hedera:testnet' });
const client = new x402Client().register('hedera:testnet', new ExactHederaScheme(signer)).registerPolicy(capPolicy(10n * 100_000_000n));
client.setSpendControls?.({ maxAmountPerPayment: false, allowedAssets: [{ network: 'hedera:testnet', asset: '0.0.0', maxAmountPerPayment: String(10n * 100_000_000n) }] });
const pay = wrapFetchWithPayment(fetch, client);

console.log(`${payer} (${account}) hires Glow-Up for ${name}`);
const res = await pay(`${server}/api/x402/glowup`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ name, ...(Object.keys(answers).length ? { answers } : {}) }),
});
const body = await res.json();
console.log(res.status, body);
if (!res.ok) process.exit(1);
const settled = decodePaymentResponseHeader(res.headers.get('payment-response'));
console.log(`paid: ${settled.transaction}`);

for (let i = 0; i < 60; i++) {
  const job = await (await fetch(body.status)).json();
  if (['draft', 'needs_answers', 'failed', 'done'].includes(job.status)) {
    for (const l of job.log) console.log(`  · ${l.text}`);
    console.log(`status ${job.status}${job.error ? `: ${job.error}` : ''}`);
    if (job.draft) console.log(job.draft.records);
    console.log(`The owner approves at ${body.approve}`);
    break;
  }
  await new Promise((r) => setTimeout(r, 2000));
}

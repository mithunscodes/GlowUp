// End to end against a running Glow-Up server, acting as the customer the way the
// website does: open a job, pay HBAR through Hedera's JSON-RPC relay (like
// MetaMask), wait for the draft, grant Glow-Up the setter roles on Sepolia, sign
// the approval, and let Glow-Up write. Uses the demo owner key AGENT1 (haikusmith.eth).
// Anyone may pay for a name: --payer AGENT2 pays from another demo key, the owner still signs.
//   GLOWUP_ENV=../ETH/glowup-setup/.env node scripts/e2e-local.mjs [--server http://localhost:8797] [--name haikusmith.eth] [--payer AGENT2]
import { createPublicClient, createWalletClient, http, parseEther, defineChain } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { loadEnv, required } from '../server/env.js';
import { approvalMessage } from '../shared/approval.js';

const args = process.argv.slice(2);
const opt = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const server = opt('--server', 'http://localhost:8797');
const name = opt('--name', 'haikusmith.eth');
const env = loadEnv();
const owner = privateKeyToAccount(required(env, 'AGENT1_PRIVATE_KEY'));
const payerName = opt('--payer', 'AGENT1');
if (!/^AGENT\d$/.test(payerName)) throw new Error('--payer takes a demo key name like AGENT2');
const payer = privateKeyToAccount(required(env, `${payerName}_PRIVATE_KEY`));
const hedera = defineChain({ id: 296, name: 'Hedera Testnet', nativeCurrency: { name: 'HBAR', symbol: 'HBAR', decimals: 18 }, rpcUrls: { default: { http: ['https://testnet.hashio.io/api'] } } });
const sepoliaRpc = env.SEPOLIA_RPC_URL || 'https://ethereum-sepolia-rpc.publicnode.com';

async function api(path, body) {
  const res = await fetch(`${server}${path}`, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  const data = await res.json();
  if (!res.ok) throw new Error(`${path}: ${data.error ?? res.status}`);
  return data;
}
const step = (t) => console.log(`\n▶ ${t}`);

step(`Free check of ${name}`);
const check = await api(`/api/names/${name}`);
console.log(`  owner ${check.owner}, write path ${check.writePath}, found ${check.freeCheck.found.length} source(s), price ${check.priceHbar} HBAR`);

step('Open a job');
const job = await api('/api/jobs', { name });
console.log(`  job ${job.id}: pay ${job.priceHbar} HBAR to ${job.payTo}`);

step('Pay in HBAR through the Hedera JSON-RPC relay');
const hWallet = createWalletClient({ account: payer, chain: hedera, transport: http() });
const payHash = await hWallet.sendTransaction({ to: job.payTo, value: parseEther(String(job.priceHbar)) });
console.log(`  tx ${payHash}`);
console.log(' ', await api(`/api/jobs/${job.id}/pay`, { txHash: payHash }));

step('Wait for the interview');
let state;
for (let i = 0; i < 90; i++) {
  state = await api(`/api/jobs/${job.id}`);
  if (['draft', 'needs_answers', 'failed'].includes(state.status)) break;
  await new Promise((r) => setTimeout(r, 2000));
}
for (const l of state.log) console.log(`  · ${l.text}${l.link ? `  ${l.link}` : ''}`);
if (state.status !== 'draft') throw new Error(`Interview ended as ${state.status}: ${state.error ?? ''}`);
const fields = state.draft.records;
console.log(`  draft records: ${Object.keys(fields).join(', ')}`);
console.log(`  description: ${fields.description ?? '(none)'}`);

step('Grant Glow-Up the setter roles (Sepolia, signed by the owner)');
const sPub = createPublicClient({ chain: sepolia, transport: http(sepoliaRpc) });
const sWallet = createWalletClient({ account: owner, chain: sepolia, transport: http(sepoliaRpc) });
const { tx } = await api(`/api/names/${name}/grant?keys=${Object.keys(fields).join(',')}`);
let grantTx;
if (tx) {
  grantTx = await sWallet.sendTransaction({ to: tx.to, data: tx.data });
  await sPub.waitForTransactionReceipt({ hash: grantTx });
  console.log(`  https://sepolia.etherscan.io/tx/${grantTx}`);
} else {
  console.log('  Glow-Up already holds these roles: nothing to send');
}

step('Sign the approval and let Glow-Up write');
const signature = await owner.signMessage({ message: approvalMessage({ jobId: job.id, name, fields }) });
const out = await api(`/api/jobs/${job.id}/approve`, { fields, mode: 'delegated', signature, signer: owner.address, grantTx });
console.log(`  write tx https://sepolia.etherscan.io/tx/${out.txHash}`);
const done = await api(`/api/jobs/${job.id}`);
console.log(`  status ${done.status}`);
for (const [k, v] of Object.entries(done.links ?? {})) console.log(`  ${k}: ${v}`);

// Check a Glow-Up profile yourself, without trusting Glow-Up's server: read the
// name's records from ENS (Sepolia), find Glow-Up's receipt for it on the public
// HCS topic (Hedera mirror node), compare the profile's fingerprint with the one
// in the receipt, and check the write transaction on Sepolia. No keys needed.
//   node scripts/verify-profile.mjs haikusmith.eth [--topic 0.0.11750936] [--account 0.0.11750918]
import { createPublicClient, http } from 'viem';
import { sepolia } from 'viem/chains';
import { makeRecordReader } from '../interview/ens-read.js';
import { READ_KEYS } from '../interview/records.js';
import { makeEnsReader } from '../server/ens.js';
import { makeMirror } from '../server/hedera.js';
import { readTopic } from '../server/ledger.js';
import { judgeProfile } from '../server/verify-profile.js';
import { HEDERA, SEPOLIA } from '../server/config.js';

const args = process.argv.slice(2);
const flag = (k, d) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : d; };
const name = String(args.find((a, i) => !a.startsWith('--') && !args[i - 1]?.startsWith('--')) ?? '').toLowerCase();
const topicId = flag('--topic', '0.0.11750936');
const accountId = flag('--account', '0.0.11750918');
if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/.test(name)) {
  console.error('Usage: node scripts/verify-profile.mjs <name.eth> [--topic 0.0.x] [--account 0.0.x]');
  process.exit(2);
}

const client = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL || SEPOLIA.rpcUrl, { timeout: 30_000 }) });
const mirror = makeMirror();
console.log(`Checking ${name} against HCS topic ${topicId}\n`);

const [records, topic, account, messages] = await Promise.all([
  makeRecordReader({ client })(name, READ_KEYS).then((r) => r ?? {}),
  mirror(`/api/v1/topics/${topicId}`),
  mirror(`/api/v1/accounts/${accountId}`),
  readTopic({ mirror, topicId, max: 10_000 }),
]);
let write = null;
// The same receipt the checks use: the newest one saying Glow-Up wrote (or the owner approved) this name.
const receiptTx = messages.filter((m) => m.type === 'job' && m.name === name && ['written', 'approved'].includes(m.stage ?? 'written')).at(-1)?.writeTx;
if (receiptTx) {
  const [tx, txReceipt, ens] = await Promise.all([client.getTransaction({ hash: receiptTx }), client.getTransactionReceipt({ hash: receiptTx }), makeEnsReader({ client })(name)]);
  write = { status: txReceipt.status, block: txReceipt.blockNumber, to: tx.to, resolver: ens.resolver, genuine: ens.genuine };
}
const { checks, receipt, ok } = judgeProfile({ name, records, topic, account, messages, write });
for (const c of checks) console.log(`${c.ok === true ? 'ok   ' : c.ok === false ? 'FAIL ' : '     '} ${c.text}`);
if (receipt) console.log(`\n      ${HEDERA.hashscan}/topic/${topicId}/message/${receipt.sequence}`);
if (receipt?.writeTx) console.log(`      ${SEPOLIA.explorer}/tx/${receipt.writeTx}`);
console.log(ok ? '\nAll checks passed' : '\nSome checks failed');
process.exit(ok ? 0 : 1);

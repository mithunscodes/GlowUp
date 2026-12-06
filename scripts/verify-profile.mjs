// Check a Glow-Up profile yourself, without trusting Glow-Up's server: read the
// name's records from ENS (Sepolia), find Glow-Up's receipt for it on the public
// HCS topic (Hedera mirror node), compare the profile's fingerprint with the one
// in the receipt, and check the write transaction on Sepolia. No keys needed.
//   node scripts/verify-profile.mjs haikusmith.eth [--topic 0.0.11750936] [--account 0.0.11750918]
import { createPublicClient, http } from 'viem';
import { sepolia } from 'viem/chains';
import { makeRecordReader } from '../interview/ens-read.js';
import { READ_KEYS } from '../interview/records.js';
import { parseAgentContext } from '../interview/parse-profile.js';
import { makeEnsReader } from '../server/ens.js';
import { makeMirror } from '../server/hedera.js';
import { readTopic } from '../server/ledger.js';
import { contextHash } from '../server/hcs.js';
import { HEDERA, SEPOLIA } from '../server/config.js';

const args = process.argv.slice(2);
const name = String(args.find((a) => !a.startsWith('--')) ?? '').toLowerCase();
const topicAt = args.indexOf('--topic');
const topicId = topicAt >= 0 ? args[topicAt + 1] : '0.0.11750936';
const accountAt = args.indexOf('--account');
const glowupAccount = accountAt >= 0 ? args[accountAt + 1] : '0.0.11750918';
if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/.test(name)) {
  console.error('Usage: node scripts/verify-profile.mjs <name.eth> [--topic 0.0.x]');
  process.exit(2);
}

const client = createPublicClient({ chain: sepolia, transport: http(process.env.SEPOLIA_RPC_URL || SEPOLIA.rpcUrl, { timeout: 30_000 }) });
let failed = 0;
const ok = (t) => console.log(`ok    ${t}`);
const bad = (t) => { failed += 1; console.log(`FAIL  ${t}`); };
const info = (t) => console.log(`      ${t}`);

console.log(`Checking ${name} against HCS topic ${topicId}\n`);

// 1. The profile on ENS.
const records = (await makeRecordReader({ client })(name, READ_KEYS)) ?? {};
const profile = parseAgentContext(records['agent-context']);
if (!profile) {
  bad(`${name} has no Glow-Up profile in its agent-context record`);
  process.exit(1);
}
ok(`profile on ENS: ${profile.lines.length} lines, ${profile.verified} Verified, updated ${profile.updated ?? '?'}`);
const live = contextHash(records['agent-context']);

// 2. Glow-Up's receipt on the public topic (only Glow-Up's key can post to it).
const [topic, account] = await Promise.all([makeMirror()(`/api/v1/topics/${topicId}`), makeMirror()(`/api/v1/accounts/${glowupAccount}`)]);
if (!topic?.submit_key) bad(`topic ${topicId} has no submit key: anyone could post to it`);
else if (account?.key?.key && topic.submit_key.key === account.key.key) ok(`only Glow-Up's account ${glowupAccount} can post to topic ${topicId} (its key is the topic's submit key)`);
else bad(`topic ${topicId}'s submit key is not the key of ${glowupAccount}`);
const messages = await readTopic({ mirror: makeMirror(), topicId, max: 10_000 });
const writes = messages.filter((m) => m.type === 'job' && m.name === name && ['written', 'approved'].includes(m.stage ?? 'written'));
const receipt = writes.at(-1);
if (!receipt) {
  bad(`no receipt on the topic says Glow-Up wrote ${name}`);
  process.exit(1);
}
ok(`receipt: HCS message ${receipt.sequence} (${receipt.stage ?? 'written'}, ${receipt.at})`);
info(`${HEDERA.hashscan}/topic/${topicId}/message/${receipt.sequence}`);

// 3. Same profile as the one Glow-Up wrote?
if (!receipt.contextHash) info('this receipt is older than profile fingerprints: the content cannot be compared');
else if (receipt.contextHash === live) ok(`fingerprint matches: the profile on ENS is exactly what Glow-Up wrote (${live})`);
else bad(`fingerprint differs: the profile was changed after Glow-Up wrote it (receipt ${receipt.contextHash}, live ${live})`);

// 4. The write on Sepolia went to this name's resolver and succeeded.
if (receipt.writeTx) {
  const [tx, txReceipt, ens] = await Promise.all([
    client.getTransaction({ hash: receipt.writeTx }),
    client.getTransactionReceipt({ hash: receipt.writeTx }),
    makeEnsReader({ client })(name),
  ]);
  if (txReceipt.status === 'success') ok(`write transaction succeeded in block ${txReceipt.blockNumber}`);
  else bad('write transaction failed');
  if (ens.resolver && tx.to?.toLowerCase() === ens.resolver.toLowerCase()) ok(`it wrote to ${name}'s current resolver ${ens.resolver}${ens.genuine ? ' (a genuine ENSv2 PermissionedResolver)' : ''}`);
  else info(`it wrote to ${tx.to}; ${name}'s resolver is now ${ens.resolver ?? 'unset'}`);
  info(`${SEPOLIA.explorer}/tx/${receipt.writeTx}`);
} else {
  info('no write transaction in the receipt (the owner sent the write themselves)');
}
if (receipt.paymentTx) info(`paid for in ${receipt.paymentTx}`);

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);

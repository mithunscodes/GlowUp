// Point the demo agents' ENS names at their endpoints on a deployed Glow-Up
// server, signed by each name's own owner key. Glow-Up then has real material
// to interview. bareagent.eth is left blank on purpose.
//   GLOWUP_ENV=../ETH/glowup-setup/.env node scripts/set-demo-records.mjs --url https://your.host [--send]
import { createPublicClient, createWalletClient, http, encodeFunctionData } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { loadEnv, required } from '../server/env.js';
import { settings as readSettings } from '../server/config.js';
import { abi, dnsEncode, makeEnsReader } from '../server/ens.js';
import { DEMO_AGENTS, demoBase } from '../server/demo-agents.js';
import { makeRecordReader } from '../interview/ens-read.js';

const args = process.argv.slice(2);
const urlAt = args.indexOf('--url');
const publicUrl = (urlAt >= 0 ? args[urlAt + 1] : '').replace(/\/$/, '');
if (!/^https:\/\//.test(publicUrl)) { console.error('Give the public https address: --url https://…'); process.exit(1); }
const sendIt = args.includes('--send');

const env = loadEnv();
const s = readSettings(env);
const pub = createPublicClient({ chain: sepolia, transport: http(s.sepoliaRpc) });
const inspect = makeEnsReader({ client: pub });

// Only the pointers an owner would set themselves; Glow-Up writes the profile.
// haikusmith's thin "before" description is seeded only while it has none:
// never overwrite a profile Glow-Up already wrote.
const recordsFor = (agent, current = {}) => {
  const out = { 'agent-endpoint[a2a]': `${demoBase(publicUrl, agent.slug)}/.well-known/agent-card.json` };
  if (agent.slug === 'haikusmith' && !current.description) out.description = 'haiku bot';
  for (const [k, v] of Object.entries(out)) if (current[k] === v) delete out[k];
  return out;
};
const readRecords = makeRecordReader({ client: pub });

for (const agent of DEMO_AGENTS) {
  const account = privateKeyToAccount(required(env, agent.keyEnv));
  const info = await inspect(agent.ensName);
  if (info.owner !== account.address) throw new Error(`${agent.ensName} is owned by ${info.owner}, not ${agent.keyEnv}`);
  const node = dnsEncode(agent.ensName);
  const records = recordsFor(agent, (await readRecords(agent.ensName, ['description', 'agent-endpoint[a2a]'])) ?? {});
  if (!Object.keys(records).length) { console.log(`${agent.ensName}: already up to date`); continue; }
  const calls = Object.entries(records).map(([k, v]) => encodeFunctionData({ abi: abi.resolver, functionName: 'setText', args: [node, k, v] }));
  const req = { account, address: info.resolver, abi: abi.resolver, functionName: 'multicall', args: [calls] };
  await pub.simulateContract(req);
  console.log(`${agent.ensName}: ${Object.entries(records).map(([k, v]) => `${k}=${v}`).join(', ')} (simulation OK)`);
  if (!sendIt) continue;
  const wallet = createWalletClient({ account, chain: sepolia, transport: http(s.sepoliaRpc) });
  const hash = await wallet.writeContract(req);
  const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 300_000 });
  console.log(`  ${receipt.status}: https://sepolia.etherscan.io/tx/${hash}`);
}
if (!sendIt) console.log('Dry run: add --send to write.');

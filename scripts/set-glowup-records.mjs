// Write glowup.eth's own ENS records: what Glow-Up is, where to hire it, how to pay.
//   GLOWUP_ENV=../ETH/glowup-setup/.env node scripts/set-glowup-records.mjs --url https://your.host [--send]
// Without --send it only prints the calls and simulates them.
import { createPublicClient, createWalletClient, http, encodeFunctionData, toHex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { loadEnv, required } from '../server/env.js';
import { settings as readSettings } from '../server/config.js';
import { abi, dnsEncode, makeEnsReader } from '../server/ens.js';
import { glowupCard } from '../server/agent-card.js';

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
const publicUrl = (flag('--url') ?? '').replace(/\/$/, '');
const sendIt = args.includes('--send');
if (!/^https:\/\//.test(publicUrl)) { console.error('Give the public https address: --url https://…'); process.exit(1); }

const env = loadEnv();
const s = readSettings(env);
const account = privateKeyToAccount(required(env, 'GLOWUP_PRIVATE_KEY'));
const pub = createPublicClient({ chain: sepolia, transport: http(s.sepoliaRpc) });
const name = 'glowup.eth';
const info = await makeEnsReader({ client: pub })(name);
if (info.owner !== account.address) throw new Error(`${name} is owned by ${info.owner}, not this key`);

const card = glowupCard({ publicUrl, priceHbar: s.priceHbar });
const text = {
  description: 'Glow-Up writes evidence-checked ENS profiles for AI agents. Every line cites a source; the owner approves before anything is written.',
  class: 'Agent',
  url: publicUrl,
  'agent-endpoint[web]': publicUrl,
  'agent-endpoint[a2a]': `${publicUrl}/.well-known/agent-card.json`,
  'agent-context': [
    '---', 'name: "glowup.eth"', `price: "${s.priceHbar} HBAR per profile, paid over x402 on Hedera testnet"`,
    `how_to_hire: "POST ${publicUrl}/api/x402/glowup with {\\"name\\":\\"youragent.eth\\"}"`, '---', '',
    card.description, '', '## Skills', ...card.skills.map((k) => `- ${k.name}: ${k.description}`), '',
  ].join('\n'),
  'com.github': 'mithunscodes/GlowUp',
};
const payment = { protocol: 'x402', network: 'hedera:testnet', asset: '0.0.0', payTo: s.hederaAccountId, priceHbar: s.priceHbar, endpoint: `${publicUrl}/api/x402/glowup` };

const node = dnsEncode(name);
const calls = [
  ...Object.entries(text).map(([k, v]) => encodeFunctionData({ abi: abi.resolver, functionName: 'setText', args: [node, k, v] })),
  encodeFunctionData({ abi: abi.resolver, functionName: 'setData', args: [node, 'payment-preference', toHex(JSON.stringify(payment))] }),
];
console.log(`${name} resolver ${info.resolver}: ${calls.length} records`);
for (const [k, v] of Object.entries(text)) console.log(`  text ${k} = ${v.length > 70 ? `${v.slice(0, 70)}…` : v}`);
console.log(`  data payment-preference = ${JSON.stringify(payment)}`);

const req = { account, address: info.resolver, abi: abi.resolver, functionName: 'multicall', args: [calls] };
await pub.simulateContract(req);
console.log('Simulation OK.');
if (!sendIt) { console.log('Dry run: add --send to write.'); process.exit(0); }
const wallet = createWalletClient({ account, chain: sepolia, transport: http(s.sepoliaRpc) });
const hash = await wallet.writeContract(req);
const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 300_000 });
console.log(`${receipt.status}: https://sepolia.etherscan.io/tx/${hash}`);

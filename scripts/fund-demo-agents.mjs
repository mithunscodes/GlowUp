// Give the demo agents (haikusmith.eth, fxquoter.eth) Hedera testnet accounts by
// sending a little HBAR from Glow-Up to their EVM addresses. Hedera creates the
// account on first transfer; the agent's key takes it over the first time it signs.
//   GLOWUP_ENV=../ETH/glowup-setup/.env node scripts/fund-demo-agents.mjs [--hbar 2] [--send]
import { Client, PrivateKey, AccountId, TransferTransaction, Hbar, EvmAddress } from '@hashgraph/sdk';
import { loadEnv, required } from '../server/env.js';
import { makeMirror } from '../server/hedera.js';

const args = process.argv.slice(2);
const hbarAt = args.indexOf('--hbar');
const amount = hbarAt >= 0 ? Number(args[hbarAt + 1]) : 2;
if (!Number.isInteger(amount) || amount <= 0 || amount > 5) { console.error('--hbar must be a whole number from 1 to 5'); process.exit(1); }
const env = loadEnv();
const mirror = makeMirror();
const agents = [['haikusmith.eth', 'AGENT1_ADDRESS', 'AGENT1_PRIVATE_KEY'], ['fxquoter.eth', 'AGENT2_ADDRESS', 'AGENT2_PRIVATE_KEY']];

// An account made by a transfer to an EVM address is "hollow": it has no key on
// the ledger until it signs a transaction of its own, so x402 payments it signs
// can't be checked yet. A tiny transfer back to Glow-Up, paid by the agent, fixes that.
async function complete(name, accountId, agentKey) {
  const agent = PrivateKey.fromStringECDSA(agentKey.replace(/^0x/, ''));
  const own = Client.forTestnet().setOperator(AccountId.fromString(accountId), agent);
  try {
    const tx = await new TransferTransaction()
      .addHbarTransfer(AccountId.fromString(accountId), Hbar.fromTinybars(-1))
      .addHbarTransfer(glowup, Hbar.fromTinybars(1))
      .execute(own);
    console.log(`${name}: key attached (${(await tx.getReceipt(own)).status}) tx ${tx.transactionId}`);
  } finally {
    own.close();
  }
}

const glowup = AccountId.fromString(required(env, 'HEDERA_ACCOUNT_ID'));
const key = PrivateKey.fromStringECDSA(required(env, 'GLOWUP_PRIVATE_KEY').replace(/^0x/, ''));
const client = Client.forTestnet().setOperator(glowup, key);
try {
  for (const [name, envKey, keyEnv] of agents) {
    const evm = required(env, envKey);
    const existing = await mirror(`/api/v1/accounts/${evm}?transactions=false`);
    if (existing?.account) {
      const hollow = !existing.key;
      console.log(`${name}: already ${existing.account}, ${Number(existing.balance.balance) / 1e8} HBAR${hollow ? ', no key on the ledger yet' : ''}`);
      if (hollow && args.includes('--send')) await complete(name, existing.account, required(env, keyEnv));
      continue;
    }
    if (!args.includes('--send')) { console.log(`${name}: no account yet; would send ${amount} HBAR to ${evm}`); continue; }
    const tx = await new TransferTransaction()
      .addHbarTransfer(glowup, new Hbar(-amount))
      .addHbarTransfer(AccountId.fromEvmAddress(0, 0, EvmAddress.fromString(evm.replace(/^0x/, ''))), new Hbar(amount))
      .execute(client);
    const receipt = await tx.getReceipt(client);
    console.log(`${name}: sent ${amount} HBAR (${receipt.status}) tx ${tx.transactionId}`);
  }
} finally {
  client.close();
}

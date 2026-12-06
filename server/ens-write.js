// Glow-Up's own Sepolia writes: after the owner grants it the setter roles,
// it writes the approved text records in one multicall from its own key.
import { createPublicClient, createWalletClient, http, getAddress } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { sepolia } from 'viem/chains';
import { abi, ROLE_SET_TEXT } from './ens.js';
import { writeCalls, textResource } from './ens-tx.js';
import { SEPOLIA } from './config.js';

export function makeEnsWriter({ privateKey, rpcUrl = SEPOLIA.rpcUrl, publicClient, walletClient }) {
  const account = walletClient?.account ?? privateKeyToAccount(privateKey);
  const pub = publicClient ?? createPublicClient({ chain: sepolia, transport: http(rpcUrl, { timeout: 60_000 }) });
  const wallet = walletClient ?? createWalletClient({ account, chain: sepolia, transport: http(rpcUrl, { timeout: 60_000 }) });

  // The owner's grant must be a successful transaction sent to this resolver.
  async function confirmGrant({ txHash, resolver, owner }) {
    const receipt = await pub.waitForTransactionReceipt({ hash: txHash, timeout: 180_000 });
    if (receipt.status !== 'success') throw new Error('The permission transaction failed on Sepolia');
    if (getAddress(receipt.to) !== getAddress(resolver)) throw new Error('That transaction was not sent to your resolver');
    if (owner && getAddress(receipt.from) !== getAddress(owner)) throw new Error('That transaction was not sent by the owner');
    return receipt;
  }

  async function missingRoles({ resolver, keys }) {
    const checks = await Promise.all(keys.map(async (key) => {
      const [own, root] = await Promise.all([
        pub.readContract({ address: resolver, abi: abi.resolver, functionName: 'hasRoles', args: [textResource(key), ROLE_SET_TEXT, account.address] }),
        pub.readContract({ address: resolver, abi: abi.resolver, functionName: 'hasRootRoles', args: [ROLE_SET_TEXT, account.address] }),
      ]);
      return own || root ? null : key;
    }));
    return checks.filter(Boolean);
  }

  async function writeDelegated({ name, resolver, fields }) {
    const calls = writeCalls({ name, fields });
    const missing = await missingRoles({ resolver, keys: Object.keys(fields) });
    if (missing.length) throw new Error(`Glow-Up has no permission yet for: ${missing.join(', ')}`);
    const { request } = await pub.simulateContract({ account, address: resolver, abi: abi.resolver, functionName: 'multicall', args: [calls] });
    const hash = await wallet.writeContract(request);
    const receipt = await pub.waitForTransactionReceipt({ hash, timeout: 300_000 });
    if (receipt.status !== 'success') throw new Error(`The write reverted: ${hash}`);
    return { txHash: hash, gasUsed: receipt.gasUsed, effectiveGasPrice: receipt.effectiveGasPrice };
  }

  return { address: account.address, confirmGrant, missingRoles, writeDelegated };
}

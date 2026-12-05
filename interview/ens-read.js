// Read text records from an ENSv2 name on Sepolia.
// Asks the Universal Resolver which resolver serves the name, then asks that
// resolver for each record. Nothing about the name is hard-coded.
import { createPublicClient, http, parseAbi, encodeFunctionData, decodeFunctionResult, toHex, zeroAddress } from 'viem';
import { sepolia } from 'viem/chains';
import { normalize, packetToBytes } from 'viem/ens';

export const UNIVERSAL_RESOLVER = process.env.ENS_UNIVERSAL_RESOLVER ?? '0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe';

const urAbi = parseAbi(['function findResolver(bytes name) view returns (address resolver, bytes32 node, uint256 offset)']);
const resolverAbi = parseAbi([
  'function text(bytes32 node, string key) view returns (string)',
  'function resolve(bytes name, bytes data) view returns (bytes)',
]);

export function makeRecordReader({ rpcUrl = process.env.SEPOLIA_RPC_URL, client } = {}) {
  const publicClient = client ?? createPublicClient({ chain: sepolia, transport: http(rpcUrl) });

  return async function readRecords(name, keys) {
    const clean = normalize(name);
    const encoded = toHex(packetToBytes(clean));
    const [resolver, node] = await publicClient.readContract({
      address: UNIVERSAL_RESOLVER, abi: urAbi, functionName: 'findResolver', args: [encoded],
    });
    if (resolver === zeroAddress) return {};
    const out = {};
    await Promise.all(keys.map(async (key) => {
      try {
        const data = encodeFunctionData({ abi: resolverAbi, functionName: 'text', args: [node, key] });
        const raw = await publicClient.readContract({ address: resolver, abi: resolverAbi, functionName: 'resolve', args: [encoded, data] });
        const value = decodeFunctionResult({ abi: resolverAbi, functionName: 'text', data: raw });
        if (value) out[key] = value;
      } catch {
        // a missing record or an old resolver: leave it out
      }
    }));
    return out;
  };
}

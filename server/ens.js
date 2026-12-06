// Read what Glow-Up needs to know about an ENSv2 name on Sepolia before it
// offers to write anything: who owns it, which resolver serves it, whether that
// resolver is a genuine PermissionedResolver, and so how records can be written.
import { createPublicClient, http, parseAbi, toHex, zeroAddress, getAddress } from 'viem';
import { sepolia } from 'viem/chains';
import { normalize, packetToBytes } from 'viem/ens';
import { ENS, SEPOLIA } from './config.js';

export const ROLE_SET_TEXT = 1n << 4n;
export const ROLE_SET_TEXT_ADMIN = ROLE_SET_TEXT << 128n;
export const ROLE_SET_DATA = 1n << 24n;
export const ROLE_SET_DATA_ADMIN = ROLE_SET_DATA << 128n;

export const abi = {
  universal: parseAbi(['function findResolver(bytes name) view returns (address resolver, bytes32 node, uint256 offset)']),
  registry: parseAbi(['function findOwner(string label) view returns (address)']),
  factory: parseAbi(['function verifyContract(address proxy) view returns (address)']),
  resolver: parseAbi([
    'function hasRootRoles(uint256 roleBitmap, address account) view returns (bool)',
    'function hasRoles(uint256 resource, uint256 roleBitmap, address account) view returns (bool)',
    'function setText(bytes name, string key, string value)',
    'function setData(bytes name, string key, bytes value)',
    'function multicall(bytes[] calls) returns (bytes[])',
    'function grantSetterRoles(bytes setter, address account) returns (bool)',
    'function revokeRoles(uint256 resource, uint256 roleBitmap, address account) returns (bool)',
  ]),
};

export const dnsEncode = (name) => toHex(packetToBytes(normalize(name)));

// Only second-level .eth names have an owner in the ETH registry we can read.
export function ethLabel(name) {
  const clean = normalize(name);
  const parts = clean.split('.');
  return parts.length === 2 && parts[1] === 'eth' ? parts[0] : null;
}

export function decideWritePath({ resolver, genuine, ownerCanGrant, ownerCanWrite }) {
  if (!resolver || resolver === zeroAddress) return 'ens-app';
  if (!genuine) return 'read-only';
  if (ownerCanGrant) return 'delegated';
  if (ownerCanWrite) return 'direct';
  return 'read-only';
}

export function makeEnsReader({ client, rpcUrl = SEPOLIA.rpcUrl } = {}) {
  const pub = client ?? createPublicClient({ chain: sepolia, transport: http(rpcUrl, { timeout: 30_000 }) });
  const read = (address, a, functionName, args) => pub.readContract({ address, abi: a, functionName, args });

  return async function inspectName(name) {
    const label = ethLabel(name);
    const [resolverRaw] = await read(ENS.universalResolver, abi.universal, 'findResolver', [dnsEncode(name)]);
    const resolver = resolverRaw === zeroAddress ? null : getAddress(resolverRaw);
    const ownerRaw = label ? await read(ENS.ethRegistry, abi.registry, 'findOwner', [label]) : zeroAddress;
    const owner = ownerRaw === zeroAddress ? null : getAddress(ownerRaw);

    let genuine = false;
    if (resolver) {
      const impl = await read(ENS.verifiableFactory, abi.factory, 'verifyContract', [resolver]).catch(() => null);
      genuine = !!impl && getAddress(impl) === ENS.permissionedResolverImpl;
    }
    let ownerCanGrant = false;
    let ownerCanWrite = false;
    if (genuine && owner) {
      [ownerCanGrant, ownerCanWrite] = await Promise.all([
        read(resolver, abi.resolver, 'hasRootRoles', [ROLE_SET_TEXT_ADMIN, owner]),
        read(resolver, abi.resolver, 'hasRootRoles', [ROLE_SET_TEXT, owner]),
      ]);
    }
    const code = owner ? await pub.getCode({ address: owner }) : undefined;
    return {
      name: normalize(name),
      registered: !!owner,
      owner,
      ownerIsContract: !!code && code !== '0x',
      resolver,
      resolverType: !resolver ? 'none' : genuine ? 'permissioned' : 'custom',
      genuine,
      writePath: decideWritePath({ resolver, genuine, ownerCanGrant, ownerCanWrite }),
    };
  };
}

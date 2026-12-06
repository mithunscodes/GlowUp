// Everything the server needs to know about the chains it uses, in one place.
// Addresses are public; private keys are read from the environment (see env.js).
import { getAddress } from 'viem';

export const SEPOLIA = {
  chainId: 11155111,
  rpcUrl: 'https://ethereum-sepolia-rpc.publicnode.com',
  explorer: 'https://sepolia.etherscan.io',
};

export const ENS = {
  universalResolver: getAddress('0xeEeEEEeE14D718C2B47D9923Deab1335E144EeEe'),
  ethRegistry: getAddress('0xd4ebcbbdf463c9c45784603db0ddd499bc44a8b4'),
  verifiableFactory: getAddress('0xda70306c98e97ece36f997a21368e53298572991'),
  permissionedResolverImpl: getAddress('0x115eb53f0c60696633855f90b138178fb40b2b2c'),
  app: 'https://sepolia.app.ens.domains',
};

export const HEDERA = {
  chainId: 296,
  mirror: 'https://testnet.mirrornode.hedera.com',
  hashscan: 'https://hashscan.io/testnet',
  // MetaMask sends value with 18 decimals; the mirror node reports tinybars (8 decimals).
  tinybarPerHbar: 100_000_000n,
};

export const PRICE_HBAR = '5';
export const TEST_CALL_CAP_HBAR = '0.5';
export const JOB_TTL_MS = 60 * 60 * 1000;

export function settings(env = process.env) {
  return {
    port: Number(env.PORT ?? 8787),
    sepoliaRpc: env.SEPOLIA_RPC_URL || SEPOLIA.rpcUrl,
    glowupAddress: env.GLOWUP_ADDRESS ? getAddress(env.GLOWUP_ADDRESS) : null,
    hederaAccountId: env.HEDERA_ACCOUNT_ID ?? null,
    topicId: env.HCS_TOPIC_ID ?? null,
    priceHbar: env.GLOWUP_PRICE_HBAR ?? PRICE_HBAR,
    dataDir: env.GLOWUP_DATA_DIR ?? 'data',
    allowedOrigins: (env.GLOWUP_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
  };
}

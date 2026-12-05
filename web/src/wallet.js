// MetaMask on two networks: Hedera testnet for paying, Sepolia for ENS.
import { parseEther, toHex } from 'viem';

export const HEDERA_TESTNET = {
  chainId: '0x128', // 296
  chainName: 'Hedera Testnet',
  nativeCurrency: { name: 'HBAR', symbol: 'HBAR', decimals: 18 },
  rpcUrls: ['https://testnet.hashio.io/api'],
  blockExplorerUrls: ['https://hashscan.io/testnet'],
};
export const SEPOLIA = { chainId: '0xaa36a7' };

function eth() {
  if (!window.ethereum) throw new Error('No wallet found. Install MetaMask, then reload this page.');
  return window.ethereum;
}

export async function connect() {
  const [account] = await eth().request({ method: 'eth_requestAccounts' });
  return account;
}

export async function useChain(chain) {
  try {
    await eth().request({ method: 'wallet_switchEthereumChain', params: [{ chainId: chain.chainId }] });
  } catch (e) {
    if (e?.code === 4902 && chain.rpcUrls) {
      await eth().request({ method: 'wallet_addEthereumChain', params: [chain] });
    } else {
      throw e;
    }
  }
}

// Pay in HBAR from MetaMask. The Hedera relay counts value with 18 decimals, like ETH.
export async function payHbar({ from, to, hbar }) {
  await useChain(HEDERA_TESTNET);
  return eth().request({
    method: 'eth_sendTransaction',
    params: [{ from, to, value: toHex(parseEther(String(hbar))) }],
  });
}

export async function signText(from, message) {
  return eth().request({ method: 'personal_sign', params: [toHex(new TextEncoder().encode(message)), from] });
}

// Send a ready-made Sepolia transaction from the server (grant, direct write, revoke).
export async function sendSepolia(from, tx) {
  await useChain(SEPOLIA);
  return eth().request({ method: 'eth_sendTransaction', params: [{ from, to: tx.to, data: tx.data, value: tx.value ?? '0x0' }] });
}

export function short(address) {
  return address ? `${address.slice(0, 6)}…${address.slice(-4)}` : '';
}

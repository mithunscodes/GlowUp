import { test } from 'node:test';
import assert from 'node:assert/strict';
import { short, HEDERA_TESTNET, SEPOLIA } from '../src/wallet.js';

test('addresses are shortened to their first 6 and last 4 characters', () => {
  assert.equal(short('0x7a7F6Ad614c092D8573073035A2f8C6Ad312Ca73'), '0x7a7F…Ca73');
  assert.equal(short(''), '');
  assert.equal(short(undefined), '');
});

test('the wallet asks for the right chains: Hedera testnet (296) to pay, Sepolia for ENS', () => {
  assert.equal(Number(HEDERA_TESTNET.chainId), 296);
  assert.equal(HEDERA_TESTNET.nativeCurrency.symbol, 'HBAR');
  assert.equal(HEDERA_TESTNET.nativeCurrency.decimals, 18, 'MetaMask counts HBAR in 18 decimals over JSON-RPC');
  assert.equal(Number(SEPOLIA.chainId), 11155111);
});

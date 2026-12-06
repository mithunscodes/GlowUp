import { test } from 'node:test';
import assert from 'node:assert/strict';
import { walletMessage } from '../src/wallet-errors.js';

test('a cancelled request says nothing was sent', () => {
  assert.match(walletMessage({ code: 4001, message: 'User rejected the request.' }), /cancelled.*Nothing was sent/);
  assert.match(walletMessage(new Error('MetaMask Tx Signature: User denied transaction signature.')), /cancelled/);
});

test('a pending request points at MetaMask', () => {
  assert.match(walletMessage({ code: -32002, message: 'Request already pending' }), /already waiting/);
});

test('a nested code is read too', () => {
  assert.match(walletMessage({ message: 'x', data: { originalError: { code: 4001 } } }), /cancelled/);
});

test('low balance is explained', () => {
  assert.match(walletMessage({ code: -32000, message: 'insufficient funds for gas * price + value' }), /enough to pay/);
});

test('other errors keep their own text', () => {
  assert.equal(walletMessage(new Error('Payment not found')), 'Payment not found');
  assert.equal(walletMessage(undefined), 'The wallet returned an error.');
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decodeFunctionData, keccak256, stringToHex } from 'viem';
import { abi, dnsEncode, ROLE_SET_TEXT } from '../ens.js';
import { grantTx, revokeTx, directWriteTx, checkKeys, setterFor } from '../ens-tx.js';

const RESOLVER = '0xd6EB7Af9Db27F1B8203FAC4b2f1b334C01c972DD';
const WRITER = '0x7a7F6Ad614c092D8573073035A2f8C6Ad312Ca73';
const inner = (tx) => decodeFunctionData({ abi: abi.resolver, data: tx.data }).args[0].map((d) => decodeFunctionData({ abi: abi.resolver, data: d }));

test('refuses endpoint, url, payment and address keys', () => {
  assert.throws(() => checkKeys(['description', 'url']), /never writes url/);
  assert.throws(() => checkKeys(['agent-endpoint[a2a]']), /never writes/);
  assert.throws(() => checkKeys([]), /No records/);
  assert.deepEqual(checkKeys(['description', 'description', ' class ']), ['description', 'class']);
});

test('grant is one multicall of per-key setter roles for Glow-Up', () => {
  const { keys, tx } = grantTx({ resolver: RESOLVER, keys: ['description', 'agent-context'], writer: WRITER });
  assert.deepEqual(keys, ['description', 'agent-context']);
  assert.equal(tx.to, RESOLVER);
  assert.equal(tx.chainId, 11155111);
  const calls = inner(tx);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].functionName, 'grantSetterRoles');
  assert.equal(calls[0].args[0], setterFor('description'));
  assert.equal(calls[0].args[1], WRITER);
  const setter = decodeFunctionData({ abi: abi.resolver, data: calls[1].args[0] });
  assert.equal(setter.functionName, 'setText');
  assert.equal(setter.args[1], 'agent-context');
});

test('revoke removes the text role for each key', () => {
  const calls = inner(revokeTx({ resolver: RESOLVER, keys: ['description'], writer: WRITER }).tx);
  assert.equal(calls[0].functionName, 'revokeRoles');
  assert.equal(calls[0].args[0], BigInt(keccak256(stringToHex('description'))));
  assert.equal(calls[0].args[1], ROLE_SET_TEXT);
  assert.equal(calls[0].args[2], WRITER);
});

test('revoke defaults to every key Glow-Up could have been granted', () => {
  assert.equal(inner(revokeTx({ resolver: RESOLVER, writer: WRITER }).tx).length, 6);
});

test('direct write sets each text record on the name', () => {
  const tx = directWriteTx({ name: 'haikusmith.eth', resolver: RESOLVER, fields: { description: 'Writes haiku.', class: 'Agent' } });
  const calls = inner(tx);
  assert.deepEqual(calls.map((c) => c.args), [[dnsEncode('haikusmith.eth'), 'description', 'Writes haiku.'], [dnsEncode('haikusmith.eth'), 'class', 'Agent']]);
});

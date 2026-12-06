// Build the Sepolia transactions the owner signs in MetaMask: the narrow grant
// that lets Glow-Up set a few text records, its revoke, and a direct write.
// Glow-Up only ever asks for keys that isWritableKey allows.
import { encodeFunctionData, keccak256, stringToHex } from 'viem';
import { abi, dnsEncode, ROLE_SET_TEXT } from './ens.js';
import { WRITABLE_KEYS, isWritableKey } from '../interview/records.js';
import { SEPOLIA } from './config.js';

export function checkKeys(keys) {
  const list = [...new Set(keys.map((k) => String(k).trim()).filter(Boolean))];
  if (!list.length) throw new Error('No records to write');
  const bad = list.filter((k) => !isWritableKey(k));
  if (bad.length) throw new Error(`Glow-Up never writes ${bad.join(', ')}`);
  return list;
}

const multicallTx = (resolver, calls) => ({
  to: resolver,
  data: encodeFunctionData({ abi: abi.resolver, functionName: 'multicall', args: [calls] }),
  chainId: SEPOLIA.chainId,
});

// The resolver reads only the key out of a setter call, so the name part is empty.
export function setterFor(key) {
  return encodeFunctionData({ abi: abi.resolver, functionName: 'setText', args: ['0x', key, ''] });
}

export function textResource(key) {
  return BigInt(keccak256(stringToHex(key)));
}

export function grantTx({ resolver, keys, writer }) {
  const list = checkKeys(keys);
  const calls = list.map((key) => encodeFunctionData({ abi: abi.resolver, functionName: 'grantSetterRoles', args: [setterFor(key), writer] }));
  return { keys: list, tx: multicallTx(resolver, calls) };
}

export function revokeTx({ resolver, keys = WRITABLE_KEYS, writer }) {
  const list = checkKeys(keys);
  const calls = list.map((key) => encodeFunctionData({ abi: abi.resolver, functionName: 'revokeRoles', args: [textResource(key), ROLE_SET_TEXT, writer] }));
  return { keys: list, tx: multicallTx(resolver, calls) };
}

export function writeCalls({ name, fields }) {
  checkKeys(Object.keys(fields));
  const node = dnsEncode(name);
  return Object.entries(fields).map(([key, value]) => encodeFunctionData({ abi: abi.resolver, functionName: 'setText', args: [node, key, String(value)] }));
}

export function directWriteTx({ name, resolver, fields }) {
  return multicallTx(resolver, writeCalls({ name, fields }));
}

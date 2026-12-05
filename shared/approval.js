// The message an owner signs to approve a profile. The website and the server
// must build it the same way, so both import this file.
import { keccak256, toBytes } from 'viem';

function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export function fieldsHash(fields) {
  return keccak256(toBytes(canonical(fields)));
}

export function approvalMessage({ jobId, name, fields }) {
  return `Glow-Up approve ${jobId} ${name} ${fieldsHash(fields)}`;
}

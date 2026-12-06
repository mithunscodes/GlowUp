// The checks behind scripts/verify-profile.mjs, as one pure function so they can
// be tested: given what was read from ENS, the HCS topic and Sepolia, say what
// holds. Each check is { ok: true|false|null, text }; null means "can't tell".
import { parseAgentContext } from '../interview/parse-profile.js';
import { contextHash } from './hcs.js';

export function judgeProfile({ name, records = {}, topic, account, messages = [], write }) {
  const checks = [];
  const add = (ok, text) => checks.push({ ok, text });
  const profile = parseAgentContext(records['agent-context']);
  if (!profile) {
    add(false, `${name} has no Glow-Up profile in its agent-context record`);
    return { checks, ok: false };
  }
  add(true, `profile on ENS: ${profile.lines.length} lines, ${profile.verified} Verified, updated ${profile.updated ?? '?'}`);

  if (!topic?.submit_key) add(false, 'the topic has no submit key: anyone could post receipts to it');
  else if (account?.key?.key && topic.submit_key.key === account.key.key) add(true, "only Glow-Up's account can post to the topic (its key is the topic's submit key)");
  else add(false, "the topic's submit key is not Glow-Up's account key");

  const receipt = messages.filter((m) => m.type === 'job' && m.name === name && ['written', 'approved'].includes(m.stage ?? 'written')).at(-1);
  if (!receipt) {
    add(false, `no receipt on the topic says Glow-Up wrote ${name}`);
    return { checks, ok: false };
  }
  add(true, `receipt: HCS message ${receipt.sequence} (${receipt.stage ?? 'written'}, ${receipt.at})`);

  const live = contextHash(records['agent-context']);
  if (!receipt.contextHash) add(null, 'this receipt is older than profile fingerprints: the content cannot be compared');
  else if (receipt.contextHash === live) add(true, `fingerprint matches: the profile on ENS is exactly what Glow-Up wrote (${live})`);
  else add(false, `fingerprint differs: the profile was changed after Glow-Up wrote it (receipt ${receipt.contextHash}, live ${live})`);

  if (write) {
    add(write.status === 'success', write.status === 'success' ? `write transaction succeeded in block ${write.block}` : 'write transaction failed');
    if (write.resolver && write.to?.toLowerCase() === write.resolver.toLowerCase()) add(true, `it wrote to ${name}'s current resolver ${write.resolver}${write.genuine ? ' (a genuine ENSv2 PermissionedResolver)' : ''}`);
    else add(null, `it wrote to ${write.to}; ${name}'s resolver is now ${write.resolver ?? 'unset'}`);
  } else if (receipt.writeTx == null) {
    add(null, 'no write transaction in the receipt (the owner sent the write themselves)');
  }
  return { checks, receipt, ok: checks.every((c) => c.ok !== false) };
}

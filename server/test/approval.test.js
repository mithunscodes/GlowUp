import { test } from 'node:test';
import assert from 'node:assert/strict';
import { verifyMessage } from 'viem';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { verifyApproval } from '../approval.js';
import { approvalMessage } from '../../shared/approval.js';

const client = { verifyMessage };
const owner = privateKeyToAccount(generatePrivateKey());
const stranger = privateKeyToAccount(generatePrivateKey());
const fields = { description: 'Writes a haiku about any topic.', class: 'Agent' };
const base = { client, jobId: 'job1', name: 'haikusmith.eth', fields, owner: owner.address, signer: owner.address };

test('accepts the owner signing exactly these records', async () => {
  const signature = await owner.signMessage({ message: approvalMessage({ jobId: 'job1', name: 'haikusmith.eth', fields }) });
  assert.equal((await verifyApproval({ ...base, signature })).ok, true);
});

test('rejects edited records, a stranger, and forbidden keys', async () => {
  const signature = await owner.signMessage({ message: approvalMessage({ jobId: 'job1', name: 'haikusmith.eth', fields }) });
  let out = await verifyApproval({ ...base, signature, fields: { ...fields, description: 'Changed after signing' } });
  assert.match(out.error, /does not match/);
  const other = await stranger.signMessage({ message: approvalMessage({ jobId: 'job1', name: 'haikusmith.eth', fields }) });
  out = await verifyApproval({ ...base, signature: other, signer: stranger.address });
  assert.match(out.error, /Only the owner/);
  out = await verifyApproval({ ...base, signature, fields: { url: 'https://evil.example' } });
  assert.match(out.error, /not allowed to write url/);
});

test('rejects a signature for another job', async () => {
  const signature = await owner.signMessage({ message: approvalMessage({ jobId: 'job2', name: 'haikusmith.eth', fields }) });
  assert.equal((await verifyApproval({ ...base, signature })).ok, false);
});

test('rejects an approval with nothing to write', async () => {
  const signature = await owner.signMessage({ message: approvalMessage({ jobId: 'job1', name: 'haikusmith.eth', fields: {} }) });
  let out = await verifyApproval({ ...base, signature, fields: {} });
  assert.match(out.error, /no records/);
  out = await verifyApproval({ ...base, signature, fields: { description: '  ', class: '' } });
  assert.match(out.error, /nothing to write/);
});

test('the signed fingerprint ignores key order but not values, nesting or types', async () => {
  const { fieldsHash, approvalMessage } = await import('../../shared/approval.js');
  const a = fieldsHash({ description: 'Writes haiku', class: 'Agent' });
  assert.equal(fieldsHash({ class: 'Agent', description: 'Writes haiku' }), a);
  assert.notEqual(fieldsHash({ class: 'Agent', description: 'Writes haiku.' }), a);
  assert.notEqual(fieldsHash({ n: '1' }), fieldsHash({ n: 1 }));
  assert.notEqual(fieldsHash({ a: { b: 'c' } }), fieldsHash({ 'a.b': 'c' }));
  assert.match(approvalMessage({ jobId: 'j1', name: 'x.eth', fields: { class: 'Agent' } }), /^Glow-Up approve j1 x\.eth 0x[0-9a-f]{64}$/);
});

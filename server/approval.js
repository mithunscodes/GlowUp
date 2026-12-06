// Check that the name's owner approved exactly these records for this job.
// publicClient.verifyMessage also handles smart-contract wallets (ERC-1271/6492).
import { getAddress, isAddress, isHex } from 'viem';
import { approvalMessage } from '../shared/approval.js';
import { checkRecords } from '../interview/records.js';

export async function verifyApproval({ client, jobId, name, fields, signature, signer, owner }) {
  if (!fields || typeof fields !== 'object' || Array.isArray(fields)) return { ok: false, error: 'Missing the records to write' };
  if (!Object.keys(fields).length) return { ok: false, error: 'There are no records to write' };
  if (Object.values(fields).every((v) => typeof v === 'string' && !v.trim())) return { ok: false, error: 'Every record is empty: there is nothing to write' };
  const problems = checkRecords(fields);
  if (problems.length) return { ok: false, error: `Can't write these records: ${problems.join('; ')}` };
  if (!isHex(signature)) return { ok: false, error: 'Missing the approval signature' };
  if (!isAddress(signer ?? '')) return { ok: false, error: 'Missing the signing address' };
  if (!owner || getAddress(signer) !== getAddress(owner)) return { ok: false, error: 'Only the owner of the name can approve it' };
  const message = approvalMessage({ jobId, name, fields });
  const valid = await client.verifyMessage({ address: getAddress(owner), message, signature }).catch(() => false);
  return valid ? { ok: true, message } : { ok: false, error: 'The signature does not match these records' };
}

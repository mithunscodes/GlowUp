// Glow-Up's public job ledger: one message per job on a Hedera Consensus Service
// topic that only Glow-Up's key can post to. Anyone can read it on HashScan.
import { Client, PrivateKey, AccountId, TopicMessageSubmitTransaction } from '@hashgraph/sdk';
import { HEDERA } from './config.js';

export const RECEIPT_VERSION = 1;

// Keep receipts small and free of personal data: addresses, names, hashes, amounts.
// stage: 'drafted' once paid and interviewed (revenue and test-call cost are final),
// 'written' once Glow-Up wrote it, or 'approved' when the owner sends the write themselves. The ledger keeps the latest receipt per job.
export function jobReceipt(job, { now = new Date(), stage = 'written' } = {}) {
  return {
    v: RECEIPT_VERSION,
    type: 'job',
    stage,
    via: job.via ?? 'web',
    at: now.toISOString(),
    job: job.id,
    name: job.name,
    payer: job.payment?.payer ?? null,
    paymentTx: job.payment?.txHash ?? null,
    revenueHbar: job.payment?.amountHbar ?? '0',
    costs: {
      testCallHbar: job.costs?.testCallHbar ?? '0',
      modelUsd: job.costs?.modelUsd ?? '0',
      sepoliaGasEth: job.costs?.sepoliaGasEth ?? '0',
    },
    team: !!job.team,
    sources: (job.draft?.sources ?? []).map((s) => ({ id: s.id, label: s.label, origin: s.origin })),
    records: Object.keys(job.written ?? {}),
    writeTx: job.writeTx ?? null,
    mode: job.mode ?? null,
  };
}

export function makeHcs({ accountId, privateKey, topicId, client }) {
  if (!topicId) throw new Error('Missing HCS_TOPIC_ID');
  const hc = client ?? Client.forTestnet().setOperator(
    AccountId.fromString(accountId),
    PrivateKey.fromStringECDSA(String(privateKey).replace(/^0x/, '')),
  );

  async function submit(message) {
    const text = typeof message === 'string' ? message : JSON.stringify(message);
    const tx = await new TopicMessageSubmitTransaction().setTopicId(topicId).setMessage(text).execute(hc);
    const receipt = await tx.getReceipt(hc);
    const sequence = Number(receipt.topicSequenceNumber);
    return {
      sequence,
      txId: tx.transactionId.toString(),
      ref: `hcs:${topicId}/${sequence}`,
      link: `${HEDERA.hashscan}/topic/${topicId}/message/${sequence}`,
    };
  }

  return { topicId, submit, close: () => hc.close?.() };
}

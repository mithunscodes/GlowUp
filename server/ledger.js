// The ledger page: read Glow-Up's HCS topic from the public mirror node and add
// up revenue, costs and margin. The numbers come only from posted receipts.
import { HEDERA } from './config.js';
import { hbarToTinybar, tinybarToHbar } from './hedera.js';

export function decodeMessage(m) {
  try {
    return { ...JSON.parse(Buffer.from(m.message, 'base64').toString('utf8')), sequence: m.sequence_number, consensusAt: m.consensus_timestamp };
  } catch {
    return null; // not JSON: skip it
  }
}

export async function readTopic({ mirror, topicId, max = 1000 }) {
  const out = [];
  let path = `/api/v1/topics/${topicId}/messages?limit=100&order=asc`;
  while (path && out.length < max) {
    const page = await mirror(path);
    if (!page) break;
    for (const m of page.messages ?? []) {
      const msg = decodeMessage(m);
      if (msg) out.push(msg);
    }
    path = page.links?.next ?? null;
  }
  return out;
}

const tb = (hbar) => { try { return hbarToTinybar(hbar ?? '0'); } catch { return 0n; } };

export function summarize(messages, { topicId, team = [] } = {}) {
  const teamSet = new Set(team);
  const jobs = messages.filter((m) => m.type === 'job').map((m) => {
    const isTeam = m.team || teamSet.has(m.payer);
    const revenue = isTeam ? 0n : tb(m.revenueHbar);
    const costs = tb(m.costs?.testCallHbar);
    const links = [];
    if (m.paymentTx) links.push({ label: 'payment', href: `${HEDERA.hashscan}/transaction/${m.paymentTx}` });
    links.push({ label: 'HCS', href: `${HEDERA.hashscan}/topic/${topicId}/message/${m.sequence}` });
    if (m.writeTx) links.push({ label: 'ENS write', href: `https://sepolia.etherscan.io/tx/${m.writeTx}` });
    return {
      at: Date.parse(m.at) || Math.round(Number(m.consensusAt) * 1000),
      name: m.name, payer: m.payer, team: !!isTeam,
      revenueHbar: tinybarToHbar(revenue), costsHbar: tinybarToHbar(costs),
      modelUsd: m.costs?.modelUsd ?? '0', sepoliaGasEth: m.costs?.sepoliaGasEth ?? '0',
      links, _rev: revenue, _cost: costs,
    };
  });
  const revenue = jobs.reduce((n, j) => n + j._rev, 0n);
  const costs = jobs.reduce((n, j) => n + j._cost, 0n);
  const margin = revenue - costs;
  const outsidePayers = new Set(jobs.filter((j) => !j.team && j._rev > 0n).map((j) => j.payer)).size;
  const modelUsd = jobs.reduce((n, j) => n + Number(j.modelUsd || 0), 0);
  return {
    revenueHbar: tinybarToHbar(revenue),
    costsHbar: tinybarToHbar(costs),
    marginHbar: margin < 0n ? `-${tinybarToHbar(-margin)}` : tinybarToHbar(margin),
    modelUsd: modelUsd.toFixed(2),
    outsidePayers,
    topicLink: `${HEDERA.hashscan}/topic/${topicId}`,
    jobs: jobs.reverse().map(({ _rev, _cost, ...j }) => j),
  };
}

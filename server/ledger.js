// The ledger page: read Glow-Up's HCS topic from the public mirror node and add
// up revenue, costs and margin. The numbers come only from posted receipts.
import { HEDERA } from './config.js';
import { hbarToTinybar, tinybarToHbar, hashscanTx } from './hedera.js';

export function decodeMessage(m) {
  try {
    return { ...JSON.parse(Buffer.from(m.message, 'base64').toString('utf8')), sequence: m.sequence_number, consensusAt: m.consensus_timestamp };
  } catch {
    return null; // not JSON: skip it
  }
}

// Reads the topic in order. `after` skips messages up to that sequence number.
export async function readTopic({ mirror, topicId, max = 1000, after = 0, onRaw }) {
  const out = [];
  let path = `/api/v1/topics/${topicId}/messages?limit=100&order=asc${after > 0 ? `&sequencenumber=gt:${after}` : ''}`;
  while (path && out.length < max) {
    const page = await mirror(path);
    if (!page) break;
    for (const m of page.messages ?? []) {
      onRaw?.(m);
      const msg = decodeMessage(m);
      if (msg) out.push(msg);
    }
    path = page.links?.next ?? null;
  }
  return out;
}

// Keeps what it has read and asks the mirror node only for newer messages,
// so refreshing the ledger costs one request instead of re-reading the topic.
export function makeTopicReader({ mirror, topicId, max = 10_000 }) {
  let messages = [];
  let last = 0;
  return async function read() {
    // Move the position only once the whole read worked: a failure halfway
    // must not skip the messages it had already seen.
    let seen = last;
    const fresh = await readTopic({ mirror, topicId, after: last, max: max - messages.length, onRaw: (m) => { seen = Math.max(seen, Number(m.sequence_number) || 0); } });
    messages = messages.concat(fresh);
    last = seen;
    return messages;
  };
}

const tb = (hbar) => { try { return hbarToTinybar(hbar ?? '0'); } catch { return 0n; } };

export function summarize(messages, { topicId, team = [] } = {}) {
  const teamSet = new Set(team);
  // A job can post twice (drafted, then written): keep its latest receipt.
  const latest = new Map();
  for (const m of messages.filter((x) => x.type === 'job')) {
    const key = m.job ?? `seq:${m.sequence}`;
    const prev = latest.get(key);
    if (!prev || (m.sequence ?? 0) > (prev.sequence ?? 0)) latest.set(key, m);
  }
  const jobs = [...latest.values()].sort((a, b) => (a.sequence ?? 0) - (b.sequence ?? 0)).map((m) => {
    const isTeam = m.team || teamSet.has(m.payer);
    const revenue = isTeam ? 0n : tb(m.revenueHbar);
    const costs = tb(m.costs?.testCallHbar);
    const links = [];
    if (m.paymentTx) links.push({ label: 'payment', href: hashscanTx(m.paymentTx) });
    links.push({ label: 'HCS', href: `${HEDERA.hashscan}/topic/${topicId}/message/${m.sequence}` });
    if (m.writeTx) links.push({ label: 'ENS write', href: `https://sepolia.etherscan.io/tx/${m.writeTx}` });
    return {
      at: Date.parse(m.at) || Math.round(Number(m.consensusAt) * 1000),
      name: m.name, payer: m.payer, team: !!isTeam,
      stage: m.stage ?? 'written', via: m.via ?? 'web', contextHash: m.contextHash ?? null,
      revenueHbar: tinybarToHbar(revenue), costsHbar: tinybarToHbar(costs),
      modelUsd: m.costs?.modelUsd ?? '0', sepoliaGasEth: m.costs?.sepoliaGasEth ?? '0',
      links, _rev: revenue, _cost: costs,
    };
  });
  const revenue = jobs.reduce((n, j) => n + j._rev, 0n);
  const costs = jobs.reduce((n, j) => n + j._cost, 0n);
  const margin = revenue - costs;
  const outsidePayers = new Set(jobs.filter((j) => !j.team && j._rev > 0n).map((j) => j.payer)).size;
  const teamJobs = jobs.filter((j) => j.team).length;
  const agentJobs = jobs.filter((j) => j.via === 'x402').length;
  const modelUsd = jobs.reduce((n, j) => n + Number(j.modelUsd || 0), 0);
  return {
    revenueHbar: tinybarToHbar(revenue),
    costsHbar: tinybarToHbar(costs),
    marginHbar: margin < 0n ? `-${tinybarToHbar(-margin)}` : tinybarToHbar(margin),
    modelUsd: modelUsd.toFixed(2),
    outsidePayers,
    outsideJobs: jobs.length - teamJobs,
    teamJobs,
    agentJobs,
    topicLink: `${HEDERA.hashscan}/topic/${topicId}`,
    jobs: jobs.reverse().map(({ _rev, _cost, ...j }) => j),
  };
}

// Caches the ledger for `ttl` ms. Requests that arrive while it is being read
// share one read. If the mirror node fails, the last good ledger is served,
// marked stale, until a read succeeds again. Works for any slow read.
export function cachedLedger(load, { ttl = 15_000, now = Date.now } = {}) {
  let value = null, at = 0, inflight = null;
  return async function ledger() {
    if (value && now() - at < ttl) return value;
    inflight ??= (async () => {
      try {
        value = await load();
        at = now();
        return value;
      } catch (err) {
        if (value) return Array.isArray(value) ? value : { ...value, stale: true, staleSince: at };
        throw err;
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  };
}

// Gather what is known about an agent, most reliable source first.
// Every source gets an id and a label; the draft may only use facts that a
// source states word for word.
import { formatUnits } from 'viem';
import { sanitize, stripHtml } from './sanitize.js';
import { READ_KEYS } from './records.js';
import { parseAgentContext } from './parse-profile.js';

export const LABELS = {
  verified: 'Verified',          // Glow-Up tested it (paid test call)
  agent: 'From the agent',       // the agent's own card or 402 reply
  records: 'From the agent',     // records already on the name
  owner: 'Owner says',           // owner's answers
  site: 'From README or website',
};
export const LABEL_RANK = ['verified', 'agent', 'records', 'owner', 'site'];

function add(list, { kind, title, raw, origin }) {
  const { text, removed } = sanitize(raw);
  if (!text) return;
  list.push({ id: `S${list.length + 1}`, kind, label: LABELS[kind], title, origin, text, removed });
}

export function cardToText(card) {
  if (!card || typeof card !== 'object') return '';
  const lines = [];
  if (card.name) lines.push(`Name: ${card.name}`);
  if (card.description) lines.push(`Description: ${card.description}`);
  if (card.version) lines.push(`Version: ${card.version}`);
  if (card.provider?.organization) lines.push(`Provider: ${card.provider.organization}`);
  for (const i of card.supportedInterfaces ?? []) if (i?.url) lines.push(`Interface: ${i.protocolBinding ?? ''} ${i.url}`.trim());
  if (card.url) lines.push(`Interface: ${card.url}`);
  const caps = Object.entries(card.capabilities ?? {}).filter(([, v]) => v === true).map(([k]) => k);
  if (caps.length) lines.push(`Capabilities: ${caps.join(', ')}`);
  for (const s of card.skills ?? []) {
    lines.push(`Skill: ${s.name ?? s.id ?? 'unnamed'}${s.description ? ` - ${s.description}` : ''}`);
    if (s.tags?.length) lines.push(`Skill tags: ${s.tags.join(', ')}`);
    for (const ex of (s.examples ?? []).slice(0, 3)) lines.push(`Skill example: ${ex}`);
  }
  return lines.join('\n');
}

// Read the price an x402 endpoint asks for. v2 puts it in the PAYMENT-REQUIRED
// header (base64 JSON); v1 put it in the body.
export function parse402(res) {
  let body = null;
  const header = res.headers?.get?.('payment-required');
  if (header) {
    try { body = JSON.parse(Buffer.from(header, 'base64').toString('utf8')); } catch { /* fall through */ }
  }
  if (!body) {
    try { body = JSON.parse(res.text); } catch { return null; }
  }
  const accepts = Array.isArray(body?.accepts) ? body.accepts : [];
  if (!accepts.length) return null;
  return accepts.slice(0, 4).map((a) => ({
    scheme: a.scheme,
    network: a.network,
    amount: a.amount ?? a.maxAmountRequired,
    asset: a.asset,
    payTo: a.payTo,
    description: a.description ?? body.resource?.description,
  }));
}

// Known tokens, so a price reads as money rather than base units of an asset id.
const TOKENS = {
  'hedera:testnet': { '0.0.0': ['HBAR', 8], '0.0.429274': ['USDC', 6] },
  'hedera:mainnet': { '0.0.0': ['HBAR', 8], '0.0.456858': ['USDC', 6] },
};
const NETWORKS = { 'hedera:testnet': 'Hedera testnet', 'hedera:mainnet': 'Hedera' };

// One offer's price in plain words, such as "0.02 HBAR", or null if the token is unknown.
export function plainPrice(offer) {
  const token = TOKENS[offer?.network]?.[offer?.asset];
  if (!token || !/^\d+$/.test(String(offer.amount ?? ''))) return null;
  return `${formatUnits(BigInt(offer.amount), token[1])} ${token[0]}`;
}

// Written the way a profile would say it, so a line can quote the price word for word:
// "Price: 0.02 HBAR per request, paid on Hedera testnet." No base units, asset or network ids.
export function priceToText(offers) {
  return offers.map((o) => {
    const price = plainPrice(o);
    if (!price) return '';
    const where = NETWORKS[o.network] ? `, paid on ${NETWORKS[o.network]}` : '';
    return `Price: ${price} per request${where}.${o.description ? ` Service: ${o.description}` : ''}`;
  }).filter(Boolean).join('\n');
}

function githubReadme(value) {
  const m = String(value).match(/^(?:https?:\/\/github\.com\/)?([A-Za-z0-9-]+)\/([A-Za-z0-9_.-]+?)(?:\.git)?\/?$/);
  return m ? `https://raw.githubusercontent.com/${m[1]}/${m[2]}/HEAD/README.md` : null;
}

function cardUrls(records) {
  const urls = new Set();
  for (const key of ['agent-endpoint[a2a]', 'url', 'agent-endpoint[web]']) {
    const v = records[key];
    if (!v) continue;
    try {
      const u = new URL(v);
      if (u.pathname.endsWith('.json')) urls.add(u.toString());
      urls.add(`${u.origin}/.well-known/agent-card.json`);
    } catch { /* not a link */ }
  }
  return [...urls].slice(0, 3);
}

/**
 * @param {object} p
 * @param {string} p.name ENS name
 * @param {(name: string, keys: string[]) => Promise<Record<string,string>>} p.readRecords
 * @param {Function} p.safeFetch from makeSafeFetch()
 * @param {{what?:string, who?:string, hire?:string}} [p.ownerAnswers]
 * @param {{ok:boolean, endpoint?:string, amount?:string, txId?:string, reply?:string}} [p.paidTest] result of Glow-Up's paid test call
 */
export async function gatherSources({ name, readRecords, safeFetch, ownerAnswers, paidTest }) {
  const sources = [];
  const notes = [];
  let payment = null; // { endpoint, offers } from the first 402 reply, for the paid test call

  if (paidTest?.ok) {
    add(sources, {
      kind: 'verified',
      title: 'Glow-Up paid test call',
      origin: paidTest.endpoint,
      // Only what Glow-Up saw for itself. The agent wrote its reply, so the
      // reply is a separate source below and can never back a Verified line.
      raw: [
        `Glow-Up paid ${paidTest.amount ?? 'the posted price'} for a test call and got a working reply.`,
        paidTest.txId ? `Payment transaction: ${paidTest.txId}` : '',
      ].filter(Boolean).join('\n'),
    });
    if (paidTest.reply) {
      add(sources, {
        kind: 'agent',
        title: "Its reply to Glow-Up's test call",
        origin: paidTest.endpoint,
        raw: String(paidTest.reply).slice(0, 1500),
      });
    }
  }

  let recordsRead = true;
  const records = (await readRecords(name, READ_KEYS).catch((e) => { recordsRead = false; notes.push(`could not read records: ${e.message}`); return {}; })) ?? {};
  // Glow-Up's own earlier profile is not evidence about the agent: quoting it
  // would only repeat Glow-Up. Leave it out, and its job reference too.
  // The same goes for a description that is still the one Glow-Up wrote.
  const own = parseAgentContext(records['agent-context']);
  const ownWords = (k, v) => own && (k === 'agent-context' || (k === 'description' && String(v).trim() === String(own.description ?? '').trim()));
  const recordLines = Object.entries(records)
    .filter(([k, v]) => v && k !== 'avatar' && k !== 'header' && k !== 'glowup' && !ownWords(k, v))
    .map(([k, v]) => `${k}: ${v}`);
  if (recordLines.length) add(sources, { kind: 'records', title: `ENS records on ${name}`, origin: name, raw: recordLines.join('\n') });

  // The agent's own card.
  const probeTargets = new Set();
  for (const url of cardUrls(records)) {
    try {
      const res = await safeFetch(url, { headers: { accept: 'application/json' } });
      if (res.status !== 200) continue;
      const card = JSON.parse(res.text);
      const text = cardToText(card);
      if (!text) continue;
      add(sources, { kind: 'agent', title: 'Agent card', origin: res.url, raw: text });
      for (const i of card.supportedInterfaces ?? []) if (i?.url) probeTargets.add(i.url);
      if (card.url) probeTargets.add(card.url);
      break;
    } catch (e) {
      notes.push(`agent card ${url}: ${e.message}`);
    }
  }

  // The price its endpoint asks for (a 402 reply is free to read).
  for (const key of ['agent-endpoint[web]', 'agent-endpoint[mcp]']) if (records[key]) probeTargets.add(records[key]);
  for (const url of [...probeTargets].slice(0, 3)) {
    try {
      const res = await safeFetch(url, { headers: { accept: 'application/json' } });
      if (res.status !== 402) continue;
      const offers = parse402(res);
      if (offers) {
        payment = { endpoint: url, offers };
        // The endpoint itself stays in `origin`: hosting details don't belong in a profile.
        const price = priceToText(offers);
        add(sources, { kind: 'agent', title: 'Price from its payment reply', origin: url, raw: `Paid over x402: ask it for work and it replies with its price.${price ? `\n${price}` : ''}` });
        break;
      }
    } catch (e) {
      notes.push(`endpoint ${url}: ${e.message}`);
    }
  }

  // README and website.
  const readme = records['com.github'] ? githubReadme(records['com.github']) : null;
  for (const [url, title] of [[readme, 'README'], [records.url, 'Website']]) {
    if (!url) continue;
    try {
      const res = await safeFetch(url);
      if (res.status !== 200) continue;
      add(sources, { kind: 'site', title, origin: res.url, raw: title === 'Website' ? stripHtml(res.text) : res.text });
    } catch (e) {
      notes.push(`${title.toLowerCase()} ${url}: ${e.message}`);
    }
  }

  if (ownerAnswers) {
    const raw = [
      ownerAnswers.what && `What it does: ${ownerAnswers.what}`,
      ownerAnswers.who && `Who it is for: ${ownerAnswers.who}`,
      ownerAnswers.hire && `How to hire it and the price: ${ownerAnswers.hire}`,
    ].filter(Boolean).join('\n');
    if (raw) add(sources, { kind: 'owner', title: "Owner's answers", origin: 'owner', raw });
  }

  const removed = sources.flatMap((s) => s.removed.map((r) => ({ source: s.id, text: r })));
  return { sources, records, recordsRead, notes, removed, payment };
}

// Thin means the draft would be mostly guesswork: ask the owner the three questions first.
export function isThin(sources) {
  const strong = sources.filter((s) => s.kind !== 'records');
  const chars = sources.reduce((n, s) => n + s.text.length, 0);
  return strong.length === 0 && chars < 200;
}

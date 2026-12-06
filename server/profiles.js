// Glow-Up profiles as data, for agents choosing whom to hire: one profile, and
// the directory of every name Glow-Up has written. Read live from ENS, but only
// trusted when Glow-Up's own public ledger (an HCS topic only Glow-Up can post to)
// shows it wrote the name, and flagged when the profile changed since.
import { parseAgentContext } from '../interview/parse-profile.js';
import { contextHash } from './hcs.js';
import { cachedLedger } from './ledger.js';
import { cleanName } from './names.js';

const WROTE = new Set(['written', 'approved']);

// The avatar record, passed on only when it is safe as an image's src: a data:
// URI of an SVG, PNG, JPEG or WebP image, or an https URL. Anything else is null.
// Pages must only ever use it as an <img> src, never inline an SVG into the page.
export function safeAvatar(value) {
  if (typeof value !== 'string' || value.length > 100_000) return null;
  const v = value.trim();
  if (/^data:image\/(svg\+xml|png|jpeg|webp)(;base64)?,[A-Za-z0-9+/=%._~-]*$/.test(v)) return v;
  if (/^https:\/\/[^\s"'<>`\\]+$/.test(v)) return v;
  return null;
}

export function makeProfiles({ readRecords, ledger, latestReceipt = () => null }) {
  // Glow-Up's own record of writing this name: the newest written job on the
  // public ledger (newest first), or a finished job on this server.
  async function proofOfWrite(name, book) {
    try {
      book ??= await ledger();
    } catch {
      book = null;
    }
    const row = (book?.jobs ?? []).find((j) => j.name === name && WROTE.has(j.stage ?? 'written'));
    if (row) return { receipt: row.links?.find((l) => l.label === 'HCS')?.href ?? null, contextHash: row.contextHash ?? null };
    const local = latestReceipt(name);
    return local ? { receipt: local, contextHash: null } : null;
  }

  // true: the live agent-context is exactly what Glow-Up wrote; false: it was
  // changed since; null: the receipt is older than this check.
  const matches = (proof, context) => (proof.contextHash ? proof.contextHash === contextHash(context) : null);

  // The directory rows, cached for a minute; requests at the same time share one build.
  const directoryRows = cachedLedger(async () => {
    const book = await ledger();
    const names = [...new Set((book?.jobs ?? [])
      .filter((j) => WROTE.has(j.stage ?? 'written') && cleanName(j.name ?? ''))
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
      .map((j) => cleanName(j.name)))].slice(0, 50);
    const rows = await mapLimit(names, 8, async (name) => {
      try {
        const records = await readRecords(name);
        const profile = parseAgentContext(records?.['agent-context']);
        if (!profile) return null;
        // Leave out profiles edited since Glow-Up wrote them: their labels can't be trusted.
        const proof = await proofOfWrite(name, book);
        if (!proof || matches(proof, records['agent-context']) === false) return null;
        const price = profile.lines.find((l) => l.section === 'price')?.text ?? null;
        const text = [name, profile.description, ...profile.lines.map((l) => l.text)].join('\n').toLowerCase();
        return { name, description: profile.description ?? null, avatar: safeAvatar(records.avatar), class: records.class ?? null, verified: profile.verified, lines: profile.lines.length, price, updated: profile.updated ?? null, profile: `/api/profiles/${name}`, text };
      } catch {
        return null;
      }
    });
    return rows.filter(Boolean);
  }, { ttl: 60_000 });

  // `q` keeps the profiles whose name, description or lines contain every word.
  async function directory(q) {
    const words = String(q ?? '').toLowerCase().slice(0, 100).split(/\s+/).filter(Boolean);
    const rows = await directoryRows();
    return { profiles: rows.filter((r) => words.every((w) => r.text.includes(w))).map(({ text, ...row }) => row) };
  }

  async function profile(name) {
    const records = await readRecords(name);
    const parsed = parseAgentContext(records?.['agent-context']);
    if (!parsed) return { status: 404, body: { error: `${name} has no Glow-Up profile yet`, check: `/api/names/${name}` } };
    // Anyone can put "profile_by: glowup.eth" in their own records: only serve
    // names that Glow-Up's ledger shows it wrote.
    const proof = await proofOfWrite(name);
    if (!proof) return { status: 404, body: { error: `${name} has a profile that says it is by Glow-Up, but Glow-Up has no record of writing it`, check: `/api/names/${name}` } };
    // The agent's own endpoint records, as it set them (not checked by Glow-Up beyond the test call).
    const endpoints = {};
    for (const [key, value] of Object.entries(records)) {
      const m = key.match(/^agent-endpoint\[([a-z0-9]+)\]$/);
      if (m && /^https:\/\//.test(String(value))) endpoints[m[1]] = String(value);
    }
    return {
      status: 200,
      body: { name, profile: parsed, avatar: safeAvatar(records.avatar), class: records.class ?? null, endpoints, receipt: proof.receipt, matchesWrite: matches(proof, records['agent-context']) },
    };
  }

  return { directory, profile };
}

// Runs fn over items with at most `limit` running at once, keeping the order.
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

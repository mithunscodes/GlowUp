// Keep only what the sources really say. A line survives if at least one of its
// quotes appears word for word in the source it cites, and every number and link
// in the line appears in those quotes. Everything else is dropped, with a reason.
// A line's label is that of the weakest source among its matching quotes.
import { normalizeForMatch } from './sanitize.js';
import { LABEL_RANK } from './sources.js';

const NUMBER = /(?<![a-z0-9.,])\d+(?:[.,]\d+)?/gi; // "x402" is a name, not a number
const LINK = /\b(?:https?:\/\/)?(?:[a-z0-9-]+\.)+(?:[a-z]{2,}|eth)(?:\/[^\s)]*)?/gi;

function checkItem(item, byId) {
  const good = [];
  for (const ev of item.evidence ?? []) {
    const src = byId.get(ev.source);
    const quote = normalizeForMatch(ev.quote ?? '');
    if (!src || quote.length < 6) continue;
    if (normalizeForMatch(src.text).includes(quote)) good.push({ ...ev, kind: src.kind, label: src.label });
  }
  if (!good.length) return { ok: false, reason: 'no quote matches its source' };

  const quoted = good.map((g) => normalizeForMatch(g.quote)).join(' | ');
  const text = item.text ?? '';
  for (const n of text.match(NUMBER) ?? []) {
    if (!quoted.includes(n.replace(',', '.')) && !quoted.includes(n)) return { ok: false, reason: `number ${n} is not in a quote` };
  }
  for (const link of text.match(LINK) ?? []) {
    const bare = normalizeForMatch(link).replace(/^https?:\/\//, '').replace(/\/$/, '');
    if (!quoted.includes(bare)) return { ok: false, reason: `link ${link} is not in a quote` };
  }
  // A line is only as strong as the weakest source it leans on: citing a Verified
  // quote next to the agent's own claim must not make the claim Verified.
  const weakest = good.map((g) => g.kind).sort((a, b) => LABEL_RANK.indexOf(b) - LABEL_RANK.indexOf(a))[0];
  return { ok: true, kind: weakest, label: good.find((g) => g.kind === weakest).label, evidence: good };
}

export function verifyDraft(draft, sources) {
  const byId = new Map(sources.map((s) => [s.id, s]));
  const dropped = [];
  let description = null;
  if (draft.description?.text) {
    const r = checkItem(draft.description, byId);
    if (r.ok && draft.description.text.length <= 280) description = { text: draft.description.text.trim(), label: r.label, evidence: r.evidence };
    else dropped.push({ what: 'description', text: draft.description.text, reason: r.ok ? 'too long' : r.reason });
  }
  const lines = [];
  for (const line of (draft.lines ?? []).slice(0, 10)) {
    const r = checkItem(line, byId);
    if (r.ok && line.text.length <= 160) lines.push({ section: line.section, text: line.text.trim(), label: r.label, evidence: r.evidence });
    else dropped.push({ what: line.section, text: line.text, reason: r.ok ? 'too long' : r.reason });
  }
  return { description, lines, missing: draft.missing ?? [], dropped };
}

// The owner edits a line in the preview: it becomes the owner's own claim.
export function applyOwnerEdits(verified, edits = {}) {
  const lines = verified.lines
    .map((l, i) => (i in edits ? (edits[i] ? { ...l, text: String(edits[i]).slice(0, 160), label: 'Owner says', evidence: [] } : null) : l))
    .filter(Boolean);
  const description = edits.description != null
    ? (edits.description ? { text: String(edits.description).slice(0, 280), label: 'Owner says', evidence: [] } : null)
    : verified.description;
  return { ...verified, description, lines };
}

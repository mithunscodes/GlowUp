// Glow-Up interview: gather sources, draft, check every line, build the records.
// Chain reads and payments are passed in, so this runs the same in tests and in production.
import { avatarDataUri } from './avatar.js';
import { gatherSources, isThin } from './sources.js';
import { draftProfile } from './draft.js';
import { verifyDraft, applyOwnerEdits } from './verify.js';
import { buildRecords } from './profile.js';
import { makeSafeFetch } from './safe-fetch.js';
import { makeRecordReader } from './ens-read.js';

export { gatherSources, isThin, draftProfile, verifyDraft, applyOwnerEdits, buildRecords, makeSafeFetch, makeRecordReader };
export { WRITABLE_KEYS, isWritableKey, checkRecords } from './records.js';

export const OWNER_QUESTIONS = [
  { id: 'what', question: 'What does your agent do, in one or two sentences?' },
  { id: 'who', question: 'Who is it for?' },
  { id: 'hire', question: 'How do people or agents hire it, and what does it cost?' },
];

/**
 * Free check (before payment): what Glow-Up can find, and whether the owner must answer the questions.
 */
export async function freeCheck({ name, readRecords = makeRecordReader(), safeFetch = makeSafeFetch() }) {
  const gathered = await gatherSources({ name, readRecords, safeFetch });
  return {
    name,
    found: gathered.sources.map((s) => ({ id: s.id, title: s.title, label: s.label, origin: s.origin })),
    needsAnswers: isThin(gathered.sources),
    questions: isThin(gathered.sources) ? OWNER_QUESTIONS : [],
    notes: gathered.notes,
  };
}

/**
 * Paid run: gather, draft with Claude, keep only quoted facts, build the records to preview.
 */
export async function runInterview({
  name, ownerAnswers, paidTest, jobRef, avatar, header,
  readRecords = makeRecordReader(), safeFetch = makeSafeFetch(), client, model, now,
}) {
  const gathered = await gatherSources({ name, readRecords, safeFetch, ownerAnswers, paidTest });
  if (isThin(gathered.sources)) {
    return { status: 'needs_answers', name, questions: OWNER_QUESTIONS, notes: gathered.notes };
  }
  const { draft, usage, model: usedModel } = await draftProfile({ name, sources: gathered.sources, client, model });
  const verified = verifyDraft(draft, gathered.sources);
  // An agent with no picture gets a generated ring; an owner's own avatar is never replaced,
  // and if the records couldn't be read we can't tell, so we add none.
  const picture = avatar ?? (gathered.recordsRead && !gathered.records?.avatar ? avatarDataUri(name) : undefined);
  const records = buildRecords({ name, verified, avatar: picture, header, jobRef, now });
  return {
    status: 'draft',
    name,
    verified,
    records,
    sources: gathered.sources.map(({ id, title, label, origin }) => ({ id, title, label, origin })),
    removedFromSources: gathered.removed, // text that looked like orders to an AI
    notes: gathered.notes,
    usage,
    model: usedModel,
  };
}

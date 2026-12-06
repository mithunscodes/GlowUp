import { test } from 'node:test';
import assert from 'node:assert/strict';
import { renderSources, draftProfile } from '../draft.js';
import { verifyDraft } from '../verify.js';
import { extractiveClient } from '../extractive.js';

const sources = [
  { id: 'S1', kind: 'verified', label: 'Verified', title: 'Glow-Up paid test call', text: 'Glow-Up paid 0.05 HBAR to https://h.example/a2a and got a working reply.' },
  { id: 'S2', kind: 'agent', label: 'From the agent', title: 'Agent card', text: 'Name: Haiku Smith\nDescription: Writes a three-line haiku about any topic you send it.\nSkill: Write haiku - Turns a topic into a three-line haiku.' },
  { id: 'S3', kind: 'agent', label: 'From the agent', title: 'Price from its payment reply', text: 'Paid over x402: the endpoint answers with HTTP 402 and these payment terms.\nPrice: 5000000 of asset 0.0.0 on hedera:testnet (0.05 HBAR), scheme exact.' },
];

test('every extractive line survives the evidence check', async () => {
  const { draft, model } = await draftProfile({ name: 'haikusmith.eth', sources, client: extractiveClient() });
  assert.equal(model, 'extractive (no model)');
  const v = verifyDraft(draft, sources);
  assert.equal(v.dropped.length, 0, JSON.stringify(v.dropped));
  assert.equal(v.description.text, 'Writes a three-line haiku about any topic you send it.');
  assert.deepEqual(v.lines.map((l) => l.section).sort(), ['does', 'price', 'skills']);
  assert.equal(v.lines.find((l) => l.section === 'price').text, 'Costs 0.05 HBAR per call, paid over x402.');
  assert.equal(v.lines.find((l) => l.section === 'does').label, 'Verified');
});

test('owner answers become the description when nothing else exists', async () => {
  const owner = [{ id: 'S1', kind: 'owner', label: 'Owner says', title: "Owner's answers", text: 'What it does: Answers questions about Swiss tax forms.\nWho it is for: Freelancers in Zurich.' }];
  const { draft } = await draftProfile({ name: 'bareagent.eth', sources: owner, client: extractiveClient() });
  const v = verifyDraft(draft, owner);
  assert.equal(v.description.label, 'Owner says');
  assert.equal(v.lines[0].text, 'Freelancers in Zurich.');
  assert.match(renderSources('x', owner), /<source id="S1"/);
});

test('a short record description never swallows the next record line', async () => {
  const { sanitize } = await import('../sanitize.js');
  const records = [{ id: 'S1', kind: 'records', label: 'From the agent', title: 'ENS records', text: sanitize('description: haiku bot\nagent-endpoint[a2a]: http://localhost/card.json').text }];
  const { draft } = await draftProfile({ name: 'h.eth', sources: records, client: extractiveClient() });
  assert.equal(draft.description, null);
});

test('the model client gives up instead of keeping a paid job waiting', async () => {
  const { makeModelClient, MODEL_TIMEOUT_MS } = await import('../draft.js');
  const saved = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY ??= 'test-key-not-used';
  try {
    const c = makeModelClient();
    assert.equal(c.timeout, MODEL_TIMEOUT_MS);
    assert.equal(c.maxRetries, 1);
    assert.ok(MODEL_TIMEOUT_MS * (c.maxRetries + 1) <= 5 * 60_000, 'at most 5 minutes in all');
  } finally {
    if (saved === undefined) delete process.env.ANTHROPIC_API_KEY;
  }
});

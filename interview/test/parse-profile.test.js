import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildAgentContext } from '../profile.js';
import { parseAgentContext } from '../parse-profile.js';

test('reads back what buildAgentContext wrote', () => {
  const verified = {
    description: { text: 'Writes haiku.' },
    lines: [
      { section: 'does', text: 'Answered a paid test call from Glow-Up.', label: 'Verified' },
      { section: 'price', text: 'Costs 0.05 HBAR per call (x402).', label: 'From the agent' },
      { section: 'hire', text: 'POST to its A2A endpoint.', label: 'Owner says' },
    ],
  };
  const text = buildAgentContext({ name: 'haikusmith.eth', verified, updated: '2026-12-06', jobRef: 'hcs:0.0.9/8' });
  const p = parseAgentContext(text);
  assert.equal(p.name, 'haikusmith.eth');
  assert.equal(p.price, 'Costs 0.05 HBAR per call (x402).');
  assert.equal(p.glowup_job, 'hcs:0.0.9/8');
  assert.equal(p.description, 'Writes haiku.');
  assert.equal(p.verified, 1);
  assert.deepEqual(p.lines.map((l) => [l.section, l.label]), [['does', 'Verified'], ['price', 'From the agent'], ['hire', 'Owner says']]);
  assert.equal(p.lines[1].text, 'Costs 0.05 HBAR per call (x402).');
});

test('anything Glow-Up did not write is not read as a Glow-Up profile', () => {
  assert.equal(parseAgentContext('haiku bot'), null);
  assert.equal(parseAgentContext('---\nname: "x.eth"\nprofile_by: "someone.eth"\n---\n\nhi'), null);
  assert.equal(parseAgentContext(undefined), null);
});

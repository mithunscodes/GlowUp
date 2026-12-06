import { test } from 'node:test';
import assert from 'node:assert/strict';
import { draftProfile, renderSources } from '../draft.js';

const sources = [{ id: 'S1', label: 'From the agent', title: 'Agent "card"', text: 'Writes a haiku.' }];
const fakeClient = (reply) => ({ beta: { messages: { parse: async () => reply } } });

test('a refused, cut-off or misshapen draft fails with a plain reason', async () => {
  await assert.rejects(draftProfile({ name: 'a.eth', sources, client: fakeClient({ stop_reason: 'refusal' }) }), /declined/);
  await assert.rejects(draftProfile({ name: 'a.eth', sources, client: fakeClient({ stop_reason: 'max_tokens' }) }), /cut off/);
  await assert.rejects(draftProfile({ name: 'a.eth', sources, client: fakeClient({ stop_reason: 'end_turn', parsed_output: null }) }), /expected shape/);
});

test('a good draft comes back with its usage and the model that wrote it', async () => {
  const draft = { description: null, lines: [], missing: [] };
  const out = await draftProfile({ name: 'a.eth', sources, client: fakeClient({ stop_reason: 'end_turn', parsed_output: draft, usage: { input_tokens: 3, output_tokens: 4 }, model: 'm' }) });
  assert.deepEqual(out, { draft, usage: { input_tokens: 3, output_tokens: 4 }, model: 'm' });
});

test('sources are wrapped as data, with quotes in titles made safe', () => {
  const text = renderSources('a.eth', sources);
  assert.match(text, /^Agent ENS name: a\.eth/);
  assert.match(text, /<source id="S1" kind="From the agent" title="Agent 'card'">\nWrites a haiku\.\n<\/source>/);
});

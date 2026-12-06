import { test } from 'node:test';
import assert from 'node:assert/strict';
import { glowupCard, makeCardRoute } from '../agent-card.js';
import { cardToText } from '../../interview/sources.js';

test("Glow-Up's card reads well through its own interviewer", () => {
  const card = glowupCard({ publicUrl: 'https://glowup.example', priceHbar: '5' });
  const text = cardToText(card);
  assert.match(text, /^Name: Glow-Up/);
  assert.match(text, /Interface: HTTP\+JSON https:\/\/glowup.example\/api\/x402\/glowup/);
  assert.match(text, /Costs 5 HBAR over x402/);
  assert.match(text, /Capabilities: streaming/);
});

test('the card route answers only its two paths', async () => {
  const sent = [];
  const route = makeCardRoute({ publicUrl: 'https://g', priceHbar: '5', send: (_res, status, body) => sent.push([status, body.name]) });
  assert.equal(await route({ method: 'GET' }, {}, new URL('https://g/.well-known/agent-card.json')), true);
  assert.equal(await route({ method: 'GET' }, {}, new URL('https://g/other')), false);
  assert.deepEqual(sent, [[200, 'Glow-Up']]);
});

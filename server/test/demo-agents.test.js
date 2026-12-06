import { test } from 'node:test';
import assert from 'node:assert/strict';
import { haiku, hbarUsd, DEMO_AGENTS, makeDemoRoute } from '../demo-agents.js';
import { cardToText } from '../../interview/sources.js';

test('haiku is three lines and the same topic gives the same poem', () => {
  const a = haiku('autumn rain');
  assert.equal(a.split('\n').length, 3);
  assert.equal(a, haiku('autumn rain'));
  assert.match(a, /^autumn rain, at first light/);
  assert.match(haiku('<script>'), /^script, at first light/);
  assert.match(haiku(''), /^the ledger/);
});

test('fxquoter uses the Hedera exchange rate', async () => {
  const mirror = async () => ({ current_rate: { cent_equivalent: 1200, hbar_equivalent: 100, expiration_time: 1 } });
  assert.deepEqual(await hbarUsd(mirror), { usdPerHbar: 0.12, validUntil: 1 });
  const fx = DEMO_AGENTS.find((a) => a.slug === 'fxquoter');
  assert.equal((await fx.serve({ hbar: 50 }, { mirror })).usd, 6);
});

test('demo cards read well and point at their paid endpoint', () => {
  for (const agent of DEMO_AGENTS) {
    const card = agent.card(`https://g/demo/${agent.slug}`);
    assert.equal(card.supportedInterfaces[0].url, `https://g/demo/${agent.slug}/a2a`);
    assert.match(cardToText(card), /^Name: /);
  }
});

test('the route serves cards, sends paid calls to the seller, ignores others', async () => {
  const sent = [];
  const calls = [];
  const route = makeDemoRoute({
    agents: DEMO_AGENTS, publicUrl: 'https://g',
    sellers: new Map([['haikusmith', async (_req, _res, body) => calls.push(body)]]),
    send: (_res, status, body) => sent.push([status, body.name ?? body.error]),
    readBody: async () => ({ message: 'rain' }),
  });
  assert.equal(await route({ method: 'GET' }, {}, new URL('https://g/demo/haikusmith/.well-known/agent-card.json')), true);
  assert.equal(await route({ method: 'POST' }, {}, new URL('https://g/demo/haikusmith/a2a')), true);
  assert.equal(await route({ method: 'POST' }, {}, new URL('https://g/demo/fxquoter/a2a')), true);
  assert.equal(await route({ method: 'GET' }, {}, new URL('https://g/demo/nobody/a2a')), false);
  assert.deepEqual(sent, [[200, 'Haiku Smith'], [503, 'fxquoter.eth is resting (no payment set up on this server)']]);
  assert.deepEqual(calls, [{ message: 'rain' }]);
});

test('every haiku has three non-empty lines, whatever the topic hash', () => {
  for (const topic of ['autumn rain', 'a', 'zzzzzzzzzzzz', 'Hedera', '火']) {
    assert.ok(haiku(topic).split('\n').every((l) => l.length > 0), topic);
  }
});

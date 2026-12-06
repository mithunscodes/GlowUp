import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanName } from '../names.js';

test('accepts ordinary .eth names, lower-cased and trimmed', () => {
  assert.equal(cleanName(' HaikuSmith.ETH '), 'haikusmith.eth');
  assert.equal(cleanName('a.eth'), 'a.eth');
  assert.equal(cleanName('bot.fx-quoter.eth'), 'bot.fx-quoter.eth');
});

test('refuses everything else', () => {
  for (const bad of [undefined, '', 'eth', '.eth', 'x.com', 'a..eth', 'a b.eth', 'ünï.eth', `${'a'.repeat(64)}.eth`, `${'a.'.repeat(130)}eth`, { name: 'x.eth' }]) {
    assert.equal(cleanName(bad), null, String(bad));
  }
  assert.equal(cleanName(`${'a'.repeat(63)}.eth`), `${'a'.repeat(63)}.eth`);
});

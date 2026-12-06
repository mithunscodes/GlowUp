import { test } from 'node:test';
import assert from 'node:assert/strict';
import { avatarSvg, avatarDataUri } from '../avatar.js';
import { checkRecords } from '../records.js';

test('the same name always gets the same picture, ignoring case and spaces', () => {
  assert.equal(avatarSvg('fxquoter.eth'), avatarSvg(' FXQuoter.eth '));
  assert.equal(avatarDataUri('fxquoter.eth'), avatarDataUri('fxquoter.eth'));
});

test('different names get different pictures', () => {
  const seen = new Set(['a.eth', 'b.eth', 'fxquoter.eth', 'haikusmith.eth', 'bareagent.eth', 'glowup.eth'].map(avatarSvg));
  assert.equal(seen.size, 6);
});

test('small, valid SVG in a data URI, and a record Glow-Up may write', () => {
  for (const name of ['a.eth', 'fxquoter.eth', 'a-very-long-agent-name-that-goes-on.eth']) {
    const uri = avatarDataUri(name);
    assert.ok(uri.startsWith('data:image/svg+xml;base64,'));
    assert.ok(uri.length < 1500, `${name}: ${uri.length} bytes`);
    const svg = Buffer.from(uri.split(',')[1], 'base64').toString('utf8');
    assert.equal(svg, avatarSvg(name));
    assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="0 0 96 96">.*<\/svg>$/);
    assert.equal((svg.match(/<(circle|line|rect|g|defs|radialGradient|stop|svg)\b/g) ?? []).length, (svg.match(/<\/(g|defs|radialGradient|svg)>|\/>/g) ?? []).length, 'every tag closes');
    assert.deepEqual(checkRecords({ avatar: uri }), []);
  }
});

test('nothing from the name ends up inside the SVG', () => {
  const svg = avatarSvg('"><script>alert(1)</script>.eth');
  assert.doesNotMatch(svg, /script|alert|\.eth/);
  assert.doesNotMatch(svg, /<(?!\/?(svg|defs|radialGradient|stop|rect|circle|line|g)\b)/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseEnv, loadEnv, required } from '../env.js';

test('parses .env lines, quotes and comments', () => {
  const env = parseEnv('# keys\nA=1\nexport B="two words"\nC=three # note\nD=\'x#y\'\nnot a line\n');
  assert.deepEqual(env, { A: '1', B: 'two words', C: 'three', D: 'x#y' });
});

test('the process environment wins over the file', () => {
  const env = { A: 'kept' };
  loadEnv({ path: 'x', env, read: () => 'A=file\nB=file' });
  assert.deepEqual(env, { A: 'kept', B: 'file' });
});

test('required names the missing setting', () => {
  assert.throws(() => required({}, 'HCS_TOPIC_ID'), /Missing HCS_TOPIC_ID/);
});

test('Windows line endings, empty values, = inside values and no GLOWUP_ENV', () => {
  assert.deepEqual(parseEnv('A=1\r\nB=\r\nC=a=b=c\r\n'), { A: '1', B: '', C: 'a=b=c' });
  assert.deepEqual(parseEnv('URL=https://x.io/#frag'), { URL: 'https://x.io/#frag' }, 'a # with no space before it is part of the value');
  const env = { A: '1' };
  assert.equal(loadEnv({ path: undefined, env, read: () => { throw new Error('must not read'); } }), env);
});

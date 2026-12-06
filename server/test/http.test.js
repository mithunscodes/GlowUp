import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { readBody, makeSiteServer, cors, HttpError, send } from '../http.js';

function fakeRes() {
  return {
    headers: {}, status: 0, body: null,
    setHeader(k, v) { this.headers[k] = v; },
    writeHead(s, h = {}) { this.status = s; Object.assign(this.headers, h); },
    end(b) { this.body = b; },
  };
}

test('readBody parses JSON and rejects bad or huge bodies', async () => {
  assert.deepEqual(await readBody(Readable.from(['{"a":1}'])), { a: 1 });
  assert.deepEqual(await readBody(Readable.from([])), {});
  await assert.rejects(readBody(Readable.from(['{nope'])), (e) => e instanceof HttpError && e.status === 400);
  await assert.rejects(readBody(Readable.from(['x'.repeat(20)]), 10), (e) => e.status === 413);
});

test('site server serves files, falls back to index.html and blocks escapes', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'site-'));
  mkdirSync(path.join(dir, 'assets'));
  writeFileSync(path.join(dir, 'index.html'), '<p>home</p>');
  writeFileSync(path.join(dir, 'assets', 'a.js'), 'x()');
  writeFileSync(path.join(dir, 'llms.txt'), '# Glow-Up');
  const serve = makeSiteServer(dir);
  let res = fakeRes(); await serve('/llms.txt', res);
  assert.equal(res.headers['content-type'], 'text/plain; charset=utf-8');
  res = fakeRes(); await serve('/assets/a.js', res);
  assert.equal(String(res.body), 'x()');
  assert.match(res.headers['content-type'], /javascript/);
  assert.match(res.headers['cache-control'], /immutable/);
  res = fakeRes(); await serve('/job/123', res);
  assert.equal(String(res.body), '<p>home</p>');
  res = fakeRes(); await serve('/..%2f..%2fetc%2fpasswd', res);
  assert.equal(res.status, 400);
});

test('cors allows only listed origins and answers preflight', () => {
  let res = fakeRes();
  assert.equal(cors({ method: 'GET', headers: { origin: 'https://evil.example' } }, res, ['https://glowup.app']), false);
  assert.equal(res.headers['access-control-allow-origin'], undefined);
  res = fakeRes();
  assert.equal(cors({ method: 'OPTIONS', headers: { origin: 'https://glowup.app' } }, res, ['https://glowup.app']), true);
  assert.equal(res.status, 204);
  assert.equal(res.headers['access-control-allow-origin'], 'https://glowup.app');
});

test('replies carry security headers, and pages carry a CSP', async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'site-'));
  mkdirSync(path.join(dir, 'assets'));
  writeFileSync(path.join(dir, 'index.html'), '<p>home</p>');
  writeFileSync(path.join(dir, 'assets', 'a.js'), 'x()');
  const serve = makeSiteServer(dir);
  let res = fakeRes(); await serve('/', res);
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['x-frame-options'], 'DENY');
  assert.match(res.headers['content-security-policy'], /frame-ancestors 'none'/);
  assert.match(res.headers['content-security-policy'], /connect-src 'self'/);
  assert.match(res.headers['content-security-policy'], /img-src 'self' data: https:/); // avatars on https
  res = fakeRes(); await serve('/assets/a.js', res);
  assert.equal(res.headers['content-security-policy'], undefined);
  res = fakeRes(); send(res, 200, { ok: true });
  assert.equal(res.headers['x-content-type-options'], 'nosniff');
  assert.equal(res.headers['content-type'], 'application/json');
});

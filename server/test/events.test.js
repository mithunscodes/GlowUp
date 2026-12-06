import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { makeStore } from '../store.js';
import { makeEvents } from '../events.js';

function fakeRes() {
  return { chunks: [], ended: false, writeHead() {}, write(c) { this.chunks.push(c); }, end() { this.ended = true; } };
}

test('replays the log, streams new lines and closes on done', () => {
  const store = makeStore();
  const events = makeEvents(store);
  const job = store.create({ status: 'interviewing' });
  events.log(job.id, 'Payment confirmed');
  const res = fakeRes();
  const req = new EventEmitter();
  events.subscribe(job.id, req, res);
  events.log(job.id, { text: 'Read 2 records', kind: 'warn' });
  events.done(job.id);
  assert.deepEqual(res.chunks, [
    'data: {"text":"Payment confirmed"}\n\n',
    'data: {"text":"Read 2 records","kind":"warn"}\n\n',
    'event: done\ndata: {}\n\n',
  ]);
  assert.equal(res.ended, true);
  assert.equal(store.get(job.id).log.length, 2);
});

test('a finished job replays and closes straight away', () => {
  const store = makeStore();
  const events = makeEvents(store);
  const job = store.create({ status: 'draft', log: [{ text: 'old' }] });
  const res = fakeRes();
  events.subscribe(job.id, new EventEmitter(), res);
  assert.equal(res.ended, true);
  assert.match(res.chunks.at(-1), /event: done/);
});

test('a closed page stops receiving', () => {
  const store = makeStore();
  const events = makeEvents(store);
  const job = store.create({ status: 'interviewing' });
  const req = new EventEmitter();
  events.subscribe(job.id, req, fakeRes());
  assert.equal(events.count(job.id), 1);
  req.emit('close');
  assert.equal(events.count(job.id), 0);
});

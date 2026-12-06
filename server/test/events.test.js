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
    'id: 0\ndata: {"text":"Payment confirmed"}\n\n',
    'id: 1\ndata: {"text":"Read 2 records","kind":"warn"}\n\n',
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

test('caps open live logs per job and in total', () => {
  const store = makeStore();
  const events = makeEvents(store, { maxPerJob: 2, maxTotal: 3 });
  const a = store.create({ status: 'interviewing' });
  const b = store.create({ status: 'interviewing' });
  const reqs = [new EventEmitter(), new EventEmitter()];
  events.subscribe(a.id, reqs[0], fakeRes());
  events.subscribe(a.id, reqs[1], fakeRes());
  assert.throws(() => events.subscribe(a.id, new EventEmitter(), fakeRes()), (e) => e.status === 429);
  events.subscribe(b.id, new EventEmitter(), fakeRes());
  assert.throws(() => events.subscribe(b.id, new EventEmitter(), fakeRes()), (e) => e.status === 503);
  assert.equal(events.count(), 3);
  reqs[0].emit('close');
  assert.equal(events.count(), 2);
  events.done(b.id);
  assert.equal(events.count(), 1);
  events.subscribe(b.id, new EventEmitter(), fakeRes());
  assert.equal(events.count(), 2);
});

test('a finished job can always be replayed, whatever the cap', () => {
  const store = makeStore();
  const events = makeEvents(store, { maxPerJob: 0, maxTotal: 0 });
  const job = store.create({ status: 'done', log: [{ text: 'old' }] });
  const res = fakeRes();
  events.subscribe(job.id, new EventEmitter(), res);
  assert.equal(res.ended, true);
});

test('a reconnecting browser (Last-Event-ID) gets only the lines it missed', () => {
  const store = makeStore();
  const events = makeEvents(store);
  const job = store.create({ status: 'interviewing' });
  events.log(job.id, 'one');
  events.log(job.id, 'two');
  events.log(job.id, 'three');
  const res = fakeRes();
  const req = new EventEmitter();
  req.headers = { 'last-event-id': '1' };
  events.subscribe(job.id, req, res);
  assert.deepEqual(res.chunks, ['id: 2\ndata: {"text":"three"}\n\n']);
  const bad = fakeRes();
  const req2 = new EventEmitter();
  req2.headers = { 'last-event-id': 'nonsense' };
  events.subscribe(job.id, req2, bad);
  assert.equal(bad.chunks.length, 3, 'a bad id replays everything');
});

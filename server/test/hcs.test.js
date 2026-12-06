import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jobReceipt, contextHash } from '../hcs.js';

test('a job receipt carries the money, sources and records but no answers or text', () => {
  const job = {
    id: 'j1', name: 'haikusmith.eth',
    answers: { what: 'private words from the owner' },
    payment: { payer: '0.0.70001', txHash: '0xabc', amountHbar: '5' },
    costs: { testCallHbar: '0.05', modelUsd: '0.04' },
    draft: { sources: [{ id: 'S1', label: 'Verified', origin: 'https://haiku.example.com/a2a', text: 'long text' }] },
    written: { description: 'x', class: 'Agent' },
    writeTx: '0xdef', mode: 'delegated',
  };
  const r = jobReceipt(job, { now: new Date('2026-12-06T00:00:00Z') });
  assert.equal(r.revenueHbar, '5');
  assert.equal(r.costs.testCallHbar, '0.05');
  assert.deepEqual(r.records, ['description', 'class']);
  assert.deepEqual(r.sources, [{ id: 'S1', label: 'Verified', origin: 'https://haiku.example.com/a2a' }]);
  assert.equal(JSON.stringify(r).includes('private words'), false);
  assert.equal(JSON.stringify(r).includes('long text'), false);
  assert.ok(JSON.stringify(r).length < 1024, 'fits in one HCS chunk');
});

test('a receipt with many long source links still fits one HCS chunk', () => {
  const sources = Array.from({ length: 30 }, (_, i) => ({ id: `S${i}`, label: 'From README or website', origin: `https://example.com/${'very-long-path/'.repeat(10)}${i}` }));
  const r = jobReceipt({ id: 'j1', name: 'a.eth', payment: { payer: '0.0.81234', txHash: '0x' + 'ab'.repeat(32), amountHbar: '5' }, draft: { sources }, written: { description: 'x', 'agent-context': 'y' } });
  assert.ok(Buffer.byteLength(JSON.stringify(r)) <= 1000);
  assert.equal(r.revenueHbar, '5');
  assert.ok(r.sources.length > 0 && r.sourcesMore > 0);
  assert.equal(r.sources.length + r.sourcesMore, 30);
  assert.equal(r.contextHash, contextHash('y'), 'the fingerprint survives trimming');
});

test('the receipt fingerprints the agent-context that was written, and nothing else', () => {
  assert.equal(contextHash('y').length, 32);
  assert.notEqual(contextHash('y'), contextHash('y '));
  assert.equal(contextHash(''), null);
  assert.equal(jobReceipt({ id: 'j1', name: 'a.eth', written: { description: 'x' } }).contextHash, null);
});

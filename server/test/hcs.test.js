import { test } from 'node:test';
import assert from 'node:assert/strict';
import { jobReceipt } from '../hcs.js';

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

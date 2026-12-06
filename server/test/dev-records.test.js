import { test } from 'node:test';
import assert from 'node:assert/strict';
import { withDevRecords, loadDevRecords } from '../dev-records.js';

test('the overlay adds only requested keys for the named name', async () => {
  const base = async () => ({ description: 'from chain' });
  const read = withDevRecords(base, { 'haikusmith.eth': { 'agent-endpoint[a2a]': 'http://localhost/x', secret: 'nope' } });
  assert.deepEqual(await read('HaikuSmith.eth', ['description', 'agent-endpoint[a2a]']), { description: 'from chain', 'agent-endpoint[a2a]': 'http://localhost/x' });
  assert.deepEqual(await read('other.eth', ['description']), { description: 'from chain' });
});

test('no overlay returns the reader unchanged', () => {
  const base = async () => ({});
  assert.equal(withDevRecords(base, {}), base);
  assert.deepEqual(loadDevRecords(undefined), {});
  assert.deepEqual(loadDevRecords('x', () => '{"a.eth":{}}'), { 'a.eth': {} });
});

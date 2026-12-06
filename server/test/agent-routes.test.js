import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makePrepare, makeOnPaid } from '../agent-routes.js';

const publicUrl = 'https://glowup.example';

test('prepare refuses bad names and blank agents without answers', async () => {
  const prepare = makePrepare({ publicUrl, freeCheck: async (name) => ({ needsAnswers: name === 'bareagent.eth', questions: [{ id: 'what' }] }) });
  assert.equal((await prepare({ name: 'nope' })).status, 400);
  const blank = await prepare({ name: 'bareagent.eth' });
  assert.equal(blank.status, 422);
  assert.deepEqual(blank.extra.questions, [{ id: 'what' }]);
  assert.equal((await prepare({ name: 'bareagent.eth', answers: { what: 'Answers tax questions.' } })).ok, true);
  assert.deepEqual(await prepare({ name: 'FxQuoter.eth' }), { ok: true, name: 'fxquoter.eth', answers: undefined });
  assert.equal((await prepare({ probe: true })).ok, true);
});

test('onPaid opens the job and tells the agent where to follow it', async () => {
  const opened = [];
  const onPaid = makeOnPaid({ publicUrl, jobs: { openPaidJob: (a) => { opened.push(a); return { id: 'j1', name: a.name }; } } });
  const out = await onPaid({ ready: { name: 'fxquoter.eth' }, payment: { payer: '0.0.1' } });
  assert.equal(out.status, 'https://glowup.example/api/jobs/j1');
  assert.equal(out.approve, 'https://glowup.example/#/job/j1');
  assert.equal(opened[0].payment.payer, '0.0.1');
});

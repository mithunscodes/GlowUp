import { test } from 'node:test';
import assert from 'node:assert/strict';
import { privateKeyToAccount, generatePrivateKey } from 'viem/accounts';
import { makeEnsWriter } from '../ens-write.js';
import { textResource } from '../ens-tx.js';

const RESOLVER = '0xd6EB7Af9Db27F1B8203FAC4b2f1b334C01c972DD';
const OWNER = '0x5Dc62862693CCb4Ced379Efb5a2bdA763431a7dc';
const account = privateKeyToAccount(generatePrivateKey());

function fakes({ granted = ['description', 'class'], status = 'success', to = RESOLVER, from = OWNER } = {}) {
  const sent = [];
  const publicClient = {
    async readContract({ functionName, args }) {
      if (functionName === 'hasRootRoles') return false;
      return granted.some((k) => textResource(k) === args[0]);
    },
    async simulateContract(req) { return { request: req }; },
    async waitForTransactionReceipt() { return { status, to, from, gasUsed: 50000n, effectiveGasPrice: 1n }; },
  };
  const walletClient = { account, async writeContract(req) { sent.push(req); return '0xabc'; } };
  return { publicClient, walletClient, sent };
}

test('writes the approved records in one multicall once granted', async () => {
  const f = fakes();
  const writer = makeEnsWriter(f);
  const out = await writer.writeDelegated({ name: 'haikusmith.eth', resolver: RESOLVER, fields: { description: 'Writes haiku.', class: 'Agent' } });
  assert.equal(out.txHash, '0xabc');
  assert.equal(f.sent.length, 1);
  assert.equal(f.sent[0].functionName, 'multicall');
  assert.equal(f.sent[0].args[0].length, 2);
});

test('refuses to send when a key was not granted', async () => {
  const f = fakes({ granted: ['description'] });
  await assert.rejects(makeEnsWriter(f).writeDelegated({ name: 'haikusmith.eth', resolver: RESOLVER, fields: { description: 'x', 'agent-context': 'y' } }), /no permission yet for: agent-context/);
  assert.equal(f.sent.length, 0);
});

test('a grant must succeed, hit the resolver and come from the owner', async () => {
  await makeEnsWriter(fakes()).confirmGrant({ txHash: '0x1', resolver: RESOLVER, owner: OWNER });
  await assert.rejects(makeEnsWriter(fakes({ status: 'reverted' })).confirmGrant({ txHash: '0x1', resolver: RESOLVER }), /failed/);
  await assert.rejects(makeEnsWriter(fakes({ to: OWNER })).confirmGrant({ txHash: '0x1', resolver: RESOLVER }), /not sent to your resolver/);
  await assert.rejects(makeEnsWriter(fakes({ from: RESOLVER })).confirmGrant({ txHash: '0x1', resolver: RESOLVER, owner: OWNER }), /not sent by the owner/);
});

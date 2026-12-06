import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zeroAddress } from 'viem';
import { decideWritePath, ethLabel, makeEnsReader, ROLE_SET_TEXT_ADMIN } from '../ens.js';
import { ENS } from '../config.js';

const OWNER = '0x5Dc62862693CCb4Ced379Efb5a2bdA763431a7dc';
const RESOLVER = '0xd6EB7Af9Db27F1B8203FAC4b2f1b334C01c972DD';

function fakeClient({ resolver = RESOLVER, owner = OWNER, impl = ENS.permissionedResolverImpl, admin = true, writer = true, code = '0x' } = {}) {
  return {
    async readContract({ functionName, args }) {
      if (functionName === 'findResolver') return [resolver, '0x' + '0'.repeat(64), 0n];
      if (functionName === 'findOwner') return owner;
      if (functionName === 'verifyContract') { if (!impl) throw new Error('reverted'); return impl; }
      if (functionName === 'hasRootRoles') return args[0] === ROLE_SET_TEXT_ADMIN ? admin : writer;
      throw new Error(`unexpected ${functionName}`);
    },
    async getCode() { return code; },
  };
}

test('write path follows the resolver and the owner roles', () => {
  assert.equal(decideWritePath({ resolver: null }), 'ens-app');
  assert.equal(decideWritePath({ resolver: RESOLVER, genuine: false }), 'read-only');
  assert.equal(decideWritePath({ resolver: RESOLVER, genuine: true, ownerCanGrant: true }), 'delegated');
  assert.equal(decideWritePath({ resolver: RESOLVER, genuine: true, ownerCanWrite: true }), 'direct');
  assert.equal(decideWritePath({ resolver: RESOLVER, genuine: true }), 'read-only');
});

test('only second-level .eth names have a registry label', () => {
  assert.equal(ethLabel('HaikuSmith.eth'), 'haikusmith');
  assert.equal(ethLabel('a.b.eth'), null);
  assert.equal(ethLabel('example.com'), null);
});

test('a genuine resolver with an admin owner is delegated', async () => {
  const info = await makeEnsReader({ client: fakeClient() })('haikusmith.eth');
  assert.equal(info.owner, OWNER);
  assert.equal(info.genuine, true);
  assert.equal(info.resolverType, 'permissioned');
  assert.equal(info.writePath, 'delegated');
  assert.equal(info.ownerIsContract, false);
});

test('an unverified resolver is read-only and a missing one goes to the ENS app', async () => {
  let info = await makeEnsReader({ client: fakeClient({ impl: null }) })('vitalik.eth');
  assert.equal(info.resolverType, 'custom');
  assert.equal(info.writePath, 'read-only');
  info = await makeEnsReader({ client: fakeClient({ resolver: zeroAddress, owner: zeroAddress }) })('nobody.eth');
  assert.equal(info.registered, false);
  assert.equal(info.writePath, 'ens-app');
});

test('a contract owner is flagged (signatures need ERC-1271)', async () => {
  const info = await makeEnsReader({ client: fakeClient({ code: '0x6080' }) })('haikusmith.eth');
  assert.equal(info.ownerIsContract, true);
});

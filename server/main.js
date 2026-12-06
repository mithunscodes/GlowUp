// Builds the Glow-Up server from settings, without listening, so tests can boot it.
// server/index.js loads the environment and calls this.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, http as viemHttp } from 'viem';
import { sepolia } from 'viem/chains';
import { settings as readSettings } from './config.js';
import { makeSiteServer, send, readBody } from './http.js';
import { makeStore } from './store.js';
import { makeEvents } from './events.js';
import { makeJobs } from './jobs.js';
import { makeEnsReader } from './ens.js';
import { makeEnsWriter } from './ens-write.js';
import { verifyApproval } from './approval.js';
import { makeMirror, waitForPayment } from './hedera.js';
import { makeHcs } from './hcs.js';
import { makeTopicReader, summarize, cachedLedger } from './ledger.js';
import { makeTestCaller } from './testcall.js';
import { createApp } from './app.js';
import { makeRateLimiter } from './ratelimit.js';
import { cached } from './cache.js';
import { makeLocalFacilitator, makeResourceServer, makeSeller } from './x402-seller.js';
import { makeX402Route, makePrepare, makeOnPaid } from './agent-routes.js';
import { makeCardRoute } from './agent-card.js';
import { DEMO_AGENTS, makeDemoRoute } from './demo-agents.js';
import { freeCheck, runInterview, gatherSources, makeRecordReader, makeSafeFetch } from '../interview/index.js';
import { READ_KEYS } from '../interview/records.js';
import { extractiveClient } from '../interview/extractive.js';
import { withDevRecords, loadDevRecords } from './dev-records.js';

const ROOT = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

export async function buildServer(env, { root = ROOT, ...overrides } = {}) {
  const settings = readSettings(env);
  settings.modelRates = env.GLOWUP_MODEL_USD_PER_MTOK;
  settings.trustProxy = env.GLOWUP_TRUST_PROXY === '1';
  settings.team = (env.GLOWUP_TEAM_PAYERS ?? '').split(',').map((s) => s.trim()).filter(Boolean);

  const publicClient = overrides.publicClient ?? createPublicClient({ chain: sepolia, transport: viemHttp(settings.sepoliaRpc, { timeout: 30_000 }) });
  const inspect = makeEnsReader({ client: publicClient });
  const devRecords = loadDevRecords(env.GLOWUP_DEV_RECORDS);
  if (Object.keys(devRecords).length) console.warn(`Development mode: local record overlay for ${Object.keys(devRecords).join(', ')}`);
  const readRecordsRaw = withDevRecords(makeRecordReader({ client: publicClient }), devRecords);
  // GLOWUP_ALLOW_HOSTS=localhost lets a local run interview the demo agents on this machine.
  const allowHosts = (env.GLOWUP_ALLOW_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean);
  if (allowHosts.length) console.warn(`Development mode: fetching from ${allowHosts.join(', ')} is allowed`);
  const safeFetch = makeSafeFetch({ allowHosts });
  const mirror = overrides.mirror ?? makeMirror();
  // Without a model key, draft by quoting the sources (every line still checked).
  const modelClient = env.ANTHROPIC_API_KEY ? undefined : extractiveClient();
  const hasKey = !!env.GLOWUP_PRIVATE_KEY;
  const ensWriter = hasKey ? makeEnsWriter({ privateKey: env.GLOWUP_PRIVATE_KEY, publicClient, rpcUrl: settings.sepoliaRpc }) : null;
  const hcs = hasKey && settings.topicId && settings.hederaAccountId
    ? makeHcs({ accountId: settings.hederaAccountId, privateKey: env.GLOWUP_PRIVATE_KEY, topicId: settings.topicId }) : null;
  const testCall = hasKey && settings.hederaAccountId
    ? makeTestCaller({ accountId: settings.hederaAccountId, privateKey: env.GLOWUP_PRIVATE_KEY, capHbar: env.GLOWUP_TEST_CAP_HBAR, safeFetch: makeSafeFetch({ allowHosts, timeoutMs: 30_000 }) }) : null;

  const store = makeStore({ file: path.resolve(root, settings.dataDir, 'jobs.json') });
  const events = makeEvents(store);
  const jobs = makeJobs({
    store, events, settings: hasKey ? settings : { ...settings, glowupAddress: null },
    deps: {
      checkPayment: (args) => waitForPayment({ ...args, mirror, isUsed: () => false }),
      gather: (name) => gatherSources({ name, readRecords: readRecordsRaw, safeFetch }),
      testCall,
      runInterview: (args) => runInterview({ ...args, readRecords: readRecordsRaw, safeFetch, client: modelClient }),
      inspect,
      verifyApproval: (args) => verifyApproval({ ...args, client: publicClient }),
      ensWriter,
      hcs,
    },
  });

  const recovered = jobs.recover();
  if (recovered) console.warn(`Picked up ${recovered} job(s) a restart cut short`);
  const sweeper = setInterval(() => {
    const n = jobs.sweep();
    if (n) console.log(`Swept ${n} expired unpaid job(s)`);
  }, 60 * 60 * 1000).unref();
  // Receipts Hedera didn't take the first time: try again every 5 minutes.
  const receipts = setInterval(() => {
    jobs.retryReceipts().then((n) => { if (n) console.log(`Posted ${n} receipt(s) that had failed before`); }, () => {});
  }, 5 * 60 * 1000).unref();

  const readLedgerTopic = settings.topicId ? makeTopicReader({ mirror, topicId: settings.topicId }) : null;
  const ledger = settings.topicId
    ? cachedLedger(async () => summarize(await readLedgerTopic(), { topicId: settings.topicId, team: settings.team }))
    : async () => summarize([], { topicId: 'none' });

  const publicUrl = (env.GLOWUP_PUBLIC_URL ?? `http://localhost:${settings.port}`).replace(/\/$/, '');
  const checkName = async (name) => {
    const { notes, ...check } = await freeCheck({ name, readRecords: readRecordsRaw, safeFetch });
    return check;
  };
  const extraRoutes = [makeCardRoute({ publicUrl, priceHbar: settings.priceHbar, send })];
  if (hasKey && settings.hederaAccountId) {
    try {
      const server402 = await makeResourceServer({ facilitator: makeLocalFacilitator({ accountId: settings.hederaAccountId, privateKey: env.GLOWUP_PRIVATE_KEY }) });
      const seller = makeSeller({
        server: server402, payTo: settings.hederaAccountId, priceHbar: settings.priceHbar,
        resource: `${publicUrl}/api/x402/glowup`,
        description: 'Glow-Up: an evidence-checked ENS profile for your agent (owner approves before anything is written)',
        prepare: makePrepare({ freeCheck: checkName, publicUrl }),
        onPaid: makeOnPaid({ jobs, publicUrl }),
      });
      extraRoutes.push(makeX402Route({ seller }));
    } catch (e) {
      console.error('x402 endpoint is off:', e.message);
    }
  }

  // Demo agents: each sells its own service, with its own key as fee payer.
  const demoSellers = new Map();
  for (const agent of DEMO_AGENTS) {
    const key = env[agent.keyEnv];
    const evm = env[agent.addressEnv];
    if (!evm) continue;
    try {
      const acct = await mirror(`/api/v1/accounts/${evm}?transactions=false`);
      if (!acct?.account) { console.error(`${agent.ensName}: no Hedera account yet (run scripts/fund-demo-agents.mjs)`); continue; }
      // The demo agents are ours: their payments to Glow-Up are team tests, never revenue.
      if (!settings.team.includes(acct.account)) settings.team.push(acct.account);
      if (!key || env.GLOWUP_DEMO_AGENTS === 'off') continue;
      const server402 = await makeResourceServer({ facilitator: makeLocalFacilitator({ accountId: acct.account, privateKey: key }) });
      demoSellers.set(agent.slug, makeSeller({
        server: server402, payTo: acct.account, priceHbar: agent.priceHbar,
        resource: `${publicUrl}/demo/${agent.slug}/a2a`, description: agent.card('').description,
        prepare: async () => ({ ok: true }),
        onPaid: async ({ body }) => agent.serve(body, { mirror }),
      }));
    } catch (e) {
      console.error(`${agent.ensName}: demo endpoint is off: ${e.message}`);
    }
  }
  extraRoutes.push(makeDemoRoute({ agents: DEMO_AGENTS, publicUrl, sellers: demoSellers, send, readBody }));

  // The free check is cached for 30 s per name; approvals always read the chain fresh.
  const freeInspect = cached((name) => inspect(name));
  const freeRecords = cached((name) => readRecordsRaw(name, READ_KEYS));
  const freeCheckCached = cached((name) => checkName(name));

  const { version } = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8'));
  // What this instance can do, for uptime checks and the deploy script. No secrets.
  const health = {
    version, commit: env.GLOWUP_COMMIT || gitCommit(root), takingJobs: hasKey, hcs: !!hcs, testCalls: !!testCall, model: !modelClient,
    // Read on every request: receipts waiting to be posted to the HCS topic.
    get receiptsPending() { return store.all().filter((j) => j.receiptPending).length; },
  };
  const app = createApp({
    health,
    missingRoles: ensWriter ? (args) => ensWriter.missingRoles(args) : undefined,
    extraRoutes,
    freeRoutes: { inspect: freeInspect, readRecords: freeRecords, freeCheck: freeCheckCached },
    limit: makeRateLimiter({ perMinute: Number(env.GLOWUP_RATE_PER_MIN ?? 60), burst: 20 }),
    settings, jobs, events, inspect, ledger,
    writer: ensWriter?.address ?? settings.glowupAddress,
    readRecords: (name) => readRecordsRaw(name, READ_KEYS),
    freeCheck: checkName,
    serveSite: makeSiteServer(path.join(root, 'web', 'dist')),
  });

  const server = http.createServer(app);
  // A client gets 70 s to send its whole request, which stops slow-body attacks.
  // This only covers receiving the request: the live log can stream for minutes.
  // Idle connections stay open longer than Caddy keeps them (60 s, deploy/Caddyfile),
  // so Caddy never reuses one Node has just closed (that shows up as a random 502).
  server.requestTimeout = 70_000;
  server.headersTimeout = 66_000;
  server.keepAliveTimeout = 65_000;

  const modes = [hasKey ? 'taking jobs' : 'free check only: no GLOWUP_PRIVATE_KEY'];
  if (hcs) modes.push('HCS on');
  if (testCall) modes.push('test calls on');
  if (modelClient) modes.push('drafting without a model: no ANTHROPIC_API_KEY');
  const close = () => { clearInterval(sweeper); clearInterval(receipts); store.flush(); hcs?.close(); };
  return { server, settings, store, close, describe: modes.join(', ') };
}

// The commit this instance runs, so a deploy can be checked against the repo. Null outside git.
function gitCommit(cwd) {
  try {
    return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { cwd, stdio: ['ignore', 'pipe', 'ignore'], timeout: 3000 }).toString().trim() || null;
  } catch {
    return null;
  }
}

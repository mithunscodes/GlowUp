// Start the real Glow-Up server: website + API on one port.
//   GLOWUP_ENV=/path/to/.env npm start
// Without GLOWUP_PRIVATE_KEY it still serves the free check, but takes no jobs.
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createPublicClient, http as viemHttp } from 'viem';
import { sepolia } from 'viem/chains';
import { loadEnv } from './env.js';
import { settings as readSettings } from './config.js';
import { makeSiteServer } from './http.js';
import { makeStore } from './store.js';
import { makeEvents } from './events.js';
import { makeJobs } from './jobs.js';
import { makeEnsReader } from './ens.js';
import { makeEnsWriter } from './ens-write.js';
import { verifyApproval } from './approval.js';
import { makeMirror, waitForPayment } from './hedera.js';
import { makeHcs } from './hcs.js';
import { readTopic, summarize } from './ledger.js';
import { makeTestCaller } from './testcall.js';
import { createApp } from './app.js';
import { freeCheck, runInterview, gatherSources, makeRecordReader, makeSafeFetch } from '../interview/index.js';
import { READ_KEYS } from '../interview/records.js';

const env = loadEnv();
const settings = readSettings(env);
settings.team = (env.GLOWUP_TEAM_PAYERS ?? '').split(',').map((s) => s.trim()).filter(Boolean);
const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));

const publicClient = createPublicClient({ chain: sepolia, transport: viemHttp(settings.sepoliaRpc, { timeout: 30_000 }) });
const inspect = makeEnsReader({ client: publicClient });
const readRecordsRaw = makeRecordReader({ client: publicClient });
const safeFetch = makeSafeFetch();
const mirror = makeMirror();
const hasKey = !!env.GLOWUP_PRIVATE_KEY;
const ensWriter = hasKey ? makeEnsWriter({ privateKey: env.GLOWUP_PRIVATE_KEY, publicClient, rpcUrl: settings.sepoliaRpc }) : null;
const hcs = hasKey && settings.topicId && settings.hederaAccountId
  ? makeHcs({ accountId: settings.hederaAccountId, privateKey: env.GLOWUP_PRIVATE_KEY, topicId: settings.topicId }) : null;
const testCall = hasKey && settings.hederaAccountId
  ? makeTestCaller({ accountId: settings.hederaAccountId, privateKey: env.GLOWUP_PRIVATE_KEY, capHbar: env.GLOWUP_TEST_CAP_HBAR }) : null;

const store = makeStore({ file: path.resolve(root, settings.dataDir, 'jobs.json') });
const events = makeEvents(store);
const jobs = makeJobs({
  store, events, settings: hasKey ? settings : { ...settings, glowupAddress: null },
  deps: {
    checkPayment: (args) => waitForPayment({ ...args, mirror, isUsed: () => false }),
    gather: (name) => gatherSources({ name, readRecords: readRecordsRaw, safeFetch }),
    testCall,
    runInterview: (args) => runInterview({ ...args, readRecords: readRecordsRaw, safeFetch }),
    inspect,
    verifyApproval: (args) => verifyApproval({ ...args, client: publicClient }),
    ensWriter,
    hcs,
  },
});

let ledgerCache = { at: 0, value: null };
async function ledger() {
  if (!settings.topicId) return summarize([], { topicId: 'none' });
  if (Date.now() - ledgerCache.at < 15_000 && ledgerCache.value) return ledgerCache.value;
  const value = summarize(await readTopic({ mirror, topicId: settings.topicId }), { topicId: settings.topicId, team: settings.team });
  ledgerCache = { at: Date.now(), value };
  return value;
}

const app = createApp({
  settings, jobs, events, inspect, ledger,
  writer: ensWriter?.address ?? settings.glowupAddress,
  readRecords: (name) => readRecordsRaw(name, READ_KEYS),
  freeCheck: async (name) => {
    const { notes, ...check } = await freeCheck({ name, readRecords: readRecordsRaw, safeFetch });
    return check;
  },
  serveSite: makeSiteServer(path.join(root, 'web', 'dist')),
});

const server = http.createServer(app);
server.requestTimeout = 0; // the live log stays open for minutes
server.listen(settings.port, () => {
  console.log(`Glow-Up on http://localhost:${settings.port} (${hasKey ? 'taking jobs' : 'free check only: no GLOWUP_PRIVATE_KEY'}${hcs ? ', HCS on' : ''}${testCall ? ', test calls on' : ''})`);
});

for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    store.flush();
    hcs?.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}

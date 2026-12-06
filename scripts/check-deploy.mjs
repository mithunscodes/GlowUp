// Smoke-check a running Glow-Up from the outside, with no keys and no payments.
//   node scripts/check-deploy.mjs https://your-host.sslip.io
// Checks: health, security headers, the site, the agent card, the x402 402 reply,
// a free check on haikusmith.eth, the ledger, and the demo agents' cards.
import { execFileSync } from 'node:child_process';

const base = (process.argv[2] ?? 'http://localhost:8787').replace(/\/$/, '');
let failed = 0;

async function check(label, fn) {
  try {
    const note = await fn();
    console.log(`ok    ${label}${note ? `: ${note}` : ''}`);
  } catch (e) {
    failed += 1;
    console.log(`FAIL  ${label}: ${e.message}`);
  }
}
function must(cond, msg) { if (!cond) throw new Error(msg); }
const get = (path, init) => fetch(`${base}${path}`, { ...init, signal: AbortSignal.timeout(60_000) });

await check('health', async () => {
  const r = await get('/api/health');
  must(r.ok, `HTTP ${r.status}`);
  const h = await r.json();
  must(h.ok, 'not ok');
  must(h.takingJobs, 'not taking jobs: is GLOWUP_PRIVATE_KEY set?');
  const local = localCommit();
  const commit = h.commit ? `commit ${h.commit}${local && local !== h.commit ? ` (this checkout is at ${local}: redeploy?)` : ''}, ` : '';
  return `v${h.version}, ${commit}hcs ${h.hcs ? 'on' : 'OFF'}, test calls ${h.testCalls ? 'on' : 'OFF'}, model ${h.model ? 'on' : 'off (quoting sources)'}${h.receiptsPending ? `, ${h.receiptsPending} receipt(s) waiting for HCS` : ''}`;
});

await check('site and security headers', async () => {
  const r = await get('/');
  must(r.ok, `HTTP ${r.status}`);
  must((await r.text()).includes('id="app"'), 'not the Glow-Up page');
  must(r.headers.get('content-security-policy'), 'no CSP');
  must(r.headers.get('x-content-type-options') === 'nosniff', 'no nosniff');
  if (base.startsWith('https:')) must(r.headers.get('strict-transport-security'), 'no HSTS');
});

await check('agent card', async () => {
  const r = await get('/.well-known/agent-card.json');
  must(r.ok, `HTTP ${r.status}`);
  const card = await r.json();
  must(card.url?.startsWith(base) || JSON.stringify(card).includes(base), `card does not point at ${base}: set GLOWUP_PUBLIC_URL`);
  return card.name;
});

await check('x402 price (402)', async () => {
  // Answers go with it, so the price shows however much the name has on record.
  const body = { name: 'haikusmith.eth', answers: { what: 'Writes haiku.', who: 'Anyone', hire: 'Over x402' } };
  const r = await get('/api/x402/glowup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  must(r.status === 402, `HTTP ${r.status}`);
  const req = JSON.parse(Buffer.from(r.headers.get('payment-required') ?? '', 'base64').toString());
  const offer = req.accepts?.[0];
  must(offer?.network === 'hedera:testnet', 'not on hedera:testnet');
  return `${Number(offer.amount) / 1e8} HBAR to ${offer.payTo}`;
});

await check('free check on haikusmith.eth', async () => {
  const r = await get('/api/names/haikusmith.eth');
  must(r.ok, `HTTP ${r.status}`);
  const info = await r.json();
  must(info.genuine, 'resolver not recognised as genuine');
  return `writePath ${info.writePath}, ${Object.keys(info.records ?? {}).length} records`;
});

await check('profile as data (haikusmith.eth)', async () => {
  const r = await get('/api/profiles/haikusmith.eth');
  must(r.ok, `HTTP ${r.status}`);
  const p = await r.json();
  return `${p.profile.lines.length} lines, ${p.profile.verified} verified`;
});

await check('directory of profiled agents', async () => {
  const r = await get('/api/profiles');
  must(r.ok, `HTTP ${r.status}`);
  const { profiles } = await r.json();
  must(Array.isArray(profiles), 'no profiles list');
  return profiles.map((x) => x.name).join(', ') || 'empty';
});

await check('llms.txt for agents', async () => {
  const r = await get('/llms.txt');
  must(r.ok, `HTTP ${r.status}`);
  must(/text\/plain/.test(r.headers.get('content-type') ?? ''), `served as ${r.headers.get('content-type')}`);
  must((await r.text()).includes('/api/x402/glowup'), 'does not describe the x402 endpoint');
});

await check('ledger', async () => {
  const r = await get('/api/ledger');
  must(r.ok, `HTTP ${r.status}`);
  const l = await r.json();
  return `${l.jobs?.length ?? 0} jobs, ${l.revenueHbar} HBAR earned`;
});

for (const slug of ['haikusmith', 'fxquoter']) {
  await check(`demo agent ${slug}`, async () => {
    const r = await get(`/demo/${slug}/.well-known/agent-card.json`);
    must(r.ok, `HTTP ${r.status}`);
    const paid = await get(`/demo/${slug}/a2a`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"message":"hello"}' });
    must(paid.status === 402, `its endpoint answered ${paid.status}, not 402`);
  });
}

console.log(failed ? `\n${failed} check(s) failed` : '\nAll checks passed');
process.exit(failed ? 1 : 0);

function localCommit() {
  try { return execFileSync('git', ['rev-parse', '--short=7', 'HEAD'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim(); } catch { return null; }
}

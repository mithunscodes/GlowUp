// The Glow-Up HTTP API (contract: web/API.md) plus the built website.
// createApp takes every dependency, so tests run it with fakes.
import { send, readBody, cors, HttpError } from './http.js';
import { FINISHED } from './events.js';
import { grantTx, revokeTx } from './ens-tx.js';
import { clientKey } from './ratelimit.js';
import { cleanName } from './names.js';
import { parseAgentContext } from '../interview/parse-profile.js';
import { HEDERA } from './config.js';

export function createApp({ settings, jobs, events, inspect, freeCheck, readRecords, ledger, writer, serveSite, extraRoutes = [], limit, freeRoutes, health = {}, missingRoles }) {
  const free = { inspect, readRecords, freeCheck, ...freeRoutes };
  let directory = { at: 0, rows: null };
  async function route(req, res, url) {
    let p;
    try {
      p = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    } catch {
      throw new HttpError(400, 'Bad path');
    }
    const method = req.method;

    for (const r of extraRoutes) {
      if (await r(req, res, url)) return;
    }

    if (p[0] !== 'api') {
      if (method === 'GET' || method === 'HEAD') return serveSite(url.pathname, res);
      throw new HttpError(404, 'Not found');
    }

    if (p[1] === 'health' && method === 'GET') return send(res, 200, { ok: true, ...health });

    // Free check
    if (p[1] === 'names' && p.length === 3 && method === 'GET') {
      const name = cleanName(p[2]);
      if (!name) throw new HttpError(400, 'Give an ENS name ending in .eth');
      const [info, records, check] = await Promise.all([free.inspect(name), free.readRecords(name), free.freeCheck(name)]);
      return send(res, 200, { ...info, records, priceHbar: settings.priceHbar, freeCheck: check });
    }
    // The directory: every name Glow-Up has written (from the public ledger),
    // with its profile read live from ENS. Names whose profile is gone are left out.
    if (p[1] === 'profiles' && p.length === 2 && method === 'GET') {
      const words = (url.searchParams.get('q') ?? '').toLowerCase().slice(0, 100).split(/\s+/).filter(Boolean);
      const answer = () => send(res, 200, { profiles: directory.rows
        .filter((r) => words.every((w) => r.text.includes(w)))
        .map(({ text, ...row }) => row) });
      if (Date.now() - directory.at < 60_000 && directory.rows) return answer();
      const book = await ledger();
      const names = [...new Set((book?.jobs ?? [])
        .filter((j) => (j.stage ?? 'written') === 'written' && cleanName(j.name ?? ''))
        .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
        .map((j) => cleanName(j.name)))].slice(0, 50);
      const rows = await mapLimit(names, 8, async (name) => {
        try {
          const records = await free.readRecords(name);
          const profile = parseAgentContext(records?.['agent-context']);
          if (!profile) return null;
          const price = profile.lines.find((l) => l.section === 'price')?.text ?? null;
          const text = [name, profile.description, ...profile.lines.map((l) => l.text)].join('\n').toLowerCase();
          return { name, description: profile.description ?? null, class: records.class ?? null, verified: profile.verified, lines: profile.lines.length, price, updated: profile.updated ?? null, profile: `/api/profiles/${name}`, text };
        } catch {
          return null;
        }
      });
      directory = { at: Date.now(), rows: rows.filter(Boolean) };
      return answer();
    }
    // A Glow-Up profile as data, for agents choosing whom to hire. Read live from ENS.
    if (p[1] === 'profiles' && p.length === 3 && method === 'GET') {
      const name = cleanName(p[2]);
      if (!name) throw new HttpError(400, 'Give an ENS name ending in .eth');
      const records = await free.readRecords(name);
      const profile = parseAgentContext(records?.['agent-context']);
      if (!profile) return send(res, 404, { error: `${name} has no Glow-Up profile yet`, check: `/api/names/${name}` });
      const job = String(records.glowup ?? profile.glowup_job ?? '').match(/^hcs:(0\.0\.\d+)\/(\d+)$/);
      // The agent's own endpoint records, as it set them (not checked by Glow-Up beyond the test call).
      const endpoints = {};
      for (const [key, value] of Object.entries(records)) {
        const m = key.match(/^agent-endpoint\[([a-z0-9]+)\]$/);
        if (m && /^https:\/\//.test(String(value))) endpoints[m[1]] = String(value);
      }
      return send(res, 200, {
        name, profile, class: records.class ?? null, endpoints,
        receipt: job ? `${HEDERA.hashscan}/topic/${job[1]}/message/${job[2]}` : (jobs.latestReceipt?.(name) ?? null),
      });
    }
    if (p[1] === 'names' && p.length === 4 && (p[3] === 'grant' || p[3] === 'revoke') && method === 'GET') {
      const name = cleanName(p[2]);
      if (!name) throw new HttpError(400, 'Give an ENS name ending in .eth');
      const info = await inspect(name);
      if (!info.resolver || !info.genuine) throw new HttpError(409, 'This name has no resolver that supports permissions');
      if (p[3] === 'grant') {
        const keys = (url.searchParams.get('keys') ?? '').split(',');
        let out;
        try { out = grantTx({ resolver: info.resolver, keys, writer }); } catch (e) { throw new HttpError(400, e.message); }
        // Already granted (an earlier job): nothing for the owner to send.
        if (missingRoles) {
          const missing = await missingRoles({ resolver: info.resolver, keys: out.keys ?? keys }).catch(() => null);
          if (missing && !missing.length) return send(res, 200, { ...out, tx: null, alreadyGranted: true });
        }
        return send(res, 200, out);
      }
      return send(res, 200, { tx: revokeTx({ resolver: info.resolver, writer }).tx });
    }

    // Jobs
    if (p[1] === 'jobs' && p.length === 2 && method === 'POST') return send(res, 200, jobs.openJob(await readBody(req)));
    if (p[1] === 'jobs' && p.length >= 3) {
      const id = p[2];
      if (p.length === 3 && method === 'GET') return send(res, 200, jobs.get(id));
      if (p[3] === 'pay' && method === 'POST') return send(res, 200, await jobs.pay(id, await readBody(req)));
      if (p[3] === 'retry' && method === 'POST') return send(res, 200, jobs.retry(id));
      if (p[3] === 'answers' && method === 'POST') return send(res, 200, await jobs.answers(id, await readBody(req)));
      if (p[3] === 'approve' && method === 'POST') return send(res, 200, await jobs.approve(id, await readBody(req)));
      if (p[3] === 'events' && method === 'GET') {
        jobs.mustGet(id);
        return events.subscribe(id, req, res);
      }
    }

    if (p[1] === 'ledger' && method === 'GET') return send(res, 200, await ledger());
    throw new HttpError(404, 'Not found');
  }

  return async function handler(req, res) {
    const url = new URL(req.url, 'http://glowup.local');
    try {
      if (cors(req, res, settings.allowedOrigins ?? [])) return;
      // Limit the API, but never the live log (one long request per page).
      if (limit && url.pathname.startsWith('/api/') && !url.pathname.endsWith('/events')) {
        const r = limit(clientKey(req, settings.trustProxy));
        if (!r.ok) return send(res, 429, { error: 'Too many requests: try again in a moment' }, { 'retry-after': String(r.retryAfter) });
      }
      await route(req, res, url);
    } catch (err) {
      const status = err.status ?? 500;
      if (status >= 500) console.error(new Date().toISOString(), req.method, url.pathname, err);
      if (!res.headersSent) send(res, status, { error: status >= 500 && !err.status ? 'Something went wrong on the server' : err.message });
      else res.end();
    }
  };
}

export { FINISHED };

// Runs fn over items with at most `limit` running at once, keeping the order.
export async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i], i);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return out;
}

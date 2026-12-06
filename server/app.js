// The Glow-Up HTTP API (contract: web/API.md) plus the built website.
// createApp takes every dependency, so tests run it with fakes.
import { send, readBody, cors, HttpError } from './http.js';
import { FINISHED } from './events.js';
import { grantTx, revokeTx } from './ens-tx.js';
import { clientKey } from './ratelimit.js';
import { cleanName } from './names.js';
import { makeProfiles } from './profiles.js';

export function createApp({ settings, jobs, events, inspect, freeCheck, readRecords, ledger, writer, serveSite, extraRoutes = [], limit, freeRoutes, health = {}, missingRoles }) {
  const free = { inspect, readRecords, freeCheck, ...freeRoutes };
  const profiles = makeProfiles({ readRecords: (name) => free.readRecords(name), ledger, latestReceipt: (name) => jobs?.latestReceipt?.(name) ?? null });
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
    // Free, for agents choosing whom to hire: the directory, and one profile.
    if (p[1] === 'profiles' && p.length === 2 && method === 'GET') return send(res, 200, await profiles.directory(url.searchParams.get('q')));
    if (p[1] === 'profiles' && p.length === 3 && method === 'GET') {
      const name = cleanName(p[2]);
      if (!name) throw new HttpError(400, 'Give an ENS name ending in .eth');
      const { status, body } = await profiles.profile(name);
      return send(res, status, body);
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

export { mapLimit } from './profiles.js';

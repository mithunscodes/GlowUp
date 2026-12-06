// Live interview log over server-sent events. Each line is also kept in job.log,
// so a page that opens late (or reloads) replays what it missed, then follows along.
import { HttpError } from './http.js';

export const FINISHED = new Set(['draft', 'needs_answers', 'done', 'failed']);

// Open streams are capped, so nobody can hold thousands of connections open.
export function makeEvents(store, { maxPerJob = 5, maxTotal = 200 } = {}) {
  const listeners = new Map(); // jobId -> Set(res)
  let open = 0;

  // Each log line carries its position as the SSE id, so a browser that
  // reconnects (it sends Last-Event-ID) gets only the lines it missed.
  function write(res, event, data, id) {
    res.write(`${id != null ? `id: ${id}\n` : ''}${event ? `event: ${event}\n` : ''}data: ${JSON.stringify(data)}\n\n`);
  }

  function log(jobId, line) {
    const entry = typeof line === 'string' ? { text: line } : line;
    let id;
    store.update(jobId, (job) => { id = job.log.push(entry) - 1; });
    for (const res of listeners.get(jobId) ?? []) write(res, null, entry, id);
    return entry;
  }

  function done(jobId) {
    for (const res of listeners.get(jobId) ?? []) {
      write(res, 'done', {});
      res.end();
      open -= 1;
    }
    listeners.delete(jobId);
  }

  function subscribe(jobId, req, res) {
    const job = store.get(jobId);
    if (!FINISHED.has(job.status)) {
      if ((listeners.get(jobId)?.size ?? 0) >= maxPerJob) throw new HttpError(429, 'Too many open live logs for this job');
      if (open >= maxTotal) throw new HttpError(503, 'Too many open live logs right now: try again shortly');
    }
    res.writeHead(200, {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
    });
    const last = Number.parseInt(req.headers?.['last-event-id'] ?? '', 10);
    const from = Number.isInteger(last) && last >= 0 ? last + 1 : 0;
    job.log.forEach((entry, i) => { if (i >= from) write(res, null, entry, i); });
    if (FINISHED.has(job.status)) {
      write(res, 'done', {});
      res.end();
      return;
    }
    if (!listeners.has(jobId)) listeners.set(jobId, new Set());
    listeners.get(jobId).add(res);
    open += 1;
    const ping = setInterval(() => res.write(': ping\n\n'), 20_000);
    ping.unref?.();
    req.on('close', () => {
      clearInterval(ping);
      if (listeners.get(jobId)?.delete(res)) open -= 1;
    });
  }

  return { log, done, subscribe, count: (jobId) => (jobId ? listeners.get(jobId)?.size ?? 0 : open) };
}

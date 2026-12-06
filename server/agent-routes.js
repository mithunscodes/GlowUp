// Routes for other agents: Glow-Up's paid x402 endpoint and its agent card.
import { readBody, send } from './http.js';

export function makeX402Route({ seller }) {
  return async function x402Route(req, res, url) {
    if (url.pathname !== '/api/x402/glowup') return false;
    if (req.method === 'GET') {
      // Same 402 for a GET, so tools that probe with GET still see the price.
      await seller(req, res, { probe: true });
      return true;
    }
    if (req.method !== 'POST') return false;
    await seller(req, res, await readBody(req));
    return true;
  };
}

// What an agent must send, checked before Glow-Up asks for any money.
export function makePrepare({ freeCheck, publicUrl }) {
  return async function prepare(body) {
    if (body.probe) return { ok: true };
    const name = String(body.name ?? '').trim().toLowerCase();
    if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/.test(name)) return { ok: false, status: 400, error: 'Send JSON: { "name": "youragent.eth", "answers"?: { "what", "who", "hire" } }' };
    const hasAnswers = body.answers && ['what', 'who', 'hire'].some((k) => String(body.answers[k] ?? '').trim());
    const check = await freeCheck(name);
    if (check.needsAnswers && !hasAnswers) {
      return { ok: false, status: 422, error: `${name} has too little public information. Send answers to these questions with the request.`, extra: { questions: check.questions, freeCheck: `${publicUrl}/api/names/${name}` } };
    }
    return { ok: true, name, answers: hasAnswers ? body.answers : undefined };
  };
}

export function makeOnPaid({ jobs, publicUrl }) {
  return async function onPaid({ ready, payment }) {
    if (!ready.name) return { error: 'Nothing to do for a probe' };
    const job = jobs.openPaidJob({ name: ready.name, answers: ready.answers, payment });
    return {
      jobId: job.id,
      name: job.name,
      status: `${publicUrl}/api/jobs/${job.id}`,
      events: `${publicUrl}/api/jobs/${job.id}/events`,
      approve: `${publicUrl}/#/job/${job.id}`,
      note: 'The draft is written to ENS only after the name owner approves it at the approve link.',
    };
  };
}

export function sendJson(res, body) {
  send(res, 200, body, { 'cache-control': 'public, max-age=300' });
}

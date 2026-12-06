// The life of a Glow-Up job: open it, confirm the HBAR payment, interview the
// agent, let the owner approve, write to ENS, post the receipt to HCS.
// Every outside system is passed in, so the whole flow runs in tests without a chain.
import { HttpError } from './http.js';
import { HEDERA, JOB_TTL_MS } from './config.js';

const NAME_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)*\.eth$/i;

export function publicJob(job) {
  if (!job) return null;
  const { answers, payment, costs, mode, grantTx, ...rest } = job;
  return { ...rest, payment: payment ? { payer: payment.payer, link: payment.link } : undefined };
}

export function makeJobs({ store, events, settings, deps, now = () => Date.now() }) {
  const { checkPayment, gather, testCall, runInterview } = deps;
  const running = new Set();

  function mustGet(id) {
    const job = store.get(id);
    if (!job) throw new HttpError(404, 'No such job');
    return job;
  }

  function openJob({ name, answers } = {}) {
    const clean = String(name ?? '').trim().toLowerCase();
    if (!NAME_RE.test(clean)) throw new HttpError(400, 'Give an ENS name ending in .eth');
    if (!settings.glowupAddress) throw new HttpError(503, 'Glow-Up is not set up to take payments yet');
    const job = store.create({
      name: clean,
      status: 'awaiting_payment',
      answers: answers && typeof answers === 'object' ? pickAnswers(answers) : undefined,
      priceHbar: settings.priceHbar,
      expiresAt: now() + JOB_TTL_MS,
    });
    return {
      id: job.id, name: job.name, priceHbar: job.priceHbar,
      payTo: settings.glowupAddress, accountId: settings.hederaAccountId, expiresAt: job.expiresAt,
    };
  }

  async function pay(id, { txHash } = {}) {
    const job = mustGet(id);
    if (job.status !== 'awaiting_payment') return { ok: true, status: job.status };
    if (now() > job.expiresAt) throw new HttpError(410, 'This job expired: open a new one');
    const hash = String(txHash ?? '').toLowerCase();
    if (!store.claimPayment(hash)) throw new HttpError(409, 'That payment was already used for another job');
    let result;
    try {
      result = await checkPayment({ txHash: hash, payTo: settings.glowupAddress, payToAccountId: settings.hederaAccountId, minHbar: job.priceHbar });
    } catch (e) {
      store.releasePayment(hash);
      throw new HttpError(502, `Couldn't check the payment on Hedera: ${e.message}`);
    }
    if (!result.ok) {
      store.releasePayment(hash);
      throw new HttpError(402, result.error);
    }
    store.update(id, { status: 'paid', payment: result, team: (settings.team ?? []).includes(result.payer) });
    events.log(id, { text: `Payment of ${result.amountHbar} HBAR confirmed on Hedera`, kind: 'paid', link: result.link });
    start(id);
    return { ok: true, status: 'paid' };
  }

  function start(id) {
    if (!runInterview || running.has(id)) return null;
    running.add(id);
    const done = interview(id).finally(() => running.delete(id));
    return done;
  }

  async function answers(id, body = {}) {
    const job = mustGet(id);
    if (job.status !== 'needs_answers') throw new HttpError(409, 'This job is not waiting for answers');
    const picked = pickAnswers(body);
    if (!picked) throw new HttpError(400, 'Answer at least one question');
    store.update(id, { answers: picked, status: 'paid' });
    events.log(id, { text: 'Thanks: got your answers, carrying on' });
    start(id);
    return { ok: true };
  }

  async function interview(id) {
    const job = mustGet(id);
    store.update(id, { status: 'interviewing', error: undefined });
    const log = (line) => events.log(id, line);
    try {
      const found = await gather(job.name);
      const recordCount = Object.keys(found.records ?? {}).length;
      log({ text: recordCount ? `Read ${recordCount} record${recordCount === 1 ? '' : 's'} on ${job.name}` : `${job.name} has no records yet` });
      if (found.sources.some((s) => s.title === 'Agent card')) log({ text: 'Found its agent card' });

      let paidTest;
      const offer = found.payment?.offers?.[0];
      if (offer && testCall) {
        log({ text: `Its endpoint asks ${offer.amount} of ${offer.asset} on ${offer.network} per call over x402` });
        const t = await testCall({ endpoint: found.payment.endpoint, offer });
        if (t.ok) {
          paidTest = t;
          store.update(id, (j) => { j.costs = { ...j.costs, testCallHbar: t.amountHbar }; j.testCall = { endpoint: t.endpoint, txId: t.txId }; });
          log({ text: `Glow-Up paid ${t.amount} for a test call: it answered`, kind: 'paid', link: t.txId ? `${HEDERA.hashscan}/transaction/${t.txId}` : undefined });
        } else {
          log({ text: `Test call not made: ${t.reason}`, kind: 'warn' });
        }
      }

      log({ text: 'Drafting the profile, then checking every line against its sources' });
      const out = await runInterview({ name: job.name, ownerAnswers: job.answers, paidTest });
      if (out.status === 'needs_answers') {
        store.update(id, { status: 'needs_answers', questions: out.questions });
        log({ text: 'Not enough public information: please answer three short questions', kind: 'warn' });
        return;
      }
      const dropped = out.verified?.dropped?.length ?? 0;
      if (dropped) log({ text: `${dropped} line${dropped === 1 ? '' : 's'} cut: no source backs ${dropped === 1 ? 'it' : 'them'}`, kind: 'warn' });
      if (out.removedFromSources?.length) log({ text: `Ignored ${out.removedFromSources.length} sentence(s) in its sources that gave orders to an AI`, kind: 'warn' });
      store.update(id, (j) => {
        j.status = 'draft';
        j.draftedAt = now();
        j.draft = { verified: out.verified, records: out.records, sources: out.sources, removedFromSources: out.removedFromSources };
        j.costs = { ...j.costs, modelTokens: out.usage ? (out.usage.input_tokens ?? 0) + (out.usage.output_tokens ?? 0) : 0, model: out.model };
      });
      log({ text: 'Draft ready for the owner to review' });
    } catch (e) {
      store.update(id, { status: 'failed', error: e.message });
      log({ text: `Something went wrong: ${e.message}`, kind: 'warn' });
    } finally {
      events.done(id);
    }
  }

  return { mustGet, openJob, pay, answers, interview, start, get: (id) => publicJob(mustGet(id)) };
}

export function pickAnswers(a) {
  const out = {};
  for (const key of ['what', 'who', 'hire']) {
    const v = String(a[key] ?? '').trim().slice(0, 600);
    if (v) out[key] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

export const hashscanTx = (consensusAt) => `${HEDERA.hashscan}/transaction/${consensusAt}`;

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
  const { checkPayment } = deps;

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
    return { ok: true, status: 'paid' };
  }

  return { mustGet, openJob, pay, get: (id) => publicJob(mustGet(id)) };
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

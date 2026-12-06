// The life of a Glow-Up job: open it, confirm the HBAR payment, interview the
// agent, let the owner approve, write to ENS, post the receipt to HCS.
// Every outside system is passed in, so the whole flow runs in tests without a chain.
import { HttpError } from './http.js';
import { cleanName } from './names.js';
import { modelCostUsd, parseRates } from './model-cost.js';
import { formatEther } from 'viem';
import { JOB_TTL_MS, SEPOLIA, ENS } from './config.js';
import { directWriteTx } from './ens-tx.js';
import { jobReceipt } from './hcs.js';
import { hashscanTx, tinybarToHbar, hbarToTinybar } from './hedera.js';
import { randomInt } from 'node:crypto';


export function publicJob(job) {
  if (!job) return null;
  const { answers, payment, costs, mode, grantTx, ...rest } = job;
  return { ...rest, payment: payment ? { payer: payment.payer, link: payment.link } : undefined };
}

// onError gets the full error for the server log; people see briefError's one line.
export function makeJobs({ store, events, settings, deps, now = () => Date.now(), maxUnpaid = 500, onError = (where, id, e) => console.error(`job ${id}: ${where}:`, e) }) {
  const { checkPayment, gather, testCall, runInterview, inspect, verifyApproval, ensWriter, hcs } = deps;
  const running = new Set();

  // Post the job's receipt to the public HCS topic. A failure only logs a warning.
  const posting = new Set();
  async function postReceipt(id, stage) {
    if (!hcs) return null;
    const key = `${id}:${stage}`;
    if (posting.has(key)) return null; // already on its way
    posting.add(key);
    try {
      const posted = await hcs.submit(jobReceipt(store.get(id), { stage }));
      store.update(id, { ...(stage === 'drafted' ? { hcsDrafted: posted } : { hcs: posted }), receiptPending: undefined });
      events.log(id, { text: `Receipt posted to the public ledger (message ${posted.sequence})`, link: posted.link });
      return posted;
    } catch (e) {
      // Remembered, so the next start posts it: the ledger shouldn't miss a paid job.
      store.update(id, { receiptPending: stage });
      onError('receipt', id, e);
      events.log(id, { text: `Couldn't post the receipt to Hedera yet: ${briefError(e)}`, kind: 'warn' });
      return null;
    } finally {
      posting.delete(key);
    }
  }

  // Tries again to post receipts that Hedera didn't take, while the server runs.
  async function retryReceipts() {
    const pending = store.all().filter((j) => j.receiptPending && !['paid', 'interviewing'].includes(j.status));
    const posted = await Promise.all(pending.map((j) => postReceipt(j.id, j.receiptPending)));
    return posted.filter(Boolean).length;
  }

  function mustGet(id) {
    const job = store.get(id);
    if (!job) throw new HttpError(404, 'No such job');
    return job;
  }

  function openJob({ name, answers } = {}) {
    const clean = cleanName(name);
    if (!clean) throw new HttpError(400, 'Give an ENS name ending in .eth');
    if (!settings.glowupAddress) throw new HttpError(503, 'Glow-Up is not set up to take payments yet');
    // Unpaid jobs cost nothing to open, so keep their number bounded: drop expired ones first.
    let unpaid = store.all().filter((j) => j.status === 'awaiting_payment');
    if (unpaid.length >= maxUnpaid) {
      for (const j of unpaid) if (now() > j.expiresAt) store.remove(j.id);
      unpaid = store.all().filter((j) => j.status === 'awaiting_payment');
      if (unpaid.length >= maxUnpaid) throw new HttpError(503, 'Too many unpaid jobs are open right now: try again in a few minutes');
    }
    // At most 0.001 HBAR (100,000 tinybars) on top of the price, different for every open job: the amount says which job a payment is for.
    const taken = new Set(unpaid.map((j) => j.priceHbar));
    let priceHbar;
    do priceHbar = tinybarToHbar(hbarToTinybar(settings.priceHbar) + BigInt(randomInt(1, 100_000)));
    while (taken.has(priceHbar));
    const job = store.create({
      name: clean,
      status: 'awaiting_payment',
      answers: answers && typeof answers === 'object' ? pickAnswers(answers) : undefined,
      priceHbar,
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
    const expired = now() > job.expiresAt;
    const hash = String(txHash ?? '').toLowerCase();
    if (!store.claimPayment(hash)) throw new HttpError(409, 'That payment was already used for another job');
    let result;
    try {
      result = await checkPayment({ txHash: hash, payTo: settings.glowupAddress, payToAccountId: settings.hederaAccountId, minHbar: job.priceHbar, exactHbar: job.priceHbar });
    } catch (e) {
      store.releasePayment(hash);
      onError('payment check', id, e);
      throw new HttpError(502, `Couldn't check the payment on Hedera: ${briefError(e)}`);
    }
    if (!result.ok) {
      store.releasePayment(hash);
      throw new HttpError(402, result.error);
    }
    // A slow check must not cost anyone their payment: an expired job still takes a
    // payment that Hedera recorded before the job expired.
    if (expired && !(paidAtMs(result) <= job.expiresAt)) {
      store.releasePayment(hash);
      throw new HttpError(410, 'This job expired: open a new one');
    }
    store.update(id, { status: 'paid', payment: result, team: (settings.team ?? []).includes(result.payer) });
    events.log(id, { text: `Payment of ${result.amountHbar} HBAR confirmed on Hedera`, kind: 'paid', link: result.link });
    start(id);
    return { ok: true, status: 'paid' };
  }

  // An agent paid over x402: the payment is already settled, so start at once.
  function openPaidJob({ name, answers, payment }) {
    const clean = cleanName(name);
    if (!clean) throw new HttpError(400, 'Give an ENS name ending in .eth');
    const job = store.create({
      name: clean, status: 'paid', via: 'x402', priceHbar: settings.priceHbar,
      answers: answers && typeof answers === 'object' ? pickAnswers(answers) : undefined,
      payment: { payer: payment.payer, txHash: payment.txId, amountHbar: payment.amountHbar, link: payment.txId ? hashscanTx(payment.txId) : null },
      team: (settings.team ?? []).includes(payment.payer),
    });
    events.log(job.id, { text: `Paid ${payment.amountHbar} HBAR over x402 by ${payment.payer}`, kind: 'paid', link: job.payment.link });
    start(job.id);
    return job;
  }

  function start(id) {
    if (!runInterview || running.has(id)) return null;
    running.add(id);
    const done = interview(id).finally(() => running.delete(id));
    return done;
  }

  // A paid job that failed (an RPC timeout, a site down) can run again without a new payment.
  function retry(id) {
    const job = mustGet(id);
    if (job.status !== 'failed') throw new HttpError(409, 'Only a failed job can be tried again');
    if (!job.payment) throw new HttpError(409, 'This job was never paid');
    if ((job.retries ?? 0) >= 3) throw new HttpError(429, 'This job was already tried 3 more times: contact Glow-Up with its payment link');
    store.update(id, { status: 'paid', error: undefined, retries: (job.retries ?? 0) + 1 });
    events.log(id, { text: 'Trying again (no new payment)' });
    start(id);
    return { ok: true, status: 'paid' };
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
      // The review page shows these: today's records, and which approve buttons the resolver allows.
      const info = inspect ? await inspect(job.name).catch(() => null) : null;
      store.update(id, { before: found.records ?? {}, writePath: info?.writePath ?? null });
      const recordCount = Object.keys(found.records ?? {}).length;
      log({ text: recordCount ? `Read ${recordCount} record${recordCount === 1 ? '' : 's'} on ${job.name}` : `${job.name} has no records yet` });
      if (found.sources.some((s) => s.title === 'Agent card')) log({ text: 'Found its agent card' });

      // After a restart, never pay the agent twice for the same job.
      let paidTest = job.testCall?.ok ? job.testCall : undefined;
      const offer = found.payment?.offers?.[0];
      if (paidTest) {
        log({ text: 'Using the test call Glow-Up already paid for' });
      } else if (offer && testCall) {
        log({ text: `Its endpoint asks ${priceText(offer)} per call over x402` });
        const t = await testCall({ endpoint: found.payment.endpoint, offer });
        if (t.ok) {
          paidTest = t;
          store.update(id, (j) => { j.costs = { ...j.costs, testCallHbar: t.amountHbar }; j.testCall = { ok: true, endpoint: t.endpoint, txId: t.txId, amount: t.amount, reply: String(t.reply ?? '').slice(0, 1500) }; });
          log({ text: `Glow-Up paid ${t.amount} for a test call: it answered`, kind: 'paid', link: t.txId ? hashscanTx(t.txId) : undefined });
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
        if (String(out.model ?? '').startsWith('extractive')) j.extractive = true;
        j.costs = { ...j.costs, modelTokens: out.usage ? (out.usage.input_tokens ?? 0) + (out.usage.output_tokens ?? 0) : 0, model: out.model, modelUsd: modelCostUsd(out.model, out.usage, parseRates(settings.modelRates)) };
      });
      // Paid and interviewed: the money is on the books now, even if the owner never approves.
      await postReceipt(id, 'drafted');
      log({ text: String(out.model ?? '').startsWith('extractive') ? 'Draft ready (quoted straight from the sources: no model on this server)' : 'Draft ready for the owner to review' });
    } catch (e) {
      onError('interview', id, e);
      store.update(id, { status: 'failed', error: briefError(e) });
      log({ text: `Something went wrong: ${briefError(e)}`, kind: 'warn' });
    } finally {
      events.done(id);
    }
  }

  // Jobs with an approval being handled right now: a second approval sent at the
  // same moment must not pass the checks too and write (and pay gas) twice.
  const approving = new Set();

  async function approve(id, body = {}) {
    const job = mustGet(id);
    if (job.status === 'done') throw new HttpError(409, 'This profile was already written');
    if (job.status !== 'draft') throw new HttpError(409, 'There is no draft to approve yet');
    if (approving.has(id)) throw new HttpError(409, 'This draft is already being approved');
    approving.add(id);
    try {
      return await approveDraft(id, job, body);
    } finally {
      approving.delete(id);
    }
  }

  async function approveDraft(id, job, { fields, mode, signature, signer, grantTx } = {}) {
    if (!['delegated', 'direct'].includes(mode)) throw new HttpError(400, 'Choose how to write: delegated or direct');
    const info = await inspect(job.name);
    if (!info.owner || !info.resolver) throw new HttpError(409, `${job.name} has no owner or resolver Glow-Up can write to`);
    if (mode === 'delegated' && info.writePath !== 'delegated') throw new HttpError(409, 'This resolver does not support a delegated write: write it yourself instead');
    if (mode === 'direct' && !['delegated', 'direct'].includes(info.writePath)) throw new HttpError(409, 'This resolver does not let the owner write these records');
    const check = await verifyApproval({ jobId: id, name: job.name, fields, signature, signer, owner: info.owner });
    if (!check.ok) throw new HttpError(403, check.error);
    const log = (line) => events.log(id, line);
    log({ text: 'Owner approval signature checked' });

    let reply;
    let writeTx = null;
    if (mode === 'delegated') {
      // No grant transaction is fine when Glow-Up already holds the roles: the write checks them.
      if (grantTx != null && !/^0x[0-9a-fA-F]{64}$/.test(String(grantTx))) throw new HttpError(400, 'That permission transaction hash is not valid');
      store.update(id, { status: 'writing' });
      try {
        if (grantTx) {
          await ensWriter.confirmGrant({ txHash: grantTx, resolver: info.resolver, owner: info.owner });
          log({ text: 'Permission confirmed on Sepolia', link: `${SEPOLIA.explorer}/tx/${grantTx}` });
        } else {
          log({ text: 'Glow-Up already has permission for these records' });
        }
        const w = await ensWriter.writeDelegated({ name: job.name, resolver: info.resolver, fields });
        writeTx = w.txHash;
        if (w.gasUsed && w.effectiveGasPrice) {
          store.update(id, (j) => { j.costs = { ...j.costs, sepoliaGasEth: formatEther(BigInt(w.gasUsed) * BigInt(w.effectiveGasPrice)) }; });
        }
        log({ text: `Wrote ${Object.keys(fields).length} records to ${job.name}`, link: `${SEPOLIA.explorer}/tx/${writeTx}` });
      } catch (e) {
        store.update(id, { status: 'draft' });
        onError('ENS write', id, e);
        throw new HttpError(502, `The write to Sepolia failed: ${briefError(e)}`);
      }
      reply = { txHash: writeTx };
    } else {
      reply = { tx: directWriteTx({ name: job.name, resolver: info.resolver, fields }) };
      log({ text: 'Write ready: the owner sends it from their wallet' });
    }

    store.update(id, { status: 'done', mode, written: fields, writeTx, grantTx: grantTx ?? null, signer });
    // In direct mode the owner sends the write themselves, so Glow-Up can only say it was approved.
    const hcsLink = (await postReceipt(id, mode === 'direct' ? 'approved' : 'written'))?.link ?? null;
    store.update(id, (j) => {
      j.links = {
        payment: j.payment?.link ?? null,
        write: writeTx ? `${SEPOLIA.explorer}/tx/${writeTx}` : null,
        hcs: hcsLink,
        ens: `${ENS.app}/${j.name}`,
      };
    });
    return reply;
  }

  // Forget jobs nobody paid for once they expire (a day later, so a late
  // payment can still be matched by hand from the logs).
  function sweep() {
    let removed = 0;
    for (const job of store.all()) {
      if (job.status === 'awaiting_payment' && now() > job.expiresAt + 24 * 60 * 60 * 1000) removed += store.remove(job.id) ? 1 : 0;
    }
    return removed;
  }

  // On boot: carry on with interviews a restart cut short. A write cut short goes back
  // to the draft, since Glow-Up can't know whether its transaction went out.
  function recover() {
    let n = 0;
    for (const job of store.all()) {
      if (job.status === 'paid' || job.status === 'interviewing') {
        events.log(job.id, { text: 'The server restarted: carrying on with the interview', kind: 'warn' });
        if (start(job.id)) n += 1;
      } else if (job.status === 'writing') {
        store.update(job.id, { status: 'draft' });
        events.log(job.id, { text: 'The server restarted during the write: check the ENS app, and approve again if the profile is not there', kind: 'warn' });
        n += 1;
      } else if (job.status === 'draft' && job.writePath === undefined && inspect) {
        // Drafted by an older version that didn't keep the write path: look it up once.
        inspect(job.name).then((info) => store.update(job.id, { writePath: info?.writePath ?? null }), () => {});
        n += 1;
      }
      if (job.receiptPending && !['paid', 'interviewing'].includes(job.status)) {
        postReceipt(job.id, job.receiptPending);
        n += 1;
      }
    }
    return n;
  }

  // The newest receipt Glow-Up posted for a name it wrote, for the profiles route.
  function latestReceipt(name) {
    const done = store.all().filter((j) => j.name === name && j.status === 'done' && j.hcs?.link);
    return done.sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0))[0]?.hcs.link ?? null;
  }

  return { latestReceipt, retryReceipts, retry, recover, sweep, mustGet, openJob, openPaidJob, pay, answers, interview, start, approve, get: (id) => publicJob(mustGet(id)) };
}

export function priceText(offer) {
  if (offer.asset === '0.0.0' && /^hedera:/.test(offer.network) && /^\d+$/.test(String(offer.amount))) {
    return `${tinybarToHbar(BigInt(offer.amount))} HBAR${offer.network === 'hedera:testnet' ? ' (Hedera testnet)' : ''}`;
  }
  return `${offer.amount} of ${offer.asset} on ${offer.network}`;
}

export function pickAnswers(a) {
  const out = {};
  for (const key of ['what', 'who', 'hire']) {
    const v = String(a[key] ?? '').trim().slice(0, 600);
    if (v) out[key] = v;
  }
  return Object.keys(out).length ? out : undefined;
}

// Hedera consensus time ("seconds.nanos") in milliseconds, or NaN when unknown.
function paidAtMs(result) {
  const [sec, nanos = '0'] = String(result?.consensusAt ?? '').split('.');
  return /^\d+$/.test(sec) ? Number(sec) * 1000 + Math.floor(Number(nanos.padEnd(9, '0').slice(0, 9)) / 1e6) : NaN;
}

// Chain libraries (viem) put a one-line summary in shortMessage and pages of
// detail in message: show people the summary.
export function briefError(e) {
  // Timeouts read as what they are, not as a library's wording.
  if (e?.name === 'TimeoutError' || e?.name === 'APIConnectionTimeoutError' || /^Request timed out\.?$/.test(String(e?.message ?? ''))) {
    return 'it took too long to answer';
  }
  const text = String(e?.shortMessage || e?.message || e || 'unknown error');
  const first = text.split('\n').find((l) => l.trim()) ?? text;
  return first.length > 300 ? `${first.slice(0, 297)}…` : first.trim();
}

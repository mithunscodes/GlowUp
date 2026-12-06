// A job: live interview, the draft to review and approve, and the receipt.
import { api } from '../api.js';
import { connect, signText, sendSepolia } from '../wallet.js';
import { applyOwnerEdits } from '../../../interview/verify.js';
import { buildRecords } from '../../../interview/profile.js';
import { approvalMessage } from '../../../shared/approval.js';
import { app, SECTION_NAMES, esc, setBusy, showError, recordsTable } from '../ui.js';
import { makeLogTracker } from '../log-stream.js';
import { autosize } from '../autosize.js';

let events;
let logTracker = makeLogTracker();
// The router stops the live log when the page changes.
export function stopFollowing() {
  events?.close();
  events = undefined;
}

export async function jobPage(id) {
  app.innerHTML = `<section class="job"><div id="job-head"></div><div id="log-wrap" class="card"><h3>Live interview</h3><ol id="log" class="log" aria-live="polite"></ol></div><div id="job-body"></div></section>`;
  const job = await api.job(id).catch((err) => { app.innerHTML = `<p class="error">${esc(err.message)}</p>`; return null; });
  if (!job) return;
  renderHead(job);
  // The stream replays the log from the start: skip the lines drawn here already.
  logTracker = makeLogTracker(job.log?.length ?? 0);
  if (['interviewing', 'paid'].includes(job.status)) follow(id);
  else document.getElementById('log-wrap').hidden = !job.log?.length;
  for (const line of job.log ?? []) addLog(line);
  renderBody(job);
}

function renderHead(job) {
  const steps = [['paid', 'Paid'], ['interviewing', 'Interview'], ['draft', 'Your review'], ['done', 'On ENS']];
  const order = ['awaiting_payment', 'needs_answers', 'paid', 'interviewing', 'draft', 'writing', 'done'];
  // A paid job waiting on answers is mid-interview, not before payment.
  let status = job.status === 'needs_answers' && job.payment ? 'interviewing' : job.status;
  if (status === 'failed' && job.payment) status = 'paid'; // it failed after the payment landed
  const at = order.indexOf(status);
  document.getElementById('job-head').innerHTML = `
    <h1>${esc(job.name)}</h1>
    <ol class="steps">${steps.map(([key, label]) => `<li class="${order.indexOf(key) <= at ? 'on' : ''}">${label}</li>`).join('')}</ol>
    ${job.status === 'failed' ? `<p class="error">${esc(job.error ?? 'This job failed.')}</p>` : ''}`;
}

function addLog(line) {
  const log = document.getElementById('log');
  if (!log) return;
  const li = document.createElement('li');
  li.className = line.kind ?? '';
  li.innerHTML = `${esc(line.text)}${line.link ? ` <a href="${esc(line.link)}" target="_blank" rel="noopener">view</a>` : ''}`;
  log.appendChild(li);
  li.scrollIntoView({ block: 'nearest' });
}

function follow(id) {
  events?.close();
  events = api.events(id);
  events.onmessage = (msg) => {
    if (!logTracker.fresh(msg.lastEventId)) return;
    try { addLog(JSON.parse(msg.data)); } catch { /* ignore */ }
  };
  events.addEventListener('done', async () => {
    events.close();
    const job = await api.job(id);
    renderHead(job);
    renderBody(job);
  });
  events.onerror = () => { /* the browser reconnects by itself */ };
}

// A payment MetaMask sent but Glow-Up hasn't confirmed yet (a slow mirror node, a
// closed tab): check that same payment again rather than paying twice.
function renderUnpaid(job, body) {
  const saved = JSON.parse(localStorage.getItem(`glowup:${job.id}`) ?? 'null');
  if (!saved?.payTx) {
    body.innerHTML = `<div class="card"><p>This job is waiting for its payment. If you didn't pay yet, <a href="#/">start again from the home page</a>.</p></div>`;
    return;
  }
  body.innerHTML = `<div class="card"><p>Your payment was sent from this browser: <code>${esc(saved.payTx.slice(0, 10))}…</code>. Glow-Up hasn't confirmed it yet.</p>
    <button id="recheck" class="primary">Check the payment again</button><div id="recheck-out"></div></div>`;
  document.getElementById('recheck').addEventListener('click', async (e) => {
    setBusy(e.currentTarget, true, 'Checking the payment on Hedera…');
    try {
      await api.pay(job.id, saved.payTx);
      jobPage(job.id);
    } catch (err) { showError('#recheck-out', err); setBusy(e.currentTarget, false); }
  });
}

function renderBody(job) {
  const body = document.getElementById('job-body');
  if (job.status === 'draft') return renderDraft(job, body);
  if (job.status === 'done' || job.status === 'writing') return renderReceipt(job, body);
  if (job.status === 'needs_answers') return renderQuestions(job, body);
  if (job.status === 'awaiting_payment') return renderUnpaid(job, body);
  if (job.status === 'failed' && job.payment) {
    body.innerHTML = '<div class="card"><p>Your payment is safe: trying again costs nothing.</p><button id="retry" class="primary">Try again</button><div id="retry-out"></div></div>';
    document.getElementById('retry').addEventListener('click', async (e) => {
      setBusy(e.currentTarget, true, 'Starting…');
      try {
        await api.retry(job.id);
        body.innerHTML = '';
        renderHead({ ...job, status: 'paid' });
        document.getElementById('log-wrap').hidden = false;
        follow(job.id);
      } catch (err) { showError('#retry-out', err); setBusy(e.currentTarget, false); }
    });
  }
}

// Paid, but the sources turned out too thin: the owner answers here and the interview carries on.
function renderQuestions(job, body) {
  const questions = job.questions?.length ? job.questions : [
    { id: 'what', question: 'What does your agent do, in one or two sentences?' },
    { id: 'who', question: 'Who is it for?' },
    { id: 'hire', question: 'How do people or agents hire it, and what does it cost?' },
  ];
  body.innerHTML = `
    <form id="job-answers" class="card answers">
      <p><strong>Glow-Up found too little public information about ${esc(job.name)}.</strong> Answer these and the interview carries on. Your answers are labelled <em>Owner says</em> in the profile.</p>
      ${questions.map((q) => `<label>${esc(q.question)}<textarea name="${esc(q.id)}" maxlength="400"></textarea></label>`).join('')}
      <button type="submit" class="primary">Carry on</button>
      <div id="answers-error"></div>
    </form>`;
  const form = document.getElementById('job-answers');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const button = form.querySelector('button');
    setBusy(button, true, 'Sending…');
    try {
      await api.answers(job.id, Object.fromEntries(new FormData(form).entries()));
      body.innerHTML = '';
      document.getElementById('log-wrap').hidden = false;
      follow(job.id);
    } catch (err) {
      showError('#answers-error', err);
      setBusy(button, false);
    }
  });
}

function currentEdits(form) {
  const edits = {};
  form.querySelectorAll('[data-line]').forEach((el) => {
    const i = Number(el.dataset.line);
    const original = el.dataset.original;
    if (el.closest('.line')?.classList.contains('removed')) edits[i] = '';
    else if (el.value.trim() !== original) edits[i] = el.value.trim();
  });
  const d = form.querySelector('[name=description]');
  if (d && d.value.trim() !== d.dataset.original) edits.description = d.value.trim();
  return edits;
}

function finalRecords(job, form) {
  const edited = applyOwnerEdits(job.draft.verified, currentEdits(form));
  const r = job.draft.records;
  return buildRecords({ name: job.name, verified: edited, avatar: r.avatar, header: r.header, jobRef: r.glowup, now: new Date(job.draftedAt ?? Date.now()) });
}

function renderDraft(job, body) {
  const v = job.draft.verified;
  const grouped = Object.keys(SECTION_NAMES).map((section) => [section, v.lines.map((l, i) => ({ ...l, i })).filter((l) => l.section === section)]).filter(([, ls]) => ls.length);
  body.innerHTML = `
    <div class="compare">
      <div class="card before"><h3>Before</h3>${recordsTable(job.before)}</div>
      <form id="draft" class="card after">
        <h3>After <span class="muted">(edit anything; edited lines become "Owner says")</span></h3>
        ${job.via === 'x402' && [v.description, ...(v.lines ?? [])].some((l) => l?.label === 'Owner says') ? '<p class="note">An agent ordered this profile over x402 and sent the answers marked <b>Owner says</b>. Check them: approving makes them your words.</p>' : ''}
        ${job.draft.records.avatar ? `<img class="avatar" alt="Avatar of ${esc(job.name)}" src="${esc(job.draft.records.avatar)}" />` : ''}
        <label class="desc">Bio
          <textarea name="description" rows="3" maxlength="280" data-original="${esc(v.description?.text ?? '')}">${esc(v.description?.text ?? '')}</textarea>
          ${v.description ? `<span class="chip">${esc(v.description.label)}</span>` : ''}
        </label>
        ${grouped.map(([section, lines]) => `
          <h4>${SECTION_NAMES[section]}</h4>
          ${lines.map((l) => `
            <div class="line">
              <input data-line="${l.i}" aria-label="${esc(SECTION_NAMES[section])}: profile line" data-original="${esc(l.text)}" value="${esc(l.text)}" maxlength="160" />
              <span class="chip ${l.label === 'Verified' ? 'good' : ''}" title="${esc(l.evidence.map((e) => `“${e.quote}”`).join('\n'))}">${esc(l.label)}</span>
              <button type="button" class="x" title="Remove this line" aria-label="Remove this line">✕</button>
            </div>`).join('')}`).join('')}
        ${v.dropped?.length ? `<details><summary>${v.dropped.length} line${v.dropped.length > 1 ? 's' : ''} cut because no source backs ${v.dropped.length > 1 ? 'them' : 'it'}</summary><ul>${v.dropped.map((d) => `<li><s>${esc(d.text)}</s> <span class="muted">${esc(d.reason)}</span></li>`).join('')}</ul></details>` : ''}
        ${job.draft.removedFromSources?.length ? `<p class="warn-box">Glow-Up ignored ${job.draft.removedFromSources.length} sentence${job.draft.removedFromSources.length > 1 ? 's' : ''} in this agent's pages that tried to give instructions to an AI.</p>` : ''}
        ${v.missing?.length ? `<p class="muted">Not found anywhere: ${esc(v.missing.join(', '))}.</p>` : ''}
        <details><summary>Sources (${job.draft.sources.length})</summary><ul class="sources">${job.draft.sources.map((s) => `<li><span class="chip">${esc(s.label)}</span>${esc(s.title)}${s.origin?.startsWith('http') ? ` · <a href="${esc(s.origin)}" target="_blank" rel="noopener">open</a>` : ''}</li>`).join('')}</ul></details>
        <details><summary>Exact records that will be written</summary><div id="final"></div></details>
      </form>
    </div>
    <div class="card approve">
      <h3>Approve and write to ENS</h3>
      ${job.writePath === 'delegated' ? `
        <button id="delegate" class="primary">Let Glow-Up manage my profile</button>
        <p class="fine">One permission signature lets Glow-Up change only these records: description, avatar, header, agent-context, class and glowup. It can never touch your address, endpoints or payment details. The permission covers these records on every name that uses your resolver, and you can take it back any time (<a href="#" id="revoke">revoke</a>).</p>` : ''}
      ${['delegated', 'direct'].includes(job.writePath) ? '<button id="direct" class="secondary">Write it now (I sign the write)</button>' : ''}
      ${job.writePath === 'read-only' ? '<p>Copy the records above into your resolver. Glow-Up can\'t write to this kind of resolver.</p>' : ''}
      <div id="approve-out"></div>
    </div>`;

  const form = document.getElementById('draft');
  autosize(form.querySelector('[name=description]'));
  const refresh = () => {
    try { document.getElementById('final').innerHTML = recordsTable(finalRecords(job, form)); }
    catch (err) { document.getElementById('final').innerHTML = `<p class="error">${esc(err.message)}</p>`; }
  };
  form.addEventListener('input', refresh);
  form.querySelectorAll('.x').forEach((b) => b.addEventListener('click', () => { b.closest('.line').classList.toggle('removed'); refresh(); }));
  refresh();

  document.getElementById('delegate')?.addEventListener('click', (e) => approve(job, form, 'delegated', e.currentTarget));
  document.getElementById('direct')?.addEventListener('click', (e) => approve(job, form, 'direct', e.currentTarget));
  document.getElementById('revoke')?.addEventListener('click', (e) => { e.preventDefault(); revoke(job.name, '#approve-out'); });
}

// Take back Glow-Up's setter roles on the owner's resolver. The owner sends it from their wallet.
async function revoke(name, out) {
  try {
    const from = await connect();
    const { tx } = await api.revoke(name);
    const hash = await sendSepolia(from, tx);
    document.querySelector(out).innerHTML = `<p>Permission revoked. <a target="_blank" rel="noopener" href="https://sepolia.etherscan.io/tx/${esc(hash)}">See the transaction</a></p>`;
  } catch (err) { showError(out, err); }
}

async function approve(job, form, mode, button) {
  setBusy(button, true, 'Waiting for your wallet…');
  try {
    const fields = finalRecords(job, form);
    const from = await connect();
    let grantTx;
    if (mode === 'delegated') {
      const { tx } = await api.grant(job.name, Object.keys(fields));
      if (tx) {
        button.textContent = 'Sign the permission (Sepolia)…';
        grantTx = await sendSepolia(from, tx);
      }
    }
    button.textContent = 'Sign your approval…';
    const signature = await signText(from, approvalMessage({ jobId: job.id, name: job.name, fields }));
    const out = await api.approve(job.id, { fields, mode, signature, signer: from, grantTx });
    if (mode === 'direct' && out.tx) {
      button.textContent = 'Sign the write (Sepolia)…';
      await sendSepolia(from, out.tx);
    }
    location.reload();
  } catch (err) {
    showError('#approve-out', err);
    setBusy(button, false);
  }
}

function renderReceipt(job, body) {
  const links = job.links ?? {};
  body.innerHTML = `
    <div class="card receipt">
      <h2>${job.status === 'done' ? `${esc(job.name)} has its glow-up.` : 'Writing to ENS…'}</h2>
      ${recordsTable(job.written ?? job.draft?.records)}
      <ul class="links">
        ${links.payment ? `<li><a target="_blank" rel="noopener" href="${esc(links.payment)}">Payment on HashScan</a></li>` : ''}
        ${links.write ? `<li><a target="_blank" rel="noopener" href="${esc(links.write)}">ENS write on Sepolia</a></li>` : ''}
        ${links.hcs ? `<li><a target="_blank" rel="noopener" href="${esc(links.hcs)}">Job receipt on the Hedera ledger (HCS)</a></li>` : ''}
        ${links.ens ? `<li><a target="_blank" rel="noopener" href="${esc(links.ens)}">See it in the ENS app</a></li>` : ''}
        ${job.status === 'done' ? `<li><a href="#/profile/${encodeURIComponent(job.name)}">Its public profile page</a></li>` : ''}
      </ul>
      ${job.status === 'done' && links.write ? `<p class="fine">Glow-Up keeps permission to update these profile records until you take it back. <button type="button" id="revoke-done" class="secondary">Revoke Glow-Up's permission</button></p><div id="revoke-out"></div>` : ''}
    </div>`;
  document.getElementById('revoke-done')?.addEventListener('click', () => revoke(job.name, '#revoke-out'));
  if (job.status === 'writing') setTimeout(() => jobPage(job.id), 4000);
  if (job.status === 'done') maybeCelebrate(job);
}

// The first time a finished job is shown in this browser, play the glow-up moment.
function maybeCelebrate(job) {
  const key = `glowup-celebrated-${job.id}`;
  try { if (localStorage.getItem(key)) return; localStorage.setItem(key, '1'); } catch { return; }
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const records = job.written ?? job.draft?.records ?? {};
  import('../celebrate.js').then((m) => m.celebrate({ name: job.name, description: records.description })).catch(() => {});
}

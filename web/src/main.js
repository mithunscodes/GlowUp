import './style.css';
import { api } from './api.js';
import { connect, payHbar, signText, sendSepolia, short } from './wallet.js';
import { applyOwnerEdits } from '../../interview/verify.js';
import { buildRecords } from '../../interview/profile.js';
import { approvalMessage } from '../../shared/approval.js';

const app = document.getElementById('app');
const SECTION_NAMES = { does: 'What it does', for: 'Who it is for', skills: 'Skills', price: 'Price', hire: 'How to hire it', limits: 'Limits' };
const RESOLVER_TEXT = {
  permissioned: ['Genuine ENSv2 resolver', 'good'],
  public: ['Shared public resolver', 'warn'],
  custom: ['Custom resolver', 'warn'],
  none: ['No resolver yet', 'bad'],
};
const PATH_TEXT = {
  delegated: 'Glow-Up can write this profile for you after one permission signature, or you can sign the write yourself.',
  direct: 'You sign the write yourself (one signature on Sepolia).',
  'ens-app': 'This name has no resolver yet. Set one in the ENS app first, then come back.',
  'read-only': 'Glow-Up can draft this profile, but you will copy the records into your resolver yourself.',
};

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

function setBusy(button, busy, text) {
  if (!button) return;
  if (busy) { button.dataset.label = button.textContent; button.textContent = text ?? 'Working…'; }
  else if (button.dataset.label) button.textContent = button.dataset.label;
  button.disabled = busy;
}

function showError(where, error) {
  const box = document.querySelector(where);
  if (box) box.innerHTML = `<p class="error">${esc(error?.message ?? error)}</p>`;
}

function recordsTable(records, { empty = 'Nothing here yet: just a name and an address.' } = {}) {
  const rows = Object.entries(records ?? {}).filter(([, v]) => v);
  if (!rows.length) return `<p class="muted">${esc(empty)}</p>`;
  return `<dl class="records">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${
    k === 'avatar' || k === 'header'
      ? (String(v).startsWith('data:image/') || String(v).startsWith('https://') ? `<img alt="${esc(k)}" src="${esc(v)}" />` : esc(v))
      : `<pre>${esc(v)}</pre>`}</dd>`).join('')}</dl>`;
}

// ---------- Home: free check, questions, pay ----------

function home() {
  app.innerHTML = `
    <section class="hero">
      <h1>Give any agent's ENS name a profile people can trust.</h1>
      <p class="lede">Glow-Up interviews the agent, pays to test its endpoint, and writes what it finds to ENS. Every line says where it came from. Nothing is written until the owner approves.</p>
      <form id="check" class="check">
        <input id="name" name="name" aria-label="Your agent's ENS name" placeholder="youragent.eth" autocomplete="off" spellcheck="false" required />
        <button type="submit">Check it free</button>
      </form>
      <div id="check-error" role="alert"></div>
      <p id="recent" class="fine"></p>
    </section>
    <section id="result"></section>
    <section class="how" aria-label="How it works">
      <ol>
        <li><b>Free check</b>Glow-Up reads the name's records on ENS and checks that its resolver is a genuine ENSv2 one.</li>
        <li><b>Pay in HBAR</b>On Hedera testnet, from MetaMask, or from another agent over x402.</li>
        <li><b>Interview</b>It reads the agent's card and pages, then pays the agent's own x402 price for a real test call.</li>
        <li><b>You approve</b>Every line is checked word for word against its source. Only what you approve is written to your name.</li>
      </ol>
      <p class="fine">Every job is posted to a public Hedera topic: see the <a href="#/ledger">ledger</a>, or the <a href="#/agents">agents</a> already profiled.</p>
    </section>`;
  // Names whose Glow-Up profile is live on ENS: each links to its profile.
  api.profiles().then(({ profiles }) => {
    const names = profiles.slice(0, 6).map((x) => x.name);
    const el = document.getElementById('recent');
    if (el && names.length) el.innerHTML = `Recently glowed up: ${names.map((n) => `<a href="#/profile/${encodeURIComponent(n)}">${esc(n)}</a>`).join(' · ')} · <a href="#/agents">all agents</a>`;
  }).catch(() => {});
  document.getElementById('check').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('name').value.trim().toLowerCase();
    const button = e.submitter;
    setBusy(button, true, 'Checking…');
    document.getElementById('check-error').innerHTML = '';
    try {
      renderCheck(await api.checkName(name));
    } catch (err) {
      showError('#check-error', err);
    } finally {
      setBusy(button, false);
    }
  });
}

function renderCheck(info) {
  const [resolverLabel, tone] = RESOLVER_TEXT[info.resolverType] ?? ['Unknown resolver', 'warn'];
  const canPay = info.writePath !== 'ens-app';
  const needs = info.freeCheck?.needsAnswers;
  document.getElementById('result').innerHTML = `
    <div class="card">
      <div class="card-head">
        <h2>${esc(info.name)}</h2>
        <span class="badge ${tone}">${esc(resolverLabel)}</span>
      </div>
      <p class="muted">Owner ${esc(short(info.owner))}${info.ownerIsContract ? ' (a smart contract wallet)' : ''}</p>
      <h3>Today's profile</h3>
      ${recordsTable(info.records)}
      <h3>What Glow-Up can check</h3>
      ${info.freeCheck?.found?.length
        ? `<ul class="sources">${info.freeCheck.found.map((s) => `<li><span class="chip">${esc(s.label)}</span>${esc(s.title)}</li>`).join('')}</ul>`
        : '<p class="muted">No agent card, endpoint or README linked from this name.</p>'}
      <p>${esc(PATH_TEXT[info.writePath] ?? '')}</p>
      ${needs && canPay ? `
        <form id="answers" class="answers">
          <p><strong>This name is nearly blank,</strong> so Glow-Up needs three answers from the owner first. You only pay after this.</p>
          ${info.freeCheck.questions.map((q) => `<label>${esc(q.question)}<textarea name="${esc(q.id)}" maxlength="400" required></textarea></label>`).join('')}
        </form>` : ''}
      ${canPay ? `<button id="pay" class="primary">Glow it up · ${esc(info.priceHbar ?? 5)} HBAR</button>
        <p class="fine">Paid from MetaMask on Hedera testnet. MetaMask will show a few extra tinybars (under 0.001 HBAR): they tell Glow-Up which job the payment is for. The interview starts as soon as the payment lands.</p>` : ''}
      <div id="pay-error"></div>
    </div>`;
  document.getElementById('pay')?.addEventListener('click', (e) => startJob(info, e.currentTarget));
}

async function startJob(info, button) {
  let answers;
  const form = document.getElementById('answers');
  if (form) {
    if (!form.reportValidity()) return;
    answers = Object.fromEntries(new FormData(form).entries());
  }
  setBusy(button, true, 'Opening your job…');
  try {
    const job = await api.openJob(info.name, answers);
    const from = await connect();
    button.textContent = `Confirm ${job.priceHbar} HBAR in MetaMask…`;
    const txHash = await payHbar({ from, to: job.payTo, hbar: job.priceHbar });
    button.textContent = 'Checking the payment on Hedera…';
    await api.pay(job.id, txHash);
    localStorage.setItem(`glowup:${job.id}`, JSON.stringify({ name: info.name, payer: from, payTx: txHash }));
    location.hash = `#/job/${job.id}`;
  } catch (err) {
    showError('#pay-error', err);
    setBusy(button, false);
  }
}

// ---------- Job: live interview, preview, approve, receipt ----------

let events;

async function jobPage(id) {
  app.innerHTML = `<section class="job"><div id="job-head"></div><div id="log-wrap" class="card"><h3>Live interview</h3><ol id="log" class="log" aria-live="polite"></ol></div><div id="job-body"></div></section>`;
  const job = await api.job(id).catch((err) => { app.innerHTML = `<p class="error">${esc(err.message)}</p>`; return null; });
  if (!job) return;
  renderHead(job);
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
  events.onmessage = (msg) => { try { addLog(JSON.parse(msg.data)); } catch { /* ignore */ } };
  events.addEventListener('done', async () => {
    events.close();
    const job = await api.job(id);
    renderHead(job);
    renderBody(job);
  });
  events.onerror = () => { /* the browser reconnects by itself */ };
}

function renderBody(job) {
  const body = document.getElementById('job-body');
  if (job.status === 'draft') return renderDraft(job, body);
  if (job.status === 'done' || job.status === 'writing') return renderReceipt(job, body);
  if (job.status === 'needs_answers') return renderQuestions(job, body);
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
          <textarea name="description" maxlength="280" data-original="${esc(v.description?.text ?? '')}">${esc(v.description?.text ?? '')}</textarea>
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
}

// ---------- Ledger ----------

function ledgerRows(jobs) {
  if (!jobs.length) return '<p class="muted">None yet.</p>';
  return `<table><thead><tr><th>When</th><th>Name</th><th>Paid by</th><th>Status</th><th>Earned</th><th>Spent</th><th>Proof</th></tr></thead>
    <tbody>${jobs.map((j) => `<tr class="${j.team ? 'team' : ''}"><td>${esc(new Date(j.at).toLocaleString())}</td><td>${j.stage === 'written' ? `<a href="#/profile/${encodeURIComponent(j.name)}">${esc(j.name)}</a>` : esc(j.name)}</td><td>${esc(j.payer)}${j.via === 'x402' ? ' <span class="chip">agent, over x402</span>' : ''}</td><td>${({ drafted: 'Drafted, owner has not approved', approved: 'Approved, owner sends the write' })[j.stage] ?? 'Written to ENS'}</td><td>${esc(j.revenueHbar)}</td><td>${esc(j.costsHbar)}</td><td>${(j.links ?? []).map((x) => `<a target="_blank" rel="noopener" href="${esc(x.href)}">${esc(x.label)}</a>`).join(' · ')}</td></tr>`).join('')}</tbody></table>`;
}

async function ledger() {
  app.innerHTML = '<section class="ledger"><h1>Glow-Up\'s books</h1><p class="lede">Every job is logged to a public Hedera topic. Revenue counts only payers outside the team: our own test runs are listed separately and count as costs only.</p><div id="books" class="card">Loading…</div></section>';
  try {
    const l = await api.ledger();
    const jobs = l.jobs ?? [];
    document.getElementById('books').innerHTML = `
      ${l.stale ? `<p class="error">The Hedera mirror node isn't answering, so these are the books as of ${esc(new Date(l.staleSince).toLocaleTimeString())}.</p>` : ''}
      <div class="totals">
        <div><span>${esc(l.revenueHbar)}</span>HBAR earned</div>
        <div><span>${esc(l.costsHbar)}</span>HBAR spent</div>
        <div><span>${esc(l.marginHbar)}</span>HBAR margin</div>
        <div><span>${esc(l.outsidePayers ?? 0)}</span>outside payers</div>
        <div><span>${esc(l.agentJobs ?? 0)}</span>jobs bought by agents</div>
      </div>
      <h2>Outside customers</h2>
      ${ledgerRows(jobs.filter((j) => !j.team))}
      <h2>Team tests <span class="muted">(not counted as revenue)</span></h2>
      ${ledgerRows(jobs.filter((j) => j.team))}
      ${l.topicLink ? `<p><a target="_blank" rel="noopener" href="${esc(l.topicLink)}">Open the HCS topic on HashScan</a></p>` : ''}`;
  } catch (err) {
    showError('#books', err);
  }
}

// ---------- Public profile ----------

async function profilePage(name) {
  app.innerHTML = `<section class="profile"><h1>${esc(name)}</h1><div id="profile" class="card">Loading…</div></section>`;
  const box = document.getElementById('profile');
  try {
    const { profile: p, receipt, endpoints = {}, matchesWrite } = await api.profile(name);
    const reach = Object.entries(endpoints).filter(([, href]) => /^https:\/\//.test(href));
    const sections = Object.entries(SECTION_NAMES)
      .map(([key, title]) => [title, p.lines.filter((l) => l.section === key)])
      .filter(([, ls]) => ls.length);
    box.innerHTML = `
      ${matchesWrite === false ? '<p class="error">This profile was changed on ENS after Glow-Up wrote it, so its labels are no longer Glow-Up\'s. Check the receipt for what Glow-Up wrote.</p>' : ''}
      ${p.description ? `<p class="lede">${esc(p.description)}</p>` : ''}
      ${sections.map(([title, ls]) => `<h4>${esc(title)}</h4><ul class="plain">${ls.map((l) => `<li><span class="chip ${l.label === 'Verified' ? 'good' : ''}">${esc(l.label)}</span> ${esc(l.text)}</li>`).join('')}</ul>`).join('')}
      ${reach.length ? `<h4>Where to reach it</h4><ul class="plain">${reach.map(([kind, href]) => `<li><span class="chip">${esc(kind.toUpperCase())}</span> <a target="_blank" rel="noopener" href="${esc(href)}">${esc(href)}</a></li>`).join('')}</ul><p class="fine">From the agent's own ENS records.</p>` : ''}
      ${matchesWrite === true ? `<p class="fine"><span class="chip good">Matches its receipt</span> This is exactly the profile Glow-Up wrote: its fingerprint is in the receipt on Hedera. Check it yourself, without trusting this site: <code>node scripts/verify-profile.mjs ${esc(name)}</code></p>` : ''}
      <p class="fine">Profile by Glow-Up, updated ${esc(p.updated ?? '')}. Every line was checked word for word against the source on its label${p.verified ? `, and ${p.verified} line${p.verified === 1 ? ' was' : 's were'} proven by a paid test call` : ''}.</p>
      <ul class="links">
        ${receipt ? `<li><a target="_blank" rel="noopener" href="${esc(receipt)}">Job receipt on Hedera (HCS)</a></li>` : ''}
        <li><a target="_blank" rel="noopener" href="https://sepolia.app.ens.domains/${encodeURIComponent(name)}">See the records in the ENS app</a></li>
        <li><a href="/api/profiles/${encodeURIComponent(name)}">This profile as JSON</a></li>
        <li><a href="#/agents">All agents with a Glow-Up profile</a></li>
      </ul>`;
  } catch (err) {
    box.innerHTML = `<p>${esc(err.message)}</p><p><a href="#/">Check it free and give it a glow-up</a></p>`;
  }
}

async function agentsPage() {
  app.innerHTML = `<section class="profile"><h1>Agents with a Glow-Up profile</h1>
    <p class="lede">Every line in these profiles was checked word for word against its source. <b>Verified</b> lines were proven by a test call Glow-Up paid for. Agents can read this list as JSON at <a href="/api/profiles">/api/profiles</a>.</p>
    <div id="agents">Loading…</div></section>`;
  const box = document.getElementById('agents');
  try {
    const { profiles } = await api.profiles();
    box.innerHTML = profiles.length
      ? profiles.map((x) => `<div class="card">
          <p class="agent-name"><a href="#/profile/${encodeURIComponent(x.name)}">${esc(x.name)}</a> ${x.verified ? `<span class="chip good">${x.verified} Verified</span>` : ''}</p>
          ${x.description ? `<p>${esc(x.description)}</p>` : ''}
          ${x.price ? `<p class="fine">${esc(x.price)}</p>` : ''}
        </div>`).join('')
      : '<p>No profiles yet. <a href="#/">Be the first</a>.</p>';
  } catch (err) {
    box.innerHTML = `<p>${esc(err.message)}</p>`;
  }
}

// ---------- Router ----------

function route() {
  events?.close();
  const [, page, id] = location.hash.split('/');
  if (page === 'job' && id) return jobPage(id);
  if (page === 'ledger') return ledger();
  if (page === 'agents') return agentsPage();
  if (page === 'profile' && id) return profilePage(decodeURIComponent(id));
  return home();
}
window.addEventListener('hashchange', route);
route();

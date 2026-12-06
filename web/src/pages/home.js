// Home: the free check, the owner's questions, and paying for a job.
import { api } from '../api.js';
import { connect, payHbar, short } from '../wallet.js';
import { app, RESOLVER_TEXT, PATH_TEXT, esc, setBusy, showError, recordsTable } from '../ui.js';

export function home(checkName) {
  app.innerHTML = `
    <section class="hero">
      <h1>Give any agent's ENS name a profile people can <em>trust</em>.</h1>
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
      <div class="how-words">
        <h2>Not a promise. <em>A receipt.</em></h2>
        <p>Glow-Up checks the name for free. You pay in HBAR. It interviews the agent and pays the agent's own price for a real call. Nothing reaches ENS until you approve it, and every step leaves a public record.</p>
        <p class="fine">Every job is posted to a public Hedera topic: see the <a href="#/ledger">ledger</a>, or the <a href="#/agents">agents</a> already profiled.</p>
      </div>
      <div id="receipt" class="receipt-live" aria-live="polite"></div>
    </section>`;
  // Names whose Glow-Up profile is live on ENS: each links to its profile.
  api.profiles().then(({ profiles }) => {
    const names = profiles.slice(0, 6).map((x) => x.name);
    const el = document.getElementById('recent');
    if (el && names.length) el.innerHTML = `Recently glowed up: ${names.map((n) => `<a href="#/profile/${encodeURIComponent(n)}">${esc(n)}</a>`).join(' · ')} · <a href="#/agents">all agents</a>`;
  }).catch(() => {});
  // The latest job Glow-Up wrote, read from its public ledger: a real receipt, not an illustration.
  api.ledger().then((l) => {
    // Newest by time, whatever order the ledger lists them in.
    const job = [...(l.jobs ?? [])].filter((j) => j.stage === 'written' && j.links?.length).sort((a, b) => (b.at ?? 0) - (a.at ?? 0))[0];
    const el = document.getElementById('receipt');
    if (el && job) el.innerHTML = receiptHtml(job);
  }).catch(() => {});
  document.getElementById('check').addEventListener('submit', async (e) => {
    e.preventDefault();
    const name = document.getElementById('name').value.trim().toLowerCase();
    const button = e.submitter;
    setBusy(button, true, 'Checking…');
    document.getElementById('check-error').innerHTML = '';
    try {
      renderCheck(await api.checkName(name));
      // A link to this check that can be shared; replaceState doesn't reload the page.
      history.replaceState(null, '', `#/check/${encodeURIComponent(name)}`);
    } catch (err) {
      showError('#check-error', err);
    } finally {
      setBusy(button, false);
    }
  });
  if (checkName) {
    const form = document.getElementById('check');
    form.elements.name.value = checkName;
    form.requestSubmit(form.querySelector('button'));
  }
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
  // Pressing again after a failure reuses the same job, and the same payment if one
  // was sent, so a slow payment check never makes anyone pay twice.
  // Once a payment is sent, the job it paid for is kept even if the answers change.
  const key = `${info.name}\n${JSON.stringify(answers ?? {})}`;
  if (attempt && attempt.name !== info.name) attempt = null;
  if (attempt && !attempt.txHash && attempt.key !== key) attempt = null;
  try {
    if (!attempt || (!attempt.txHash && Date.now() > attempt.job.expiresAt)) attempt = { key, name: info.name, job: await api.openJob(info.name, answers) };
    const { job } = attempt;
    attempt.from ??= await connect();
    if (!attempt.txHash) {
      button.textContent = `Confirm ${job.priceHbar} HBAR in MetaMask…`;
      attempt.txHash = await payHbar({ from: attempt.from, to: job.payTo, hbar: job.priceHbar });
      // Saved before the check, so the job page can check it again after a reload.
      localStorage.setItem(`glowup:${job.id}`, JSON.stringify({ name: info.name, payer: attempt.from, payTx: attempt.txHash }));
    }
    button.textContent = 'Checking the payment on Hedera…';
    await api.pay(job.id, attempt.txHash);
    localStorage.setItem(`glowup:${job.id}`, JSON.stringify({ name: info.name, payer: attempt.from, payTx: attempt.txHash }));
    attempt = null;
    location.hash = `#/job/${job.id}`;
  } catch (err) {
    showError('#pay-error', err);
    if (attempt?.txHash) document.querySelector('#pay-error')?.insertAdjacentHTML('beforeend', `<p class="muted">Your payment is saved: <a href="#/job/${esc(attempt.job.id)}">its job page</a> can check it again later.</p>`);
    setBusy(button, false, attempt?.txHash ? 'Check the payment again' : undefined);
  }
}

let attempt = null;

function receiptHtml(job) {
  const link = (label) => job.links.find((x) => x.label === label)?.href;
  const row = (text, href) => `<li><span>${text}</span><i></i>${href ? `<a target="_blank" rel="noopener" href="${esc(href)}">view ↗</a>` : '<b>✓</b>'}</li>`;
  const when = new Date(job.at);
  return `
    <p class="receipt-head"><span class="live-dot"></span>Latest job, read from Hedera</p>
    <p class="receipt-name">${esc(job.name)}</p>
    <p class="receipt-when">${esc(when.toLocaleDateString(undefined, { day: 'numeric', month: 'short' }))} · ${esc(when.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' }))}${job.via === 'x402' ? ' · hired by an agent over x402' : ''}</p>
    <ol>
      ${row('Resolver checked: genuine ENSv2')}
      ${row('Paid in HBAR on Hedera', link('payment'))}
      ${Number(job.costsHbar) > 0 ? row(`Paid the agent ${esc(job.costsHbar)} HBAR for a test call`) : ''}
      ${row('Receipt on the public topic', link('HCS'))}
      ${row('Profile written to ENS', link('ENS write'))}
    </ol>
    <a class="receipt-foot" href="#/profile/${encodeURIComponent(job.name)}">See the profile it wrote →</a>`;
}

// The ledger: Glow-Up's books, read from its public Hedera topic.
import { api } from '../api.js';
import { app, esc, showError } from '../ui.js';

function ledgerRows(jobs) {
  if (!jobs.length) return '<p class="muted">None yet.</p>';
  return `<table><thead><tr><th>When</th><th>Name</th><th>Paid by</th><th>Status</th><th>Earned</th><th>Spent</th><th>Proof</th></tr></thead>
    <tbody>${jobs.map((j) => `<tr class="${j.team ? 'team' : ''}"><td>${esc(new Date(j.at).toLocaleString())}</td><td>${j.stage === 'written' ? `<a href="#/profile/${encodeURIComponent(j.name)}">${esc(j.name)}</a>` : esc(j.name)}</td><td>${esc(j.payer)}${j.via === 'x402' ? ' <span class="chip">agent, over x402</span>' : ''}</td><td>${({ drafted: 'Drafted, owner has not approved', approved: 'Approved, owner sends the write' })[j.stage] ?? 'Written to ENS'}</td><td>${esc(j.revenueHbar)}</td><td>${esc(j.costsHbar)}</td><td>${(j.links ?? []).map((x) => `<a target="_blank" rel="noopener" href="${esc(x.href)}">${esc(x.label)}</a>`).join(' · ')}</td></tr>`).join('')}</tbody></table>`;
}

export async function ledger() {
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

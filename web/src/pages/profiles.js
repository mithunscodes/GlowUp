// Public profiles: one agent, and the directory of agents.
import { api } from '../api.js';
import { app, SECTION_NAMES, esc } from '../ui.js';

export async function profilePage(name) {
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
    box.innerHTML = `<p>${esc(err.message)}</p><p><a href="#/check/${encodeURIComponent(name)}">Check ${esc(name)} free and give it a glow-up</a></p>`;
  }
}

export async function agentsPage() {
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

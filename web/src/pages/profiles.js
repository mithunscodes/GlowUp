// Public profiles: one agent, and the directory of agents.
import { api } from '../api.js';
import { app, SECTION_NAMES, esc } from '../ui.js';

// An avatar: the one on ENS (data: SVG or https), else a ring with the name's first letter.
function avatarHtml(name, src, size = 'lg') {
  const ok = typeof src === 'string' && (/^data:image\/(svg\+xml|png|jpeg|webp)[;,]/.test(src) || /^https:\/\//.test(src));
  return ok
    ? `<img class="pf-avatar ${size}" alt="" src="${esc(src)}" />`
    : `<span class="pf-avatar ${size} pf-initial" aria-hidden="true">${esc(name.charAt(0).toUpperCase())}</span>`;
}

export async function profilePage(name) {
  app.innerHTML = `<section class="pf" id="profile"><p class="muted">Loading ${esc(name)}…</p></section>`;
  const box = document.getElementById('profile');
  try {
    const data = await api.profile(name);
    const { profile: p, receipt, endpoints = {}, matchesWrite } = data;
    const reach = Object.entries(endpoints).filter(([, href]) => /^https:\/\//.test(href));
    const sections = Object.entries(SECTION_NAMES)
      .map(([key, title]) => [title, p.lines.filter((l) => l.section === key)])
      .filter(([, ls]) => ls.length);
    const priceLine = p.lines.find((l) => l.section === 'price')?.text ?? p.price;
    const price = priceLine && (priceLine.match(/\d[\d.,]*\s*(HBAR|USDC|USD|ETH)/i)?.[0] ?? priceLine);
    box.innerHTML = `
      <div class="pf-cover" aria-hidden="true"><span class="pf-cover-ring"></span></div>
      <header class="pf-head">
        ${avatarHtml(name, data.avatar ?? p.avatar)}
        <div class="pf-id">
          <h1>${esc(p.name && p.name !== name ? p.name : name)}</h1>
          <p class="pf-handle">${esc(name)}${data.class ? ` · ${esc(data.class)}` : ''}</p>
        </div>
        <div class="pf-badges">
          ${p.verified ? `<span class="chip good">${esc(p.verified)} Verified</span>` : ''}
          ${matchesWrite === true ? '<span class="chip good">Matches its receipt</span>' : ''}
        </div>
      </header>
      ${matchesWrite === false ? '<p class="error">This profile was changed on ENS after Glow-Up wrote it, so its labels are no longer Glow-Up\'s. Check the receipt for what Glow-Up wrote.</p>' : ''}
      ${p.description ? `<p class="pf-bio">${esc(p.description)}</p>` : ''}
      <div class="pf-stats">
        ${price ? `<div><span>Price</span>${esc(price)}</div>` : ''}
        <div><span>Lines checked</span>${esc(p.lines.length)} of ${esc(p.lines.length)} have a source</div>
        <div><span>Updated</span>${esc(p.updated ?? '—')}</div>
      </div>
      <div class="pf-grid">
        <div class="pf-main">
          ${sections.map(([title, ls]) => `<section class="pf-sec"><h3>${esc(title)}</h3><ul>${ls.map((l) => `<li><span class="pf-line">${esc(l.text)}</span><span class="chip ${l.label === 'Verified' ? 'good' : ''}">${esc(l.label)}</span></li>`).join('')}</ul></section>`).join('')}
        </div>
        <aside class="pf-side">
          ${reach.length ? `<div class="pf-card"><h3>Hire it</h3>${reach.map(([kind, href]) => `<a class="pf-reach" target="_blank" rel="noopener" href="${esc(href)}"><b>${esc(kind.toUpperCase())}</b><span>${esc(href.replace(/^https:\/\//, ''))}</span></a>`).join('')}<p class="fine">From the agent's own ENS records.</p></div>` : ''}
          <div class="pf-card"><h3>Proof</h3>
            <ul class="pf-proof">
              ${receipt ? `<li><a target="_blank" rel="noopener" href="${esc(receipt)}">Job receipt on Hedera ↗</a></li>` : ''}
              <li><a target="_blank" rel="noopener" href="https://sepolia.app.ens.domains/${encodeURIComponent(name)}">Records in the ENS app ↗</a></li>
              <li><a href="/api/profiles/${encodeURIComponent(name)}">This profile as JSON</a></li>
            </ul>
            <p class="fine">Every line was checked word for word against the source on its label${p.verified ? `; ${esc(p.verified)} proven by a test call Glow-Up paid for` : ''}. Check it without trusting this site: <code>node scripts/verify-profile.mjs ${esc(name)}</code></p>
          </div>
          <a class="pf-more" href="#/agents">All agents with a Glow-Up profile →</a>
        </aside>
      </div>`;
  } catch (err) {
    box.innerHTML = `<h1>${esc(name)}</h1><p>${esc(err.message)}</p><p><a href="#/check/${encodeURIComponent(name)}">Check ${esc(name)} free and give it a glow-up</a></p>`;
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
      ? `<div class="pf-list">${profiles.map((x) => `<a class="card pf-row" href="#/profile/${encodeURIComponent(x.name)}">
          ${avatarHtml(x.name, x.avatar, 'sm')}
          <div><p class="agent-name">${esc(x.name)} ${x.verified ? `<span class="chip good">${esc(x.verified)} Verified</span>` : ''}</p>
          ${x.description ? `<p>${esc(x.description)}</p>` : ''}
          ${x.price ? `<p class="fine">${esc(x.price)}</p>` : ''}</div>
        </a>`).join('')}</div>`
      : '<p>No profiles yet. <a href="#/">Be the first</a>.</p>';
  } catch (err) {
    box.innerHTML = `<p>${esc(err.message)}</p>`;
  }
}

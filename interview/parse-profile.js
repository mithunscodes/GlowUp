// Read an agent-context record that Glow-Up wrote back into data, so other agents
// can use a profile without parsing markdown. Accepts only Glow-Up's own format.
const HEADINGS = {
  'What it does': 'does', 'Who it is for': 'for', Skills: 'skills', Price: 'price', 'How to hire it': 'hire', Limits: 'limits',
};

export function parseAgentContext(text) {
  const m = String(text ?? '').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!m) return null;
  const meta = {};
  for (const line of m[1].split('\n')) {
    const kv = line.match(/^([a-z_]+): (".*")$/);
    if (!kv) continue;
    try { meta[kv[1]] = JSON.parse(kv[2]); } catch { /* not ours */ }
  }
  if (meta.profile_by !== 'glowup.eth') return null;
  const lines = [];
  const intro = [];
  let section = null;
  for (const raw of m[2].split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const h = line.match(/^## (.+)$/);
    if (h) { section = HEADINGS[h[1]] ?? null; continue; }
    const item = line.match(/^- (.*) \((Verified|From the agent|From README or website|Owner says)\)$/);
    if (item && section) lines.push({ section, text: item[1], label: item[2] });
    else if (!section) intro.push(line);
  }
  return { ...meta, description: intro.join(' ') || undefined, lines, verified: lines.filter((l) => l.label === 'Verified').length };
}

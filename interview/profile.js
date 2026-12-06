// Turn the checked draft into the ENS records Glow-Up writes.
import { checkRecords } from './records.js';

const HEADINGS = {
  does: 'What it does', for: 'Who it is for', skills: 'Skills', price: 'Price', hire: 'How to hire it', limits: 'Limits',
};

function yamlValue(text) {
  return JSON.stringify(oneLine(text)); // JSON strings are valid YAML scalars
}

// Every line stays one line: a newline in a source or an owner edit can't start a
// new heading, list item or front-matter block in agent-context.
export function oneLine(text) {
  return String(text ?? '').replace(/\s+/g, ' ').trim();
}

export function buildAgentContext({ name, verified, updated, jobRef }) {
  const first = (section) => verified.lines.find((l) => l.section === section)?.text;
  const header = [
    '---',
    `name: ${yamlValue(name)}`,
    first('price') ? `price: ${yamlValue(first('price'))}` : null,
    first('hire') ? `how_to_hire: ${yamlValue(first('hire'))}` : null,
    `profile_by: "glowup.eth"`,
    `updated: ${yamlValue(updated)}`,
    jobRef ? `glowup_job: ${yamlValue(jobRef)}` : null,
    '---',
  ].filter(Boolean);
  const body = [];
  if (verified.description) body.push(oneLine(verified.description.text), '');
  for (const [section, heading] of Object.entries(HEADINGS)) {
    const lines = verified.lines.filter((l) => l.section === section);
    if (!lines.length) continue;
    body.push(`## ${heading}`);
    for (const l of lines) body.push(`- ${oneLine(l.text)} (${l.label})`);
    body.push('');
  }
  return `${header.join('\n')}\n\n${body.join('\n').trim()}\n`;
}

export function buildRecords({ name, verified, avatar, header, jobRef, now = new Date() }) {
  const records = { class: 'Agent' };
  if (verified.description) records.description = oneLine(verified.description.text);
  records['agent-context'] = buildAgentContext({ name, verified, updated: now.toISOString().slice(0, 10), jobRef });
  if (avatar) records.avatar = avatar;
  if (header) records.header = header;
  if (jobRef) records.glowup = jobRef;
  const problems = checkRecords(records);
  if (problems.length) throw new Error(`Refusing to write: ${problems.join('; ')}`);
  return records;
}

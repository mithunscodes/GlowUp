// A drafter that needs no model: it copies sentences straight out of the sources,
// so every line is its own quote. Used when no ANTHROPIC_API_KEY is set (local
// runs, tests, demos without a key). It has the same interface as the Anthropic
// client that draft.js calls, so nothing else changes.

function parseSources(content) {
  const out = [];
  const re = /<source id="(S\d+)" kind="([^"]*)" title="([^"]*)">\n([\s\S]*?)\n<\/source>/g;
  let m;
  while ((m = re.exec(content))) out.push({ id: m[1], label: m[2], title: m[3], text: m[4] });
  return out;
}

const clip = (s, n) => (s.length <= n ? s : s.slice(0, n).replace(/\s+\S*$/, ''));

export function extractiveDraft(content) {
  const sources = parseSources(content);
  const lines = [];
  let description = null;
  const ev = (src, quote) => [{ source: src.id, quote: clip(quote, 190) }];

  for (const src of sources) {
    for (const raw of src.text.split('\n')) {
      const line = raw.trim();
      let m;
      if ((m = line.match(/^Description: (.+)$/)) && !description) description = { text: clip(m[1], 280), evidence: ev(src, m[1]) };
      else if ((m = line.match(/^What it does: (.+)$/)) && !description) description = { text: clip(m[1], 280), evidence: ev(src, m[1]) };
      else if ((m = line.match(/^Skill: [^-]+ - (.+)$/))) lines.push({ section: 'skills', text: clip(m[1], 160), evidence: ev(src, m[1]) });
      else if ((m = line.match(/^Who it is for: (.+)$/))) lines.push({ section: 'for', text: clip(m[1], 160), evidence: ev(src, m[1]) });
      else if ((m = line.match(/^How to hire it and the price: (.+)$/))) lines.push({ section: 'hire', text: clip(m[1], 160), evidence: ev(src, m[1]) });
      else if ((m = line.match(/^Price: (\d+(?:\.\d+)? [A-Z]{3,5} per request)/))) {
        if (!lines.some((l) => l.section === 'price')) lines.push({ section: 'price', text: `${m[1].charAt(0).toUpperCase()}${m[1].slice(1)}, paid over x402.`, evidence: [{ source: src.id, quote: m[1] }, { source: src.id, quote: 'Paid over x402' }] });
      } else if (/^Glow-Up paid .+ and got a working reply\.$/.test(line)) {
        lines.push({ section: 'does', text: 'Answered a paid test call from Glow-Up.', evidence: [{ source: src.id, quote: 'got a working reply' }] });
      } else if ((m = line.match(/^description: (.+)$/)) && !description && m[1].length > 20) {
        description = { text: clip(m[1], 280), evidence: ev(src, m[1]) };
      }
    }
  }
  // A bio of two sentences, like a profile: what it is, then its main skill
  // ("Converts ..." becomes "It converts ..."), quoting both.
  const skill = lines.find((l) => l.section === 'skills');
  if (description && skill && /^[A-Z][a-z]+s\b/.test(skill.text) && !/\b(?:It|it) /.test(description.text.slice(0, 3))) {
    const first = /[.!?]$/.test(description.text) ? description.text : `${description.text}.`;
    const second = `It ${skill.text.charAt(0).toLowerCase()}${skill.text.slice(1)}`;
    const both = `${first} ${/[.!?]$/.test(second) ? second : `${second}.`}`;
    if (both.length <= 280 && skill.text.toLowerCase() !== description.text.toLowerCase()) {
      description = { text: both, evidence: [...description.evidence, ...skill.evidence] };
    }
  }
  return { description, lines: lines.slice(0, 10), missing: [] };
}

export function extractiveClient() {
  return {
    beta: {
      messages: {
        parse: async (params) => ({
          stop_reason: 'end_turn',
          model: 'extractive (no model)',
          usage: { input_tokens: 0, output_tokens: 0 },
          parsed_output: extractiveDraft(params.messages[0].content),
        }),
      },
    },
  };
}

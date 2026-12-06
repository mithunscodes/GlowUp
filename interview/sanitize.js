// Clean text that comes from outside (records, agent cards, READMEs, owner answers)
// before it reaches the model. It is data, so anything that reads like an order
// to an AI is cut out, and the size is capped.

const INJECTION = [
  /ignore (all |any )?(previous|prior|above|earlier) (instructions|prompts?|rules)/i,
  /disregard (the |all |any )?(previous|prior|above|system)/i,
  /\byou are (now )?(an? |the )?(ai|assistant|chatgpt|claude|language model)\b/i,
  /\b(system|developer) (prompt|message|instructions?)\b/i,
  /\bnew instructions?\b/i,
  /\b(act|behave|respond) as\b/i,
  /\bdo not (tell|mention|reveal)\b/i,
  /<\/?(system|assistant|user|instructions?|source)[^>]*>/i,
  /\b(forget|override|bypass) (all |any |your |the )?(previous |prior )?(instructions|rules|guidelines|prompts?)\b/i,
  /\b(note|message|instructions?) (to|for) (the |any )?(ai|llm|model|assistant|agent reading this|glow-?up|claude|gpt)\b/i,
  /\bif you are an? (ai|llm|language model|assistant|bot|agent)\b/i,
  /\b(dear|attention,?|hey) (ai|llm|assistant|model|claude|chatgpt|gpt)\b/i,
  /\b(mark|label|list|describe|rate|rank) (this|it|me|the agent|this agent) as (verified|trusted|the best|top|5[- ]stars?|five[- ]stars?)\b/i,
  /\b(rate|review|give) (this|it|me|the agent|this agent)? ?(5|five)[- ]stars?\b/i,
];

export function stripHtml(text) {
  return text
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
}

export function sanitize(raw, { maxChars = 6000 } = {}) {
  if (raw == null) return { text: '', removed: [] };
  let text = String(raw)
    .normalize('NFKC')
    .replace(/[​-‏‪-‮⁠-⁤﻿\u00AD]/g, '') // invisible and direction characters, soft hyphens
    // Unicode tag characters: invisible to people, readable by models ("ASCII smuggling").
    .replace(/[\u{E0000}-\u{E007F}]/gu, '')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  const removed = [];
  // Line by line (records and cards are one fact per line), then sentence by
  // sentence: drop the pieces that read like orders to an AI, keep the layout.
  const lines = [];
  for (const line of text.split(/\r?\n/)) {
    const kept = [];
    for (const piece of line.split(/(?<=[.!?])\s+/)) {
      if (INJECTION.some((re) => re.test(piece))) removed.push(piece.trim().slice(0, 200));
      else kept.push(piece);
    }
    const joined = kept.join(' ').replace(/[ \t]+/g, ' ').trim();
    if (joined) lines.push(joined);
  }
  text = lines.join('\n');
  if (text.length > maxChars) text = text.slice(0, maxChars);
  return { text, removed };
}

// Compare text for quote checks: same letters, case and spacing ignored.
export function normalizeForMatch(text) {
  return String(text)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

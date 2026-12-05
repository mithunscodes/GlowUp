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
    .replace(/[​-‏‪-‮⁠-⁤﻿]/g, '') // invisible and direction characters
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, ' ');
  const removed = [];
  const kept = [];
  // Split into sentences or lines and drop the ones that read like orders to an AI.
  for (const piece of text.split(/(?<=[.!?])\s+|\n+/)) {
    if (INJECTION.some((re) => re.test(piece))) removed.push(piece.trim().slice(0, 200));
    else kept.push(piece);
  }
  text = kept.join(' ').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim();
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

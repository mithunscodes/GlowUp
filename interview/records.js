// Which ENS records Glow-Up may write for a customer, and which it never touches.
// Endpoint, url, payment and address records decide where customers and money go,
// so they are written only by the owner's own signature, never by Glow-Up's grant.

export const WRITABLE_KEYS = ['description', 'avatar', 'header', 'agent-context', 'class', 'glowup'];

const FORBIDDEN = [/^url$/, /^agent-endpoint/, /^payment-preference$/, /^addr/, /^contenthash$/, /^com\./, /^org\./];

export function isWritableKey(key) {
  return WRITABLE_KEYS.includes(key) && !FORBIDDEN.some((re) => re.test(key));
}

// Records we read to learn about an agent (never trusted as instructions).
export const READ_KEYS = [
  'description', 'url', 'com.github', 'com.twitter', 'agent-context',
  'agent-endpoint[a2a]', 'agent-endpoint[mcp]', 'agent-endpoint[web]', 'class', 'avatar', 'header', 'glowup',
];

const LIMITS = { description: 280, 'agent-context': 4000, avatar: 60000, header: 60000, class: 32, glowup: 200 };

export function checkRecords(records) {
  const problems = [];
  for (const [key, value] of Object.entries(records)) {
    if (!isWritableKey(key)) problems.push(`not allowed to write ${key}`);
    else if (typeof value !== 'string') problems.push(`${key} must be text`);
    else if (value.length > (LIMITS[key] ?? 1000)) problems.push(`${key} is too long`);
  }
  return problems;
}

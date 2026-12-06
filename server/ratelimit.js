// A small per-client rate limit, so nobody can make Glow-Up hammer Sepolia,
// the mirror node or other people's agents through the free check.
// Token bucket per key: `burst` requests at once, refilled at `perMinute`.
export function makeRateLimiter({ perMinute = 30, burst = 10, now = () => Date.now(), maxKeys = 10_000 } = {}) {
  const buckets = new Map();
  const rate = perMinute / 60_000;
  return function take(key) {
    const t = now();
    let b = buckets.get(key);
    if (!b) {
      if (buckets.size >= maxKeys) buckets.delete(buckets.keys().next().value);
      b = { tokens: burst, at: t };
      buckets.set(key, b);
    }
    b.tokens = Math.min(burst, b.tokens + (t - b.at) * rate);
    b.at = t;
    if (b.tokens < 1) return { ok: false, retryAfter: Math.ceil((1 - b.tokens) / rate / 1000) };
    b.tokens -= 1;
    return { ok: true };
  };
}

import net from 'node:net';

// Behind our one reverse proxy (Caddy), the client is the LAST X-Forwarded-For
// hop: Caddy adds it, while anything before it could have come from the client.
export function clientKey(req, trustProxy) {
  let ip = req.socket?.remoteAddress ?? '';
  if (trustProxy) {
    const hops = String(req.headers['x-forwarded-for'] ?? '').split(',').map((h) => h.trim()).filter(Boolean);
    if (hops.length) ip = hops[hops.length - 1];
  }
  return bucketFor(ip) || 'unknown';
}

// One bucket per IPv4 address, and per /64 for IPv6: one machine usually has a
// whole /64, so counting single IPv6 addresses would let it rotate past the limit.
export function bucketFor(ip) {
  const s = String(ip).replace(/^\[|\]$/g, '').split('%')[0];
  const mapped = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return mapped[1];
  if (net.isIPv4(s)) return s;
  if (!net.isIPv6(s)) return s;
  const [head, tail = ''] = s.includes('::') ? s.split('::') : [s, null];
  const left = head ? head.split(':') : [];
  const right = tail ? tail.split(':') : [];
  const words = tail === null ? left : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right];
  return `${words.slice(0, 4).map((w) => parseInt(w, 16).toString(16)).join(':')}::/64`;
}

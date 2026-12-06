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

// Behind a reverse proxy (Caddy), the client is the first X-Forwarded-For hop.
export function clientKey(req, trustProxy) {
  if (trustProxy) {
    const fwd = String(req.headers['x-forwarded-for'] ?? '').split(',')[0].trim();
    if (fwd) return fwd;
  }
  return req.socket?.remoteAddress ?? 'unknown';
}

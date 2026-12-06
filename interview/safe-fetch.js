// Fetch pages that an ENS record points to, without letting a record aim Glow-Up
// at its own server's private network, and without hanging or downloading huge files.
import { lookup } from 'node:dns/promises';
import net from 'node:net';

const PRIVATE_V4 = [
  ['10.0.0.0', 8], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.168.0.0', 16], ['100.64.0.0', 10], ['0.0.0.0', 8], ['224.0.0.0', 4],
];

function v4ToInt(ip) {
  return ip.split('.').reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;
}

export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const n = v4ToInt(ip);
    return PRIVATE_V4.some(([base, bits]) => (n >>> (32 - bits)) === (v4ToInt(base) >>> (32 - bits)));
  }
  if (net.isIPv6(ip)) {
    const low = ip.toLowerCase();
    if (low === '::1' || low === '::') return true;
    if (low.startsWith('fc') || low.startsWith('fd') || low.startsWith('fe80')) return true;
    const mapped = low.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    return mapped ? isPrivateAddress(mapped[1]) : false;
  }
  return true;
}

async function checkUrl(url, resolve, allowHosts = []) {
  let u;
  try { u = new URL(url); } catch { throw new Error('not a valid link'); }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('only web links are allowed');
  if (u.username || u.password) throw new Error('links with passwords are not allowed');
  const host = u.hostname.replace(/^\[|\]$/g, '');
  if (allowHosts.includes(host)) return u; // local development only
  if (/^(localhost|.*\.local|.*\.internal|.*\.localhost)$/i.test(host)) throw new Error('private address');
  const addresses = net.isIP(host) ? [host] : (await resolve(host)).map((a) => a.address);
  if (!addresses.length || addresses.some(isPrivateAddress)) throw new Error('private address');
  return u;
}

export function makeSafeFetch({
  fetchImpl = globalThis.fetch,
  resolve = (host) => lookup(host, { all: true }),
  timeoutMs = 8000,
  maxBytes = 300_000,
  allowHosts = [], // e.g. ['localhost'] for a local run; never set in production
} = {}) {
  return async function safeFetch(url, init = {}) {
    let current = url;
    for (let hop = 0; hop < 4; hop++) {
      await checkUrl(current, resolve, allowHosts);
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const res = await fetchImpl(current, { ...init, redirect: 'manual', signal: controller.signal });
        if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
          current = new URL(res.headers.get('location'), current).toString();
          continue;
        }
        const text = await readCapped(res, maxBytes);
        return { status: res.status, headers: res.headers, text, url: current };
      } finally {
        clearTimeout(timer);
      }
    }
    throw new Error('too many redirects');
  };
}

async function readCapped(res, maxBytes) {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const t = await res.text();
    return t.slice(0, maxBytes);
  }
  const reader = res.body.getReader();
  const chunks = [];
  let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.length;
  }
  reader.cancel().catch(() => {});
  return Buffer.concat(chunks.map((c) => Buffer.from(c))).toString('utf8').slice(0, maxBytes);
}

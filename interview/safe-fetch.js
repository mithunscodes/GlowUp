// Fetch pages that an ENS record points to, without letting a record aim Glow-Up
// at its own server's private network, and without hanging or downloading huge files.
import { lookup } from 'node:dns/promises';
import { lookup as dnsLookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';

// Anything that isn't plainly public internet is refused: private, loopback, link-local,
// shared, reserved, multicast and documentation ranges, and IPv6 forms that embed them.
const PRIVATE_V4 = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];

function v4ToInt(ip) {
  return ip.split('.').reduce((n, part) => (n << 8) + Number(part), 0) >>> 0;
}

// '::ffff:7f00:1' -> 8 numbers. Handles '::' and a dotted IPv4 tail.
export function v6Words(ip) {
  let text = ip.toLowerCase().replace(/%.*$/, '');
  const dotted = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted) {
    const n = v4ToInt(dotted[1]);
    text = text.slice(0, -dotted[1].length) + `${(n >>> 16).toString(16)}:${(n & 0xffff).toString(16)}`;
  }
  const [head, tail] = text.split('::');
  const a = head ? head.split(':') : [];
  const b = tail ? tail.split(':') : [];
  const words = text.includes('::') ? [...a, ...Array(8 - a.length - b.length).fill('0'), ...b] : a;
  return words.map((w) => parseInt(w, 16));
}

export function isPrivateAddress(ip) {
  if (net.isIPv4(ip)) {
    const n = v4ToInt(ip);
    return PRIVATE_V4.some(([base, bits]) => (n >>> (32 - bits)) === (v4ToInt(base) >>> (32 - bits)));
  }
  if (net.isIPv6(ip)) {
    const w = v6Words(ip);
    const v4 = () => `${w[6] >>> 8}.${w[6] & 255}.${w[7] >>> 8}.${w[7] & 255}`;
    const zero = (from, to) => w.slice(from, to).every((x) => x === 0);
    // IPv4-mapped (::ffff:a.b.c.d), IPv4-translated (::ffff:0:a.b.c.d), NAT64 (64:ff9b::a.b.c.d)
    if ((zero(0, 5) && w[5] === 0xffff) || (zero(0, 4) && w[4] === 0xffff && w[5] === 0) || (w[0] === 0x64 && w[1] === 0xff9b && zero(2, 6))) return isPrivateAddress(v4());
    if (zero(0, 6)) return true; // ::, ::1, and the old IPv4-compatible form
    if ((w[0] & 0xe000) !== 0x2000) return true; // only global unicast (2000::/3) is public
    if (w[0] === 0x2001 && w[1] === 0x0db8) return true; // documentation
    if (w[0] === 0x2002) return isPrivateAddress(`${w[1] >>> 8}.${w[1] & 255}.${w[2] >>> 8}.${w[2] & 255}`); // 6to4
    return false;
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

// A fetch whose connection uses only addresses that passed the private-address check.
// Checking a name and then letting fetch resolve it again would let a DNS answer
// change in between (DNS rebinding); here the checked answer is the one connected to.
export function makePinnedFetch({ resolve = (host) => lookup(host, { all: true }), allowHosts = [], maxBytes = 300_000 } = {}) {
  return (url, init = {}) => new Promise((done, fail) => {
    const u = new URL(url);
    const lookupChecked = (hostname, opts, cb) => {
      if (allowHosts.includes(hostname)) return dnsLookup(hostname, opts, cb);
      resolve(hostname).then((found) => {
        const list = found.map((a) => ({ address: a.address, family: a.family ?? (net.isIPv6(a.address) ? 6 : 4) }));
        if (!list.length || list.some((a) => isPrivateAddress(a.address))) return cb(new Error('private address'));
        return opts?.all ? cb(null, list) : cb(null, list[0].address, list[0].family);
      }, cb);
    };
    const headers = init.headers instanceof Headers ? Object.fromEntries(init.headers) : init.headers;
    const req = (u.protocol === 'https:' ? https : http).request(u, { method: init.method ?? 'GET', headers, lookup: lookupChecked, signal: init.signal }, (res) => {
      const chunks = [];
      let size = 0;
      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        const out = new Headers();
        for (const [k, v] of Object.entries(res.headers)) for (const x of [].concat(v)) out.append(k, String(x));
        const empty = [101, 204, 205, 304].includes(res.statusCode) || init.method === 'HEAD';
        done(new Response(empty ? null : Buffer.concat(chunks).subarray(0, maxBytes), { status: res.statusCode, headers: out }));
      };
      res.on('data', (c) => { size += c.length; if (size <= maxBytes) chunks.push(c); else { chunks.push(c); res.destroy(); finish(); } });
      res.on('end', finish);
      res.on('error', (e) => (finished ? null : fail(e)));
    });
    req.on('error', fail);
    req.end(init.body ?? undefined);
  });
}

export function makeSafeFetch({
  resolve = (host) => lookup(host, { all: true }),
  timeoutMs = 8000,
  maxBytes = 300_000,
  allowHosts = [], // e.g. ['localhost'] for a local run; never set in production
  fetchImpl = makePinnedFetch({ resolve, allowHosts, maxBytes }),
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

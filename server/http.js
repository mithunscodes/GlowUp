// Small HTTP helpers shared by the real server and the mock: JSON replies,
// bounded request bodies, CORS, and serving the built website.
import { readFile } from 'node:fs/promises';
import path from 'node:path';

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Sent with every reply. The page only talks to its own API; MetaMask is an extension, so it needs nothing here.
export const SECURITY_HEADERS = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
  'x-frame-options': 'DENY',
};
export const SITE_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'";

export function send(res, status, body, headers = {}) {
  res.writeHead(status, { ...SECURITY_HEADERS, 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify(body));
}

export async function readBody(req, limit = 256 * 1024) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > limit) throw new HttpError(413, 'That request is too large');
  }
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'The request body is not valid JSON');
  }
}

// Allow the website's own origin(s). With no list, same-origin only (no header).
export function cors(req, res, allowedOrigins) {
  const origin = req.headers.origin;
  if (origin && (allowedOrigins.includes('*') || allowedOrigins.includes(origin))) {
    res.setHeader('access-control-allow-origin', allowedOrigins.includes('*') ? '*' : origin);
    res.setHeader('vary', 'origin');
    res.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
    res.setHeader('access-control-allow-headers', 'content-type, payment-signature, x-payment');
    res.setHeader('access-control-expose-headers', 'payment-required, payment-response');
  }
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return true;
  }
  return false;
}

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.webp': 'image/webp', '.txt': 'text/plain; charset=utf-8',
  '.woff2': 'font/woff2', '.woff': 'font/woff', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.glb': 'model/gltf-binary',
};

// Serve files from dist; unknown paths get index.html so the site's own routes work.
export function makeSiteServer(distDir) {
  const root = path.resolve(distDir) + path.sep;
  return async function serveSite(pathname, res) {
    let file;
    try {
      file = path.resolve(root, '.' + decodeURIComponent(pathname));
    } catch {
      return send(res, 400, { error: 'Bad path' });
    }
    if (file + path.sep !== root && !file.startsWith(root)) return send(res, 400, { error: 'Bad path' });
    let body;
    try {
      body = await readFile(file);
    } catch {
      file = path.join(root, 'index.html');
      try { body = await readFile(file); } catch { return send(res, 404, { error: 'Site not built: run npm run build' }); }
    }
    const immutable = file.includes(`${path.sep}assets${path.sep}`);
    res.writeHead(200, {
      ...SECURITY_HEADERS,
      ...(path.extname(file) === '.html' ? { 'content-security-policy': SITE_CSP } : {}),
      'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream',
      'cache-control': immutable ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
    res.end(body);
  };
}

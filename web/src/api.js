// Calls to the Glow-Up server. Contract: web/API.md
const BASE = import.meta.env.VITE_API_BASE ?? '';

async function call(path, options = {}) {
  const res = await fetch(`${BASE}${path}`, {
    ...options,
    headers: { 'content-type': 'application/json', ...(options.headers ?? {}) },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  let data = null;
  try { data = await res.json(); } catch { /* empty body */ }
  if (!res.ok) throw new Error(data?.error ?? `Server said ${res.status}`);
  return data;
}

export const api = {
  checkName: (name) => call(`/api/names/${encodeURIComponent(name)}`),
  openJob: (name, answers) => call('/api/jobs', { method: 'POST', body: { name, answers } }),
  pay: (id, txHash) => call(`/api/jobs/${id}/pay`, { method: 'POST', body: { txHash } }),
  retry: (id) => call(`/api/jobs/${id}/retry`, { method: 'POST', body: {} }),
  answers: (id, answers) => call(`/api/jobs/${id}/answers`, { method: 'POST', body: answers }),
  job: (id) => call(`/api/jobs/${id}`),
  approve: (id, body) => call(`/api/jobs/${id}/approve`, { method: 'POST', body }),
  grant: (name, keys) => call(`/api/names/${encodeURIComponent(name)}/grant?keys=${keys.map(encodeURIComponent).join(',')}`),
  revoke: (name) => call(`/api/names/${encodeURIComponent(name)}/revoke`),
  ledger: () => call('/api/ledger'),
  profiles: () => call('/api/profiles'),
  profile: (name) => call(`/api/profiles/${encodeURIComponent(name)}`),
  events: (id) => new EventSource(`${BASE}/api/jobs/${id}/events`),
};

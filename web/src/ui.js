// Shared by every page: the app root, labels, escaping and small UI helpers.
import { walletMessage } from './wallet-errors.js';
export const app = document.getElementById('app');
export const SECTION_NAMES = { does: 'What it does', for: 'Who it is for', skills: 'Skills', price: 'Price', hire: 'How to hire it', limits: 'Limits' };
export const RESOLVER_TEXT = {
  permissioned: ['Genuine ENSv2 resolver', 'good'],
  public: ['Shared public resolver', 'warn'],
  custom: ['Custom resolver', 'warn'],
  none: ['No resolver yet', 'bad'],
};
export const PATH_TEXT = {
  delegated: 'Glow-Up can write this profile for you after one permission signature, or you can sign the write yourself.',
  direct: 'You sign the write yourself (one signature on Sepolia).',
  'ens-app': 'This name has no resolver yet. Set one in the ENS app first, then come back.',
  'read-only': 'Glow-Up can draft this profile, but you will copy the records into your resolver yourself.',
};

export function esc(value) {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function setBusy(button, busy, text) {
  if (!button) return;
  if (busy) { button.dataset.label = button.textContent; button.textContent = text ?? 'Working…'; }
  else if (text || button.dataset.label) button.textContent = text ?? button.dataset.label;
  button.disabled = busy;
}

export function showError(where, error) {
  const box = document.querySelector(where);
  if (box) box.innerHTML = `<p class="error">${esc(walletMessage(error))}</p>`;
}

export function recordsTable(records, { empty = 'Nothing here yet: just a name and an address.' } = {}) {
  const rows = Object.entries(records ?? {}).filter(([, v]) => v);
  if (!rows.length) return `<p class="muted">${esc(empty)}</p>`;
  return `<dl class="records">${rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${
    k === 'avatar' || k === 'header'
      ? (String(v).startsWith('data:image/') || String(v).startsWith('https://') ? `<img alt="${esc(k)}" src="${esc(v)}" />` : esc(v))
      : `<pre>${esc(v)}</pre>`}</dd>`).join('')}</dl>`;
}

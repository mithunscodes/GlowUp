// Local runs only: lay extra records over what ENS returns, so a name can point
// at agents on this machine without writing localhost links to the real chain.
// GLOWUP_DEV_RECORDS=path/to/records.json  ->  { "haikusmith.eth": { "agent-endpoint[a2a]": "http://localhost:…" } }
import { readFileSync } from 'node:fs';

export function withDevRecords(readRecords, overlay = {}) {
  if (!overlay || !Object.keys(overlay).length) return readRecords;
  return async function readWithOverlay(name, keys) {
    const real = await readRecords(name, keys);
    const extra = overlay[String(name).toLowerCase()] ?? {};
    const picked = Object.fromEntries(Object.entries(extra).filter(([k]) => keys.includes(k)));
    return { ...real, ...picked };
  };
}

export function loadDevRecords(path, read = readFileSync) {
  if (!path) return {};
  return JSON.parse(read(path, 'utf8'));
}

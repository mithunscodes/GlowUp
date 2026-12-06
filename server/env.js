// Load settings and keys at start-up. Keys never live in the repo: they come from
// the process environment, or from a .env file whose path is given in GLOWUP_ENV.
import { readFileSync } from 'node:fs';

export function parseEnv(text) {
  const out = {};
  for (const raw of String(text).split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!m) continue;
    let value = m[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    } else {
      value = value.replace(/\s+#.*$/, '');
    }
    out[m[1]] = value;
  }
  return out;
}

// Values already in the environment win over the file, like dotenv.
export function loadEnv({ path = process.env.GLOWUP_ENV, env = process.env, read = readFileSync } = {}) {
  if (!path) return env;
  const fromFile = parseEnv(read(path, 'utf8'));
  for (const [key, value] of Object.entries(fromFile)) if (env[key] === undefined) env[key] = value;
  return env;
}

export function required(env, key) {
  const value = env[key];
  if (!value) throw new Error(`Missing ${key}: set it in the environment or in the file named by GLOWUP_ENV`);
  return value;
}

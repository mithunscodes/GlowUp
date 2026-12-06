// Jobs and used payment hashes, kept in memory and saved to one JSON file so a
// restart (or a redeploy) doesn't lose paid work. Writes are atomic: temp file, then rename.
import { readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

export function newJobId() {
  return randomBytes(9).toString('base64url');
}

export function makeStore({ file, fs = { readFileSync, writeFileSync, renameSync, mkdirSync } } = {}) {
  const jobs = new Map();
  const usedPayments = new Set();
  if (file) {
    try {
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      for (const job of saved.jobs ?? []) jobs.set(job.id, job);
      for (const hash of saved.usedPayments ?? []) usedPayments.add(hash);
    } catch (e) {
      if (e.code !== 'ENOENT') throw new Error(`Can't read the job file ${file}: ${e.message}`);
    }
  }

  let timer = null;
  function saveNow() {
    if (!file) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ jobs: [...jobs.values()], usedPayments: [...usedPayments] }));
    fs.renameSync(tmp, file);
  }
  function save() {
    if (!file || timer) return;
    timer = setTimeout(() => { timer = null; saveNow(); }, 50);
    timer.unref?.();
  }

  return {
    get: (id) => jobs.get(id) ?? null,
    all: () => [...jobs.values()],
    create(fields) {
      const job = { id: newJobId(), createdAt: Date.now(), log: [], ...fields };
      jobs.set(job.id, job);
      save();
      return job;
    },
    update(id, patch) {
      const job = jobs.get(id);
      if (!job) return null;
      Object.assign(job, typeof patch === 'function' ? patch(job) ?? {} : patch);
      job.updatedAt = Date.now();
      save();
      return job;
    },
    remove(id) {
      const had = jobs.delete(id);
      if (had) save();
      return had;
    },
    isUsed: (hash) => usedPayments.has(String(hash).toLowerCase()),
    // Claim before the slow checks, so two jobs can't race on one payment.
    claimPayment(hash) {
      const h = String(hash).toLowerCase();
      if (usedPayments.has(h)) return false;
      usedPayments.add(h);
      save();
      return true;
    },
    releasePayment(hash) {
      usedPayments.delete(String(hash).toLowerCase());
      save();
    },
    flush: saveNow,
  };
}

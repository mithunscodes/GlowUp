// Remember a slow async answer for a short time, and share one in-flight call
// between requests that arrive together. Errors are not cached.
export function cached(fn, { ttlMs = 30_000, max = 500, now = () => Date.now() } = {}) {
  const store = new Map(); // key -> { at, promise }
  return function call(key, ...rest) {
    const hit = store.get(key);
    if (hit && now() - hit.at < ttlMs) return hit.promise;
    if (store.size >= max) store.delete(store.keys().next().value);
    const promise = Promise.resolve().then(() => fn(key, ...rest));
    store.set(key, { at: now(), promise });
    promise.catch(() => { if (store.get(key)?.promise === promise) store.delete(key); });
    return promise;
  };
}

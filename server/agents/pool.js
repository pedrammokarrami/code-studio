/**
 * The token pool.
 *
 * A provider may carry more than one key — `PROVIDER_API_KEYS` (comma
 * separated) or `PROVIDER_API_KEY_1…9`, beside the one in Settings. Calls take
 * the keys in turn, and a key the provider rate-limits or refuses (429, 401,
 * 403) rests for a cooldown while the next key takes the call, so one exhausted
 * quota never stops the factory. A single key is a pool of one.
 *
 * The keys themselves are never logged or returned: only how many there are,
 * how many are ready and how long a resting key still waits.
 */

const state = new Map();

const COOLDOWN_MS = 60_000;
const MAX_REST_MS = 15 * 60_000;

function poolOf(provider) {
  const id = String(provider?.baseUrl || '');
  let pool = state.get(id);
  if (!pool) {
    pool = new Map();
    state.set(id, pool);
  }
  return pool;
}

/** The keys for this endpoint, in order; a single key is a pool of one. */
export function keysFor(provider = {}, env = process.env) {
  const keys = [];
  const push = (value) => {
    const key = String(value || '').trim();
    if (key) keys.push(key);
  };
  push(provider?.apiKey);
  for (const entry of String(env.PROVIDER_API_KEYS || '').split(/[,\n]/)) push(entry);
  for (let index = 1; index <= 9; index += 1) push(env[`PROVIDER_API_KEY_${index}`]);
  return [...new Set(keys)];
}

/** The key that goes next: one that is ready before one that is resting, the longest idle first. */
export function nextKey(provider = {}, { env = process.env, now = Date.now() } = {}) {
  const keys = keysFor(provider, env);
  if (!keys.length) return null;
  const pool = poolOf(provider);
  const entry = (key) => pool.get(key) || {};
  const ready = keys.filter((key) => (entry(key).cooldownUntil || 0) <= now);
  const candidates = ready.length ? ready : keys;
  const key = [...candidates].sort((a, b) => (entry(a).usedAt || 0) - (entry(b).usedAt || 0))[0];
  pool.set(key, { ...entry(key), usedAt: now });
  return key;
}

/** A key the provider refused or rate-limited rests while the next one takes the call. */
export function restKey(provider = {}, key, { cooldownMs = COOLDOWN_MS, now = Date.now() } = {}) {
  if (!key) return null;
  const pool = poolOf(provider);
  const entry = pool.get(key) || {};
  const failures = (entry.failures || 0) + 1;
  // A key that keeps failing rests longer, up to a quarter of an hour.
  const wait = Math.min(cooldownMs * 2 ** (failures - 1), MAX_REST_MS);
  const until = now + wait;
  pool.set(key, { ...entry, failures, cooldownUntil: until });
  return until;
}

/** A key that answered is healthy again. */
export function clearKey(provider = {}, key) {
  if (!key) return;
  const pool = poolOf(provider);
  const entry = pool.get(key);
  if (entry) pool.set(key, { usedAt: entry.usedAt || 0, failures: 0, cooldownUntil: 0 });
}

/** What the pool looks like now — counts and wait times, never a key. */
export function poolStatus(provider = {}, { env = process.env, now = Date.now() } = {}) {
  const keys = keysFor(provider, env);
  const pool = poolOf(provider);
  const rests = keys.map((key) => Math.max(0, (pool.get(key)?.cooldownUntil || 0) - now));
  const waits = rests.filter((ms) => ms > 0);
  return {
    size: keys.length,
    ready: rests.filter((ms) => ms === 0).length,
    resting: waits.length,
    nextInMs: waits.length ? Math.min(...waits) : 0,
  };
}

/** Forget the state the pool kept (a test starts from a clean pool). */
export function resetPool() {
  state.clear();
}

// One-hour video cache checks, run against the real files copied from
// Aipetros-Game-Coaching-Room and Aipetros-Coach-Room.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = import.meta.dirname;
const HOUR_MS = 3600 * 1000;
const results = [];

async function check(name, fn) {
  try {
    await fn();
    results.push({ name, ok: true });
    console.log(`PASS ${name}`);
  } catch (error) {
    results.push({ name, ok: false });
    console.log(`FAIL ${name}: ${error && error.stack ? error.stack : error}`);
  }
}

const keyFor = (url) => crypto.createHash('sha256').update(url).digest('hex').slice(0, 32);
let seq = 0;

async function freshMedia(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `media-${tag}-`));
  process.chdir(dir);
  const url = pathToFileURL(path.join(ROOT, 'game-room/build/mediaCache.mjs')).href;
  const mod = await import(`${url}?v=${tag}-${++seq}`);
  const cacheDir = path.join(dir, '.data', 'media-cache');
  return { mod, dir, cacheDir };
}

function writeSeed(cacheDir, url, ageMs, legacyHours = 1) {
  fs.mkdirSync(cacheDir, { recursive: true });
  const key = keyFor(url);
  const cachedAt = Date.now() - ageMs;
  const bin = path.join(cacheDir, `${key}.bin`);
  fs.writeFileSync(bin, Buffer.from('film-bytes'));
  const meta = {
    key,
    url,
    domainId: 'video',
    mediaKind: 'video',
    contentType: 'video/mp4',
    cachedAt,
    expiresAt: cachedAt + legacyHours * HOUR_MS,
    filePath: bin,
    byteLength: 10,
  };
  fs.writeFileSync(path.join(cacheDir, `${key}.json`), JSON.stringify(meta));
  return { key, bin, metaPath: path.join(cacheDir, `${key}.json`) };
}

/* ---------------------------------------------------------- server cache */

await check('server: MEDIA_CACHE_TTL_SECONDS is one hour', async () => {
  const { mod } = await freshMedia('ttl');
  assert.equal(mod.MEDIA_CACHE_TTL_SECONDS, 3600);
});

await check('server: a cached film lives exactly one hour and is a hit while it lasts', async () => {
  const { mod, cacheDir } = await freshMedia('hit');
  const url = 'https://cdn.example.com/film.mp4';
  const { key, bin, metaPath } = writeSeed(cacheDir, url, 0);
  const record = mod.putMediaCacheMeta({
    url,
    domainId: 'video',
    mediaKind: 'video',
    contentType: 'video/mp4',
    filePath: bin,
    byteLength: 10,
  });
  assert.equal(record.expiresAt - record.cachedAt, HOUR_MS);
  assert.ok(fs.existsSync(metaPath), 'meta written');
  const hit = mod.getMediaCacheMeta(url);
  assert.ok(hit && hit.filePath === bin, 'cache hit before the hour is up');
  assert.equal(keyFor(url), key);
});

await check('server: past the hour the entry is swept and the next request misses (re-download)', async () => {
  const { mod, cacheDir } = await freshMedia('sweep');
  const url = 'https://cdn.example.com/swept.mp4';
  const { bin, metaPath } = writeSeed(cacheDir, url, 0);
  mod.putMediaCacheMeta({
    url,
    domainId: 'video',
    mediaKind: 'video',
    contentType: 'video/mp4',
    filePath: bin,
    byteLength: 10,
  });
  const removed = mod.sweepMediaCache(Date.now() + HOUR_MS + 1000);
  assert.ok(removed >= 1, 'sweep removed the expired entry');
  assert.equal(fs.existsSync(bin), false, 'video file deleted');
  assert.equal(fs.existsSync(metaPath), false, 'metadata deleted');
  assert.equal(mod.getMediaCacheMeta(url), null, 'next request misses');
});

await check('server: a film deletes itself on its own hour without any request (timer)', async () => {
  const { mod, cacheDir } = await freshMedia('timer');
  const url = 'https://cdn.example.com/timer.mp4';
  // Cached 59m59.4s ago: 600 ms of its hour left.
  const { bin, metaPath } = writeSeed(cacheDir, url, HOUR_MS - 600);
  const loaded = mod.getMediaCacheMeta(url);
  assert.ok(loaded, 'loaded from disk with time left');
  assert.ok(fs.existsSync(bin) && fs.existsSync(metaPath));
  await new Promise((done) => setTimeout(done, 1500));
  assert.equal(fs.existsSync(bin), false, 'video file deleted by its timer');
  assert.equal(fs.existsSync(metaPath), false, 'metadata deleted by its timer');
  assert.equal(mod.getMediaCacheMeta(url), null, 'gone after its hour');
});

await check('server: an entry cached under the old 8-hour rule is capped to one hour', async () => {
  const { mod, cacheDir } = await freshMedia('legacy');
  const expired = 'https://cdn.example.com/old-expired.mp4';
  const alive = 'https://cdn.example.com/old-alive.mp4';
  const a = writeSeed(cacheDir, expired, HOUR_MS + 1000, 8);
  const b = writeSeed(cacheDir, alive, HOUR_MS - 60000, 8);
  mod.sweepMediaCache();
  assert.equal(fs.existsSync(a.bin), false, 'an old entry past an hour is removed');
  assert.ok(fs.existsSync(b.bin), 'an old entry under an hour stays');
  const kept = mod.getMediaCacheMeta(alive);
  assert.ok(kept, 'still a hit');
  assert.equal(kept.expiresAt - kept.cachedAt, HOUR_MS, 'expiry clamped to one hour');
});

await check('server: a video file without metadata is swept', async () => {
  const { mod, cacheDir } = await freshMedia('orphan');
  fs.mkdirSync(cacheDir, { recursive: true });
  const orphan = path.join(cacheDir, 'deadbeef.bin');
  fs.writeFileSync(orphan, Buffer.from('orphan-bytes'));
  const removed = mod.sweepMediaCache();
  assert.ok(removed >= 1, 'orphan counted as removed');
  assert.equal(fs.existsSync(orphan), false, 'orphan file deleted');
});

await check('server: stats route reports the one-hour window', async () => {
  const { mod } = await freshMedia('stats');
  const routes = {};
  const app = { get(route, handler) { routes[route] = handler; } };
  mod.registerMediaCacheRoutes(app);
  let body = null;
  routes['/api/media-cache/stats']({}, { json(payload) { body = payload; } });
  assert.equal(body.ttlSeconds, 3600);
  assert.equal(body.ttlLabel, '1h');
});

await check('server: re-validating a link keeps its cached file and restarts the hour', async () => {
  const { mod, cacheDir } = await freshMedia('keep');
  const url = 'https://cdn.example.com/keep.mp4';
  const { bin } = writeSeed(cacheDir, url, 0);
  mod.putMediaCacheMeta({
    url,
    domainId: 'video',
    mediaKind: 'video',
    contentType: 'video/mp4',
    filePath: bin,
    byteLength: 10,
  });
  const again = mod.putMediaCacheMeta({ url, domainId: 'video', mediaKind: 'video', contentType: 'video/mp4' });
  assert.equal(again.filePath, bin, 'cached file kept');
  assert.equal(again.expiresAt - again.cachedAt, HOUR_MS);
});

/* ------------------------------------------------------ browser cache */

function makeWindow() {
  const data = new Map();
  const intervals = [];
  let cleared = 0;
  return {
    localStorage: {
      getItem: (k) => (data.has(k) ? data.get(k) : null),
      setItem: (k, v) => data.set(k, String(v)),
      removeItem: (k) => data.delete(k),
      _data: data,
    },
    setInterval: (fn, ms) => {
      intervals.push({ id: intervals.length + 1, fn, ms });
      return intervals.length;
    },
    clearInterval: () => {
      cleared += 1;
    },
    _intervals: intervals,
    _cleared: () => cleared,
  };
}

for (const copy of ['game-room', 'coach-room']) {
  const file = path.join(ROOT, copy, 'build/videoCache.mjs');
  const load = async () => {
    globalThis.window = makeWindow();
    return import(`${pathToFileURL(file).href}?v=${copy}-${++seq}`);
  };

  await check(`${copy}: VIDEO_CACHE_TTL_SECONDS is one hour`, async () => {
    const mod = await load();
    assert.equal(mod.VIDEO_CACHE_TTL_SECONDS, 3600);
    assert.equal(mod.VIDEO_CACHE_TTL_MS, HOUR_MS);
  });

  await check(`${copy}: an entry expires exactly one hour after it was cached`, async () => {
    const mod = await load();
    const cache = new mod.VideoTtlCache({ persistToStorage: true });
    const entry = cache.set('g1', 's1', { id: 'v', kind: 'native', title: 'Film', src: 'https://x/f.mp4' });
    assert.equal(entry.expiresAt - entry.cachedAt, HOUR_MS);
    assert.equal(entry.ttlSeconds, 3600);
    const stored = JSON.parse(globalThis.window.localStorage.getItem(mod.VIDEO_CACHE_STORAGE_KEY));
    assert.equal(stored.length, 1, 'written to localStorage');
  });

  await check(`${copy}: a background prune runs every minute and drops the expired entry`, async () => {
    const mod = await load();
    const before = globalThis.window._intervals.length;
    const cache = new mod.VideoTtlCache({ persistToStorage: true });
    const intervals = globalThis.window._intervals;
    assert.equal(intervals.length, before + 1, 'prune timer started');
    const timer = intervals[intervals.length - 1];
    assert.equal(timer.ms, 60 * 1000, 'prunes every minute');
    // Cached 59m59.7s ago: expired 300 ms from now.
    cache.set('g2', 's2', { id: 'v', kind: 'native', title: 'Film', src: 'https://x/f2.mp4' }, Date.now() - HOUR_MS + 300);
    await new Promise((done) => setTimeout(done, 500));
    const removed = cache.prune();
    assert.equal(removed, 1, 'prune removed the expired entry');
    const stored = JSON.parse(globalThis.window.localStorage.getItem(mod.VIDEO_CACHE_STORAGE_KEY));
    assert.equal(stored.length, 0, 'removed from localStorage');
    assert.equal(cache.get('g2', 's2'), null, 'and it is a miss now');
  });

  await check(`${copy}: entries that expired while the app was closed are removed when it opens`, async () => {
    globalThis.window = makeWindow();
    const stored = [
      { cacheKey: 'line::old', gameId: 'line', skillId: 'old', source: { id: 'a', kind: 'native', title: 'Old', src: 'https://x/old.mp4' }, cachedAt: Date.now() - HOUR_MS - 5000, expiresAt: Date.now() - 5000, ttlSeconds: 3600 },
      { cacheKey: 'line::new', gameId: 'line', skillId: 'new', source: { id: 'b', kind: 'native', title: 'New', src: 'https://x/new.mp4' }, cachedAt: Date.now() - 1000, expiresAt: Date.now() - 1000 + HOUR_MS, ttlSeconds: 3600 },
    ];
    globalThis.window.localStorage.setItem('aigameria-video-cache-v1', JSON.stringify(stored));
    const mod = await import(`${pathToFileURL(file).href}?v=${copy}-${++seq}`);
    const cache = new mod.VideoTtlCache({ persistToStorage: true });
    const left = JSON.parse(globalThis.window.localStorage.getItem(mod.VIDEO_CACHE_STORAGE_KEY));
    assert.equal(left.length, 1, 'only the live entry stays in storage');
    assert.equal(left[0].cacheKey, 'line::new');
    assert.equal(cache.listValid().length, 1);
  });

  await check(`${copy}: dispose stops the prune timer`, async () => {
    const mod = await load();
    const cache = new mod.VideoTtlCache({ persistToStorage: true });
    const clearedBefore = globalThis.window._cleared();
    cache.dispose();
    assert.equal(globalThis.window._cleared(), clearedBefore + 1);
  });
}

await check('the two copies of videoCache.ts are byte-for-byte the same', async () => {
  const a = fs.readFileSync(path.join(ROOT, 'game-room/src/modules/media/videoCache.ts'));
  const b = fs.readFileSync(path.join(ROOT, 'coach-room/src/modules/media/videoCache.ts'));
  assert.ok(a.equals(b), 'both repositories carry the same file');
});

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
if (failed.length) {
  console.log(`failed: ${failed.map((f) => f.name).join('; ')}`);
  process.exitCode = 1;
}

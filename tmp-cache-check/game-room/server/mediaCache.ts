import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Express, Request, Response } from 'express';

export const MEDIA_CACHE_TTL_SECONDS = 3600; // 1 hour: a cached film is deleted an hour after it was fetched
const MEDIA_CACHE_TTL_MS = MEDIA_CACHE_TTL_SECONDS * 1000;
const MAX_PROXY_BYTES = 12 * 1024 * 1024; // 12 MB safety cap for free local cache
const SWEEP_INTERVAL_MS = 5 * 60 * 1000;

const CACHE_DIR = path.resolve(process.cwd(), '.data', 'media-cache');

export interface CachedMediaMeta {
  key: string;
  url: string;
  domainId: string;
  mediaKind: 'image' | 'video' | 'webpage';
  contentType: string;
  title?: string;
  cachedAt: number;
  expiresAt: number;
  filePath?: string;
  byteLength?: number;
}

const memoryIndex = new Map<string, CachedMediaMeta>();
const expiryTimers = new Map<string, ReturnType<typeof setTimeout>>();
let cacheHits = 0;
let cacheMisses = 0;

function ensureCacheDir(): void {
  if (!fs.existsSync(CACHE_DIR)) {
    fs.mkdirSync(CACHE_DIR, { recursive: true });
  }
}

function hashUrlKey(url: string): string {
  return crypto.createHash('sha256').update(url).digest('hex').slice(0, 32);
}

function metaPathFor(key: string): string {
  return path.join(CACHE_DIR, `${key}.json`);
}

function binPathFor(key: string): string {
  return path.join(CACHE_DIR, `${key}.bin`);
}

function clearExpiryTimer(key: string): void {
  const timer = expiryTimers.get(key);
  if (timer) {
    clearTimeout(timer);
    expiryTimers.delete(key);
  }
}

/** Deletes a cached file, its metadata and its timer, so the film is gone from local storage. */
function removeEntry(key: string): void {
  clearExpiryTimer(key);
  const record = memoryIndex.get(key);
  memoryIndex.delete(key);
  const targets = [metaPathFor(key), binPathFor(key)];
  if (record?.filePath) targets.push(record.filePath);
  for (const target of targets) {
    try {
      if (fs.existsSync(target)) fs.unlinkSync(target);
    } catch {
      // ignore cleanup errors
    }
  }
}

/** Deletes an entry the moment its hour is up, even if nobody asks for that film again. */
function scheduleExpiry(record: CachedMediaMeta): void {
  clearExpiryTimer(record.key);
  const timer = setTimeout(() => removeEntry(record.key), Math.max(0, record.expiresAt - Date.now()) + 100);
  if (typeof timer.unref === 'function') timer.unref();
  expiryTimers.set(record.key, timer);
}

/** A file cached by an older build may carry a longer window; one hour is the rule now. */
function clampExpiry(record: CachedMediaMeta): CachedMediaMeta {
  const limit = record.cachedAt + MEDIA_CACHE_TTL_MS;
  return record.expiresAt > limit ? { ...record, expiresAt: limit } : record;
}

/** Removes every entry past its hour, and any leftover file without live metadata. */
export function sweepMediaCache(now = Date.now()): number {
  let removed = 0;
  for (const key of Array.from(memoryIndex.keys())) {
    const record = memoryIndex.get(key);
    if (!record || now >= record.expiresAt) {
      removeEntry(key);
      removed += 1;
    }
  }
  if (!fs.existsSync(CACHE_DIR)) return removed;
  for (const name of fs.readdirSync(CACHE_DIR)) {
    if (!name.endsWith('.json')) continue;
    const key = name.slice(0, -'.json'.length);
    let record: CachedMediaMeta | null = null;
    try {
      record = JSON.parse(fs.readFileSync(metaPathFor(key), 'utf8')) as CachedMediaMeta;
    } catch {
      record = null;
    }
    const existing = record ? clampExpiry(record) : null;
    if (existing && now < existing.expiresAt) {
      if (!memoryIndex.has(key)) {
        memoryIndex.set(key, existing);
        scheduleExpiry(existing);
      }
      continue;
    }
    removeEntry(key);
    removed += 1;
  }
  for (const name of fs.readdirSync(CACHE_DIR)) {
    if (!name.endsWith('.bin')) continue;
    const key = name.slice(0, -'.bin'.length);
    if (memoryIndex.has(key)) continue;
    try {
      fs.unlinkSync(binPathFor(key));
      removed += 1;
    } catch {
      // ignore cleanup errors
    }
  }
  return removed;
}

export function validatePublicHttpsUrl(rawUrl: string): { ok: true; url: URL } | { ok: false; reason: string } {
  const trimmed = rawUrl.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { ok: false, reason: 'invalid-url' };
  }
  if (parsed.protocol !== 'https:') {
    return { ok: false, reason: 'https-only' };
  }
  const host = parsed.hostname.toLowerCase();
  if (
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === '0.0.0.0' ||
    /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
    host.includes(':')
  ) {
    return { ok: false, reason: 'disallowed-host' };
  }
  return { ok: true, url: parsed };
}

export function classifyMediaKind(urlStr: string, contentType = ''): 'image' | 'video' | 'webpage' {
  const ct = contentType.toLowerCase();
  const u = urlStr.toLowerCase();
  if (ct.startsWith('image/') || /\.(png|jpe?g|webp|gif|avif|svg)(\?|$)/.test(u)) {
    return 'image';
  }
  if (ct.startsWith('video/') || /\.(mp4|webm|m3u8|mov)(\?|$)/.test(u)) {
    return 'video';
  }
  return 'webpage';
}

export function putMediaCacheMeta(entry: Omit<CachedMediaMeta, 'key' | 'cachedAt' | 'expiresAt'>): CachedMediaMeta {
  const now = Date.now();
  const key = hashUrlKey(entry.url);
  const prior = memoryIndex.get(key);
  const kept = !entry.filePath && prior?.filePath && fs.existsSync(prior.filePath) ? prior : null;
  const record: CachedMediaMeta = {
    ...entry,
    ...(kept ? { filePath: kept.filePath, byteLength: kept.byteLength } : {}),
    key,
    cachedAt: now,
    expiresAt: now + MEDIA_CACHE_TTL_MS,
  };
  memoryIndex.set(key, record);
  try {
    ensureCacheDir();
    fs.writeFileSync(metaPathFor(key), JSON.stringify(record), 'utf8');
  } catch {
    // Non-fatal if disk write fails; memory cache remains active
  }
  scheduleExpiry(record);
  return record;
}

export function getMediaCacheMeta(urlStr: string): CachedMediaMeta | null {
  const key = hashUrlKey(urlStr);
  const now = Date.now();
  let record = memoryIndex.get(key);

  if (!record) {
    try {
      const metaPath = metaPathFor(key);
      if (fs.existsSync(metaPath)) {
        record = clampExpiry(JSON.parse(fs.readFileSync(metaPath, 'utf8')) as CachedMediaMeta);
        memoryIndex.set(key, record);
        scheduleExpiry(record);
      }
    } catch {
      record = undefined;
    }
  }

  if (!record || now >= record.expiresAt) {
    if (record) removeEntry(key);
    cacheMisses += 1;
    return null;
  }

  cacheHits += 1;
  return record;
}

export function registerMediaCacheRoutes(app: Express): void {
  // Anything cached before a restart is swept at once, then every few minutes,
  // and each entry also carries its own one-hour timer.
  sweepMediaCache();
  const sweepTimer = setInterval(() => sweepMediaCache(), SWEEP_INTERVAL_MS);
  if (typeof sweepTimer.unref === 'function') sweepTimer.unref();

  app.get('/api/media-cache/stats', (_req: Request, res: Response) => {
    sweepMediaCache();
    const now = Date.now();
    let activeEntries = 0;
    for (const [k, v] of memoryIndex.entries()) {
      if (now >= v.expiresAt) {
        memoryIndex.delete(k);
      } else {
        activeEntries += 1;
      }
    }
    res.json({
      ok: true,
      ttlSeconds: MEDIA_CACHE_TTL_SECONDS,
      ttlLabel: '1h',
      activeEntries,
      hits: cacheHits,
      misses: cacheMisses,
    });
  });

  app.get('/api/media-cache/proxy', async (req: Request, res: Response) => {
    const rawUrl = typeof req.query.url === 'string' ? req.query.url : '';
    const domainId = typeof req.query.domainId === 'string' ? req.query.domainId : 'general';
    const check = validatePublicHttpsUrl(rawUrl);
    if (!check.ok) {
      return res.status(400).json({ ok: false, error: check.reason });
    }

    const urlStr = check.url.toString();
    const existing = getMediaCacheMeta(urlStr);
    if (existing && existing.filePath && fs.existsSync(existing.filePath)) {
      const remainingSec = Math.max(1, Math.floor((existing.expiresAt - Date.now()) / 1000));
      res.setHeader('Content-Type', existing.contentType);
      res.setHeader('Cache-Control', `public, max-age=${remainingSec}, s-maxage=${remainingSec}`);
      res.setHeader('X-Cache', 'HIT');
      res.setHeader('X-Cache-TTL', String(MEDIA_CACHE_TTL_SECONDS));
      return res.sendFile(existing.filePath);
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 8000);
      const upstream = await fetch(urlStr, { signal: controller.signal });
      clearTimeout(timer);

      if (!upstream.ok) {
        return res.status(502).json({ ok: false, error: `Upstream HTTP ${upstream.status}` });
      }
      const contentType = upstream.headers.get('content-type') || 'application/octet-stream';
      const mediaKind = classifyMediaKind(urlStr, contentType);
      if (mediaKind === 'webpage') {
        return res.status(415).json({ ok: false, error: 'Only image and video streams are cached by proxy' });
      }

      const buf = Buffer.from(await upstream.arrayBuffer());
      if (buf.byteLength > MAX_PROXY_BYTES) {
        return res.status(413).json({ ok: false, error: 'Media exceeds 12MB local cache limit' });
      }

      ensureCacheDir();
      const key = hashUrlKey(urlStr);
      const binPath = binPathFor(key);
      fs.writeFileSync(binPath, buf);
      putMediaCacheMeta({
        url: urlStr,
        domainId,
        mediaKind,
        contentType,
        filePath: binPath,
        byteLength: buf.byteLength,
      });

      res.setHeader('Content-Type', contentType);
      res.setHeader('Cache-Control', `public, max-age=${MEDIA_CACHE_TTL_SECONDS}, s-maxage=${MEDIA_CACHE_TTL_SECONDS}`);
      res.setHeader('X-Cache', 'MISS');
      res.setHeader('X-Cache-TTL', String(MEDIA_CACHE_TTL_SECONDS));
      return res.send(buf);
    } catch {
      return res.status(502).json({ ok: false, error: 'Upstream fetch failed' });
    }
  });
}

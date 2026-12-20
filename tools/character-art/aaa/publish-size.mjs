/* Keep the app under the published site's 100 MB cap.

 * The publish failed with "This web app is 106.3 MB" after the project was
 * split into two repositories: the project root (the folder the app is
 * published from) had no .dockerignore, so the hub's two films (18 MB) were
 * counted again, and the account's game keeps its six PNG images (11.5 MB) in
 * the served files.
 *
 *   node tools/character-art/aaa/publish-size.mjs
 *
 * - the hub's two films are re-encoded to 720p H.264 (CRF 30, no audio: the
 *   page plays them muted, at half light under fog), about 14 MB smaller;
 * - the account game's six images become WebP at quality 82 (its background is
 *   drawn blurred under a dark gradient) and its page is pointed at them,
 *   about 10 MB smaller, and the PNG files are removed;
 * - nothing else is changed: the film file names and the game's page keep
 *   working as they were, and a file that is already small is left alone, so
 *   the script can be run again on every push.
 */
import { spawnSync } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const packDir = path.join(root, 'public', 'room', 'characters', 'aaa');
const mediaDir = path.join(root, 'site', 'hub', 'media');
const levelDir = path.join(root, 'site', 'account', 'level');
const docsDir = path.join(root, 'docs', 'character-art', 'aaa');

const FILMS = ['story-bg.mp4', 'sport-bg.mp4'];
const FILM_MAX_WIDTH = 1280;
const FILM_CRF = 30;
const FILM_SMALL_ENOUGH = 1_500_000;
const IMAGES = [
  'Jungle Environment Background.png',
  'Wumpa Fruit UI Icon.png',
  'Aku Aku Tribal Mask.png',
  'Wooden Crate & TNT Box Texture.png',
  'Title Logo.png',
  'Hero Character Art.png',
];
const IMAGE_QUALITY = 82;

const status = await fsp.stat(path.join(root, 'public', 'room', 'characters', 'aaa', 'assets', 'founder.glb')).catch(() => null);
const report = {
  generatedBy: 'tools/character-art/aaa/publish-size.mjs',
  at: new Date().toISOString(),
  films: [],
  images: [],
  glbs: null,
};

if (status) {
  const assets = path.join(packDir, 'assets');
  const sizes = {};
  for (const key of ['founder', 'staff-male', 'staff-female']) {
    const info = await fsp.stat(path.join(assets, `${key}.glb`)).catch(() => null);
    if (info) sizes[key] = info.size;
  }
  report.glbs = sizes;
}

function reencodeFilm(file) {
  const out = `${file}.small.mp4`;
  const result = spawnSync(
    'ffmpeg',
    [
      '-y', '-loglevel', 'error', '-i', file,
      '-vf', `scale=w=${FILM_MAX_WIDTH}:h=-2:force_original_aspect_ratio=decrease`,
      '-c:v', 'libx264', '-crf', String(FILM_CRF), '-preset', 'medium',
      '-an', '-movflags', '+faststart', out,
    ],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) return { ok: false, why: (result.stderr || (result.error && result.error.message) || 'ffmpeg failed').trim() };
  return { ok: true, out };
}

await fsp.mkdir(mediaDir, { recursive: true });
for (const name of FILMS) {
  const file = path.join(mediaDir, name);
  const before = await fsp.stat(file).catch(() => null);
  if (!before) {
    report.films.push({ name, skipped: 'missing' });
    continue;
  }
  if (before.size <= FILM_SMALL_ENOUGH) {
    report.films.push({ name, skipped: 'already small', bytes: before.size });
    continue;
  }
  const result = reencodeFilm(file);
  if (!result.ok) {
    report.films.push({ name, skipped: result.why, bytes: before.size });
    await fsp.rm(`${file}.small.mp4`).catch(() => {});
    continue;
  }
  const after = await fsp.stat(result.out);
  await fsp.rename(result.out, file);
  report.films.push({ name, before: before.size, after: after.size });
}

const pagePath = path.join(levelDir, 'index.html');
let page = await fsp.readFile(pagePath, 'utf8').catch(() => null);
if (page === null) {
  report.images.push({ skipped: 'site/account/level/index.html is missing' });
} else {
  for (const name of IMAGES) {
    const file = path.join(levelDir, name);
    const webp = name.replace(/\.png$/i, '.webp');
    const before = await fsp.stat(file).catch(() => null);
    const target = path.join(levelDir, webp);
    const old = await fsp.stat(target).catch(() => null);
    let after = old;
    if (before) {
      try {
        await sharp(file).webp({ quality: IMAGE_QUALITY, effort: 5 }).toFile(target);
      } catch (error) {
        report.images.push({ name, skipped: String(error.message || error) });
        continue;
      }
      after = await fsp.stat(target);
      if (after.size >= before.size) {
        await fsp.rm(target).catch(() => {});
        report.images.push({ name, skipped: 'webp is not smaller', bytes: before.size });
        continue;
      }
    } else if (!old) {
      report.images.push({ name, skipped: 'missing' });
      continue;
    }
    page = page.split(`'${name}'`).join(`'${webp}'`).split(`"${name}"`).join(`"${webp}"`);
    if (before) await fsp.rm(file).catch(() => {});
    report.images.push({ name, webp, before: before ? before.size : null, after: after.size });
  }
  await fsp.writeFile(pagePath, page);
}

await fsp.mkdir(docsDir, { recursive: true });
await fsp.writeFile(path.join(docsDir, 'publish-size.json'), `${JSON.stringify(report, null, 2)}\n`);
const saved = [...report.films, ...report.images].reduce((sum, entry) => sum + (entry.before && entry.after ? entry.before - entry.after : 0), 0);
console.log(`publish-size: saved ${(saved / 1e6).toFixed(2)} MB · ${JSON.stringify(report)}`);

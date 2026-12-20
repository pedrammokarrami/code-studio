/* Download the Rocketbox Business avatars, their textures and the mocap clips
 * into .cache/aaa (never committed). Every file is fetched by its direct raw
 * URL — no GitHub listing API — so an unauthenticated rate limit cannot stop it.
 * The texture names come from the pack's own textures/<key>/textures.json.
 *
 *   node tools/character-art/aaa/fetch-sources.mjs
 */

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLIPS, PEOPLE, ROCKETBOX_RAW, avatarDir, clipFile } from './sources.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const cache = path.join(root, '.cache', 'aaa');
const packDir = path.join(root, 'public', 'room', 'characters', 'aaa');

async function download(url, target) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  await fsp.mkdir(path.dirname(target), { recursive: true });
  await fsp.writeFile(target, buffer);
  return { bytes: buffer.length, sha256: crypto.createHash('sha256').update(buffer).digest('hex') };
}

const manifest = { at: new Date().toISOString(), raw: ROCKETBOX_RAW, people: {}, clips: {} };

for (const [key, person] of Object.entries(PEOPLE)) {
  const dir = avatarDir(person);
  const outDir = path.join(cache, 'avatars', key);
  const entry = { id: person.id, files: [] };
  for (const name of [`${person.id}.fbx`, `${person.id}_facial.fbx`]) {
    const got = await download(`${ROCKETBOX_RAW}/${dir}/Export/${name}`, path.join(outDir, name));
    entry.files.push({ name, role: /_facial\.fbx$/i.test(name) ? 'facial' : 'base', ...got });
  }
  // The texture names the conversion reads, kept by the pack's textures.json.
  const textures = JSON.parse(await fsp.readFile(path.join(packDir, 'textures', key, 'textures.json'), 'utf8'));
  for (const name of textures.source || []) {
    const got = await download(`${ROCKETBOX_RAW}/${dir}/Textures/${encodeURIComponent(name)}`, path.join(outDir, 'Textures', name));
    entry.files.push({ name: `Textures/${name}`, role: 'texture', ...got });
  }
  manifest.people[key] = entry;
  console.log(`avatar ${key} (${person.id}): ${entry.files.length} files, ${Math.round(entry.files.reduce((sum, f) => sum + f.bytes, 0) / 1048576)} MB`);
}

const genders = [...new Set(Object.values(PEOPLE).map((person) => person.gender))];
for (const gender of genders) {
  for (const clip of Object.keys(CLIPS)) {
    const relative = clipFile(gender, clip);
    const got = await download(`${ROCKETBOX_RAW}/Assets/Animations/${relative}`, path.join(cache, 'anims', gender, `${clip}.fbx`));
    manifest.clips[`${gender}:${clip}`] = { source: `Assets/Animations/${relative}`, ...got };
  }
  console.log(`clips ${gender}: ${Object.keys(CLIPS).length} files`);
}

await fsp.writeFile(path.join(cache, 'sources.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`sources written to ${path.relative(root, cache)}`);

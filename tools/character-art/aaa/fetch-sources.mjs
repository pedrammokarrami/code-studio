/* Download the Rocketbox Business avatars, their textures and the mocap clips
 * into .cache/aaa (never committed): the raw sources the conversion reads.
 *
 *   node tools/character-art/aaa/fetch-sources.mjs
 */

import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CLIPS, PEOPLE, ROCKETBOX_API, ROCKETBOX_RAW, avatarDir, clipFile } from './sources.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const cache = path.join(root, '.cache', 'aaa');

async function download(url, target) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  await fsp.mkdir(path.dirname(target), { recursive: true });
  await fsp.writeFile(target, buffer);
  return { bytes: buffer.length, sha256: crypto.createHash('sha256').update(buffer).digest('hex') };
}

async function listFolder(folder) {
  const response = await fetch(`${ROCKETBOX_API}/contents/${folder}`);
  if (!response.ok) throw new Error(`${response.status} ${folder}`);
  return response.json();
}

const manifest = { at: new Date().toISOString(), repo: ROCKETBOX_API, people: {}, clips: {} };

for (const [key, person] of Object.entries(PEOPLE)) {
  const dir = avatarDir(person);
  const exportFiles = await listFolder(`${dir}/Export`);
  const textureFiles = await listFolder(`${dir}/Textures`);
  const outDir = path.join(cache, 'avatars', key);
  const entry = { id: person.id, files: [] };
  for (const item of exportFiles) {
    if (!item.name.endsWith('.fbx')) continue;
    const target = path.join(outDir, item.name);
    const got = await download(`${ROCKETBOX_RAW}/${item.path}`, target);
    entry.files.push({ name: item.name, role: /_facial\.fbx$/i.test(item.name) ? 'facial' : 'base', ...got });
  }
  for (const item of textureFiles) {
    if (!/\.(tga|png|jpg|jpeg)$/i.test(item.name)) continue;
    const target = path.join(outDir, 'Textures', item.name);
    const got = await download(`${ROCKETBOX_RAW}/${item.path}`, target);
    entry.files.push({ name: `Textures/${item.name}`, role: 'texture', ...got });
  }
  manifest.people[key] = entry;
  console.log(`avatar ${key} (${person.id}): ${entry.files.length} files, ${Math.round(entry.files.reduce((sum, f) => sum + f.bytes, 0) / 1048576)} MB`);
}

const genders = [...new Set(Object.values(PEOPLE).map((person) => person.gender))];
for (const gender of genders) {
  for (const clip of Object.keys(CLIPS)) {
    const relative = clipFile(gender, clip);
    const target = path.join(cache, 'anims', gender, `${clip}.fbx`);
    const got = await download(`${ROCKETBOX_RAW}/Assets/Animations/${relative}`, target);
    manifest.clips[`${gender}:${clip}`] = { source: `Assets/Animations/${relative}`, ...got };
  }
  console.log(`clips ${gender}: ${Object.keys(CLIPS).length} files`);
}

await fsp.writeFile(path.join(cache, 'sources.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`sources written to ${path.relative(root, cache)}`);

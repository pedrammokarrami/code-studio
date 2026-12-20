/* Build the LOD levels of the character pack with @gltf-transform.
 *
 *   node tools/character-art/build-lods.mjs
 *
 * For every base GLB it writes two lighter files into
 * public/room/characters/assets/lod/: LOD1 (about half the triangles, textures
 * at 1024) and LOD2 (about a quarter, textures at 512), plus manifest.json
 * with the real byte and triangle counts of every file. It never touches the
 * base GLBs. Dependencies come from CI (npm install, see
 * .github/workflows/character-art.yml); nothing is added to package.json.
 */

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { cloneDocument, dedup, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const pack = path.join(root, 'public', 'room', 'characters');
const outDir = path.join(pack, 'assets', 'lod');

const BASES = [
  { id: 'founder-rpm', file: 'assets/founder-rpm.glb' },
  { id: 'staff-michelle', file: 'assets/staff-michelle.glb' },
  { id: 'mannequin-xbot', file: 'assets/mannequin-xbot.glb' },
];

const LEVELS = [
  { level: 1, suffix: 'lod1', ratio: 0.5, error: 0.004, texture: 1024, quality: 82 },
  { level: 2, suffix: 'lod2', ratio: 0.22, error: 0.02, texture: 512, quality: 78 },
];

function countTriangles(doc) {
  let triangles = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      const indices = primitive.getIndices();
      const position = primitive.getAttribute('POSITION');
      if (indices) triangles += indices.getCount() / 3;
      else if (position) triangles += position.getCount() / 3;
    }
  }
  return Math.round(triangles);
}

async function buildLevel(io, sourceDoc, base, spec) {
  const doc = cloneDocument(sourceDoc);
  const record = {
    level: spec.level,
    file: `assets/lod/${base.id}.${spec.suffix}.glb`,
    triangles: 0,
    bytes: 0,
    simplified: false,
    texturesResized: false,
    notes: [],
  };
  try {
    await doc.transform(dedup(), weld());
  } catch (error) {
    record.notes.push(`weld: ${error.message}`);
  }
  try {
    await MeshoptSimplifier.ready;
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: spec.ratio, error: spec.error }));
    record.simplified = true;
  } catch (error) {
    record.notes.push(`simplify: ${error.message}`);
  }
  try {
    await doc.transform(prune({ keepLeaves: true, keepAttributes: true }));
  } catch (error) {
    record.notes.push(`prune: ${error.message}`);
  }
  try {
    await doc.transform(
      textureCompress({
        encoder: sharp,
        targetFormat: 'webp',
        slots: /^(?!normalTexture).*$/,
        resize: [spec.texture, spec.texture],
        quality: spec.quality,
      }),
    );
    record.texturesResized = true;
  } catch (error) {
    record.notes.push(`textures: ${error.message}`);
  }
  const target = path.join(pack, record.file);
  await io.write(target, doc);
  record.bytes = (await fsp.stat(target)).size;
  record.triangles = countTriangles(doc);
  return record;
}

await fsp.mkdir(outDir, { recursive: true });
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
if (MeshoptSimplifier) await MeshoptSimplifier.ready;

const manifest = {
  generatedBy: 'tools/character-art/build-lods.mjs',
  tools: ['@gltf-transform/core', '@gltf-transform/functions', 'meshoptimizer', 'sharp'],
  bases: {},
};

for (const base of BASES) {
  const source = await io.read(path.join(pack, base.file));
  const entry = {
    file: base.file,
    bytes: (await fsp.stat(path.join(pack, base.file))).size,
    triangles: countTriangles(source),
    levels: [],
  };
  for (const spec of LEVELS) {
    const record = await buildLevel(io, source, base, spec);
    entry.levels.push(record);
    console.log(
      `${base.id} ${spec.suffix}: ${record.triangles} triangles (base ${entry.triangles}) · ${record.bytes} bytes` +
        (record.notes.length ? ` · notes: ${record.notes.join('; ')}` : ''),
    );
  }
  manifest.bases[base.id] = entry;
}

await fsp.writeFile(path.join(outDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`manifest written: ${path.relative(root, path.join(outDir, 'manifest.json'))}`);

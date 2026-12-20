/* Take Blender's raw GLB for one Rocketbox avatar and make it the pack's own:
 * rename every joint to the standard biped names, shorten the blendshape
 * names (AK_25_JawOpen -> JawOpen, AA_VI_01_PP -> viseme_PP), drop the
 * helper (Nub) bones' prefixes, drop any embedded texture (the PBR maps
 * stream separately), write the final GLB into public/room/characters/aaa/
 * assets and record what is really inside in the manifest and the audit.
 *
 *   node tools/character-art/aaa/finalize-glb.mjs --key founder --raw /tmp/aaa/founder.raw.glb
 */

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import { CORE_BONES } from '../../../public/room/characters/src/skeleton.js';
import { renameBone, rocketboxSummary, shortMorphName } from '../../../public/room/characters/aaa/src/skeleton-aaa.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const packDir = path.join(root, 'public', 'room', 'characters', 'aaa');
const assetsDir = path.join(packDir, 'assets');
const docsDir = path.join(root, 'docs', 'character-art', 'aaa');

function arg(name, fallback = null) {
  const index = process.argv.indexOf(`--${name}`);
  return index >= 0 ? process.argv[index + 1] : fallback;
}

const key = arg('key');
const rawPath = arg('raw');
const reportPath = arg('report');

await fsp.mkdir(assetsDir, { recursive: true });
await fsp.mkdir(docsDir, { recursive: true });

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(rawPath);
const gltfRoot = doc.getRoot();

const renamedBones = [];
let helperBones = 0;
for (const node of gltfRoot.listNodes()) {
  const name = node.getName();
  if (!name) continue;
  if (node.getMesh()) {
    node.setName(`${key}_mesh`);
    continue;
  }
  if (/Nub$/i.test(name)) {
    helperBones += 1;
    node.setName(name.replace(/^bip01\s*/i, ''));
    continue;
  }
  const mapped = renameBone(name);
  if (mapped && mapped !== name) {
    renamedBones.push(`${name} -> ${mapped}`);
    node.setName(mapped);
  }
}
const armature = gltfRoot.listNodes().find((node) => node.getName() === 'Bip01' || node.getName() === 'Armature');
if (armature) armature.setName('Armature');
const armatureNode = armature || gltfRoot.listNodes().find((node) => node.getName() === 'Armature');
for (const mesh of gltfRoot.listMeshes()) {
  const extras = mesh.getExtras ? { ...(mesh.getExtras() || {}) } : {};
  const targets = extras.targetNames;
  if (Array.isArray(targets)) {
    extras.targetNames = targets.map(shortMorphName);
    mesh.setExtras(extras);
  }
  mesh.setName(`${key}_mesh`);
}

// No embedded images: the maps stream from textures/<key>/ at runtime. Keep
// the three materials distinct (body, head, opacity) — dedup would fold them
// into one once their textures are removed, so it is not called here.
for (const texture of gltfRoot.listTextures()) texture.dispose();
for (const material of gltfRoot.listMaterials()) {
  material.setBaseColorTexture(null);
  material.setNormalTexture(null);
  material.setMetallicRoughnessTexture(null);
  material.setEmissiveTexture(null);
  material.setOcclusionTexture(null);
  material.setBaseColorFactor([0.8, 0.8, 0.8, 1]);
  material.setRoughnessFactor(0.85);
  material.setMetallicFactor(0);
}

// Motion lives in the bone rotations, the hips translation and the armature's
// own root motion: the mocap places the whole skeleton on its root node (the
// seated height of sit, the travel of walk and run), so that translation is
// kept too. Scale channels and every other bone's translation are constant
// rest noise, so they are dropped before pruning — the GLB shrinks by more
// than half.
for (const animation of gltfRoot.listAnimations()) {
  for (const channel of animation.listChannels()) {
    const targetPath = channel.getTargetPath();
    const targetNode = channel.getTargetNode();
    const name = targetNode ? targetNode.getName() : '';
    const root = targetNode === armatureNode || name === 'Armature' || name === 'Hips';
    if (targetPath === 'scale' || (targetPath === 'translation' && !root)) {
      channel.dispose();
    }
  }
}

await doc.transform(prune({ keepAttributes: true, keepLeaves: true }));

const target = path.join(assetsDir, `${key}.glb`);
await io.write(target, doc);
const bytes = (await fsp.stat(target)).size;

// Measure what the written file really holds.
const written = await io.read(target);
const writtenRoot = written.getRoot();
let triangles = 0;
let vertices = 0;
const morphNames = new Set();
for (const mesh of writtenRoot.listMeshes()) {
  for (const primitive of mesh.listPrimitives()) {
    const indices = primitive.getIndices();
    const position = primitive.getAttribute('POSITION');
    if (indices) triangles += indices.getCount() / 3;
    else if (position) triangles += position.getCount() / 3;
    if (position) vertices += position.getCount();
    const targets = primitive.listTargets();
    const extras = mesh.getExtras ? mesh.getExtras() : null;
    const names = extras && Array.isArray(extras.targetNames) ? extras.targetNames : [];
    for (let index = 0; index < targets.length; index += 1) {
      morphNames.add(names[index] || `target_${index}`);
    }
  }
}
const joints = [];
for (const skin of writtenRoot.listSkins()) for (const joint of skin.listJoints()) joints.push(joint.getName());
const skeleton = rocketboxSummary(joints);
const coreJoints = CORE_BONES.filter((bone) => !skeleton.missing.includes(bone)).length;
const animations = writtenRoot.listAnimations().map((animation) => {
  let seconds = 0;
  for (const sampler of animation.listSamplers()) {
    const input = sampler.getInput();
    if (!input) continue;
    try {
      const max = input.getMax([]);
      if (max && Number.isFinite(max[0])) seconds = Math.max(seconds, max[0]);
    } catch {
      // an accessor without min/max does not change the duration
    }
  }
  return {
    name: animation.getName(),
    seconds: Number(seconds.toFixed(3)),
    channels: animation.listChannels().length,
  };
});
let min = [Infinity, Infinity, Infinity];
let max = [-Infinity, -Infinity, -Infinity];
for (const mesh of writtenRoot.listMeshes()) {
  for (const primitive of mesh.listPrimitives()) {
    const position = primitive.getAttribute('POSITION');
    if (!position) continue;
    try {
      const accessorMin = position.getMin([]);
      const accessorMax = position.getMax([]);
      if (!accessorMin || !accessorMax || !Number.isFinite(accessorMin[0])) continue;
      min = min.map((value, axis) => Math.min(value, accessorMin[axis]));
      max = max.map((value, axis) => Math.max(value, accessorMax[axis]));
    } catch {
      // skip an accessor without bounds
    }
  }
}

const entry = {
  key,
  file: `assets/${key}.glb`,
  bytes,
  triangles: Math.round(triangles),
  vertices,
  joints: joints.length,
  standardJoints: skeleton.found.length,
  coreJoints,
  coverage: skeleton.coverage,
  missingBones: skeleton.missing,
  fingerBones: skeleton.fingers.length,
  facialBones: skeleton.facial.length,
  morphTargets: morphNames.size,
  morphNames: [...morphNames].sort(),
  animations,
  materials: writtenRoot.listMaterials().map((material) => material.getName()),
  bounds: { min: min.map((v) => Number(v.toFixed(3))), max: max.map((v) => Number(v.toFixed(3))) },
  helperBones,
  renamedBones: renamedBones.length,
  renamedSample: renamedBones.slice(0, 12),
};

let manifest = null;
try {
  manifest = JSON.parse(await fsp.readFile(path.join(assetsDir, 'manifest.json'), 'utf8'));
} catch {
  manifest = { generatedBy: 'tools/character-art/aaa/finalize-glb.mjs', avatars: {} };
}
manifest.avatars[key] = entry;
manifest.at = new Date().toISOString();
await fsp.writeFile(path.join(assetsDir, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);

let audit = null;
try {
  audit = JSON.parse(await fsp.readFile(path.join(docsDir, 'audit.json'), 'utf8'));
} catch {
  audit = { generatedBy: 'tools/character-art/aaa/finalize-glb.mjs', avatars: {} };
}
audit.avatars[key] = { ...entry, convertReport: reportPath ? JSON.parse(await fsp.readFile(reportPath, 'utf8')) : null };
audit.at = new Date().toISOString();
await fsp.writeFile(path.join(docsDir, 'audit.json'), `${JSON.stringify(audit, null, 2)}\n`);

console.log(
  `finalized ${key}: ${bytes} bytes · ${Math.round(triangles)} tris · ${joints.length} joints (${skeleton.found.length} standard, ${coreJoints}/22 core, ${skeleton.missing.length} missing) · ` +
    `${morphNames.size} morphs · clips ${animations.map((clip) => `${clip.name}(${clip.seconds}s)`).join(', ')} · materials ${entry.materials.join(', ')}`,
);

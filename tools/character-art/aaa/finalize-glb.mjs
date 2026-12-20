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

// The facial FBX holds the same 67 shape keys on the whole mesh, but only the
// head's vertices really move: on the body and hair primitives every target
// stays under 0.1 mm (measured: the body 1e-7 m, the male hair 2e-7 m; the
// female's hair moves 11 mm with her head and keeps its targets; the head
// 25 mm). glTF needs one target count per mesh, so a primitive whose targets
// do not move becomes a mesh of its own without targets — about 10 MB of
// zeroes over the three people, nothing on screen changes.
function targetReach(primitive) {
  let reach = 0;
  for (const target of primitive.listTargets()) {
    const accessor = target.getAttribute('POSITION');
    const array = accessor ? accessor.getArray() : null;
    if (!array) continue;
    for (let index = 0; index < array.length; index += 1) {
      const value = Math.abs(array[index]);
      if (value > reach) reach = value;
    }
  }
  return reach;
}

const stillTargets = 0.001; // 1 mm: a shape key that moves no vertex further is zero
const meshPieces = [];
for (const mesh of [...gltfRoot.listMeshes()]) {
  const primitives = mesh.listPrimitives();
  if (primitives.length === 0 || primitives.every((primitive) => primitive.listTargets().length === 0)) continue;
  const moving = primitives.filter((primitive) => targetReach(primitive) > stillTargets);
  const still = primitives.filter((primitive) => !moving.includes(primitive));
  if (still.length === 0 || moving.length === 0) continue;
  const meshNode = gltfRoot.listNodes().find((node) => node.getMesh() === mesh) || null;
  const parentNode = meshNode ? gltfRoot.listNodes().find((node) => node.listChildren().includes(meshNode)) : null;
  const skin = meshNode ? meshNode.getSkin() : null;
  for (const primitive of still) {
    mesh.removePrimitive(primitive);
    for (const target of [...primitive.listTargets()]) primitive.removeTarget(target);
    const role = /opacity|hair/i.test(primitive.getMaterial()?.getName() || '') ? 'hair' : 'body';
    const pieceName = `${key}_${role}_mesh`;
    const piece = doc.createMesh(pieceName).addPrimitive(primitive);
    const node = doc.createNode(pieceName).setMesh(piece);
    if (skin) node.setSkin(skin);
    if (parentNode) parentNode.addChild(node);
    else gltfRoot.listScenes()[0].addChild(node);
    meshPieces.push(pieceName);
  }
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

// Every mocap frame was a key: 30 fps over up to 1,372 frames on 83 channels,
// most of it sub-degree drift that interpolation between keys a few frames
// apart reproduces just as well. Keep a key only when a value moves beyond the
// tolerances, or the gap between keys reaches the cap so slow drift stays a
// smooth ramp: 0.2° on a rotation, 1 mm on a position, 0.2 s at most. The
// motion data drops to about a third, an error no eye can see.
const buffer = gltfRoot.listBuffers()[0];
const ROTATION_TOLERANCE = 0.0017; // quaternion component ≈ 0.2°
const POSITION_TOLERANCE = 0.001; // metres
const MAX_GAP = 0.2; // seconds
const pruned = { channels: 0, keys: 0, kept: 0 };
for (const animation of gltfRoot.listAnimations()) {
  for (const channel of animation.listChannels()) {
    const sampler = channel.getSampler();
    const input = sampler ? sampler.getInput() : null;
    const output = sampler ? sampler.getOutput() : null;
    const path = channel.getTargetPath();
    if (!input || !output || !buffer) continue;
    if (path !== 'rotation' && path !== 'translation') continue;
    if (input.getType() !== 'SCALAR' || input.getComponentType() !== 5126) continue;
    if (output.getComponentType() !== 5126) continue;
    const times = input.getArray();
    const values = output.getArray();
    const width = output.getElementSize();
    const count = input.getCount();
    if (!times || !values || count < 3) continue;
    const tolerance = path === 'rotation' ? ROTATION_TOLERANCE : POSITION_TOLERANCE;
    const keep = [0];
    let last = 0;
    for (let index = 1; index < count; index += 1) {
      let deviation = 0;
      for (let component = 0; component < width; component += 1) {
        const now = values[index * width + component];
        const before = values[last * width + component];
        let delta = Math.abs(now - before);
        // q and -q are the same rotation
        if (path === 'rotation' && component === 0) delta = Math.min(delta, Math.abs(now + before));
        if (delta > deviation) deviation = delta;
      }
      if (index === count - 1 || deviation > tolerance || times[index] - times[last] >= MAX_GAP) {
        keep.push(index);
        last = index;
      }
    }
    pruned.channels += 1;
    pruned.keys += count;
    pruned.kept += keep.length;
    if (keep.length === count) continue;
    const prunedTimes = new Float32Array(keep.length);
    const prunedValues = new Float32Array(keep.length * width);
    for (let slot = 0; slot < keep.length; slot += 1) {
      const index = keep[slot];
      prunedTimes[slot] = times[index];
      for (let component = 0; component < width; component += 1) {
        prunedValues[slot * width + component] = values[index * width + component];
      }
    }
    sampler.setInput(doc.createAccessor().setType('SCALAR').setArray(prunedTimes).setBuffer(buffer));
    sampler.setOutput(doc.createAccessor().setType(output.getType()).setArray(prunedValues).setBuffer(buffer));
    sampler.setInterpolation('LINEAR');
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
  meshPieces,
  animationKeys: pruned,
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
    `${morphNames.size} morphs · clips ${animations.map((clip) => `${clip.name}(${clip.seconds}s)`).join(', ')} · materials ${entry.materials.join(', ')} · ` +
    `keys ${pruned.kept}/${pruned.keys} · pieces ${meshPieces.join(', ') || 'one'}`,
);

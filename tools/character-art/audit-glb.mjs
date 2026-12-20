/* Audit every GLB of the character pack from disk, with @gltf-transform (no
 * browser, no three.js): bytes, triangles, joints, skeleton coverage, materials,
 * textures, animation clips. Writes docs/character-art/audit.json for the report.
 *
 *   node tools/character-art/audit-glb.mjs
 */

import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { CORE_BONES, normalizeBoneName, skeletonSummary } from '../../public/room/characters/src/skeleton.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const pack = path.join(root, 'public', 'room', 'characters');
const docs = path.join(root, 'docs', 'character-art');

const FILES = [
  'assets/founder-rpm.glb',
  'assets/staff-michelle.glb',
  'assets/mannequin-xbot.glb',
  'assets/lod/founder-rpm.lod1.glb',
  'assets/lod/founder-rpm.lod2.glb',
  'assets/lod/staff-michelle.lod1.glb',
  'assets/lod/staff-michelle.lod2.glb',
  'assets/lod/mannequin-xbot.lod1.glb',
  'assets/lod/mannequin-xbot.lod2.glb',
];

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const records = [];

for (const relative of FILES) {
  const target = path.join(pack, relative);
  let exists = true;
  try {
    await fsp.stat(target);
  } catch {
    exists = false;
  }
  if (!exists) {
    records.push({ file: relative, exists: false });
    continue;
  }
  const bytes = (await fsp.stat(target)).size;
  const doc = await io.read(target);
  const docRoot = doc.getRoot();
  let triangles = 0;
  let primitives = 0;
  for (const mesh of docRoot.listMeshes()) {
    for (const primitive of mesh.listPrimitives()) {
      primitives += 1;
      const indices = primitive.getIndices();
      const position = primitive.getAttribute('POSITION');
      if (indices) triangles += indices.getCount() / 3;
      else if (position) triangles += position.getCount() / 3;
    }
  }
  const jointNames = new Set();
  for (const skin of docRoot.listSkins()) for (const joint of skin.listJoints()) jointNames.add(joint.getName());
  if (jointNames.size === 0) {
    for (const node of docRoot.listNodes()) if (node.getName() && normalizeBoneName(node.getName())) jointNames.add(node.getName());
  }
  const skeleton = skeletonSummary([...jointNames]);
  const textures = docRoot.listTextures().map((texture) => ({
    name: texture.getName() || null,
    mime: texture.getMimeType(),
    size: texture.getSize(),
    bytes: texture.getImage() ? texture.getImage().byteLength : 0,
  }));
  records.push({
    file: relative,
    exists: true,
    bytes,
    triangles: Math.round(triangles),
    primitives,
    meshes: docRoot.listMeshes().length,
    skins: docRoot.listSkins().length,
    joints: skeleton.found.length,
    coreJoints: CORE_BONES.filter((bone) => skeleton.found.includes(bone)).length,
    missingBones: skeleton.missing,
    renamedBones: skeleton.renamed.length,
    materials: docRoot.listMaterials().map((material) => material.getName()),
    textures: textures.length,
    textureBytes: textures.reduce((sum, texture) => sum + texture.bytes, 0),
    textureSizes: textures.map((texture) => Math.max(texture.size[0], texture.size[1])),
    animations: docRoot.listAnimations().map((animation) => animation.getName()),
    extensionsUsed: docRoot.listExtensionsUsed().map((extension) => extension.extensionName),
  });
}

const audit = {
  generatedBy: 'tools/character-art/audit-glb.mjs',
  at: new Date().toISOString(),
  records,
};
await fsp.writeFile(path.join(docs, 'audit.json'), `${JSON.stringify(audit, null, 2)}\n`);
for (const record of records) {
  if (!record.exists) {
    console.log(`${record.file}: missing`);
    continue;
  }
  console.log(
    `${record.file}: ${record.bytes} bytes · ${record.triangles} triangles · ${record.coreJoints}/22 core joints · ` +
      `${record.materials.length} materials · ${record.textures} textures · clips ${record.animations.length || 0}`,
  );
}

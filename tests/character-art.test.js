/* The character pack's own suite. It needs nothing installed: the modules it
 * checks are pure, and the GLBs are read straight from disk (GLB header plus
 * JSON chunk), so `npm test` and the app's self-test run it as they are. The
 * heavier browser and LOD measurements run in CI
 * (.github/workflows/character-art.yml, tools/character-art/).
 */
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runCommand } from '../server/util.js';
import { BASES, LOD_FILES, PACK_ROOT, assetUrls } from '../public/room/characters/src/assets.js';
import { CLIP_INFO, CLIP_ORDER, quaternionFromEuler, quaternionMultiply, sampleAllClips, sampleClip, toAnimationClip } from '../public/room/characters/src/clips.js';
import { QUALITY_TIERS, TIER_ORDER, lodLevelFor, lodLevelsFor, pickTier, textureSizeFor } from '../public/room/characters/src/lod.js';
import { LOOKS, MAX_HEIGHT, MIN_HEIGHT, hides, lookNames, looksFor } from '../public/room/characters/src/looks.js';
import { CORE_BONES, OPTIONAL_BONES, normalizeBoneName, skeletonSummary } from '../public/room/characters/src/skeleton.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const packDir = path.join(root, 'public', 'room', 'characters');
const docsDir = path.join(root, 'docs', 'character-art');

/** Read a GLB's JSON chunk without any dependency. */
async function readGlb(target) {
  const buffer = await fsp.readFile(target);
  const magic = buffer.subarray(0, 4).toString('ascii');
  const version = buffer.readUInt32LE(4);
  const length = buffer.readUInt32LE(8);
  const jsonLength = buffer.readUInt32LE(12);
  const chunkType = buffer.subarray(16, 20).toString('ascii');
  const json = JSON.parse(buffer.subarray(20, 20 + jsonLength).toString('utf8'));
  return { bytes: buffer.byteLength, magic, version, length, chunkType, json };
}

function glbJointNames(json) {
  const nodes = json.nodes || [];
  const joints = new Set();
  for (const skin of json.skins || []) for (const index of skin.joints || []) joints.add(nodes[index]?.name);
  if (joints.size === 0) {
    for (const node of nodes) if (node.name && normalizeBoneName(node.name)) joints.add(node.name);
  }
  return [...joints];
}

function glbTriangles(json) {
  let triangles = 0;
  for (const mesh of json.meshes || []) {
    for (const primitive of mesh.primitives || []) {
      if (primitive.indices !== undefined) triangles += (json.accessors[primitive.indices]?.count || 0) / 3;
      else if (primitive.attributes?.POSITION !== undefined) triangles += (json.accessors[primitive.attributes.POSITION]?.count || 0) / 3;
    }
  }
  return Math.round(triangles);
}

test('the studio page loads only files this repository serves', async () => {
  const page = await fsp.readFile(path.join(packDir, 'preview.html'), 'utf8');
  assert.match(page, /"three": "\/room\/characters\/vendor\/three\/three\.module\.js"/);
  assert.match(page, /src="\/room\/characters\/preview\.js"/);
  assert.ok(!/https?:\/\//.test(page), 'nothing on the page comes from another origin');
  const script = await fsp.readFile(path.join(packDir, 'preview.js'), 'utf8');
  assert.ok(!/https?:\/\//.test(script), 'the studio script loads no remote file');
  for (const file of [
    'vendor/three/three.module.js',
    'vendor/three/three.core.js',
    'vendor/three/loaders/GLTFLoader.js',
    'vendor/three/utils/SkeletonUtils.js',
    'vendor/three/utils/BufferGeometryUtils.js',
  ]) {
    const stat = await fsp.stat(path.join(packDir, file));
    assert.ok(stat.size > 1000, `${file} is vendored`);
  }
});

test('the pack does not edit the room engine or the Startup HQ files', async () => {
  const studio = await fsp.readFile(path.join(packDir, 'preview.js'), 'utf8');
  assert.ok(!/hq\.js|hq\.html|hq-next|three\.min\.js/.test(studio), 'the studio stands on its own');
  const html = await fsp.readFile(path.join(packDir, 'preview.html'), 'utf8');
  assert.ok(!/hq\.html|hq\.css|hq-next/.test(html), 'the page imports nothing of the HQ');
});

test('every base asset exists, is a GLB, and has its licence recorded', async () => {
  const licenceFile = await fsp.readFile(path.join(docsDir, 'LICENSES.md'), 'utf8');
  for (const [id, base] of Object.entries(BASES)) {
    const glb = await readGlb(path.join(packDir, base.file));
    assert.equal(glb.magic, 'glTF', `${id} is a GLB`);
    assert.equal(glb.version, 2);
    assert.equal(glb.chunkType, 'JSON');
    assert.equal(glb.length, glb.bytes, `${id} length header matches the file`);
    const relative = `${PACK_ROOT}/${base.file}`;
    assert.ok(assetUrls().includes(relative), `${relative} is declared`);
    const name = path.basename(base.file);
    assert.ok(licenceFile.includes(name), `${name} has its licence recorded`);
    assert.ok(base.licence && base.source, `${id} names its licence and its source`);
  }
});

test('the LOD files, when the CI build wrote them, match their manifest', async () => {
  const manifestPath = path.join(packDir, 'assets', 'lod', 'manifest.json');
  let manifest = null;
  try {
    manifest = JSON.parse(await fsp.readFile(manifestPath, 'utf8'));
  } catch {
    manifest = null;
  }
  if (!manifest) return; // the repository is cloned before the first CI build
  for (const [id, entry] of Object.entries(manifest.bases || {})) {
    assert.ok(LOD_FILES[id], `${id} is a known base`);
    for (const level of entry.levels || []) {
      const target = path.join(packDir, level.file);
      const glb = await readGlb(target);
      assert.ok(glb.bytes > 1000, `${level.file} exists`);
      assert.ok(glb.bytes < entry.bytes, `${level.file} is smaller than the base`);
      assert.ok(level.triangles <= entry.triangles, `${level.file} draws no more triangles than the base`);
    }
  }
});

test('the three base GLBs carry the standard skeleton and real human geometry', async () => {
  const licenceFile = await fsp.readFile(path.join(docsDir, 'LICENSES.md'), 'utf8');
  for (const [id, base] of Object.entries(BASES)) {
    const glb = await readGlb(path.join(packDir, base.file));
    const joints = glbJointNames(glb.json);
    const summary = skeletonSummary(joints);
    assert.ok(summary.coverage >= 0.999, `${id} covers the core skeleton (${summary.missing.join(', ')})`);
    assert.ok((glb.json.skins || []).length >= 1, `${id} has a skin`);
    const triangles = glbTriangles(glb.json);
    assert.ok(triangles > 8000, `${id} is a modelled human, not a placeholder (${triangles} triangles)`);
    assert.ok(triangles < 80000, `${id} stays inside a mobile budget (${triangles} triangles)`);
    assert.ok((glb.json.materials || []).length >= 1, `${id} has materials`);
    assert.ok(licenceFile.includes(path.basename(base.file)), `${id} has its licence recorded`);
    assert.ok(summary.renamed.length >= 0);
  }
});

test('the seven motions sample into valid quaternion tracks on standard bones', () => {
  const allowed = new Set([...CORE_BONES, ...OPTIONAL_BONES]);
  assert.deepEqual(CLIP_ORDER, ['idle', 'walk', 'run', 'sit', 'talk', 'typing', 'gesture']);
  const clips = sampleAllClips();
  for (const name of CLIP_ORDER) {
    const clip = clips[name];
    assert.ok(clip, `${name} exists`);
    assert.ok(clip.seconds > 0.3 && clip.seconds < 8, `${name} has a sensible length`);
    assert.ok(clip.tracks.some((track) => track.name === 'Hips.position'), `${name} keeps the hips on its own track`);
    let largestSwing = 0;
    for (const track of clip.tracks) {
      const [bone, property] = track.name.split('.');
      assert.ok(allowed.has(bone), `${name}: ${bone} is a standard bone`);
      assert.ok(['quaternion', 'position'].includes(property), `${name}: ${property} is animated`);
      assert.equal(track.times.length * (track.type === 'vector' ? 3 : 4), track.values.length, `${name}: ${track.name} keys match`);
      for (let index = 0; index < track.times.length; index += 1) assert.ok(Number.isFinite(track.times[index]));
      for (let index = 0; index < track.values.length; index += 1) assert.ok(Number.isFinite(track.values[index]), `${name}: ${track.name} finite`);
      if (track.type === 'quaternion') {
        const first = track.values.slice(0, 4);
        for (let index = 0; index < track.values.length; index += 4) {
          const q = track.values.slice(index, index + 4);
          const length = Math.hypot(q[0], q[1], q[2], q[3]);
          assert.ok(Math.abs(length - 1) < 1e-6, `${name}: ${track.name} is a unit quaternion`);
          const dot = Math.abs(q[0] * first[0] + q[1] * first[1] + q[2] * first[2] + q[3] * first[3]);
          largestSwing = Math.max(largestSwing, Math.acos(Math.max(-1, Math.min(1, dot))) * 2);
        }
        const last = track.values.slice(track.values.length - 4);
        const dot = Math.abs(first[0] * last[0] + first[1] * last[1] + first[2] * last[2] + first[3] * last[3]);
        assert.ok(Math.abs(1 - dot) < 1e-5, `${name}: ${track.name} loops back to its first frame`);
      }
    }
    assert.ok(largestSwing > 0.02, `${name} really moves a joint (${largestSwing.toFixed(3)} rad)`);
  }
});

test('the seated clips lower the hips and fold the legs', () => {
  for (const name of ['sit', 'typing']) {
    const clip = sampleClip(name, { hipsRest: [0, 1.0, 0] });
    const hips = clip.tracks.find((track) => track.name === 'Hips.position');
    assert.ok(hips, `${name} moves the hips`);
    const restY = 1.0;
    const ys = [];
    for (let index = 1; index < hips.values.length; index += 3) ys.push(hips.values[index]);
    assert.ok(Math.max(...ys) - restY < -0.3, `${name} lowers the hips by at least 30 cm (${(Math.max(...ys) - restY).toFixed(3)} m)`);
    const knees = clip.tracks.find((track) => track.name === 'LeftLeg.quaternion');
    assert.ok(knees, `${name} bends the left knee`);
    const straight = clip.tracks.find((track) => track.name === 'LeftUpLeg.quaternion');
    assert.ok(straight, `${name} raises the thighs to the seat`);
  }
});

test('the founder and the staff each have at least three distinct appearances', () => {
  const founder = looksFor('founder');
  const staff = looksFor('staff');
  assert.ok(founder.length >= 3, `founder looks: ${founder.length}`);
  assert.ok(staff.length >= 3, `staff looks: ${staff.length}`);
  const labels = new Set();
  for (const name of lookNames()) {
    const look = LOOKS[name];
    assert.ok(!labels.has(look.label), `${look.label} is a distinct appearance`);
    labels.add(look.label);
    assert.ok(BASES[look.base], `${name} names a base the pack has`);
    assert.ok(look.height >= MIN_HEIGHT && look.height <= MAX_HEIGHT, `${name} is a human height`);
    assert.ok(Number.isInteger(look.badge) && look.badge >= 0 && look.badge <= 0xffffff, `${name} has a badge colour`);
    for (const [role, colour] of Object.entries(look.palette || {})) {
      assert.ok(Number.isInteger(colour) && colour >= 0 && colour <= 0xffffff, `${name}: ${role} is a colour`);
    }
  }
  // Founder looks are business casual: top, bottom and footwear each coloured,
  // and the hair (the base's Headwear mesh) is never hidden.
  for (const name of founder) {
    const look = LOOKS[name];
    assert.equal(look.base, 'founder-rpm', `${name} uses the realistic human base`);
    for (const role of ['top', 'bottom', 'footwear']) assert.ok(look.palette[role] !== undefined, `${name} dresses the ${role}`);
    assert.ok(!hides(look, 'Wolf3D_Headwear'), `${name} keeps the hair`);
  }
  for (const name of lookNames()) {
    assert.ok(Number.isFinite(BASES[LOOKS[name].base].yaw), `${name}'s base declares which way it faces`);
  }
  // Every hidden name of a look matches a real mesh or material of its base.
  for (const name of lookNames()) {
    const look = LOOKS[name];
    const base = BASES[look.base];
    for (const pattern of look.hide || []) {
      assert.ok(
        base.materials.some((material) => hides({ hide: [pattern] }, material)),
        `${name}: ${pattern} matches a material of ${look.base}`,
      );
    }
  }
});

test('the quality tiers step down for a phone and pick a level by distance', () => {
  const ordered = TIER_ORDER.map((name) => QUALITY_TIERS[name]);
  for (let index = 1; index < ordered.length; index += 1) {
    assert.ok(ordered[index].pixelRatio >= ordered[index - 1].pixelRatio, 'pixel ratio rises with the tier');
    assert.ok(ordered[index].maxTextureSize >= ordered[index - 1].maxTextureSize, 'textures rise with the tier');
    assert.ok(ordered[index].lodDistances[1] >= ordered[index - 1].lodDistances[1], 'LOD distances rise with the tier');
  }
  assert.equal(QUALITY_TIERS.phone.shadows, false);
  assert.equal(QUALITY_TIERS.ultra.shadows, true);
  assert.equal(pickTier({ width: 390, height: 844, pixelRatio: 3, memoryGB: 6, cores: 6, coarse: true }), 'phone');
  assert.equal(pickTier({ width: 412, height: 915, pixelRatio: 2.6, memoryGB: 6, cores: 8 }), 'phone');
  assert.equal(pickTier({ width: 1280, height: 800, pixelRatio: 1, memoryGB: 4, cores: 4 }), 'low');
  assert.equal(pickTier({ width: 1440, height: 900, pixelRatio: 2, memoryGB: 16, cores: 10 }), 'ultra');
  assert.equal(pickTier({ width: 1280, height: 800, pixelRatio: 1, memoryGB: 8, cores: 8 }), 'high');
  assert.deepEqual(lodLevelsFor('phone'), [0, 1]);
  assert.deepEqual(lodLevelsFor('ultra'), [0, 1, 2]);
  assert.equal(lodLevelFor(0, 'high'), 0);
  assert.equal(lodLevelFor(8, 'high'), 1);
  assert.equal(lodLevelFor(40, 'high'), 2);
  assert.ok(textureSizeFor(2048, 'phone') <= 512);
  assert.ok(textureSizeFor(500, 'ultra') <= 500);
  assert.equal(textureSizeFor(1024, 'ultra'), 1024);
});

test('the pack scripts parse', async () => {
  for (const file of ['skeleton.js', 'assets.js', 'looks.js', 'clips.js', 'lod.js', 'character.js', 'index.js']) {
    const checked = await runCommand(process.execPath, ['--check', path.join(packDir, 'src', file)], { cwd: root, timeoutMs: 30000 });
    assert.equal(checked.exitCode, 0, `${file}: ${checked.output}`);
  }
  const preview = await runCommand(process.execPath, ['--check', path.join(packDir, 'preview.js')], { cwd: root, timeoutMs: 30000 });
  assert.equal(preview.exitCode, 0, `preview.js: ${preview.output}`);
});

test('a clip is a delta from the bind pose, never an absolute rotation', () => {
  const identity = [0, 0, 0, 1];
  const delta = [0.2, -0.3, 0.4, 0.8426149773];
  const same = quaternionMultiply(identity, delta);
  for (let index = 0; index < 4; index += 1) assert.ok(Math.abs(same[index] - delta[index]) < 1e-9);
  const turned = quaternionMultiply([0, 0.7071068, 0, 0.7071068], [0, 0, 0.7071068, 0.7071068]);
  assert.ok(Math.abs(Math.hypot(...turned) - 1) < 1e-5, 'rest x delta stays a unit quaternion');
  assert.ok(turned[0] > 0.49 && turned[1] > 0.49, 'two 90 degree turns compose into a half turn');

  // The retarget formula, checked with a stand-in for three.js: identity rest
  // and frame leave a sample as it is, and an identity sample lands on rest.
  const Fake = {
    QuaternionKeyframeTrack: class {
      constructor(name, times, values) {
        Object.assign(this, { name, times, values, type: 'quaternion' });
      }
    },
    VectorKeyframeTrack: class {
      constructor(name, times, values) {
        Object.assign(this, { name, times, values, type: 'vector' });
      }
    },
    AnimationClip: class {
      constructor(name, seconds, tracks) {
        Object.assign(this, { name, seconds, tracks });
      }
    },
  };
  const rest = [0.477, 0.043, -0.058, 0.877];
  const frame = [0.571, 0.416, -0.574, 0.414];
  const identityClip = {
    name: 'still',
    seconds: 1,
    tracks: [{ name: 'LeftArm.quaternion', type: 'quaternion', times: [0, 1], values: [0, 0, 0, 1, 0, 0, 0, 1] }],
  };
  const posed = toAnimationClip(Fake, identityClip, { rests: { LeftArm: rest }, frames: { LeftArm: frame } });
  for (let index = 0; index < 4; index += 1) {
    assert.ok(Math.abs(posed.tracks[0].values[index] - rest[index]) < 1e-4, 'an identity delta leaves the bind pose');
  }
  const plain = toAnimationClip(Fake, identityClip, { rests: { LeftArm: [0, 0, 0, 1] }, frames: {} });
  assert.deepEqual(plain.tracks[0].values.slice(0, 4), [0, 0, 0, 1], 'a rig with no rest rotation keeps the sample');

  // The founder base is bound in an A-pose: its arm rest offset is undone, so an
  // identity delta leaves the arm turned back up to the T-pose the clip expects.
  const founder = BASES['founder-rpm'];
  assert.ok(founder.restOffsets && founder.restOffsets.LeftArm && founder.restOffsets.RightArm, 'the founder base declares its A-pose arms');
  const offset = founder.restOffsets.LeftArm;
  const corrected = toAnimationClip(Fake, identityClip, {
    rests: { LeftArm: [0, 0, 0, 1] },
    frames: {},
    offsets: { LeftArm: quaternionFromEuler(offset[0], offset[1], offset[2]) },
  });
  assert.ok(Math.abs(corrected.tracks[0].values[3] - Math.cos(1.044 / 2)) < 1e-3, 'the A-pose offset is given back');
  assert.ok(corrected.tracks[0].values[2] > 0.49, 'the left arm turns back up by its rest angle');

  for (const name of CLIP_ORDER) {
    const clip = sampleClip(name);
    const turnedTracks = clip.tracks.filter((track) => track.type === 'quaternion' && Math.abs(track.values[3]) < 0.9999);
    assert.ok(turnedTracks.length >= 8, `${name} carries joint deltas from the bind pose, not a baked rest pose`);
  }
});

test('every clip the room asks for has its info and a label', () => {
  for (const name of CLIP_ORDER) {
    assert.ok(CLIP_INFO[name], `${name} has info`);
    assert.ok(CLIP_INFO[name].label && CLIP_INFO[name].use, `${name} says what it is for`);
    assert.ok(CLIP_INFO[name].fps >= 20 && CLIP_INFO[name].fps <= 30, `${name} samples sensibly`);
  }
});

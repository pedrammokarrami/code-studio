/* The AAA character pack's own suite. It needs nothing installed: the modules
 * it checks are pure and the GLB facts come from the committed manifest. The
 * heavy part (Blender conversion, Chromium) runs in CI by
 * .github/workflows/character-art-aaa.yml and writes REPORT.md.
 */
import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runCommand } from '../server/util.js';
import { CLIPS, PEOPLE, ROCKETBOX_REF, ROCKETBOX_REPO, clipFile } from '../tools/character-art/aaa/sources.mjs';
import { ROCKETBOX_MAP, renameBone, rocketboxSummary, shortMorphName } from '../public/room/characters/aaa/src/skeleton-aaa.js';
import { ARKIT_CHANNELS, CHANNEL_NAMES, EXPRESSIONS, VISEME_CHANNELS, applyFacial, blinkAt, blinkTimes, faceWeightsAt, gazeWeights, lipSyncTimeline, resolveFacial, visemeWeightsAt } from '../public/room/characters/aaa/src/facial.js';
import { FINGER_BONES, fingerCurl, fingerLayer, postureDrift, typingFingers } from '../public/room/characters/aaa/src/motion.js';
import { STREAM_BUDGET, streamPlan } from '../public/room/characters/aaa/src/textures.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const packDir = path.join(root, 'public', 'room', 'characters', 'aaa');
const docsDir = path.join(root, 'docs', 'character-art', 'aaa');

const PACK_FILES = [
  'src/skeleton-aaa.js',
  'src/facial.js',
  'src/motion.js',
  'src/textures.js',
  'src/character-aaa.js',
  'src/lighting.js',
  'src/index.js',
  'studio.html',
  'studio.js',
];

test('the sources are the MIT Rocketbox Business avatars and no Ready Player Me asset', async () => {
  assert.equal(ROCKETBOX_REF, 'master');
  assert.match(ROCKETBOX_REPO, /microsoft\/Microsoft-Rocketbox/);
  assert.deepEqual(Object.keys(PEOPLE), ['founder', 'staff-male', 'staff-female']);
  assert.deepEqual(Object.values(PEOPLE).map((person) => person.id), ['Business_Male_01', 'Business_Male_02', 'Business_Female_01']);
  for (const person of Object.values(PEOPLE)) {
    assert.match(person.licence, /Rocketbox.*MIT/i, `${person.id} records its MIT licence`);
  }
  for (const clip of Object.keys(CLIPS)) {
    const file = clipFile('m', clip);
    assert.match(file, /\.max\.fbx$/);
    assert.match(file, /\/(static|xy)\//, `${clip} names its Rocketbox animation folder`);
  }
  const licences = await fsp.readFile(path.join(docsDir, 'LICENSES.md'), 'utf8');
  assert.match(licences, /MIT License/);
  assert.match(licences, /Copyright \(c\) 2020 Microsoft/);
  assert.match(licences, /Business_Male_01/);
  for (const file of PACK_FILES) {
    const text = await fsp.readFile(path.join(packDir, file), 'utf8');
    assert.ok(!/readyplayer|ready player me|mixamo/i.test(text), `${file} carries no RPM or Mixamo asset`);
  }
  assert.ok(!/readyplayer|mixamo/i.test(JSON.stringify(CLIPS)), 'the clips are Rocketbox mocap');
});

test('the page loads only files this repository serves', async () => {
  const page = await fsp.readFile(path.join(packDir, 'studio.html'), 'utf8');
  assert.match(page, /"three": "\/room\/characters\/vendor\/three\/three\.module\.js"/);
  assert.match(page, /src="\/room\/characters\/aaa\/studio\.js"/);
  assert.ok(!/https?:\/\//.test(page), 'nothing comes from another origin');
  const studio = await fsp.readFile(path.join(packDir, 'studio.js'), 'utf8');
  assert.ok(!/https?:\/\//.test(studio), 'the studio loads no remote file');
  assert.ok(!/hq\.js|hq\.html|hq-next/.test(studio), 'the studio never touches the Startup HQ page');
});

test('the Rocketbox skeleton maps to the standard biped contract', () => {
  assert.equal(renameBone('Bip01 Pelvis'), 'Hips');
  assert.equal(renameBone('Bip01 Spine2'), 'Spine2');
  assert.equal(renameBone('Bip01 L Clavicle'), 'LeftShoulder');
  assert.equal(renameBone('Bip01 R UpperArm'), 'RightArm');
  assert.equal(renameBone('Bip01 R Forearm'), 'RightForeArm');
  assert.equal(renameBone('Bip01 L Finger11'), 'LeftHandIndex2');
  assert.equal(renameBone('Bip01 R Finger42'), 'RightHandPinky3');
  assert.equal(renameBone('Bip01 L Thigh'), 'LeftUpLeg');
  assert.equal(renameBone('Bip01 R Toe0'), 'RightToeBase');
  assert.equal(renameBone('Bip01 LEye'), 'LeftEye');
  assert.equal(renameBone('Bip01 REye'), 'RightEye');
  assert.equal(renameBone('Bip01 MJaw'), 'Face_Jaw');
  assert.equal(renameBone('Bip01 HeadNub'), null, 'helper Nub bones leave the contract');
  for (const name of Object.values(ROCKETBOX_MAP)) assert.ok(name.length > 0);
  const probe = [
    'Bip01 Pelvis', 'Bip01 Spine', 'Bip01 Spine1', 'Bip01 Spine2', 'Bip01 Neck', 'Bip01 Head', 'Bip01 REye', 'Bip01 LEye',
    'Bip01 L Clavicle', 'Bip01 R Clavicle', 'Bip01 L UpperArm', 'Bip01 R UpperArm', 'Bip01 L Forearm', 'Bip01 R Forearm',
    'Bip01 L Hand', 'Bip01 R Hand', 'Bip01 L Thumb0', 'Bip01 L Thumb1', 'Bip01 L Thumb2', 'Bip01 R Thumb0', 'Bip01 R Thumb1', 'Bip01 R Thumb2',
    'Bip01 L Finger0', 'Bip01 L Finger01', 'Bip01 L Finger02', 'Bip01 L Finger1', 'Bip01 L Finger11', 'Bip01 L Finger12',
    'Bip01 L Finger2', 'Bip01 L Finger21', 'Bip01 L Finger22', 'Bip01 L Finger3', 'Bip01 L Finger31', 'Bip01 L Finger32',
    'Bip01 L Finger4', 'Bip01 L Finger41', 'Bip01 L Finger42', 'Bip01 R Finger0', 'Bip01 R Finger01', 'Bip01 R Finger02',
    'Bip01 R Finger1', 'Bip01 R Finger11', 'Bip01 R Finger12', 'Bip01 R Finger2', 'Bip01 R Finger21', 'Bip01 R Finger22',
    'Bip01 R Finger3', 'Bip01 R Finger31', 'Bip01 R Finger32', 'Bip01 R Finger4', 'Bip01 R Finger41', 'Bip01 R Finger42',
    'Bip01 L Thigh', 'Bip01 L Calf', 'Bip01 L Foot', 'Bip01 L Toe0', 'Bip01 R Thigh', 'Bip01 R Calf', 'Bip01 R Foot', 'Bip01 R Toe0',
  ];
  const summary = rocketboxSummary(probe);
  assert.equal(summary.missing.length, 0, `core joints missing: ${summary.missing.join(', ')}`);
  assert.equal(summary.coverage, 1);
  assert.equal(summary.fingers.length, 30);
  assert.equal(shortMorphName('AK_25_JawOpen'), 'JawOpen');
  assert.equal(shortMorphName('AK_09_EyeBlinkLeft'), 'EyeBlinkLeft');
  assert.equal(shortMorphName('AA_VI_00_Sil'), 'viseme_sil');
  assert.equal(shortMorphName('AA_VI_01_PP'), 'viseme_PP');
});

test('the blendshape contract covers ARKit, visemes and every expression', () => {
  assert.equal(ARKIT_CHANNELS.length, 52);
  assert.equal(VISEME_CHANNELS.length, 15);
  assert.equal(CHANNEL_NAMES.length, 67);
  const allowed = new Set(CHANNEL_NAMES);
  assert.ok(Object.keys(EXPRESSIONS).length >= 8);
  for (const [name, weights] of Object.entries(EXPRESSIONS)) {
    for (const [channel, value] of Object.entries(weights)) {
      assert.ok(allowed.has(channel), `${name}: ${channel} is a real channel`);
      assert.ok(value >= 0 && value <= 1, `${name}: ${channel} weight in 0..1`);
    }
  }
  assert.ok(EXPRESSIONS.smile.MouthSmileLeft > 0.8, 'smile really smiles');
  assert.ok(EXPRESSIONS.surprise.BrowInnerUp > 0.8 && EXPRESSIONS.surprise.JawOpen > 0.2, 'surprise lifts brows and jaw');
  assert.ok(EXPRESSIONS.thinking.EyeLookUpLeft > 0.2, 'thinking looks up');
  assert.ok(EXPRESSIONS.skeptical.MouthRight > 0.2, 'skeptical pulls the mouth');
});

test('blinking closes the eyes on a real, repeatable schedule', () => {
  const times = blinkTimes(3, 6);
  assert.equal(times.length, 6);
  for (let index = 1; index < times.length; index += 1) {
    assert.ok(times[index] > times[index - 1], 'blinks are spaced in time');
    assert.ok(times[index] - times[index - 1] >= 2.7, 'blinks are not faster than the natural rate');
  }
  assert.equal(blinkAt(0, 3), 0, 'the eyes are open before the first blink');
  for (const time of times) assert.ok(blinkAt(time + 0.08, 3) > 0.9, `eyes close at ${time} s`);
  assert.notEqual(blinkTimes(3, 3)[0], blinkTimes(11, 3)[0], 'two people never blink in step');
});

test('gaze turns the eyes and the visemes follow a sentence', () => {
  const left = gazeWeights(0.36, 0.12);
  assert.ok(left.EyeLookOutLeft > 0.5 && left.EyeLookUpLeft > 0.3, 'eyes turn left and up');
  const right = gazeWeights(-0.36, -0.12);
  assert.ok(right.EyeLookInLeft > 0.5 && right.EyeLookDownLeft > 0.3, 'eyes turn right and down');
  const timeline = lipSyncTimeline('Hello team, welcome to Startup HQ.');
  assert.ok(timeline.seconds > 1.5 && timeline.segments.length > 20, 'the sentence has a real mouth timeline');
  const visemes = new Set(timeline.segments.map((segment) => segment.viseme));
  assert.ok(visemes.has('viseme_E'), 'E is a viseme');
  assert.ok(visemes.has('viseme_sil'), 'words are separated by closed mouth');
  assert.ok([...visemes].some((name) => name === 'viseme_PP'), 'm and p close the lips (PP)');
  assert.ok([...visemes].some((name) => name === 'viseme_O'), 'o and w round the lips (O)');
  const peak = visemeWeightsAt(timeline, timeline.segments[3].start + 0.02);
  assert.ok(peak[timeline.segments[3].viseme] > 0.5, 'the viseme really sits on the face');
  const face = faceWeightsAt({ time: times0(), seed: 3, expression: 'smile', speaking: timeline });
  assert.ok(face.MouthSmileLeft > 0.8, 'an expression is layered over the lip sync');
  void face;
});

test('the facial weights are written onto the mesh morph targets', () => {
  const mesh = { morphTargetInfluences: new Array(80).fill(0) };
  const dict = { JawOpen: 10, MouthSmileLeft: 11, EyeBlinkLeft: 12 };
  const resolved = resolveFacial(dict);
  assert.equal(resolved.missing.length, CHANNEL_NAMES.length - 3);
  assert.equal(applyFacial(mesh, resolved, { JawOpen: 0.5, MouthSmileLeft: 1, EyeBlinkLeft: 0.25 }), 3);
  assert.deepEqual([mesh.morphTargetInfluences[10], mesh.morphTargetInfluences[11], mesh.morphTargetInfluences[12]], [0.5, 1, 0.25]);
  assert.equal(mesh.morphTargetInfluences[13], 0, 'channels the driver does not address stay untouched');
  const driver = { resolved: resolved.indices };
  assert.equal(applyFacial(mesh, driver, { MouthSmileLeft: 0.4 }), 1, 'a driver-shaped argument also applies');
  assert.equal(mesh.morphTargetInfluences[11], 0.4);
  assert.equal(mesh.morphTargetInfluences[10], 0, 'the channels without weight close again');
});

function times0() {
  return blinkTimes(3, 1)[0] + 0.08;
}

test('the fingers curl, tap and the body keeps breathing', () => {
  const relaxed = fingerCurl(0.5);
  for (const bone of FINGER_BONES) {
    if (!relaxed[bone]) continue;
    assert.ok(Math.abs(relaxed[bone][0]) <= 1, `${bone} stays a small curl`);
  }
  assert.equal(Object.keys(relaxed).length, 30, 'all thirty finger joints are posed');
  const typing = typingFingers(1.3, 7);
  assert.equal(Object.keys(typing).length, 30);
  let moved = 0;
  for (const bone of FINGER_BONES) {
    assert.ok(Array.isArray(typing[bone]), `${bone} has a typing pose`);
    if (Math.abs(typing[bone][0] - relaxed[bone][0]) > 0.02) moved += 1;
  }
  assert.ok(moved >= 8, 'most finger joints are tapping');
  const drift = postureDrift(2.2, 7);
  for (const [bone, euler] of Object.entries(drift)) {
    assert.ok(Math.abs(euler[0]) < 0.05 && Math.abs(euler[2]) < 0.05, `${bone} drifts subtly`);
  }
  assert.ok(drift.Spine2[0] !== 0, 'the chest breathes');
});

test('texture streaming plans 512 first and stops at 1024 on a phone', () => {
  const ultra = streamPlan(['body', 'head', 'hair'], 2048);
  assert.equal(ultra[0], 'body:albedo@512', 'the first map is a 512 albedo');
  assert.ok(ultra.indexOf('body:albedo@1024') < ultra.indexOf('body:normal@2048'), 'normals arrive after 1K albedo');
  assert.ok(ultra.includes('head:albedo@2048'), 'a desktop gets 2K');
  const phone = streamPlan(['body', 'head', 'hair'], 1024);
  assert.ok(!phone.some((step) => step.endsWith('@2048')), 'a phone stops at 1K');
  assert.ok(phone.includes('body:albedo@512') && phone.includes('body:albedo@1024'));
  assert.equal(STREAM_BUDGET.phone.final, 1024);
  assert.ok(STREAM_BUDGET.phone.budgetMB < STREAM_BUDGET.ultra.budgetMB);
  assert.ok(STREAM_BUDGET.phone.anisotropy <= STREAM_BUDGET.high.anisotropy);
});

test('the built GLBs carry the standard skeleton, blendshapes and nine clips', async () => {
  let manifest = null;
  try {
    manifest = JSON.parse(await fsp.readFile(path.join(packDir, 'assets', 'manifest.json'), 'utf8'));
  } catch {
    manifest = null;
  }
  if (!manifest) return; // before the first CI run the assets are not there yet
  for (const key of Object.keys(PEOPLE)) {
    const entry = manifest.avatars[key];
    assert.ok(entry, `${key} was built`);
    assert.ok(entry.bytes > 100000, `${key} is a real GLB`);
    assert.equal(entry.coreJoints, 22, `${key} has all 22 core joints`);
    assert.deepEqual(entry.missingBones, []);
    assert.equal(entry.fingerBones, 30, `${key} has all 30 finger bones`);
    assert.equal(entry.morphTargets, 67, `${key} has the ARKit and viseme blendshapes`);
    for (const name of ['JawOpen', 'EyeBlinkLeft', 'EyeBlinkRight', 'MouthSmileLeft', 'EyeLookOutLeft', 'viseme_aa', 'viseme_PP', 'viseme_sil']) {
      assert.ok(entry.morphNames.includes(name), `${key} has ${name}`);
    }
    assert.equal(entry.materials.length, 3, `${key} keeps the body, head and hair materials`);
    assert.ok(entry.bytes < 8000000, `${key} stays lean for the published site (${entry.bytes} bytes)`);
    assert.ok(entry.animationKeys && entry.animationKeys.kept < entry.animationKeys.keys, `${key} prunes redundant keys (${entry.animationKeys?.kept}/${entry.animationKeys?.keys})`);
    assert.ok((entry.meshPieces || []).includes(`${key}_body_mesh`), `${key} keeps the facial targets off the body mesh`);
    assert.ok((entry.meshPieces || []).length < 3, `${key} keeps the facial targets on the moving primitives`);
    for (const name of ['idle', 'idle_breathe', 'idle_look', 'talk', 'wave', 'sit', 'sit_chair', 'walk', 'run']) {
      const clip = entry.animations.find((animation) => animation.name === name);
      assert.ok(clip, `${key} has the ${name} clip`);
      assert.ok(clip.seconds > 0.5, `${key} ${name} really moves (${clip.seconds} s)`);
      assert.ok(clip.channels > 60, `${key} ${name} drives the bones (${clip.channels} channels)`);
    }
    const textures = await fsp.readFile(path.join(packDir, 'textures', key, 'textures.json'), 'utf8');
    const maps = JSON.parse(textures);
    assert.ok(maps.maps['albedo:body'] && maps.maps['normal:body'] && maps.maps['roughness:body'], `${key} streams body PBR`);
    assert.ok(maps.maps['albedo:head'] && maps.maps['opacity:hair'], `${key} streams head and hair maps`);
    for (const map of Object.values(maps.maps)) {
      for (const file of Object.values(map.files)) {
        const stat = await fsp.stat(path.join(packDir, 'textures', key, file.file));
        assert.ok(stat.size > 1000, `${key}/${file.file} exists`);
      }
    }
  }
});

test('the AAA scripts parse', async () => {
  for (const file of PACK_FILES) {
    const checked = await runCommand(process.execPath, ['--check', path.join(packDir, file)], { cwd: root, timeoutMs: 30000 });
    assert.equal(checked.exitCode, 0, `${file}: ${checked.output}`);
  }
});

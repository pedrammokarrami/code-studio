/* The skeleton contract every character in the ONE ROOM pack shares.
 *
 * It is the Mixamo biped: 22 core joints plus fingers, eyes and toe ends,
 * matched by name with or without the `mixamorig:` / `mixamorig` prefix and
 * through the alias table below, so a character from any of the researched
 * sources lands on one rig and plays the same seven clips. This module is pure:
 * it never imports three.js, so the repo's own `node:test` suite runs it with
 * no installed packages.
 */

export const CORE_BONES = [
  'Hips',
  'Spine',
  'Spine1',
  'Spine2',
  'Neck',
  'Head',
  'LeftShoulder',
  'LeftArm',
  'LeftForeArm',
  'LeftHand',
  'RightShoulder',
  'RightArm',
  'RightForeArm',
  'RightHand',
  'LeftUpLeg',
  'LeftLeg',
  'LeftFoot',
  'LeftToeBase',
  'RightUpLeg',
  'RightLeg',
  'RightFoot',
  'RightToeBase',
];

export const FINGER_BONES = [
  'LeftHandThumb1',
  'LeftHandThumb2',
  'LeftHandThumb3',
  'LeftHandIndex1',
  'LeftHandIndex2',
  'LeftHandIndex3',
  'LeftHandMiddle1',
  'LeftHandMiddle2',
  'LeftHandMiddle3',
  'LeftHandRing1',
  'LeftHandRing2',
  'LeftHandRing3',
  'LeftHandPinky1',
  'LeftHandPinky2',
  'LeftHandPinky3',
  'RightHandThumb1',
  'RightHandThumb2',
  'RightHandThumb3',
  'RightHandIndex1',
  'RightHandIndex2',
  'RightHandIndex3',
  'RightHandMiddle1',
  'RightHandMiddle2',
  'RightHandMiddle3',
  'RightHandRing1',
  'RightHandRing2',
  'RightHandRing3',
  'RightHandPinky1',
  'RightHandPinky2',
  'RightHandPinky3',
];

export const OPTIONAL_BONES = ['HeadTop_End', 'LeftEye', 'RightEye', ...FINGER_BONES];

/**
 * Rig aliases seen in the wild: 3ds Max Biped / Rocketbox (MIT), MakeHuman and
 * Blender Rigify, the Unity humanoid names, and the short Unity/Quaternius
 * names. Keys are lower-cased without punctuation; values are standard names.
 */
export const RIG_ALIASES = {
  pelvis: 'Hips',
  bip01pelvis: 'Hips',
  bip01spine: 'Spine',
  bip01spine1: 'Spine1',
  bip01spine2: 'Spine2',
  bip01spine3: 'Spine2',
  bip01neck: 'Neck',
  bip01head: 'Head',
  spine02: 'Spine1',
  spine03: 'Spine2',
  claviclel: 'LeftShoulder',
  clavicler: 'RightShoulder',
  lclavicle: 'LeftShoulder',
  rclavicle: 'RightShoulder',
  bip01lclavicle: 'LeftShoulder',
  bip01rclavicle: 'RightShoulder',
  larm: 'LeftArm',
  rarm: 'RightArm',
  lforearm: 'LeftForeArm',
  rforearm: 'RightForeArm',
  lhand: 'LeftHand',
  rhand: 'RightHand',
  bip01lupperarm: 'LeftArm',
  bip01rupperarm: 'RightArm',
  bip01lforearm: 'LeftForeArm',
  bip01rforearm: 'RightForeArm',
  bip01lhand: 'LeftHand',
  bip01rhand: 'RightHand',
  bip01lthigh: 'LeftUpLeg',
  bip01rthigh: 'RightUpLeg',
  bip01lcalf: 'LeftLeg',
  bip01rcalf: 'RightLeg',
  bip01lfoot: 'LeftFoot',
  bip01rfoot: 'RightFoot',
  bip01ltoe0: 'LeftToeBase',
  bip01rtoe0: 'RightToeBase',
  lthigh: 'LeftUpLeg',
  rthigh: 'RightUpLeg',
  lshin: 'LeftLeg',
  rshin: 'RightLeg',
  lfoot: 'LeftFoot',
  rfoot: 'RightFoot',
  ltoebase: 'LeftToeBase',
  rtoebase: 'RightToeBase',
  thighl: 'LeftUpLeg',
  thighr: 'RightUpLeg',
  calfl: 'LeftLeg',
  calfr: 'RightLeg',
  footl: 'LeftFoot',
  footr: 'RightFoot',
  toe0l: 'LeftToeBase',
  toe0r: 'RightToeBase',
  upperarml: 'LeftArm',
  upperarmr: 'RightArm',
  lowerarml: 'LeftForeArm',
  lowerarmr: 'RightForeArm',
  handl: 'LeftHand',
  handr: 'RightHand',
  shoulderl: 'LeftShoulder',
  shoulderr: 'RightShoulder',
  neck01x: 'Neck',
  headx: 'Head',
};

const STANDARD_LOOKUP = new Map();
for (const name of [...CORE_BONES, ...OPTIONAL_BONES]) STANDARD_LOOKUP.set(name.toLowerCase(), name);

/** The key an alias table is matched on: lower case, letters and digits only. */
export function aliasKey(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

/**
 * The standard name for a rig node, or null when the node is not a joint this
 * contract knows. `mixamorig:Hips`, `mixamorigHips`, `Hips`, `Bip01 Pelvis`
 * and `pelvis` all answer `Hips`.
 */
export function normalizeBoneName(name) {
  const raw = String(name || '');
  const withoutPrefix = raw.replace(/^mixamorig[:_]?/i, '');
  for (const candidate of [raw, withoutPrefix, raw.split(/[:_]/).pop() || '', withoutPrefix]) {
    const key = candidate.toLowerCase();
    if (!key) continue;
    if (STANDARD_LOOKUP.has(key)) return STANDARD_LOOKUP.get(key);
    const alias = RIG_ALIASES[aliasKey(candidate)];
    if (alias) return alias;
  }
  return null;
}

/**
 * Coverage of a list of rig names against the contract. Pure: it takes the
 * names a GLB or a loaded scene carries and reports what is missing.
 */
export function skeletonSummary(names) {
  const found = [];
  const renamed = [];
  const extra = [];
  const seen = new Set();
  for (const name of names || []) {
    const standard = normalizeBoneName(name);
    if (!standard) {
      extra.push(String(name));
      continue;
    }
    if (seen.has(standard)) continue;
    seen.add(standard);
    found.push(standard);
    if (String(name) !== standard) renamed.push({ from: String(name), to: standard });
  }
  const missing = CORE_BONES.filter((bone) => !seen.has(bone));
  const fingers = FINGER_BONES.filter((bone) => seen.has(bone));
  return {
    found,
    renamed,
    extra,
    missing,
    fingers,
    coverage: (CORE_BONES.length - missing.length) / CORE_BONES.length,
    complete: missing.length === 0,
  };
}

/**
 * Rename the joints of a loaded three.js scene in place to their standard
 * names. Returns the same summary `skeletonSummary` would, plus the bone map
 * the room needs to pose a character by hand.
 */
export function normalizeSkeleton(root) {
  const bones = {};
  const names = [];
  const renamed = [];
  root.traverse((object) => {
    if (object.isBone !== true) return;
    names.push(object.name);
    const standard = normalizeBoneName(object.name);
    if (!standard) return;
    if (object.name !== standard) {
      renamed.push({ from: object.name, to: standard });
      object.name = standard;
    }
    if (!bones[standard]) bones[standard] = object;
  });
  root.updateMatrixWorld(true);
  const summary = skeletonSummary(names);
  return { bones, summary: { ...summary, renamed } };
}

/** The height of the tallest joint in the bind pose, in the scene's own units. */
export function bindHeight(root) {
  let min = Infinity;
  let max = -Infinity;
  root.updateMatrixWorld(true);
  root.traverse((object) => {
    if (object.isBone !== true || !object.matrixWorld) return;
    // Row 2 of the world matrix is the world Y of the joint's origin.
    const y = object.matrixWorld.elements[13];
    if (Number.isFinite(y)) {
      min = Math.min(min, y);
      max = Math.max(max, y);
    }
  });
  return Number.isFinite(max - min) && max - min > 0.1 ? max - min : 0;
}

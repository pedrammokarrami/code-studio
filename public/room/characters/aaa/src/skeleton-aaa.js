/* The AAA skeleton contract: Microsoft Rocketbox's Biped rig renamed to the
 * standard Mixamo biped names the room already speaks (Hips, Spine, LeftArm,
 * LeftHandIndex1, ...), so one contract covers both packs. Pure JavaScript:
 * no three.js import, so `node:test` runs it with nothing installed.
 *
 * Probe facts (Blender 5 + the FBX files, see docs/character-art/aaa/):
 *   the avatar has 80 bones: 22 core joints, 30 finger bones, 2 eyes and a
 *   26-bone facial rig (jaw, lips, lids, brows, cheeks); the animation files
 *   carry a 121-bone superset (the same names plus Nub bones) whose fcurves
 *   address the avatar's own bone names.
 */

import { CORE_BONES, FINGER_BONES, OPTIONAL_BONES } from '../../src/skeleton.js';

export const ROCKETBOX_MAP = {
  'bip01pelvis': 'Hips',
  'bip01spine': 'Spine',
  'bip01spine1': 'Spine1',
  'bip01spine2': 'Spine2',
  'bip01neck': 'Neck',
  'bip01head': 'Head',
  'bip01lclavicle': 'LeftShoulder',
  'bip01lupperarm': 'LeftArm',
  'bip01lforearm': 'LeftForeArm',
  'bip01lhand': 'LeftHand',
  'bip01rclavicle': 'RightShoulder',
  'bip01rupperarm': 'RightArm',
  'bip01rforearm': 'RightForeArm',
  'bip01rhand': 'RightHand',
  'bip01lthigh': 'LeftUpLeg',
  'bip01lcalf': 'LeftLeg',
  'bip01lfoot': 'LeftFoot',
  'bip01ltoe0': 'LeftToeBase',
  'bip01rthigh': 'RightUpLeg',
  'bip01rcalf': 'RightLeg',
  'bip01rfoot': 'RightFoot',
  'bip01rtoe0': 'RightToeBase',
  'bip01leye': 'LeftEye',
  'bip01reye': 'RightEye',
  'bip01mjaw': 'Face_Jaw',
  'bip01mtongue': 'Face_Tongue',
  'bip01mbottomlip': 'Face_BottomLip',
  'bip01muppperlip': 'Face_UpperLip',
  'bip01mupperlip': 'Face_UpperLip',
  'bip01mnostril': 'Face_Nose',
  'bip01mnose': 'Face_Nose',
  'bip01lclaviclef': 'Face_LeftClavicle',
};

const FINGER_ORDER = ['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'];

for (let finger = 0; finger < 5; finger += 1) {
  const name = FINGER_ORDER[finger];
  for (const side of ['l', 'r']) {
    const prefix = `bip01${side}finger${finger}`;
    const target = `${side === 'l' ? 'Left' : 'Right'}Hand${name}`;
    ROCKETBOX_MAP[prefix] = `${target}1`;
    ROCKETBOX_MAP[`${prefix}1`] = `${target}2`;
    ROCKETBOX_MAP[`${prefix}2`] = `${target}3`;
  }
}

const FACIAL_BONES = {
  mbottomlip: 'Face_BottomLip',
  mtongue: 'Face_Tongue',
  lmouthbottom: 'Face_LeftMouthBottom',
  rmouthebottom: 'Face_RightMouthBottom',
  rmouthbottom: 'Face_RightMouthBottom',
  rmasseter: 'Face_RightMasseter',
  lmasseter: 'Face_LeftMasseter',
  mupperlip: 'Face_UpperLip',
  rcaninus: 'Face_RightCaninus',
  lcaninus: 'Face_LeftCaninus',
  reyeblinkbottom: 'Face_RightEyeBlinkBottom',
  leyeblinkbottom: 'Face_LeftEyeBlinkBottom',
  rupperlip: 'Face_RightUpperLip',
  lupperlip: 'Face_LeftUpperLip',
  rmouthcorner: 'Face_RightMouthCorner',
  lmouthcorner: 'Face_LeftMouthCorner',
  rcheek: 'Face_RightCheek',
  lcheek: 'Face_LeftCheek',
  reyeblinktop: 'Face_RightEyeBlinkTop',
  leyeblinktop: 'Face_LeftEyeBlinkTop',
  rinnereyebrow: 'Face_RightInnerEyebrow',
  linnereyebrow: 'Face_LeftInnerEyebrow',
  mmiddleeyebrow: 'Face_MiddleEyebrow',
  routereyebrow: 'Face_RightOuterEyebrow',
  loutereyebrow: 'Face_LeftOuterEyebrow',
  mnose: 'Face_Nose',
};

export function boneKey(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

const STANDARD = new Set([...CORE_BONES, ...OPTIONAL_BONES]);

/**
 * The standard name of a Rocketbox bone, or null when it is a helper (Nub)
 * bone or something this contract does not carry.
 */
export function renameBone(name) {
  const raw = String(name || '');
  const bare = raw.replace(/^bip01\s*/i, '');
  const key = boneKey(bare);
  if (/nub$/.test(key)) return null;
  const mapped = ROCKETBOX_MAP[key] || ROCKETBOX_MAP[boneKey(raw)];
  if (mapped) return mapped;
  const facial = FACIAL_BONES[key];
  if (facial) return facial;
  if (STANDARD.has(bare)) return bare;
  if (STANDARD.has(raw)) return raw;
  if (key === 'armature' || key === 'root' || key === 'scene') return raw;
  return `Face_${bare.replace(/\s+/g, '')}`;
}

/** Coverage of a Rocketbox skeleton against the standard contract. */
export function rocketboxSummary(names) {
  const found = [];
  const renamed = [];
  const facial = [];
  const extras = [];
  const seen = new Set();
  for (const name of names || []) {
    const standard = renameBone(name);
    if (!standard) {
      extras.push(String(name));
      continue;
    }
    if (seen.has(standard)) continue;
    seen.add(standard);
    renamed.push({ from: String(name), to: standard });
    if (/^Face_/.test(standard)) facial.push(standard);
    else found.push(standard);
  }
  const missing = CORE_BONES.filter((bone) => !seen.has(bone));
  const fingers = FINGER_BONES.filter((bone) => seen.has(bone));
  return {
    found,
    facial,
    renamed,
    extras,
    missing,
    fingers,
    coverage: (CORE_BONES.length - missing.length) / CORE_BONES.length,
    complete: missing.length === 0,
  };
}

/** The short name of a facial blendshape: AK_25_JawOpen -> JawOpen, AA_VI_01_PP -> viseme_PP. */
export function shortMorphName(raw) {
  const name = String(raw || '');
  const arkit = name.match(/^AK_\d+_(.+)$/);
  if (arkit) return arkit[1];
  if (name === 'AA_VI_00_Sil') return 'viseme_sil';
  const viseme = name.match(/^AA_VI_\d+_(.+)$/);
  if (viseme) return `viseme_${viseme[1]}`;
  return name;
}

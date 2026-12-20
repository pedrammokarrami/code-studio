/* The seven motions Startup HQ asks for — Idle, Walk, Run, Sit, Talk, Typing
 * and Gesture — authored here as plain keyframe data on the standard
 * Mixamo-named skeleton of ./skeleton.js.
 *
 * Nothing is redistributed: no Mixamo clip, no Ready Player Me clip (their
 * animation licence forbids redistribution), so the pack stays clean for a
 * commercial build. A clip is sampled into quaternion tracks in pure JS and
 * handed to `new THREE.AnimationClip` by `toAnimationClip`; the same pure
 * sampler runs in `node:test` without three.js installed.
 *
 * Pose conventions, verified against the Mixamo rigs in the pack (the same
 * ones `public/room/hq.js` poses by hand):
 *   arms hang down at  z = -1.24 (left) / +1.24 (right)  from the T-pose
 *   a limb swings forward with a negative X rotation, a knee / elbow bends
 *     with the sign that folds it (knee +X, elbow -X)
 *   a spine leans forward with a positive X rotation
 */

const TAU = Math.PI * 2;

export const CLIP_ORDER = ['idle', 'walk', 'run', 'sit', 'talk', 'typing', 'gesture'];

export const CLIP_INFO = {
  idle: { label: 'Idle', seconds: 4, fps: 30, loop: true, use: 'standing at rest, breathing' },
  walk: { label: 'Walk', seconds: 1, fps: 30, loop: true, use: 'walking pace on the floor' },
  run: { label: 'Run', seconds: 0.62, fps: 30, loop: true, use: 'hurrying through the room' },
  sit: { label: 'Sit', seconds: 5, fps: 24, loop: true, use: 'seated on a chair, hips lowered' },
  talk: { label: 'Talk', seconds: 3.2, fps: 30, loop: true, use: 'standing, talking with the hands' },
  typing: { label: 'Typing', seconds: 1.6, fps: 30, loop: true, use: 'seated at a desk, typing' },
  gesture: { label: 'Gesture', seconds: 2.4, fps: 30, loop: true, use: 'raising a hand in greeting' },
};

const sin = Math.sin;
const cos = Math.cos;
const max0 = (value) => (value > 0 ? value : 0);

/* ---------- pose helpers ---------- */

function standing(u, breathe = 1) {
  const wave = sin(TAU * u);
  return {
    arms: {
      LeftArm: [-0.07 + 0.02 * wave * breathe, 0, -1.24],
      RightArm: [-0.07 + 0.02 * wave * breathe, 0, 1.24],
      LeftForeArm: [-0.2 + 0.02 * wave * breathe, 0.1, 0],
      RightForeArm: [-0.2 + 0.02 * wave * breathe, -0.1, 0],
      LeftHand: [0.04, 0.05, -0.05],
      RightHand: [0.04, -0.05, 0.05],
    },
    legs: {
      LeftUpLeg: [0, 0, 0.03],
      RightUpLeg: [0, 0, -0.03],
      LeftLeg: [0.02, 0, 0],
      RightLeg: [0.02, 0, 0],
      LeftFoot: [-0.01, 0, 0],
      RightFoot: [-0.01, 0, 0],
    },
  };
}

function seated(u) {
  const wave = sin(TAU * u);
  return {
    legs: {
      LeftUpLeg: [-1.46, 0.06, 0.1],
      RightUpLeg: [-1.46, -0.06, -0.1],
      LeftLeg: [1.38 + 0.02 * wave, 0, 0],
      RightLeg: [1.38 - 0.02 * wave, 0, 0],
      LeftFoot: [0.12, 0, 0],
      RightFoot: [0.12, 0, 0],
    },
    hips: { rotation: [0.03, 0, 0], offset: [0, -0.44, 0.0] },
  };
}

/* ---------- the seven clips ---------- */

const DEFS = {
  idle(u) {
    const breath = sin(TAU * u);
    const sway = sin(TAU * u + 0.7);
    const base = standing(u);
    return {
      bones: {
        Hips: [0.01, 0.022 * sway, 0.012 * sway],
        Spine: [0.012 + 0.014 * breath, -0.016 * sway, -0.008 * sway],
        Spine1: [0.016 * breath, 0, 0],
        Spine2: [0.022 * breath, 0, 0],
        Neck: [-0.012 * breath, 0.03 * sway, 0],
        Head: [-0.018 * breath, 0.05 * sway, 0.012 * sway],
        LeftShoulder: [0, 0, 0.028 * breath],
        RightShoulder: [0, 0, -0.028 * breath],
        ...base.arms,
        ...base.legs,
      },
      hips: [0.004 * sway, 0.006 * breath - 0.003, 0],
    };
  },

  walk(u) {
    const phase = TAU * u;
    const left = sin(phase);
    const right = -left;
    const kneeLeft = 0.09 + 0.85 * Math.pow(max0(cos(phase)), 1.4);
    const kneeRight = 0.09 + 0.85 * Math.pow(max0(-cos(phase)), 1.4);
    return {
      bones: {
        Hips: [0.035, 0.1 * left, 0.03 * left],
        Spine: [0.04, -0.07 * left, 0],
        Spine1: [0.025, 0, 0],
        Spine2: [0.02, -0.03 * left, 0],
        Neck: [-0.03, 0.03 * left, 0],
        Head: [-0.03, -0.03 * left, 0],
        LeftUpLeg: [-0.5 * left - 0.05, 0, 0.03],
        RightUpLeg: [-0.5 * right - 0.05, 0, -0.03],
        LeftLeg: [kneeLeft, 0, 0],
        RightLeg: [kneeRight, 0, 0],
        LeftFoot: [0.17 * max0(-left) - 0.09 * max0(left), 0, 0],
        RightFoot: [0.17 * max0(-right) - 0.09 * max0(right), 0, 0],
        LeftToeBase: [-0.12 * max0(-left), 0, 0],
        RightToeBase: [-0.12 * max0(-right), 0, 0],
        LeftShoulder: [0, 0, 0.02],
        RightShoulder: [0, 0, -0.02],
        LeftArm: [0.36 * left - 0.04, 0, -1.22],
        RightArm: [0.36 * right - 0.04, 0, 1.22],
        LeftForeArm: [-0.3 - 0.28 * max0(-left), 0.1, 0],
        RightForeArm: [-0.3 - 0.28 * max0(-right), -0.1, 0],
        LeftHand: [0.05, 0.05, -0.05],
        RightHand: [0.05, -0.05, 0.05],
      },
      hips: [0.0, 0.018 * cos(2 * phase) - 0.015, 0],
    };
  },

  run(u) {
    const phase = TAU * u;
    const left = sin(phase);
    const right = -left;
    const kneeLeft = 0.24 + 1.32 * Math.pow(max0(cos(phase)), 1.2);
    const kneeRight = 0.24 + 1.32 * Math.pow(max0(-cos(phase)), 1.2);
    return {
      bones: {
        Hips: [0.12, 0.16 * left, 0.06 * left],
        Spine: [0.15, -0.1 * left, 0],
        Spine1: [0.08, 0, 0],
        Spine2: [0.05, -0.05 * left, 0],
        Neck: [-0.1, 0.04 * left, 0],
        Head: [-0.12, -0.04 * left, 0],
        LeftUpLeg: [-0.92 * left - 0.16, 0, 0.04],
        RightUpLeg: [-0.92 * right - 0.16, 0, -0.04],
        LeftLeg: [kneeLeft, 0, 0],
        RightLeg: [kneeRight, 0, 0],
        LeftFoot: [0.24 * max0(-left) - 0.16 * max0(left), 0, 0],
        RightFoot: [0.24 * max0(-right) - 0.16 * max0(right), 0, 0],
        LeftToeBase: [-0.16 * max0(-left), 0, 0],
        RightToeBase: [-0.16 * max0(-right), 0, 0],
        LeftShoulder: [0.04, 0, 0.04],
        RightShoulder: [0.04, 0, -0.04],
        LeftArm: [0.78 * left - 0.1, 0, -1.08],
        RightArm: [0.78 * right - 0.1, 0, 1.08],
        LeftForeArm: [-1.28 - 0.24 * max0(-left), 0.14, 0],
        RightForeArm: [-1.28 - 0.24 * max0(-right), -0.14, 0],
        LeftHand: [0.02, 0.06, -0.04],
        RightHand: [0.02, -0.06, 0.04],
      },
      hips: [0.0, 0.032 * cos(2 * phase) - 0.04, 0],
    };
  },

  sit(u) {
    const breath = sin(TAU * u);
    const sway = sin(TAU * u + 0.5);
    const seat = seated(u);
    return {
      bones: {
        Hips: [seat.hips.rotation[0], 0.02 * sway, 0.012 * sway],
        Spine: [0.07 + 0.014 * breath, -0.02 * sway, 0],
        Spine1: [0.03 + 0.016 * breath, 0, 0],
        Spine2: [0.02 + 0.02 * breath, 0, 0],
        Neck: [-0.02 - 0.012 * breath, 0.04 * sway, 0],
        Head: [0.03 - 0.016 * breath, 0.08 * sway, 0.012 * sway],
        LeftShoulder: [0, 0, 0.02 * breath],
        RightShoulder: [0, 0, -0.02 * breath],
        LeftArm: [-0.16 + 0.02 * breath, 0, -1.16],
        RightArm: [-0.16 + 0.02 * breath, 0, 1.16],
        LeftForeArm: [-0.86 + 0.03 * sway, 0.16, 0],
        RightForeArm: [-0.86 - 0.03 * sway, -0.16, 0],
        LeftHand: [-0.1, 0.08, 0],
        RightHand: [-0.1, -0.08, 0],
        ...seat.legs,
      },
      hips: seat.hips.offset,
    };
  },

  talk(u) {
    const phase = TAU * u;
    const beat = TAU * 2 * u;
    const base = standing(u, 0.6);
    return {
      bones: {
        Hips: [0.02, 0.05 * sin(phase), 0.02 * sin(phase)],
        Spine: [0.02, 0.06 * sin(phase + 0.4), 0],
        Spine1: [0.012 * sin(phase), 0.04 * sin(phase + 0.4), 0],
        Spine2: [0.01 * sin(phase), 0, 0],
        Neck: [-0.01, -0.05 * sin(phase + 0.4), 0],
        Head: [0.04 + 0.055 * sin(phase + 0.3), -0.08 * sin(phase + 0.4), 0.025 * sin(beat)],
        LeftShoulder: [0, 0, 0.03],
        RightShoulder: [0.04 * sin(phase), 0, -0.05],
        RightArm: [-0.44 - 0.14 * sin(phase + 0.6), 0, 0.74 + 0.12 * sin(phase)],
        RightForeArm: [-1.26 - 0.34 * sin(phase + 0.7), -0.2, 0],
        RightHand: [0.14 * sin(phase + 0.2), -0.28 * sin(beat), 0.1],
        LeftArm: [-0.24 + 0.08 * sin(phase + 1.6), 0, -1.0],
        LeftForeArm: [-0.78 - 0.2 * sin(phase + 2.2), 0.16, 0],
        LeftHand: [0.08, 0.12 * sin(beat + 0.8), 0],
        ...base.legs,
      },
      hips: [0.004 * sin(phase), 0.004 * sin(phase) - 0.002, 0],
    };
  },

  typing(u) {
    const phase = TAU * u;
    const tap = TAU * 4 * u;
    const tap2 = TAU * 3 * u;
    const seat = seated(u);
    const fingerTap = (offset) => 0.2 * sin(tap + offset);
    return {
      bones: {
        Hips: [0.05, 0, 0],
        Spine: [0.14 + 0.01 * sin(phase), 0, 0],
        Spine1: [0.07, 0, 0],
        Spine2: [0.05, 0, 0],
        Neck: [0.12, 0.015 * sin(phase), 0],
        Head: [0.14 + 0.02 * sin(phase), 0.025 * sin(phase + 1), 0],
        LeftShoulder: [0.06, 0, 0.05],
        RightShoulder: [0.06, 0, -0.05],
        LeftArm: [-0.56 + 0.02 * sin(tap2), 0, -1.1],
        RightArm: [-0.56 + 0.02 * sin(tap2 + 1), 0, 1.1],
        LeftForeArm: [-1.04 + 0.05 * sin(tap2), 0.14 + 0.07 * sin(tap), 0],
        RightForeArm: [-1.04 + 0.05 * sin(tap2 + 1), -0.14 - 0.07 * sin(tap + 0.6), 0],
        LeftHand: [-0.12 + 0.16 * sin(tap), 0.06 * sin(tap2), 0.05 * sin(tap + 1.4)],
        RightHand: [-0.12 + 0.16 * sin(tap + 2.1), -0.06 * sin(tap2), -0.05 * sin(tap + 3.2)],
        LeftHandIndex1: [-0.2 + fingerTap(0), 0, 0],
        LeftHandIndex2: [-0.25 + fingerTap(0.4), 0, 0],
        LeftHandMiddle1: [-0.2 + fingerTap(1.1), 0, 0],
        LeftHandMiddle2: [-0.25 + fingerTap(1.5), 0, 0],
        LeftHandRing1: [-0.22 + fingerTap(2.2), 0, 0],
        LeftHandRing2: [-0.25 + fingerTap(2.6), 0, 0],
        LeftHandPinky1: [-0.22 + fingerTap(3.1), 0, 0],
        LeftHandPinky2: [-0.25 + fingerTap(3.5), 0, 0],
        RightHandIndex1: [-0.2 + fingerTap(1.6), 0, 0],
        RightHandIndex2: [-0.25 + fingerTap(2.0), 0, 0],
        RightHandMiddle1: [-0.2 + fingerTap(2.7), 0, 0],
        RightHandMiddle2: [-0.25 + fingerTap(3.1), 0, 0],
        RightHandRing1: [-0.22 + fingerTap(3.8), 0, 0],
        RightHandRing2: [-0.25 + fingerTap(4.2), 0, 0],
        RightHandPinky1: [-0.22 + fingerTap(4.7), 0, 0],
        RightHandPinky2: [-0.25 + fingerTap(5.1), 0, 0],
        ...seat.legs,
      },
      hips: seat.hips.offset,
    };
  },

  gesture(u) {
    const phase = TAU * u;
    const wave = TAU * 2 * u;
    const nod = sin(wave);
    const base = standing(u, 0.5);
    return {
      bones: {
        Hips: [0.02, 0.04 * sin(phase), 0.02 * sin(phase)],
        Spine: [0.02, 0.06 * sin(phase), 0.02 * sin(phase)],
        Spine1: [0.015, 0.02 * sin(phase), 0],
        Spine2: [0.01, 0, 0],
        Neck: [0.02 + 0.03 * max0(nod), -0.04 * sin(phase), 0],
        Head: [0.03 + 0.09 * max0(nod), -0.06 * sin(phase), 0.03 * sin(wave)],
        RightShoulder: [-0.08, 0, -0.06],
        RightArm: [-0.46 - 0.06 * sin(phase), 0, 0.18 + 0.05 * sin(wave)],
        RightForeArm: [-1.32 + 0.06 * sin(wave), -0.2, 0.2 * sin(wave)],
        RightHand: [0.04, 0.1 * sin(wave), 0.32 * sin(wave)],
        LeftShoulder: [0, 0, 0.02],
        LeftArm: [-0.1 + 0.03 * sin(phase + 1), 0, -1.2],
        LeftForeArm: [-0.26, 0.1, 0],
        LeftHand: [0.04, 0.05, -0.05],
        ...base.legs,
      },
      hips: [0.003 * sin(phase), 0.005 * sin(phase) - 0.002, 0],
    };
  },
};

/* ---------- pure sampling ---------- */

/** XYZ Euler (radians) to quaternion [x, y, z, w], the same maths as three.js. */
export function quaternionFromEuler(x, y, z) {
  const half = 0.5;
  const c1 = Math.cos(x * half);
  const c2 = Math.cos(y * half);
  const c3 = Math.cos(z * half);
  const s1 = Math.sin(x * half);
  const s2 = Math.sin(y * half);
  const s3 = Math.sin(z * half);
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ];
}

/** Hamilton product a * b for quaternions [x, y, z, w]. */
export function quaternionMultiply(a, b) {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ];
}

function sameQuaternion(a, b) {
  let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  if (dot < 0) dot = -dot; // q and -q are the same rotation
  return Math.abs(1 - dot) < 1e-9;
}

/** The rest hip height of a 1.75 m adult, used when a rig does not say. */
export const DEFAULT_HIP_HEIGHT = 0.98;

/**
 * Sample one clip into plain keyframe data:
 *   { name, label, seconds, fps, loop, tracks: [{ name, type, times, values }] }
 * `tracks[].name` is the standard bone plus the property (`Hips.position`,
 * `LeftArm.quaternion`), exactly what THREE.PropertyBinding reads. The Hips
 * position is scaled from the rig's own hip height (`hipsRest`), so a model in
 * centimetres and one in metres both get the same seated drop in metres.
 */
export function sampleClip(name, options = {}) {
  const def = DEFS[name];
  const info = CLIP_INFO[name];
  if (!def || !info) throw new Error(`unknown clip: ${name}`);
  const fps = info.fps;
  const frames = Math.max(2, Math.round(info.seconds * fps));
  const times = [];
  for (let index = 0; index <= frames; index += 1) times.push(Number(((index / frames) * info.seconds).toFixed(5)));

  const poses = [];
  for (let index = 0; index <= frames; index += 1) poses.push(def(index / frames));

  const boneNames = new Set();
  let hipsOffset = false;
  for (const pose of poses) {
    for (const bone of Object.keys(pose.bones || {})) boneNames.add(bone);
    if (Array.isArray(pose.hips)) hipsOffset = true;
  }

  const tracks = [];
  for (const bone of [...boneNames].sort()) {
    const quaternions = poses.map((pose) => {
      const euler = (pose.bones && pose.bones[bone]) || [0, 0, 0];
      return quaternionFromEuler(euler[0], euler[1], euler[2]);
    });
    const constant = quaternions.every((q) => sameQuaternion(q, quaternions[0]));
    if (constant) {
      tracks.push({
        name: `${bone}.quaternion`,
        type: 'quaternion',
        times: [0, info.seconds],
        values: [...quaternions[0], ...quaternions[0]],
      });
      continue;
    }
    const values = [];
    for (const q of quaternions) values.push(q[0], q[1], q[2], q[3]);
    tracks.push({ name: `${bone}.quaternion`, type: 'quaternion', times: [...times], values });
  }

  if (hipsOffset) {
    const rest = options.hipsRest || [0, DEFAULT_HIP_HEIGHT, 0];
    const scale = rest[1] > 0.01 ? rest[1] / DEFAULT_HIP_HEIGHT : 1;
    const values = [];
    for (const pose of poses) {
      const offset = pose.hips || [0, 0, 0];
      values.push(rest[0] + offset[0] * scale, rest[1] + offset[1] * scale, rest[2] + offset[2] * scale);
    }
    tracks.push({
      name: 'Hips.position',
      type: 'vector',
      times: [...times],
      values,
    });
  }

  return {
    name,
    label: info.label,
    seconds: info.seconds,
    fps,
    loop: info.loop,
    use: info.use,
    tracks,
  };
}

/** Every clip the pack carries, sampled and ready for three.js or a test. */
export function sampleAllClips(options = {}) {
  const out = {};
  for (const name of CLIP_ORDER) out[name] = sampleClip(name, options);
  return out;
}

/**
 * Hand one sampled clip to three.js: `THREE.QuaternionKeyframeTrack` and
 * `THREE.VectorKeyframeTrack`, wrapped in `THREE.AnimationClip`. The exact
 * same call works on r128 and on r187+ ES modules (the classes are unchanged).
 *
 * Every sample is a *delta* from the bind pose, never an absolute rotation:
 * these rigs do not share one rest orientation (measured in the GLBs: the
 * founder's LeftArm rests 57° from its parent and its LeftUpLeg near a half
 * turn, Michelle's LeftShoulder about 130°), so `options.rests` carries each
 * bone's own rest quaternion and `options.frames` the rest orientation of its
 * parent bone. The track becomes
 *
 *     q = frame⁻¹ · delta · offset⁻¹ · frame · rest
 *
 * the delta turned about the armature's own axes at rest — the convention the
 * room's Xbot already uses with `bone.rotation.set(...)` — so one clip bends
 * an elbow the same way on every rig, whatever its rest roll.
 * `options.offsets` gives back a rig's bind-pose angle on the bones that do not
 * rest in a T-pose (the founder base's arms rest 60° down: an A-pose).
 * `options.hipsPlacement` carries where Hips rests in its parent's space and
 * which local axes point right, up and forward, so the seated drop goes down
 * in the world on every rig, whatever units it is modelled in.
 */
export function toAnimationClip(THREE, clip, options = {}) {
  const rests = options.rests || null;
  const frames = options.frames || null;
  const offsets = options.offsets || null;
  const placement = options.hipsPlacement || null;
  const identity = [0, 0, 0, 1];
  const opposite = (q) => [-q[0], -q[1], -q[2], q[3]];
  const tracks = clip.tracks.map((track) => {
    if (track.type === 'quaternion') {
      const bone = track.name.split('.')[0];
      const rest = rests ? rests[bone] : null;
      const frame = frames && frames[bone] ? frames[bone] : identity;
      const offset = offsets && offsets[bone] ? offsets[bone] : identity;
      let values = track.values;
      if (rest) {
        values = [];
        const reversed = opposite(frame);
        const middle = quaternionMultiply(opposite(offset), frame);
        for (let index = 0; index < track.values.length; index += 4) {
          const delta = track.values.slice(index, index + 4);
          const posed = quaternionMultiply(quaternionMultiply(reversed, quaternionMultiply(delta, middle)), rest);
          values.push(posed[0], posed[1], posed[2], posed[3]);
        }
      }
      return new THREE.QuaternionKeyframeTrack(track.name, track.times, values);
    }
    if (track.type === 'vector' && track.name === 'Hips.position' && placement) {
      const values = [];
      const unit = placement.unitsPerMetre;
      for (let index = 0; index < track.values.length; index += 3) {
        const dx = track.values[index];
        const dy = track.values[index + 1] - DEFAULT_HIP_HEIGHT;
        const dz = track.values[index + 2];
        for (let axis = 0; axis < 3; axis += 1) {
          const local =
            placement.right[axis] * dx + placement.up[axis] * dy + placement.forward[axis] * dz;
          values.push(placement.rest[axis] + local * unit);
        }
      }
      return new THREE.VectorKeyframeTrack(track.name, track.times, values);
    }
    return new THREE.VectorKeyframeTrack(track.name, track.times, track.values);
  });
  return new THREE.AnimationClip(clip.name, clip.seconds, tracks);
}

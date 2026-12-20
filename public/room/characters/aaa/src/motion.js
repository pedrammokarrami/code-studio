/* Procedural layers on top of the mocap clips: breathing and weight shift for
 * a body that is never frozen between motion-captured frames, finger curls and
 * typing taps for the hands, and a head look-at that turns a person's attention
 * to the founder. Pure maths on standard biped bone names — THREE is passed in
 * for the look-at only — so `node:test` can check every layer without a
 * browser.
 */

export const FINGER_CHAINS = {
  LeftHandThumb: ['LeftHandThumb1', 'LeftHandThumb2', 'LeftHandThumb3'],
  LeftHandIndex: ['LeftHandIndex1', 'LeftHandIndex2', 'LeftHandIndex3'],
  LeftHandMiddle: ['LeftHandMiddle1', 'LeftHandMiddle2', 'LeftHandMiddle3'],
  LeftHandRing: ['LeftHandRing1', 'LeftHandRing2', 'LeftHandRing3'],
  LeftHandPinky: ['LeftHandPinky1', 'LeftHandPinky2', 'LeftHandPinky3'],
  RightHandThumb: ['RightHandThumb1', 'RightHandThumb2', 'RightHandThumb3'],
  RightHandIndex: ['RightHandIndex1', 'RightHandIndex2', 'RightHandIndex3'],
  RightHandMiddle: ['RightHandMiddle1', 'RightHandMiddle2', 'RightHandMiddle3'],
  RightHandRing: ['RightHandRing1', 'RightHandRing2', 'RightHandRing3'],
  RightHandPinky: ['RightHandPinky1', 'RightHandPinky2', 'RightHandPinky3'],
};

export const FINGER_BONES = Object.values(FINGER_CHAINS).flat();

const TAU = Math.PI * 2;

function sin(value) {
  return Math.sin(value);
}

/**
 * Subtle body life: a chest that rises with a slow breath, a hip that shifts
 * weight from one leg to the other, shoulders that answer the breath. Angles in
 * radians, small enough never to fight the mocap clip under them.
 */
export function postureDrift(time, seed = 1) {
  const breath = sin((time * TAU) / 4.6 + seed * 1.7);
  const shift = sin((time * TAU) / 9.2 + seed * 0.9);
  return {
    Hips: [0, 0.012 * shift, 0.01 * shift],
    Spine: [0.008 * breath, -0.006 * shift, -0.006 * shift],
    Spine1: [0.01 * breath, 0, 0],
    Spine2: [0.012 * breath, 0, 0],
    Neck: [-0.006 * breath, 0, 0],
    LeftShoulder: [0, 0, 0.012 * breath],
    RightShoulder: [0, 0, -0.012 * breath],
  };
}

/**
 * Fingers at rest: a soft natural curl on every joint so the hands are never
 * a flat mannequin's. `amount` 0..1 scales it.
 */
export function fingerCurl(amount = 1) {
  const out = {};
  for (const chain of Object.values(FINGER_CHAINS)) {
    out[chain[0]] = [0.28 * amount, 0, 0];
    out[chain[1]] = [0.34 * amount, 0, 0];
    out[chain[2]] = [0.22 * amount, 0, 0];
  }
  return out;
}

/**
 * Typing hands: knuckles held curled over a keyboard and each finger tapping
 * in turn, both hands out of step, with the wrists rocking slightly. The taps
 * use two speeds so a sentence never looks metronomic.
 */
export function typingFingers(time, seed = 1) {
  const out = fingerCurl(0.72);
  const fingers = ['Index', 'Middle', 'Ring', 'Pinky'];
  for (const side of ['Left', 'Right']) {
    for (let index = 0; index < fingers.length; index += 1) {
      const finger = fingers[index];
      const chain = FINGER_CHAINS[`${side}Hand${finger}`];
      const speed = 7.2 + (index % 3) * 1.3 + (side === 'Right' ? 0.9 : 0);
      const phase = seed * 1.9 + index * 1.7 + (side === 'Right' ? 2.4 : 0);
      const tap = Math.max(0, sin(time * speed + phase));
      const strike = Math.pow(tap, 3);
      const press = -0.42 * strike;
      out[chain[0]] = [0.28 + press, 0.04 * sin(time * 2.1 + phase), 0];
      out[chain[1]] = [0.34 + press * 0.8, 0, 0];
      out[chain[2]] = [0.22 + press * 0.6, 0, 0];
    }
    const thumb = FINGER_CHAINS[`${side}HandThumb`];
    out[thumb[0]] = [0.2, 0.06 * sin(time * 1.7 + (side === 'Left' ? 0.4 : 2.2)), 0.1];
    out[thumb[1]] = [0.24, 0, 0];
    out[thumb[2]] = [0.16, 0, 0];
  }
  return out;
}

/** Pointing with the right index finger while the rest of the hand closes. */
export function pointingFingers() {
  const out = fingerCurl(0.95);
  const chain = FINGER_CHAINS.RightHandIndex;
  out[chain[0]] = [-0.05, 0, 0];
  out[chain[1]] = [0.06, 0, 0];
  out[chain[2]] = [0.05, 0, 0];
  const thumb = FINGER_CHAINS.RightHandThumb;
  out[thumb[0]] = [0.35, 0, 0.25];
  out[thumb[1]] = [0.4, 0, 0];
  out[thumb[2]] = [0.24, 0, 0];
  return out;
}

/** Which finger layer a pose name asks for, or null. */
export function fingerLayer(kind, time, seed = 1) {
  if (kind === 'typing') return typingFingers(time, seed);
  if (kind === 'point') return pointingFingers();
  if (kind === 'relaxed') return fingerCurl(0.45);
  if (kind === 'curl') return fingerCurl(1);
  return null;
}

/**
 * Turn a bone's attention toward a world point by a clamped yaw and pitch about
 * the world axes, applied before the bone's current local rotation. Returns the
 * world delta quaternion it applied, or null when the bone is missing.
 */
export function lookAtDelta(THREE, bone, target, options = {}) {
  if (!bone || !target) return null;
  const maxYaw = options.maxYaw ?? 0.55;
  const maxPitch = options.maxPitch ?? 0.3;
  const weight = options.weight ?? 0.65;
  const origin = new THREE.Vector3();
  bone.getWorldPosition(origin);
  const direction = new THREE.Vector3().subVectors(target, origin);
  if (direction.lengthSq() < 1e-6) return null;
  direction.normalize();
  // The character faces +Z in the room; yaw is the angle in the XZ plane.
  const yaw = Math.atan2(direction.x, direction.z) * weight;
  const pitch = -Math.asin(Math.max(-1, Math.min(1, direction.y))) * weight;
  const clampedYaw = Math.max(-maxYaw, Math.min(maxYaw, yaw));
  const clampedPitch = Math.max(-maxPitch, Math.min(maxPitch, pitch));
  const yawRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), clampedYaw);
  const pitchRotation = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), clampedPitch);
  const worldDelta = yawRotation.multiply(pitchRotation);
  const parent = bone.parent;
  const parentWorld = new THREE.Quaternion();
  if (parent) parent.getWorldQuaternion(parentWorld);
  const localDelta = parentWorld.clone().invert().multiply(worldDelta).multiply(parentWorld);
  bone.quaternion.premultiply(localDelta);
  return { yaw: clampedYaw, pitch: clampedPitch };
}

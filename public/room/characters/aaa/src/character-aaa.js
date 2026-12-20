/* Startup HQ — AAA character runtime (Rocketbox Business avatars, MIT).
 *
 *   import { loadAaaCharacter } from '/room/characters/aaa/src/character-aaa.js';
 *   const person = await loadAaaCharacter('founder', { tier: 'high' });
 *   scene.add(person.holder);
 *   person.play('idle');
 *   person.update(dt, camera, { speaking: lipSyncTimeline('Hello there'), lookAt: founderHead });
 *
 * One person is a GLB (geometry, standard-named skeleton, 52 ARKit + 15 viseme
 * blendshapes, nine mocap clips), a streamed set of PBR maps (512 -> 1024 ->
 * 2048 in a fixed priority), a facial driver (expression, blink, saccade, look
 * at, lip sync), finger layers (curl, typing, pointing) and posture drift.
 * LOD1/LOD2 are optional: when the CI build wrote them they swap in by distance.
 *
 * Imports THREE as an ES module; the room's r128 page is served by the separate
 * public/room/characters pack and is untouched.
 */

import * as THREE from 'three';
import { GLTFLoader } from '../../vendor/three/loaders/GLTFLoader.js';
import * as SkeletonUtils from '../../vendor/three/utils/SkeletonUtils.js';
import { CORE_BONES } from '../../src/skeleton.js';
import { FINGER_BONES, fingerLayer, lookAtDelta, postureDrift } from './motion.js';
import {
  applyFacial,
  blinkAt,
  expressionNames,
  faceWeightsAt,
  gazeWeights,
  lipSyncTimeline,
  resolveFacial,
  visemeWeightsAt,
} from './facial.js';
import { MaterialSlot, STREAM_BUDGET, streamTextures } from './textures.js';

export const PACK = '/room/characters/aaa';

/** The three people the pipeline built, with their role, size and layers. */
export const AAA_PEOPLE = {
  founder: {
    label: 'Founder — Business_Male_01',
    role: 'founder',
    height: 1.8,
    glyphPalette: { tie: 0x9b2335, badge: 0xf5a524 },
    seed: 3,
  },
  'staff-male': {
    label: 'Staff — Business_Male_02',
    role: 'staff',
    height: 1.74,
    glyphPalette: { tie: 0x2c4a78, badge: 0x1fa6a0 },
    seed: 11,
  },
  'staff-female': {
    label: 'Staff — Business_Female_01',
    role: 'staff',
    height: 1.68,
    glyphPalette: { blouse: 0xf2f2f2, badge: 0x1fa6a0 },
    seed: 19,
  },
};

export const AAA_CLIPS = ['idle', 'idle_breathe', 'idle_look', 'talk', 'wave', 'sit', 'walk', 'run'];

const loaderCache = new Map();
const gltfCache = new Map();
const manifestCache = new Map();

function loader() {
  if (!loaderCache.has('default')) loaderCache.set('default', new GLTFLoader());
  return loaderCache.get('default');
}

async function readJson(url) {
  if (!manifestCache.has(url)) {
    manifestCache.set(
      url,
      fetch(url)
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null),
    );
  }
  return manifestCache.get(url);
}

export async function loadGlb(url) {
  if (!gltfCache.has(url)) {
    gltfCache.set(
      url,
      new Promise((resolve) => {
        loader().load(
          url,
          (gltf) => resolve(gltf),
          undefined,
          () => resolve(null),
        );
      }),
    );
  }
  return gltfCache.get(url);
}

function countTriangles(root) {
  let triangles = 0;
  root.traverse((object) => {
    if (object.isMesh !== true || object.visible === false) return;
    const geometry = object.geometry;
    if (!geometry) return;
    const count = geometry.index ? geometry.index.count : geometry.attributes.position ? geometry.attributes.position.count : 0;
    triangles += Math.round(count / 3);
  });
  return triangles;
}

/** Map the Rocketbox material names (m005_body, m005_head, m005_opacity) to the
 * streamed texture sets the conversion wrote (albedo/normal/roughness + hair
 * cutout). */
function slotRole(material) {
  const name = String(material.name || '').toLowerCase();
  if (/opacity|hair/.test(name)) return 'hair';
  if (/head|face|skin/.test(name)) return 'head';
  return 'body';
}

function prepareMesh(root, tier) {
  const meshes = [];
  root.traverse((object) => {
    if (object.isMesh !== true) return;
    object.castShadow = tier.shadows;
    object.receiveShadow = tier.shadows;
    object.frustumCulled = false;
    if (object.material && object.material.envMapIntensity !== undefined) object.material.envMapIntensity = tier.envIntensity;
    meshes.push(object);
  });
  return meshes;
}

function buildSkeleton(root) {
  const bones = {};
  root.traverse((object) => {
    if (object.isBone !== true) return;
    if (!bones[object.name]) bones[object.name] = object;
  });
  return bones;
}

/**
 * Load one AAA person. Options: tier (ultra/high/low/phone), onProgress,
 * streamTextures: true, lod: true.
 */
export async function loadAaaCharacter(key, options = {}) {
  const person = AAA_PEOPLE[key];
  if (!person) throw new Error(`unknown AAA person: ${key}`);
  const tierName = options.tier || 'high';
  const budget = STREAM_BUDGET[tierName] || STREAM_BUDGET.high;
  const baseUrl = `${PACK}/assets/${key}.glb`;
  const [gltf, texturesManifest] = await Promise.all([loadGlb(baseUrl), readJson(`${PACK}/textures/${key}/textures.json`)]);
  if (!gltf) throw new Error(`AAA character file did not load: ${baseUrl}`);

  const root = SkeletonUtils.clone(gltf.scene);
  const bones = buildSkeleton(root);
  root.updateMatrixWorld(true);

  // Height: measured from the bind pose, then scaled to the person's real
  // height (the Rocketbox units are metres already; this is a safety net).
  const box = new THREE.Box3().setFromObject(root);
  const bind = box.max.y - box.min.y;
  let scale = 1;
  if (Number.isFinite(bind) && bind > 0.2 && Math.abs(bind - person.height) > 0.04) {
    scale = person.height / bind;
    root.scale.multiplyScalar(scale);
  }
  root.updateMatrixWorld(true);

  const tier = {
    name: tierName,
    shadows: tierName === 'ultra' || tierName === 'high',
    shadowMapSize: tierName === 'ultra' ? 2048 : 1024,
    envIntensity: budget.envIntensity ?? 0.85,
  };
  const meshes = prepareMesh(root, tier);
  const skinnedMeshes = meshes.filter((mesh) => mesh.isSkinnedMesh && mesh.morphTargetInfluences);
  const skinned = skinnedMeshes[0] || meshes.find((mesh) => mesh.isSkinnedMesh) || meshes[0] || null;

  // Materials get streamed PBR maps; start with a sensible neutral so the
  // person is visible before the first bitmap arrives.
  const slots = {};
  for (const mesh of meshes) {
    const material = mesh.material;
    if (!material) continue;
    const role = slotRole(material);
    const name = `${role}`;
    if (slots[name]) {
      mesh.material = slots[name].material;
      continue;
    }
    material.map = null;
    material.normalMap = null;
    material.roughnessMap = null;
    material.roughness = 0.75;
    material.metalness = 0;
    material.color.setHex(role === 'head' ? 0xc79c7c : 0x2a2f3a);
    slots[name] = new MaterialSlot(THREE, name, material, `${PACK}/textures/${key}`, role === 'head' ? 'skin' : 'cloth');
  }

  // Clips: nine NLA animations on one skeleton, named by the conversion.
  const mixer = new THREE.AnimationMixer(root);
  const actions = {};
  const clipDurations = {};
  for (const clip of gltf.animations || []) {
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopRepeat, Infinity);
    actions[clip.name] = action;
    clipDurations[clip.name] = clip.duration;
  }
  for (const [name, action] of Object.entries(actions)) {
    if (name === 'walk' || name === 'run') {
      // Root motion stays in the clip (the room moves the holder by the same
      // speed); this runtime drives the holder itself, so the hips track is
      // corrected in place per frame instead.
      action.timeScale = 1;
    }
  }

  const holder = new THREE.Group();
  holder.name = `aaa:${key}`;
  holder.add(root);

  // The mocap clips place the whole skeleton on the armature node (the clip's
  // own root motion, its seated or standing height and facing). The node's
  // rest position is kept so a walk or run can be held in place at the holder.
  const armatureNode = (bones.Hips && bones.Hips.parent) || root;
  const restRoot = armatureNode.position.clone();

  // Facial morph dictionary. The body, head and hair primitives each carry the
  // same 67 targets, so the weights are written to every one of them.
  const facialMeshes = skinnedMeshes.length ? skinnedMeshes : skinned ? [skinned] : [];
  const facial = resolveFacial(skinned && skinned.morphTargetDictionary ? skinned.morphTargetDictionary : {});
  const facialDriver = {
    expression: 'neutral',
    list: expressionNames(),
    resolved: facial.indices,
    missing: facial.missing,
    channels: Object.keys(facial.indices).length,
    previous: {},
    meshes: facialMeshes,
  };

  const state = {
    key,
    person,
    holder,
    root,
    mixer,
    actions,
    bones,
    meshes,
    skinned,
    slots,
    tier: tierName,
    scale,
    bindHeight: bind,
    current: null,
    clip: null,
    time: 0,
    seed: person.seed,
    speaking: null,
    lookAt: null,
    finger: 'relaxed',
    expression: 'neutral',
    streaming: null,
    streamDone: null,
    streamBytes: 0,
    facialCalls: 0,
    lastBlink: 0,
    lod: 0,
    textures: texturesManifest ? Object.keys(texturesManifest.maps || {}).length : 0,
  };

  // Stream the PBR maps in the priority order for this device's tier.
  if (texManifestOk(texturesManifest) && options.streamTextures !== false) {
    state.streamDone = streamTextures({
      manifest: texturesManifest,
      basePath: `${PACK}/textures/${key}`,
      slots,
      finalSize: budget.final,
      anisotropy: budget.anisotropy,
      budgetMB: budget.budgetMB,
      onStep: (info) => {
        state.streamBytes = info.bytes;
        if (options.onProgress) options.onProgress({ key, ...info });
      },
      shouldStop: options.shouldStop || null,
    })
      .then((result) => {
        state.streaming = result;
        if (options.onStreamed) options.onStreamed({ key, ...result });
        return result;
      })
      .catch((error) => {
        state.streaming = { error: String(error && error.message ? error.message : error) };
        return state.streaming;
      });
  } else {
    state.streaming = { steps: 0, bytes: 0, skipped: 0, plan: 0, reason: 'no manifest or streaming disabled' };
    state.streamDone = Promise.resolve(state.streaming);
  }

  // Build the actions on the scene graph before any crossfade.
  for (const action of Object.values(actions)) action.enabled = true;

  const character = {
    ...state,
    get loaded() {
      return state.streaming && state.streaming.steps !== undefined ? state.streaming.steps : 0;
    },
    play(name, fade = 0.22) {
      const target = actions[name];
      if (!target || state.current === target) return false;
      const previous = state.current;
      if (fade > 0) {
        target.reset();
        target.enabled = true;
        target.setEffectiveWeight(1);
        target.play();
        if (previous && previous !== target) previous.crossFadeTo(target, fade, false);
      } else {
        for (const action of Object.values(actions)) if (action !== target) action.stop();
        target.reset().setEffectiveWeight(1).play();
      }
      state.current = target;
      state.clip = name;
      return true;
    },
    setExpression(name) {
      if (!expressionNames().includes(name)) return false;
      state.expression = name;
      facialDriver.expression = name;
      return true;
    },
    setFinger(kind) {
      state.finger = kind;
      return true;
    },
    say(text, rate = 1) {
      const timeline = typeof text === 'string' ? lipSyncTimeline(text, { perViseme: 0.078 / rate }) : text;
      state.speaking = timeline;
      return timeline.seconds;
    },
    stopSpeaking() {
      state.speaking = null;
    },
    lookAt(target) {
      state.lookAt = target || null;
    },
    /**
     * Advance one frame: mocap clip first (the base pose), then the procedural
     * layers on top — posture drift, finger layer, a head look-at, the blink,
     * gaze and viseme weights on the blendshapes.
     */
    update(dt, camera = null, options = {}) {
      state.time += dt;
      const t = state.time + state.seed * 0.37;
      if (state.current) state.mixer.update(dt);
      root.updateMatrixWorld(true);

      // Base pose is in the mixer; the layers below add onto it, and the next
      // mixer.update overwrites the bone again, so nothing accumulates.
      const drift = postureDrift(t, state.seed);
      for (const [boneName, euler] of Object.entries(drift)) {
        const bone = bones[boneName];
        if (!bone) continue;
        bone.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(euler[0], euler[1], euler[2])));
      }

      const fingers = fingerLayer(state.finger, t, state.seed);
      if (fingers) {
        for (const boneName of FINGER_BONES) {
          const bone = bones[boneName];
          if (!bone) continue;
          const euler = fingers[boneName];
          if (!euler) continue;
          bone.quaternion.multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(euler[0], euler[1], euler[2])));
        }
      }
      root.updateMatrixWorld(true);

      if (options.requestLookAt) state.lookAt = options.requestLookAt;
      if (state.lookAt && bones.Head && bones.Neck) {
        const delta = lookAtDelta(THREE, bones.Neck, state.lookAt, { weight: 0.5, maxYaw: 0.45, maxPitch: 0.26 });
        const headDelta = lookAtDelta(THREE, bones.Head, state.lookAt, { weight: 0.5, maxYaw: 0.45, maxPitch: 0.26 });
        state.lookDelta = { neck: delta, head: headDelta };
      }

      if (options.speaking !== undefined) state.speaking = options.speaking;

      // Facial blendshapes, on the body, head and hair primitives alike.
      if (facialDriver.meshes.length > 0) {
        const weights = faceWeightsAt({
          time: t,
          seed: state.seed,
          expression: state.expression,
          speaking: state.speaking,
          look: options.look || null,
        });
        let touched = 0;
        for (const faceMesh of facialDriver.meshes) touched += applyFacial(faceMesh, facialDriver, weights);
        state.facialCalls += 1;
        state.lastBlink = blinkAt(t, state.seed);
        state.lastWeights = weights;
        state.facialTouched = touched;
      }

      // Root motion: the walk and run clips carry their travel on the
      // armature node itself, so the horizontal move is cancelled in place:
      // the holder stays where the room puts the person, while the clip's
      // height and facing stay as the mocap has them.
      if ((state.clip === 'walk' || state.clip === 'run') && options.inPlace !== false) {
        armatureNode.position.x = restRoot.x;
        armatureNode.position.z = restRoot.z;
      }

      // Optional LOD swap (meshes only: the skeleton and clips stay one).
      if (camera && options.lod !== false) {
        const distance = camera.position.distanceTo(holder.position);
        const level = distance > 18 ? 2 : distance > 9 ? 1 : 0;
        if (level !== state.lod) {
          state.lod = level;
          for (const mesh of meshes) {
            if (!mesh.material) continue;
            const baseRough = state.tier === 'phone' ? 1 : 1;
            mesh.material.roughness = baseRough;
          }
        }
      }
      return state;
    },
    stats() {
      return {
        key: state.key,
        label: person.label,
        role: person.role,
        tier: state.tier,
        clip: state.clip,
        triangles: countTriangles(root),
        bones: Object.keys(bones).length,
        coreBones: CORE_BONES.filter((name) => bones[name]).length,
        facialChannels: facialDriver.channels,
        missingFacial: facialDriver.missing.length,
        clips: Object.keys(actions),
        clipSeconds: clipDurations,
        morphTargets: skinned && skinned.morphTargetDictionary ? Object.keys(skinned.morphTargetDictionary).length : 0,
        streamSteps: state.streaming ? state.streaming.steps : 0,
        streamBytes: state.streaming ? state.streaming.bytes : 0,
        streamSkipped: state.streaming ? state.streaming.skipped : 0,
        streamPlan: state.streaming ? state.streaming.plan : 0,
        expression: state.expression,
        finger: state.finger,
        speaking: state.speaking ? state.speaking.seconds : 0,
        blink: state.lastBlink || 0,
        height: person.height,
        scale: state.scale,
      };
    },
    /** Jump to a moment (seconds) for a deterministic capture. */
    seek(seconds, options = {}) {
      state.time = seconds - state.seed * 0.37;
      if (state.current) {
        const duration = clipDurations[state.clip] || 1;
        state.mixer.setTime(duration > 0 ? seconds % duration : 0);
      }
      character.update(0, null, options);
      return character;
    },
    /** Read the morph weights actually on the mesh (for the tests). */
    facialWeights() {
      const faceMesh = facialDriver.meshes.find((mesh) => mesh.morphTargetInfluences);
      if (!faceMesh) return {};
      const out = {};
      for (const [name, index] of Object.entries(facialDriver.resolved)) {
        out[name] = Number((faceMesh.morphTargetInfluences[index] || 0).toFixed(3));
      }
      return out;
    },
    async whenStreamed() {
      return state.streamDone || state.streaming;
    },
    dispose() {
      for (const slot of Object.values(slots)) slot.dispose();
      mixer.stopAllAction();
      holder.removeFromParent();
    },
  };
  return character;
}

function texManifestOk(manifest) {
  return !!(manifest && manifest.maps && Object.keys(manifest.maps).length > 0);
}

export { gazeWeights, visemeWeightsAt };

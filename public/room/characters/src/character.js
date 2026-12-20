/* Build a Startup HQ person on the newest three.js (r160+ ES modules, tested on
 * r187) and on the room's old r128 build: one loader, one skeleton contract,
 * one set of clips, one look, and LOD levels chosen by the device's tier.
 *
 *   import { loadCharacter } from '/room/characters/src/character.js';
 *   const person = await loadCharacter('founder-navy', { tier: 'phone' });
 *   scene.add(person.holder);
 *   person.play('walk');
 *   // every frame:  person.update(dt, camera);
 *
 * Nothing here touches the room, the engine or the HQ script: it is a library
 * the HQ can adopt when it wants to.
 */

import * as THREE from 'three';
import { GLTFLoader } from '../vendor/three/loaders/GLTFLoader.js';
import * as SkeletonUtils from '../vendor/three/utils/SkeletonUtils.js';
import { BASES, LOD_FILES, PACK_ROOT } from './assets.js';
import { CLIP_ORDER, DEFAULT_HIP_HEIGHT, quaternionFromEuler, sampleAllClips, toAnimationClip } from './clips.js';
import { QUALITY_TIERS, lodLevelFor, lodLevelsFor, pickTier } from './lod.js';
import { clothRole, getLook, hides } from './looks.js';
import { normalizeSkeleton } from './skeleton.js';

const loaderCache = new Map();
const gltfCache = new Map();

export function getGltfLoader() {
  if (!loaderCache.has('default')) loaderCache.set('default', new GLTFLoader());
  return loaderCache.get('default');
}

/** Load one GLB from the pack and keep it, so twenty colleagues load it once. */
export function loadGlb(url) {
  if (!gltfCache.has(url)) {
    gltfCache.set(
      url,
      new Promise((resolve) => {
        getGltfLoader().load(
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

function dressLevel(root, look, tier) {
  const materials = new Map();
  root.traverse((object) => {
    if (object.isMesh !== true) return;
    object.frustumCulled = false;
    object.castShadow = tier.shadows;
    object.receiveShadow = tier.shadows;
    const material = object.material;
    if (!material) return;
    const names = [object.name, material.name];
    if (names.some((name) => hides(look, name))) {
      object.visible = false;
      return;
    }
    const key = material.uuid + (look.label || '');
    let dressed = materials.get(key);
    if (!dressed) {
      dressed = material.clone();
      const role = clothRole(material.name) !== 'other' ? clothRole(material.name) : clothRole(object.name);
      const colour = look.palette ? look.palette[role] : null;
      if (colour !== null && colour !== undefined) {
        if (dressed.color) dressed.color.setHex(colour);
      }
      if (role === 'top' || role === 'bottom' || role === 'footwear' || role === 'suit' || role === 'outfit') {
        if (dressed.roughness !== undefined) dressed.roughness = Math.max(0.55, Math.min(1, (dressed.roughness ?? 0.8) * 0.2 + 0.7));
        if (dressed.metalness !== undefined) dressed.metalness = 0;
      }
      if (dressed.envMapIntensity !== undefined) dressed.envMapIntensity = tier.envIntensity;
      for (const slot of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) {
        const texture = dressed[slot];
        if (texture && texture.anisotropy !== undefined) {
          texture.anisotropy = Math.min(texture.anisotropy || tier.anisotropy, tier.anisotropy);
        }
      }
      materials.set(key, dressed);
    }
    object.material = dressed;
  });
}

/**
 * Read what the loaded rig needs before any clip runs: each bone's own rest
 * quaternion, the rest orientation of its parent bone (the frame a clip's
 * delta turns about), and for the hips where it rests in its parent's space
 * plus the local axes that point right, up and forward in the world. The rigs
 * in the pack disagree about rest orientations and units, so the clips are
 * deltas and these values turn a delta into the same motion on every one.
 */
function rigOptions(THREE, root, bones, base) {
  root.updateMatrixWorld(true);
  const rests = {};
  const frames = {};
  const offsets = {};
  for (const [name, euler] of Object.entries((base && base.restOffsets) || {})) {
    offsets[name] = quaternionFromEuler(euler[0], euler[1], euler[2]);
  }
  const worldQuaternion = new THREE.Quaternion();
  const identity = [0, 0, 0, 1];
  for (const [name, bone] of Object.entries(bones)) {
    rests[name] = bone.quaternion.toArray();
    const parent = bone.parent;
    if (parent && parent.isBone === true) {
      parent.getWorldQuaternion(worldQuaternion);
      frames[name] = worldQuaternion.toArray();
    } else {
      frames[name] = identity;
    }
  }
  const hips = bones.Hips;
  const hipsPlacement = {
    rest: hips ? hips.position.toArray() : [0, DEFAULT_HIP_HEIGHT, 0],
    right: [1, 0, 0],
    up: [0, 1, 0],
    forward: [0, 0, 1],
    unitsPerMetre: 1,
  };
  if (hips) {
    root.updateMatrixWorld(true);
    if (hips.parent) {
      const inverse = hips.parent.getWorldQuaternion(new THREE.Quaternion()).invert();
      hipsPlacement.right = new THREE.Vector3(1, 0, 0).applyQuaternion(inverse).toArray();
      hipsPlacement.up = new THREE.Vector3(0, 1, 0).applyQuaternion(inverse).toArray();
      hipsPlacement.forward = new THREE.Vector3(0, 0, 1).applyQuaternion(inverse).toArray();
      const worldScale = hips.parent.getWorldScale(new THREE.Vector3());
      const unit = (worldScale.x + worldScale.y + worldScale.z) / 3;
      if (unit > 1e-6) hipsPlacement.unitsPerMetre = 1 / unit;
    }
  }
  return { rests, frames, offsets, hipsPlacement };
}

/** Build the seven actions on one loaded root. */
function buildActions(THREE, root, bones, clips, base) {
  const options = rigOptions(THREE, root, bones, base);
  const mixer = new THREE.AnimationMixer(root);
  const actions = {};
  for (const name of CLIP_ORDER) {
    const sampled = clips[name];
    if (!sampled) continue;
    const clip = toAnimationClip(THREE, sampled, options);
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopRepeat, Infinity);
    actions[name] = action;
  }
  return { mixer, actions, options };
}

function buildLevel(gltf, look, base, tier, clips) {
  const root = SkeletonUtils.clone(gltf.scene);
  const skeleton = normalizeSkeleton(root);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const bind = box.max.y - box.min.y;
  const scale = bind > 0.1 ? look.height / bind : 1;
  root.scale.multiplyScalar(scale);
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);
  dressLevel(root, look, tier);
  const hips = skeleton.bones.Hips;
  const hipsRest = hips ? hips.position.clone() : new THREE.Vector3(0, DEFAULT_HIP_HEIGHT, 0);
  // The actions read the rest frames first, while the root still faces the
  // model's own way; the turn to +Z comes after, so a clip's axes stay the
  // armature's axes and not the turned ones.
  const built = buildActions(THREE, root, skeleton.bones, clips, base);
  root.rotation.y += base.yaw || 0;
  root.updateMatrixWorld(true);
  return {
    root,
    mixer: built.mixer,
    actions: built.actions,
    rig: built.options,
    bones: skeleton.bones,
    skeleton: skeleton.summary,
    hipsRest,
    bindHeight: bind,
    triangles: countTriangles(root),
  };
}

/**
 * Build one person: the base mesh plus, when the tier and the built LOD files
 * allow it, a lighter copy at distance. `holder` is the object to add to the
 * scene and move around; the person's own feet stay on the holder's origin.
 */
export async function loadCharacter(lookName, options = {}) {
  const look = getLook(lookName);
  const base = BASES[look.base];
  if (!base) throw new Error(`no base for look ${lookName}: ${look.base}`);
  const tierName = options.tier || pickTier(options.device || {});
  const tier = QUALITY_TIERS[tierName] || QUALITY_TIERS.high;
  const levels = lodLevelsFor(tierName);
  const lods = LOD_FILES[look.base] || {};

  const wanted = [`${PACK_ROOT}/${base.file}`];
  if (levels.includes(1) && lods.lod1) wanted.push(`${PACK_ROOT}/${lods.lod1}`);
  if (levels.includes(2) && lods.lod2) wanted.push(`${PACK_ROOT}/${lods.lod2}`);
  const [baseGltf, lod1, lod2] = await Promise.all([
    loadGlb(wanted[0]),
    wanted[1] ? loadGlb(wanted[1]) : Promise.resolve(null),
    wanted[2] ? loadGlb(wanted[2]) : Promise.resolve(null),
  ]);
  if (!baseGltf) throw new Error(`character base did not load: ${base.file}`);

  const clips = sampleAllClips({});
  const built = [];
  const sources = [baseGltf, lod1, lod2];
  for (let index = 0; index < levels.length; index += 1) {
    const gltf = sources[levels[index]] || null;
    if (!gltf) continue;
    built.push({ level: levels[index], ...buildLevel(gltf, look, base, tier, clips) });
  }

  const holder = new THREE.Group();
  holder.name = `person:${lookName}`;
  for (const entry of built) {
    entry.root.visible = entry === built[0];
    holder.add(entry.root);
  }

  const character = {
    look: lookName,
    label: look.label,
    role: look.role,
    base: look.base,
    tier: tierName,
    height: look.height,
    holder,
    levels: built,
    active: 0,
    current: null,
    time: 0,
    stats() {
      const level = built[this.active] || built[0];
      return {
        look: this.look,
        base: this.base,
        tier: this.tier,
        level: level.level,
        triangles: level.triangles,
        bones: level.skeleton.found.length,
        missingBones: level.skeleton.missing.length,
        clips: Object.keys(level.actions),
        height: this.height,
      };
    },
    play(name, fade = 0.24) {
      const level = built[this.active] || built[0];
      const target = level.actions[name];
      if (!target) return false;
      if (this.current === target && this.clip === name && target.isRunning()) return true;
      const previous = this.current;
      if (fade > 0) {
        target.reset();
        target.enabled = true;
        target.setEffectiveWeight(1);
        target.play();
        if (previous && previous !== target) previous.crossFadeTo(target, fade, false);
      } else {
        // A hard cut: three.js leaves a zero-length fade unfinished, so the old
        // action would keep its weight and blend into the new pose.
        for (const action of Object.values(level.actions)) if (action !== target) action.stop();
        target.reset();
        target.enabled = true;
        target.setEffectiveWeight(1);
        target.play();
      }
      this.current = target;
      this.clip = name;
      return true;
    },
    setTier(name) {
      if (!QUALITY_TIERS[name]) return;
      this.tier = name;
      const tier = QUALITY_TIERS[name];
      for (const entry of built) {
        entry.root.traverse((object) => {
          if (object.isMesh !== true) return;
          object.castShadow = tier.shadows;
          object.receiveShadow = tier.shadows;
          const material = object.material;
          if (material && material.envMapIntensity !== undefined) material.envMapIntensity = tier.envIntensity;
        });
      }
    },
    setLevel(level) {
      const index = built.findIndex((entry) => entry.level === level);
      if (index < 0 || index === this.active) return;
      built[this.active].root.visible = false;
      this.active = index;
      const next = built[index];
      next.root.visible = true;
      for (const action of Object.values(next.actions)) action.stop();
      next.root.visible = true;
      this.current = null;
      next.mixer.setTime(this.time);
      if (this.clip) this.play(this.clip, 0);
    },
    /** Swap LOD by the distance to the camera, on the tier's own distances. */
    update(dt, camera) {
      this.time += dt;
      if (camera && built.length > 1) {
        const distance = camera.position.distanceTo(holder.position);
        const wanted = lodLevelFor(distance, this.tier);
        const match = built.find((entry) => entry.level === wanted) || built[built.length - 1];
        if (match.level !== built[this.active].level) this.setLevel(match.level);
      }
      const level = built[this.active];
      if (level) level.mixer.update(dt);
    },
    dispose() {
      for (const entry of built) {
        entry.root.traverse((object) => {
          if (object.isMesh === true && object.material) object.material.dispose?.();
        });
        entry.mixer.stopAllAction();
      }
      holder.removeFromParent();
    },
  };
  return character;
}

/**
 * The same pack on another three.js build (the room's r128 page): the caller
 * passes its own THREE, its own GLTFLoader instance and its own skeleton clone
 * function, because those are not module-compatible across the two builds.
 */
export async function loadCharacterOn(THREE_NS, tools, lookName, options = {}) {
  const look = getLook(lookName);
  const base = BASES[look.base];
  const tierName = options.tier || pickTier(options.device || {});
  const tier = QUALITY_TIERS[tierName] || QUALITY_TIERS.high;
  const gltf = await new Promise((resolve) => {
    tools.loader.load(`${PACK_ROOT}/${base.file}`, resolve, undefined, () => resolve(null));
  });
  if (!gltf) throw new Error(`character base did not load: ${base.file}`);
  const clips = sampleAllClips({});
  const root = tools.clone ? tools.clone(gltf.scene) : gltf.scene.clone(true);
  const skeleton = normalizeSkeleton(root);
  root.updateMatrixWorld(true);
  const box = new THREE_NS.Box3().setFromObject(root);
  const bind = box.max.y - box.min.y;
  if (bind > 0.1) root.scale.multiplyScalar(look.height / bind);
  root.updateMatrixWorld(true);
  dressLevel(root, look, tier);
  const built = buildActions(THREE_NS, root, skeleton.bones, clips, base);
  const { mixer, actions } = built;
  root.rotation.y += base.yaw || 0;
  root.updateMatrixWorld(true);
  const holder = new THREE_NS.Group();
  holder.add(root);
  return {
    look: lookName,
    holder,
    root,
    mixer,
    actions,
    bones: skeleton.bones,
    play(name, fade = 0.24) {
      const target = actions[name];
      if (!target) return false;
      if (fade > 0) {
        for (const [key, action] of Object.entries(actions)) {
          if (key !== name && action.isRunning()) action.fadeOut(fade);
        }
        target.reset().fadeIn(fade).play();
      } else {
        for (const [key, action] of Object.entries(actions)) if (key !== name) action.stop();
        target.reset().setEffectiveWeight(1).play();
      }
      return true;
    },
    update(dt) {
      mixer.update(dt);
    },
  };
}

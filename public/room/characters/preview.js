/* The character studio page: a stage that draws the people of Startup HQ side
 * by side for comparison, and the API `tools/character-art/browser-check.mjs`
 * measures and photographs in Chromium (desktop, Pixel 7, iPhone 13).
 *
 * It is not the room and never edits it: this page only shows the pack.
 */

import * as THREE from 'three';
import { BASES, CLIP_INFO, CLIP_ORDER, LOOKS, QUALITY_TIERS, lookNames } from './src/index.js';
import { loadCharacter } from './src/character.js';
import { CORE_BONES } from './src/skeleton.js';

const el = {
  canvas: document.getElementById('stage'),
  engine: document.getElementById('engine'),
  mode: document.getElementById('mode'),
  status: document.getElementById('status'),
  summary: document.getElementById('summary'),
};

const state = {
  ready: false,
  mode: 'looks',
  tier: 'ultra',
  clip: 'idle',
  fraction: 0.35,
  characters: [],
  errors: [],
  loop: false,
};

window.addEventListener('error', (event) => state.errors.push(String(event.message || event)));
window.addEventListener('unhandledrejection', (event) => state.errors.push(String(event.reason)));

const renderer = new THREE.WebGLRenderer({ canvas: el.canvas, antialias: true, alpha: false });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0a0f15);

const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 80);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(40, 40),
  new THREE.MeshStandardMaterial({ color: 0x2b3138, roughness: 0.94, metalness: 0.02 }),
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const backdrop = new THREE.Mesh(
  new THREE.CylinderGeometry(9, 9, 8, 40, 1, true),
  new THREE.MeshBasicMaterial({ color: 0x121a23, side: THREE.BackSide }),
);
backdrop.position.y = 4;
scene.add(backdrop);

const hemi = new THREE.HemisphereLight(0xe4ecff, 0x262a30, 1.5);
scene.add(hemi);
const key = new THREE.DirectionalLight(0xfff1dc, 2.6);
key.position.set(3.2, 6.2, 4.4);
key.castShadow = true;
key.shadow.mapSize.set(1024, 1024);
key.shadow.camera.near = 1;
key.shadow.camera.far = 20;
key.shadow.camera.left = -5;
key.shadow.camera.right = 5;
key.shadow.camera.top = 5;
key.shadow.camera.bottom = -2;
scene.add(key);
const rim = new THREE.DirectionalLight(0x9fc4ff, 1.5);
rim.position.set(-4.2, 3.4, -3.6);
scene.add(rim);
const fill = new THREE.DirectionalLight(0xffe2c2, 0.85);
fill.position.set(-2.4, 1.8, 4.2);
scene.add(fill);

function resize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const tier = QUALITY_TIERS[state.tier] || QUALITY_TIERS.high;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.pixelRatio));
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

function frameCamera(count, spacing) {
  const aspect = window.innerWidth / window.innerHeight;
  const fov = (camera.fov * Math.PI) / 180;
  const spanX = (Math.max(1, count) - 1) * spacing + 1.1;
  const spanY = 2.05;
  const distanceForWidth = spanX / (2 * Math.tan(fov * 0.5) * aspect);
  const distanceForHeight = spanY / (2 * Math.tan(fov * 0.5));
  const distance = Math.max(distanceForWidth, distanceForHeight, 2.6) * 1.04;
  camera.position.set(0, 1.18, distance);
  camera.lookAt(0, 0.93, 0);
}

/** One row of people, shoulder to shoulder, so nobody hides anybody. */
function layoutPositions(count, spacing) {
  if (count <= 1) return [{ x: 0, z: 0 }];
  const x0 = -((count - 1) * spacing) / 2;
  const positions = [];
  for (let index = 0; index < count; index += 1) positions.push({ x: x0 + index * spacing, z: 0 });
  return positions;
}

function applyClip(name, fraction) {
  const info = CLIP_INFO[name];
  if (!info) return;
  state.clip = name;
  state.fraction = fraction;
  for (const character of state.characters) {
    character.play(name, 0);
    const level = character.levels[character.active];
    if (level) level.mixer.setTime(fraction * info.seconds);
  }
}

async function setMode(mode, options = {}) {
  state.mode = mode;
  if (options.tier) state.tier = options.tier;
  const tier = QUALITY_TIERS[state.tier] || QUALITY_TIERS.ultra;
  renderer.shadowMap.enabled = tier.shadows;
  key.castShadow = tier.shadows;

  for (const character of state.characters) character.dispose();
  state.characters = [];

  const narrow = window.innerWidth < 620;
  let specs;
  if (mode === 'lod') {
    specs = [0, 1, 2].map((level) => ({ look: options.look || 'founder-navy', level, tier: 'ultra' }));
  } else if (mode === 'clips') {
    specs = ['founder-navy', 'staff-olive', 'staff-michelle'].map((look) => ({ look, level: null }));
  } else if (mode === 'single') {
    specs = [{ look: options.look || 'founder-navy', level: null }];
  } else if (options.looks) {
    specs = options.looks.map((look) => ({ look, level: null }));
  } else {
    const list = narrow ? ['founder-navy', 'staff-olive', 'staff-michelle'] : lookNames();
    specs = list.map((look) => ({ look, level: null }));
  }

  const spacing = narrow
    ? Math.max(0.55, Math.min(0.8, 2.6 / specs.length))
    : Math.max(0.8, Math.min(1.2, 7.2 / specs.length));
  const slots = layoutPositions(specs.length, spacing);
  const built = await Promise.all(
    specs.map((spec) =>
      loadCharacter(spec.look, { tier: spec.tier || state.tier }).catch((error) => {
        state.errors.push(`${spec.look}: ${error.message || error}`);
        return null;
      }),
    ),
  );
  for (let index = 0; index < built.length; index += 1) {
    const character = built[index];
    if (!character) continue;
    if (specs[index].level !== null) character.setLevel(specs[index].level);
    character.holder.position.set(slots[index].x, 0, slots[index].z);
    character.holder.rotation.y = 0; // every base is turned to face +Z by its own yaw
    scene.add(character.holder);
    state.characters.push(character);
  }

  const fraction = options.fraction ?? state.fraction;
  applyClip(options.clip || state.clip, fraction);
  frameCamera(state.characters.length, spacing);
  resize();
  render();
  el.mode.textContent = `mode ${mode}`;
  el.status.textContent = `${state.characters.length} people · ${state.tier}`;
  updateSummary();
  return state.characters.length;
}

function render() {
  renderer.render(scene, camera);
}

function updateSummary() {
  const stats = state.characters.map((character) => character.stats());
  const triangles = stats.reduce((sum, entry) => sum + entry.triangles, 0);
  el.summary.textContent = `${stats.length} people · ${triangles.toLocaleString()} triangles · clip ${state.clip}`;
  el.engine.textContent = `three r${THREE.REVISION}`;
}

function poseOf(character) {
  const level = character.levels[character.active];
  const out = {};
  if (!level) return out;
  const vector = new THREE.Vector3();
  for (const bone of CORE_BONES) {
    const joint = level.bones[bone];
    if (!joint) continue;
    joint.getWorldPosition(vector);
    out[bone] = [vector.x, vector.y, vector.z];
  }
  return out;
}

function measureClip(name) {
  let maxDelta = 0;
  let movedBones = 0;
  let samples = 0;
  let finite = true;
  const hipsY = [];
  for (const character of state.characters) {
    const info = CLIP_INFO[name];
    character.play(name, 0);
    const level = character.levels[character.active];
    const poses = [];
    for (const fraction of [0, 0.25, 0.5, 0.75]) {
      level.mixer.setTime(fraction * info.seconds);
      const pose = poseOf(character);
      poses.push(pose);
      samples += Object.keys(pose).length;
      for (const point of Object.values(pose)) {
        if (!point.every((value) => Number.isFinite(value))) finite = false;
      }
    }
    if (poses[0].Hips) hipsY.push(Number(poses[0].Hips[1].toFixed(3)));
    for (const bone of Object.keys(poses[0])) {
      let boneDelta = 0;
      for (let index = 1; index < poses.length; index += 1) {
        const a = poses[0][bone];
        const b = poses[index][bone];
        boneDelta = Math.max(boneDelta, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]));
      }
      if (boneDelta > 0.005) movedBones += 1;
      maxDelta = Math.max(maxDelta, boneDelta);
    }
  }
  return { clip: name, maxDelta, movedBones, samples, finite, hipsY };
}

function measureFps(durationMs = 2500) {
  return new Promise((resolve) => {
    state.loop = true;
    let frames = 0;
    const start = performance.now();
    const tick = () => {
      frames += 1;
      if (performance.now() - start < durationMs) {
        requestAnimationFrame(tick);
      } else {
        resolve(Math.round((frames * 1000) / (performance.now() - start)));
      }
    };
    requestAnimationFrame(tick);
  });
}

let last = performance.now();
function loop() {
  requestAnimationFrame(loop);
  const now = performance.now();
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (state.loop) {
    for (const character of state.characters) {
      const level = character.levels[character.active];
      if (level) level.mixer.update(dt);
    }
    render();
  }
}

window.characterStudio = {
  three: THREE.REVISION,
  state,
  setMode,
  setClip: (name, fraction = 0.35) => {
    applyClip(name, fraction);
    render();
    updateSummary();
    return true;
  },
  setTier(tier) {
    if (!QUALITY_TIERS[tier]) return false;
    state.tier = tier;
    for (const character of state.characters) character.setTier(tier);
    resize();
    render();
    el.status.textContent = `${state.characters.length} people · ${tier}`;
    return true;
  },
  measureClip,
  measureFps,
  renderInfo() {
    const gl = renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      three: THREE.REVISION,
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      points: renderer.info.render.points,
      lines: renderer.info.render.lines,
      geometries: renderer.info.memory.geometries,
      textures: renderer.info.memory.textures,
      programs: renderer.info.programs ? renderer.info.programs.length : null,
      shadows: renderer.shadowMap.enabled,
      pixelRatio: renderer.getPixelRatio(),
      canvas: [renderer.domElement.width, renderer.domElement.height],
      gpu: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      errors: [...state.errors],
    };
  },
  people: () => state.characters.map((character) => character.stats()),
  /** Where each limb really points in world space, measured on the bones. */
  directions() {
    const read = (level, from, to) => {
      if (!level || !level.bones[from] || !level.bones[to]) return null;
      const a = new THREE.Vector3();
      const b = new THREE.Vector3();
      level.bones[from].getWorldPosition(a);
      level.bones[to].getWorldPosition(b);
      const v = b.sub(a);
      if (v.lengthSq() < 1e-10) return null;
      v.normalize();
      return v.toArray().map((value) => Number(value.toFixed(3)));
    };
    return state.characters.map((character) => {
      const level = character.levels[character.active];
      return {
        look: character.look,
        base: character.base,
        clip: state.clip,
        leftArm: read(level, 'LeftArm', 'LeftForeArm'),
        rightArm: read(level, 'RightArm', 'RightForeArm'),
        leftLeg: read(level, 'LeftUpLeg', 'LeftLeg'),
        rightLeg: read(level, 'RightUpLeg', 'RightLeg'),
      };
    });
  },
  rigInfo() {
    return state.characters.map((character) => {
      const level = character.levels[character.active];
      const rig = level && level.rig;
      return {
        look: character.look,
        base: character.base,
        frameLeftArm: rig ? rig.frames.LeftArm : null,
        restLeftArm: rig ? rig.rests.LeftArm : null,
        offsetLeftArm: rig && rig.offsets.LeftArm ? rig.offsets.LeftArm : null,
      };
    });
  },
  names: () => ({ looks: lookNames(), clips: CLIP_ORDER, bases: Object.keys(BASES), tiers: Object.keys(QUALITY_TIERS), looksMeta: LOOKS }),
  poseOf: () => state.characters.map(poseOf),
  async ready() {
    return state.ready;
  },
};

async function boot() {
  resize();
  const tier = QUALITY_TIERS.ultra;
  renderer.shadowMap.enabled = tier.shadows;
  loop();
  el.engine.textContent = `three r${THREE.REVISION}`;
  await setMode('looks', { tier: 'ultra' });
  state.ready = true;
  el.status.textContent = `ready · ${state.characters.length} people`;
}

boot().catch((error) => {
  state.errors.push(String(error && error.stack ? error.stack : error));
  el.status.textContent = `failed: ${error.message || error}`;
});

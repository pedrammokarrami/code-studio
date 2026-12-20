/* The Startup HQ AAA character studio: a page (not the room) that loads the
 * Rocketbox Business people with their streamed PBR maps, runs the nine mocap
 * clips, drives the facial blendshapes (expression, blink, gaze, lip sync) and
 * the finger / typing layers, and exposes `window.aaaStudio` so the CI check
 * can measure every claim in a real Chromium (desktop, iPhone 13, Pixel 7).
 */

import * as THREE from 'three';
import {
  AAA_CLIPS,
  AAA_PEOPLE,
  ARKIT_CHANNELS,
  CHANNEL_NAMES,
  CORE_BONES,
  EXPRESSIONS,
  FINGER_BONES,
  VISEME_CHANNELS,
  blinkTimes,
  buildStudioLighting,
  expressionNames,
  lipSyncTimeline,
  loadAaaCharacter,
  visemeWeightsAt,
} from './src/index.js';

const TIERS = {
  ultra: { label: 'Ultra', final: 2048, shadows: true, shadowMapSize: 2048, pixelRatio: 2, envIntensity: 0.9 },
  high: { label: 'High', final: 2048, shadows: true, shadowMapSize: 1024, pixelRatio: 1.5, envIntensity: 0.85 },
  low: { label: 'Low', final: 1024, shadows: false, shadowMapSize: 512, pixelRatio: 1, envIntensity: 0.7 },
  phone: { label: 'Phone', final: 1024, shadows: false, shadowMapSize: 512, pixelRatio: 1.25, envIntensity: 0.7 },
};

const el = {
  canvas: document.getElementById('stage'),
  engine: document.getElementById('engine'),
  mode: document.getElementById('mode'),
  status: document.getElementById('status'),
  summary: document.getElementById('summary'),
};

const state = {
  ready: false,
  mode: null,
  tier: 'ultra',
  people: [],
  loop: false,
  expression: 'neutral',
  finger: 'relaxed',
  speaking: null,
  look: null,
  streamTarget: null,
  streamSteps: 0,
  errors: [],
};

window.addEventListener('error', (event) => state.errors.push(String(event.message || event)));
window.addEventListener('unhandledrejection', (event) => state.errors.push(String(event.reason)));

const renderer = new THREE.WebGLRenderer({ canvas: el.canvas, antialias: true, alpha: false });
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x080c11);
const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 80);

const floor = new THREE.Mesh(
  new THREE.PlaneGeometry(30, 30),
  new THREE.MeshStandardMaterial({ color: 0x2c3239, roughness: 0.42, metalness: 0.12 }),
);
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

const backdrop = new THREE.Mesh(
  new THREE.CylinderGeometry(9, 9, 9, 48, 1, true),
  new THREE.MeshBasicMaterial({ color: 0x0f1720, side: THREE.BackSide }),
);
backdrop.position.y = 4.5;
scene.add(backdrop);

let lights = buildStudioLighting(scene, renderer, TIERS.ultra);

function resize() {
  const tier = TIERS[state.tier] || TIERS.ultra;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, tier.pixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
}
window.addEventListener('resize', resize);

function layout(count, spacing) {
  if (count <= 1) return [{ x: 0, z: 0 }];
  const x0 = -((count - 1) * spacing) / 2;
  return Array.from({ length: count }, (_, index) => ({ x: x0 + index * spacing, z: 0 }));
}

function frame(count, spacing, settings = {}) {
  const aspect = window.innerWidth / window.innerHeight;
  const fov = (camera.fov * Math.PI) / 180;
  const height = settings.height ?? 2.25;
  const lookY = settings.lookY ?? 0.95;
  const width = (Math.max(1, count) - 1) * spacing + (settings.pad ?? 0.85);
  const distanceForHeight = height / (2 * Math.tan(fov / 2));
  const distanceForWidth = width / (2 * Math.tan(fov / 2) * aspect);
  const distance = Math.max(distanceForHeight, distanceForWidth) * 1.03;
  camera.position.set(0, settings.eyeY ?? lookY + 0.12, distance);
  camera.lookAt(0, lookY, 0);
}

function disposePeople() {
  for (const person of state.people) person.dispose();
  state.people = [];
}

const SCENES = {
  looks: {
    people: ['founder', 'staff-male', 'staff-female'],
    clip: 'idle',
    spacing: 0.85,
    frame: { height: 2.2, lookY: 0.96 },
  },
  clips: {
    people: ['founder', 'staff-male', 'staff-female'],
    clip: 'idle',
    spacing: 0.85,
    // The wave raises the hand to ~1.9 m: frame high enough to keep it in view.
    frame: { height: 2.4, lookY: 1.0 },
  },
  lod: {
    people: ['founder', 'staff-male', 'staff-female'],
    clip: 'idle',
    spacing: 0.9,
    frame: { height: 2.2, lookY: 0.96 },
  },
  expression: {
    people: ['founder'],
    clip: 'idle',
    spacing: 0.6,
    frame: { height: 0.72, lookY: 1.5, eyeY: 1.56, pad: 0.5 },
  },
  lipsync: {
    people: ['founder'],
    clip: 'idle',
    spacing: 0.6,
    frame: { height: 0.72, lookY: 1.5, eyeY: 1.56, pad: 0.5 },
  },
  blink: {
    people: ['founder'],
    clip: 'idle',
    spacing: 0.6,
    frame: { height: 0.72, lookY: 1.5, eyeY: 1.56, pad: 0.5 },
  },
  gaze: {
    people: ['founder'],
    clip: 'idle',
    spacing: 0.6,
    frame: { height: 0.72, lookY: 1.5, eyeY: 1.56, pad: 0.5 },
  },
  typing: {
    people: ['founder'],
    clip: 'sit',
    spacing: 0.6,
    // The sit clip is a seated person (hips 0.58 m, head 1.3 m): frame the desk.
    frame: { height: 1.55, lookY: 0.78, eyeY: 1.0, pad: 1.1 },
  },
  stream: {
    people: ['founder'],
    clip: 'idle',
    spacing: 0.6,
    frame: { height: 2.2, lookY: 0.96 },
  },
  single: {
    people: ['founder'],
    clip: 'idle',
    spacing: 0.6,
    // Waving is captured here too: keep the raised hand of the phone portrait.
    frame: { height: 2.4, lookY: 1.0 },
  },
};

async function setMode(mode, options = {}) {
  const config = SCENES[mode];
  if (!config) throw new Error(`unknown mode: ${mode}`);
  disposePeople();
  const tierName = options.tier || state.tier;
  state.tier = tierName;
  const tier = TIERS[tierName] || TIERS.ultra;
  state.mode = mode;
  state.expression = options.expression || 'neutral';
  state.finger = options.finger || (mode === 'typing' ? 'typing' : 'relaxed');
  state.speaking = options.text ? lipSyncTimeline(options.text) : null;
  state.look = options.look || null;
  state.streamTarget = options.stopAfter || null;
  state.streamSteps = 0;

  renderer.shadowMap.enabled = tier.shadows;
  scene.environmentIntensity = tier.envIntensity;
  lights.key.castShadow = tier.shadows;
  lights.key.shadow.mapSize.set(tier.shadowMapSize, tier.shadowMapSize);

  const names = options.people || config.people;
  const narrow = window.innerWidth < 620;
  const spacing = narrow ? Math.min(options.spacing || config.spacing, 0.62) : options.spacing || config.spacing;
  const slots = layout(names.length, spacing);
  const stopRef = { stop: false };
  const built = await Promise.all(
    names.map((key) =>
      loadAaaCharacter(key, {
        tier: tierName,
        streamTextures: options.streamTextures !== false,
        onProgress: (info) => {
          state.streamSteps = Math.max(state.streamSteps, info.steps || 0);
          if (state.streamTarget && info.steps >= state.streamTarget) stopRef.stop = true;
        },
        shouldStop: () => stopRef.stop,
      }).catch((error) => {
        state.errors.push(`${key}: ${error && error.stack ? error.stack : error}`);
        return null;
      }),
    ),
  );
  for (let index = 0; index < built.length; index += 1) {
    const person = built[index];
    if (!person) continue;
    person.holder.position.set(slots[index].x, 0, slots[index].z);
    scene.add(person.holder);
    if (mode === 'typing') {
      person.setExpression('focused');
      person.lookAt(new THREE.Vector3(0, 0.82, slots[index].z + 0.55));
    } else if (mode === 'gaze') {
      const look = options.gaze || { yaw: 0.3, pitch: 0.12 };
      state.look = look;
      person.lookAt(new THREE.Vector3(0.8 * (look.yaw > 0 ? 1 : -1), 1.5 + look.pitch, 1.2));
    } else if (options.lookAt) {
      person.lookAt(new THREE.Vector3(...options.lookAt));
    }
    if (options.expression) person.setExpression(options.expression);
    if (options.finger) person.setFinger(options.finger);
    state.people.push(person);
  }

  for (const person of state.people) {
    person.play(options.clip || config.clip, 0);
    if (options.text) person.say(options.text);
  }
  if (options.waitStream !== false) {
    await Promise.all(state.people.map((person) => person.whenStreamed()));
  }
  frame(state.people.length, spacing, config.frame);
  resize();
  seek(options.time || 0.2);
  el.mode.textContent = `mode ${mode}`;
  el.status.textContent = `${state.people.length} people · ${tierName}`;
  return state.people.length;
}

function render() {
  renderer.render(scene, camera);
}

function updateSummary() {
  const stats = state.people.map((person) => person.stats());
  const triangles = stats.reduce((sum, entry) => sum + entry.triangles, 0);
  el.summary.textContent = `${stats.length} people · ${triangles.toLocaleString()} triangles · clip ${stats[0] ? stats[0].clip : '–'} · ${state.expression}`;
  el.engine.textContent = `three r${THREE.REVISION}`;
}

function seek(seconds) {
  const options = { look: state.look };
  state.time = seconds;
  for (const person of state.people) person.seek(seconds, options);
  render();
  updateSummary();
  return seconds;
}

function measureFps(durationMs = 2000) {
  return new Promise((resolve) => {
    state.loop = true;
    let frames = 0;
    let last = performance.now();
    const start = last;
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (state.loop) {
        for (const person of state.people) person.update(dt, null, { look: state.look });
        render();
        frames += 1;
        if (performance.now() - start < durationMs) {
          requestAnimationFrame(tick);
        } else {
          state.loop = false;
          resolve(Math.round((frames * 1000) / (performance.now() - start)));
        }
      } else {
        resolve(Math.round((frames * 1000) / Math.max(1, performance.now() - start)));
      }
    };
    requestAnimationFrame(tick);
  });
}

function fingerMotion() {
  const person = state.people[0];
  if (!person) return null;
  const before = {};
  for (const name of FINGER_BONES) if (person.bones[name]) before[name] = person.bones[name].quaternion.clone();
  const start = state.time ?? 0;
  person.seek(start + 0.11, { look: state.look });
  let maxDelta = 0;
  let moved = 0;
  for (const [name, quaternion] of Object.entries(before)) {
    const bone = person.bones[name];
    if (!bone) continue;
    const dot = Math.abs(quaternion.dot(bone.quaternion));
    const angle = 2 * Math.acos(Math.min(1, dot));
    if (angle > 0.005) moved += 1;
    maxDelta = Math.max(maxDelta, angle);
  }
  person.seek(start, { look: state.look });
  render();
  return { moved, maxDelta: Number(maxDelta.toFixed(5)) };
}

function speakPeak(text) {
  const timeline = lipSyncTimeline(text);
  let best = { t: 0, jaw: 0, viseme: 'viseme_sil', maxViseme: 0 };
  for (let t = 0; t <= timeline.seconds; t += 1 / 60) {
    const weights = visemeWeightsAt(timeline, t);
    let maxViseme = 0;
    let named = 'viseme_sil';
    for (const name of VISEME_CHANNELS) {
      if ((weights[name] || 0) > maxViseme) {
        maxViseme = weights[name];
        named = name;
      }
    }
    if (maxViseme > best.maxViseme) best = { t: Number(t.toFixed(3)), jaw: weights.JawOpen || 0, viseme: named, maxViseme };
  }
  return { ...best, seconds: timeline.seconds, segments: timeline.segments.length };
}

window.aaaStudio = {
  three: THREE.REVISION,
  state,
  TIERS,
  setMode,
  seek,
  render,
  measureFps,
  fingerMotion,
  speakPeak,
  setClip(name, seconds = 0.3) {
    for (const person of state.people) person.play(name, 0);
    return seek(seconds);
  },
  setExpression(name) {
    state.expression = name;
    for (const person of state.people) person.setExpression(name);
    return seek(state.time ?? 0.2);
  },
  setFinger(kind) {
    state.finger = kind;
    for (const person of state.people) person.setFinger(kind);
    return seek(state.time ?? 0.2);
  },
  say(text) {
    state.speaking = text ? lipSyncTimeline(text) : null;
    for (const person of state.people) person.say(text || '');
    return state.speaking ? state.speaking.seconds : 0;
  },
  look(look) {
    state.look = look || null;
    return seek(state.time ?? 0.2);
  },
  setGaze(gaze) {
    state.look = gaze || null;
    for (const person of state.people) {
      const g = gaze || { yaw: 0, pitch: 0 };
      person.lookAt(new THREE.Vector3(0.8 * (g.yaw >= 0 ? 1 : -1), 1.5 + g.pitch, 1.2));
    }
    return seek(state.time ?? 0.2);
  },
  setLookAt(point) {
    for (const person of state.people) person.lookAt(point ? new THREE.Vector3(point[0], point[1], point[2]) : null);
    return seek(state.time ?? 0.2);
  },
  facial() {
    return state.people.map((person) => ({ key: person.key, weights: person.facialWeights() }));
  },
  people() {
    return state.people.map((person) => person.stats());
  },
  rig() {
    return state.people.map((person) => ({
      key: person.key,
      bones: Object.keys(person.bones).length,
      core: CORE_BONES.filter((name) => person.bones[name]).length,
      fingers: FINGER_BONES.filter((name) => person.bones[name]).length,
      facialChannels: person.stats().facialChannels,
      missingFacial: person.stats().missingFacial,
      morphTargets: person.stats().morphTargets,
    }));
  },
  streaming() {
    return state.people.map((person) => ({
      key: person.key,
      steps: person.stats().streamSteps,
      bytes: person.stats().streamBytes,
      skipped: person.stats().streamSkipped,
      plan: person.stats().streamPlan,
      maps: Object.fromEntries(Object.entries(person.slots).map(([name, slot]) => [name, slot.tier])),
    }));
  },
  renderInfo() {
    const gl = renderer.getContext();
    const debug = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      three: THREE.REVISION,
      calls: renderer.info.render.calls,
      triangles: renderer.info.render.triangles,
      textures: renderer.info.memory.textures,
      geometries: renderer.info.memory.geometries,
      programs: renderer.info.programs ? renderer.info.programs.length : null,
      shadows: renderer.shadowMap.enabled,
      pixelRatio: renderer.getPixelRatio(),
      canvas: [renderer.domElement.width, renderer.domElement.height],
      gpu: debug ? gl.getParameter(debug.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      environment: !!scene.environment,
      errors: [...state.errors],
    };
  },
  names: () => ({
    people: Object.keys(AAA_PEOPLE),
    clips: AAA_CLIPS,
    expressions: expressionNames(),
    visemes: VISEME_CHANNELS,
    arkit: ARKIT_CHANNELS,
    channels: CHANNEL_NAMES,
    tiers: Object.keys(TIERS),
  }),
  blinkTimes: (index = 0, count = 4) => {
    const person = state.people[index];
    return blinkTimes(person ? person.seed : 3, count);
  },
  async boot() {
    resize();
    const tier = window.innerWidth < 620 ? 'phone' : 'ultra';
    await setMode('looks', { tier, time: 0.2 });
    el.status.textContent = `ready · ${state.people.length} people`;
    return state.people.length;
  },
};

window.aaaStudio
  .boot()
  .catch((error) => {
    state.errors.push(String(error && error.stack ? error.stack : error));
    el.status.textContent = `failed: ${error && error.message ? error.message : error}`;
  })
  .finally(() => {
    state.ready = true;
  });

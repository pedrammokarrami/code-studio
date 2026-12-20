/* ONE ROOM — Startup HQ, the r160 prototype.
 *
 * The same room as /room/hq.html, on a newer engine and with a human in it:
 * three.js r160 as ES modules (vendored under /room/next), a real human model
 * (Michelle.glb) wearing Idle / Walk / Run retargeted from a Mixamo rig that
 * ships them, SSAO and depth of field on the high tiers, and the same quality
 * tiers. It is a prototype on purpose: the r128 slice at /room/hq.html is left
 * exactly as it was, so the two can be compared side by side.
 *
 * The performance pass keeps the Ultra image and budget in the same place:
 * - the composer's pixel ratio follows the tier (setPixelRatio + a pixel budget)
 * - High and Low are independent, lighter pipelines (no SSAO/DOF; Low renders
 *   directly without a composer at all)
 * - 2K textures are loaded only for Ultra and swapped at runtime; High and Low
 *   load the 1K set, and a phone never fetches a 2K map
 * - DOF reuses SSAO's depth buffer, so Ultra renders the scene twice per frame
 *   instead of three times
 * - HalfFloat render targets are capability-checked, with a direct-render
 *   fallback when they are not supported
 * - draw calls and triangles are accumulated across the whole frame with
 *   renderer.info.autoReset = false, split into the main pass and the frame
 */

import * as THREE from 'three';
import { GLTFLoader } from './jsm/loaders/GLTFLoader.js';
import { RGBELoader } from './jsm/loaders/RGBELoader.js';
import * as SkeletonUtils from './jsm/utils/SkeletonUtils.js';
import { EffectComposer } from './jsm/postprocessing/EffectComposer.js';
import { RenderPass } from './jsm/postprocessing/RenderPass.js';
import { ShaderPass } from './jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from './jsm/postprocessing/UnrealBloomPass.js';
import { SSAOPass } from './jsm/postprocessing/SSAOPass.js';
import { DepthOfFieldPass } from './jsm/postprocessing/DepthOfFieldPass.js';
import { OutputPass } from './jsm/postprocessing/OutputPass.js';
import {
  TIERS,
  TIER_ORDER,
  TEXTURE_SETS,
  TEXTURE_KEYS,
  ENV_TEXTURE,
  MODEL_ASSETS,
  computePixelScale,
  pickInitialTier,
} from './perf-policy.js';

const $ = (selector) => document.querySelector(selector);
const el = {
  canvas: $('#scene'),
  fps: $('#fps'),
  quality: $('#quality'),
  people: $('#people'),
  stats: $('#stats'),
  sub: $('#sub'),
  loading: $('#loading'),
  loadingText: $('#loading-text'),
};

const ROOM = { w: 11, d: 7.6, h: 3.3 };

const state = {
  tier: 'ultra',
  textureTier: '2k',
  adaptive: true,
  fps: 0,
  errors: [],
  character: 'none',
  clips: [],
  retargeted: [],
  people: [],
  fallback: null,
  applyingTier: false,
  ready: false,
};

const view = {
  renderer: null,
  scene: null,
  camera: null,
  composer: null,
  passes: {},
  sun: null,
  keys: new Set(),
  orbit: { yaw: 2.5, pitch: 0.26, distance: 4.4, targetYaw: 2.5, targetPitch: 0.26, targetDistance: 4.4 },
  drag: null,
  clock: 0,
  frames: [],
  lastHud: 0,
  lastAdapt: 0,
  hero: null,
  workers: [],
  gpu: null,
  caps: null,
  maxAnisotropy: 4,
  scale: 1,
  pipelineName: 'direct',
  metrics: { mainCalls: 0, mainTriangles: 0, frameCalls: 0, frameTriangles: 0 },
  textureCache: {},
  textureRecords: [],
  canvasTextures: [],
  activeTextures: null,
  textureSwapToken: 0,
  envBytes: 0,
  floorMaterial: null,
  woodMaterials: [],
  wallMaterials: [],
  panelLights: [],
};

function note(message) {
  state.errors.push(String(message));
  if (el.sub) el.sub.textContent = String(message).slice(0, 120);
}

/* ---------- engine and capabilities ---------- */

function probeCapabilities(renderer) {
  const gl = renderer.getContext();
  let rendererName = null;
  try {
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    rendererName = info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  } catch {
    rendererName = null;
  }
  const has = (name) => {
    try {
      return Boolean(gl.getExtension(name));
    } catch {
      return false;
    }
  };
  const webgl2 = Boolean(renderer.capabilities && renderer.capabilities.isWebGL2);
  const colorBufferFloat = has('EXT_color_buffer_float');
  const colorBufferHalfFloat = has('EXT_color_buffer_half_float');
  const forcedNoHalfFloat = new URLSearchParams(window.location.search).get('halfFloat') === '0';
  const halfFloat = webgl2 && (colorBufferFloat || colorBufferHalfFloat) && !forcedNoHalfFloat;
  return {
    webgl2,
    colorBufferFloat,
    colorBufferHalfFloat,
    halfFloat,
    forcedNoHalfFloat,
    maxTextureSize: Number(gl.getParameter(gl.MAX_TEXTURE_SIZE)) || 0,
    renderer: rendererName,
    coarsePointer: window.matchMedia ? window.matchMedia('(pointer: coarse)').matches : false,
    hardwareConcurrency: Number(navigator.hardwareConcurrency) || 0,
    deviceMemory: Number(navigator.deviceMemory) || 0,
    dpr: Number(window.devicePixelRatio) || 1,
  };
}

function initRenderer() {
  const renderer = new THREE.WebGLRenderer({ canvas: el.canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.info.autoReset = false;
  view.renderer = renderer;
  view.caps = probeCapabilities(renderer);
  view.gpu = view.caps.renderer;
  view.maxAnisotropy = Math.max(1, Math.min(Number(renderer.capabilities.getMaxAnisotropy?.() || 4), 16));
  const forcedTier = new URLSearchParams(window.location.search).get('tier');
  state.tier = forcedTier && TIERS[forcedTier] ? forcedTier : pickInitialTier(view.caps);
  state.textureTier = TIERS[state.tier].textures;
  if (!view.caps.halfFloat) state.fallback = 'no-half-float';
  else if (!view.caps.webgl2) state.fallback = 'webgl1';

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05070a);
  view.scene = scene;
  view.camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.05, 120);
  window.addEventListener('resize', onResize);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      view.keys.clear();
    } else {
      lastFrame = 0;
      view.lastAdapt = performance.now();
    }
  });
  onResize();
}

function onResize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  if (!view.renderer) return;
  const scale = computePixelScale(state.tier, width, height, window.devicePixelRatio || 1);
  view.scale = scale;
  view.renderer.setPixelRatio(scale);
  view.renderer.setSize(width, height, false);
  if (view.camera) {
    view.camera.aspect = width / Math.max(height, 1);
    view.camera.updateProjectionMatrix();
  }
  sizeComposer();
}

function setAnisotropy(texture, value) {
  if (!texture) return;
  const capped = Math.max(1, Math.min(view.maxAnisotropy || value, value));
  if (texture.anisotropy !== capped) {
    texture.anisotropy = capped;
    texture.needsUpdate = true;
  }
}

function applyTierSettings(name) {
  const tier = TIERS[name];
  state.tier = name;
  if (el.quality) {
    el.quality.textContent = state.adaptive ? `${tier.label} · auto` : tier.label;
    el.quality.classList.toggle('on', name !== 'ultra');
  }
  view.renderer.info.autoReset = false;
  view.renderer.shadowMap.enabled = tier.shadows;
  view.renderer.shadowMap.type = tier.shadowType === 'PCFSoft' ? THREE.PCFSoftShadowMap : THREE.PCFShadowMap;
  if (view.sun) {
    view.sun.castShadow = tier.shadows;
    if (!tier.shadows && view.sun.shadow.map) {
      view.sun.shadow.map.dispose();
      view.sun.shadow.map = null;
    }
    if (view.sun.shadow.mapSize.x !== tier.shadow) {
      view.sun.shadow.mapSize.set(tier.shadow, tier.shadow);
      if (view.sun.shadow.map) {
        view.sun.shadow.map.dispose();
        view.sun.shadow.map = null;
      }
    }
  }
  for (let index = 0; index < view.panelLights.length; index += 1) {
    view.panelLights[index].visible = index < tier.pointLights;
  }
  for (const texture of view.canvasTextures) setAnisotropy(texture, tier.anisotropy);
  if (view.activeTextures) for (const texture of view.activeTextures.list) setAnisotropy(texture, tier.anisotropy);
  buildPipeline(tier);
  onResize();
}

async function applyTier(name, quiet = false) {
  if (!TIERS[name]) return false;
  if (!quiet) state.adaptive = false;
  state.applyingTier = true;
  const tier = TIERS[name];
  applyTierSettings(name);
  try {
    await applyTextureTier(tier.textures);
  } catch (error) {
    note(`textures (${tier.textures}): ${error && error.message ? error.message : error}`);
  }
  state.applyingTier = false;
  onResize();
  return true;
}

/* ---------- assets: textures load per tier, never all 2K on a phone ---------- */

function loadTexture(url, srgb, anisotropy = 4) {
  return new Promise((resolve) => {
    new THREE.TextureLoader().load(
      url,
      (texture) => {
        texture.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.anisotropy = Math.min(view.maxAnisotropy || anisotropy, anisotropy);
        resolve(texture);
      },
      undefined,
      () => {
        note(`texture failed: ${url.split('/').pop()}`);
        resolve(null);
      },
    );
  });
}

function loadTextureSet(kind) {
  if (view.textureCache[kind]) return Promise.resolve(view.textureCache[kind]);
  const def = TEXTURE_SETS[kind] || TEXTURE_SETS['1k'];
  const anisotropy = TIERS[state.tier].anisotropy;
  const requests = TEXTURE_KEYS.map((key) => loadTexture(def[key], key === 'woodDiff' || key === 'wallDiff', anisotropy));
  return Promise.all(requests).then((textures) => {
    const set = { kind, size: def.size, list: [], records: [] };
    TEXTURE_KEYS.forEach((key, index) => {
      const texture = textures[index];
      set[key] = texture;
      if (!texture) return;
      set.list.push(texture);
      const record = { key: `${kind}:${key}`, width: def.size, height: def.size, active: true, texture };
      set.records.push(record);
      view.textureRecords.push(record);
    });
    view.textureCache[kind] = set;
    return set;
  });
}

function disposeTextureSet(set) {
  if (!set) return;
  for (const record of set.records) record.active = false;
  view.textureRecords = view.textureRecords.filter((record) => record.active);
  for (const texture of set.list) {
    try {
      texture.dispose();
    } catch {
      /* already released */
    }
  }
  if (view.textureCache[set.kind] === set) delete view.textureCache[set.kind];
}

function applyTextureSetToMaterials(set) {
  if (!set) return;
  const assign = (material, map, normalMap, armMap) => {
    if (!material) return;
    material.map = map || null;
    material.normalMap = normalMap || null;
    material.aoMap = armMap || null;
    material.roughnessMap = armMap || null;
    material.metalnessMap = armMap || null;
    material.needsUpdate = true;
  };
  assign(view.floorMaterial, set.woodDiff, set.woodNor, set.woodArm);
  for (const material of view.woodMaterials) assign(material, set.woodDiff, set.woodNor, set.woodArm);
  for (const material of view.wallMaterials) assign(material, set.wallDiff, set.wallNor, set.wallArm);
  view.assets = {
    ...view.assets,
    woodDiff: set.woodDiff,
    woodNor: set.woodNor,
    woodArm: set.woodArm,
    wallDiff: set.wallDiff,
    wallNor: set.wallNor,
    wallArm: set.wallArm,
  };
}

async function applyTextureTier(kind) {
  const tier = TIERS[state.tier];
  if (view.activeTextures && view.activeTextures.kind === kind) {
    state.textureTier = kind;
    for (const texture of view.activeTextures.list) setAnisotropy(texture, tier.anisotropy);
    return;
  }
  const token = ++view.textureSwapToken;
  const set = await loadTextureSet(kind);
  if (!set || token !== view.textureSwapToken) return;
  const previous = view.activeTextures;
  view.activeTextures = set;
  state.textureTier = kind;
  applyTextureSetToMaterials(set);
  if (previous && previous !== set) disposeTextureSet(previous);
  for (const texture of set.list) setAnisotropy(texture, tier.anisotropy);
}

function loadGltf(url) {
  return new Promise((resolve) => {
    new GLTFLoader().load(
      url,
      (gltf) => resolve(gltf),
      undefined,
      () => {
        note(`model failed: ${url.split('/').pop()}`);
        resolve(null);
      },
    );
  });
}

function loadEnvironment() {
  return new Promise((resolve) => {
    new RGBELoader().load(
      ENV_TEXTURE,
      (texture) => {
        texture.mapping = THREE.EquirectangularReflectionMapping;
        const pmrem = new THREE.PMREMGenerator(view.renderer);
        const target = pmrem.fromEquirectangular(texture);
        texture.dispose();
        pmrem.dispose();
        resolve(target.texture);
      },
      undefined,
      () => {
        note('HDRI failed to load');
        resolve(null);
      },
    );
  });
}

async function loadAssets(tierName) {
  const kind = TIERS[tierName].textures;
  const [set, env, person, clips, mannequin, chair] = await Promise.all([
    loadTextureSet(kind),
    loadEnvironment(),
    loadGltf(MODEL_ASSETS.person),
    loadGltf(MODEL_ASSETS.clips),
    loadGltf(MODEL_ASSETS.mannequin),
    loadGltf(MODEL_ASSETS.chair),
  ]);
  view.activeTextures = set;
  state.textureTier = kind;
  view.assets = {
    woodDiff: set.woodDiff,
    woodNor: set.woodNor,
    woodArm: set.woodArm,
    wallDiff: set.wallDiff,
    wallNor: set.wallNor,
    wallArm: set.wallArm,
    env,
    person,
    clips,
    mannequin,
    chair,
  };
  if (env) {
    view.scene.environment = env;
    view.envBytes = 6 * 1048576;
  } else {
    view.envBytes = 0;
  }
}

/* ---------- materials and the room ---------- */

function pbr({ map, normalMap, armMap, color = 0xffffff, normalScale = 1, envIntensity = 1 }) {
  const material = new THREE.MeshStandardMaterial({ color, roughness: 1, metalness: 0 });
  if (map) material.map = map;
  if (normalMap) {
    material.normalMap = normalMap;
    material.normalScale = new THREE.Vector2(normalScale, normalScale);
  }
  if (armMap) {
    material.aoMap = armMap;
    material.aoMapIntensity = 1;
    material.roughnessMap = armMap;
    material.metalnessMap = armMap;
    material.metalness = 1;
    material.roughness = 1;
  }
  material.envMapIntensity = envIntensity;
  return material;
}

function withUv2(geometry, su, sv) {
  const uv = geometry.attributes.uv;
  const values = new Float32Array(uv.count * 2);
  for (let index = 0; index < uv.count; index += 1) {
    values[index * 2] = uv.getX(index) * su;
    values[index * 2 + 1] = uv.getY(index) * sv;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(values, 2));
  geometry.setAttribute('uv2', new THREE.BufferAttribute(new Float32Array(values), 2));
  return geometry;
}

function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d'), width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = Math.min(view.maxAnisotropy || 4, TIERS[state.tier].anisotropy);
  view.canvasTextures.push(texture);
  view.textureRecords.push({ key: `canvas:${width}x${height}`, width, height, active: true, texture });
  return texture;
}

function buildRoom() {
  const scene = view.scene;
  const assets = view.assets;

  const floorMaterial = pbr({
    map: assets.woodDiff,
    normalMap: assets.woodNor,
    armMap: assets.woodArm,
    normalScale: 1.25,
    envIntensity: 0.85,
  });
  const floor = new THREE.Mesh(withUv2(new THREE.PlaneGeometry(ROOM.w, ROOM.d), ROOM.w / 2.2, ROOM.d / 2.2), floorMaterial);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  view.floorMaterial = floorMaterial;

  const wallMaterial = pbr({
    map: assets.wallDiff,
    normalMap: assets.wallNor,
    armMap: assets.wallArm,
    color: 0xc2c7cc,
    normalScale: 0.9,
    envIntensity: 0.6,
  });
  const back = new THREE.Mesh(withUv2(new THREE.PlaneGeometry(ROOM.w, ROOM.h), ROOM.w / 2.4, ROOM.h / 2.4), wallMaterial);
  back.position.set(0, ROOM.h / 2, -ROOM.d / 2);
  back.receiveShadow = true;
  scene.add(back);
  view.wallMaterials.push(wallMaterial);
  for (const side of [-1, 1]) {
    const sideMaterial = wallMaterial.clone();
    view.wallMaterials.push(sideMaterial);
    const wall = new THREE.Mesh(
      withUv2(new THREE.PlaneGeometry(ROOM.d, ROOM.h), ROOM.d / 2.4, ROOM.h / 2.4),
      sideMaterial,
    );
    wall.position.set(side * (ROOM.w / 2), ROOM.h / 2, 0);
    wall.rotation.y = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    wall.receiveShadow = true;
    scene.add(wall);
  }
  const ceiling = new THREE.Mesh(
    withUv2(new THREE.PlaneGeometry(ROOM.w, ROOM.d), ROOM.w / 2.2, ROOM.d / 2.2),
    new THREE.MeshStandardMaterial({ color: 0x5f6873, roughness: 0.9, metalness: 0.05, envMapIntensity: 0.3 }),
  );
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = ROOM.h;
  scene.add(ceiling);

  const trim = new THREE.MeshStandardMaterial({ color: 0x161b22, roughness: 0.45, metalness: 0.4, envMapIntensity: 0.8 });
  const skirt = 0.14;
  for (const [w, d, x, z] of [
    [ROOM.w, 0.05, 0, -ROOM.d / 2 + 0.03],
    [ROOM.w, 0.05, 0, ROOM.d / 2 - 0.03],
    [0.05, ROOM.d, -ROOM.w / 2 + 0.03, 0],
    [0.05, ROOM.d, ROOM.w / 2 - 0.03, 0],
  ]) {
    const board = new THREE.Mesh(new THREE.BoxGeometry(w, skirt, d), trim);
    board.position.set(x, skirt / 2, z);
    scene.add(board);
  }

  // The window: a night city on the back wall, the one bright thing in the room.
  const city = canvasTexture(1024, 512, (context, width, height) => {
    const sky = context.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#091425');
    sky.addColorStop(1, '#1d3f57');
    context.fillStyle = sky;
    context.fillRect(0, 0, width, height);
    let seed = 4211;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let index = 0; index < 40; index += 1) {
      const w = 22 + random() * 44;
      const h = 70 + random() * 290;
      const x = index * 26 - 18;
      context.fillStyle = '#050a12';
      context.fillRect(x, height - h, w, h);
      for (let row = 0; row < Math.floor(h / 18); row += 1) {
        for (let column = 0; column < Math.floor(w / 12); column += 1) {
          if (random() > 0.56) {
            context.fillStyle = random() > 0.4 ? 'rgba(245,165,36,0.85)' : 'rgba(160,200,255,0.7)';
            context.fillRect(x + 4 + column * 12, height - h + 8 + row * 18, 6, 9);
          }
        }
      }
    }
  });
  const windowPane = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.2), new THREE.MeshBasicMaterial({ map: city }));
  windowPane.position.set(0, 1.8, -ROOM.d / 2 + 0.04);
  scene.add(windowPane);
  const frame = new THREE.Mesh(new THREE.BoxGeometry(4.6, 2.4, 0.1), trim);
  frame.position.set(0, 1.8, -ROOM.d / 2 + 0.02);
  scene.add(frame);

  // Light panels and their lights: a soft office, warm against the night city.
  const panelMaterial = new THREE.MeshBasicMaterial({ color: 0xfff0d4 });
  for (const [x, z] of [[-3.2, -1.4], [3.2, -1.4], [0, 1.8]]) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.05, 0.36), panelMaterial);
    panel.position.set(x, ROOM.h - 0.08, z);
    scene.add(panel);
    const light = new THREE.PointLight(0xffe6bf, 9, 10, 2);
    light.position.set(x, ROOM.h - 0.4, z);
    scene.add(light);
    view.panelLights.push(light);
  }
  const sun = new THREE.DirectionalLight(0xffd7a3, 3.2);
  sun.position.set(-6.5, 4.6, -2.6);
  sun.target.position.set(0.8, 0.8, 1.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(TIERS[state.tier].shadow, TIERS[state.tier].shadow);
  sun.shadow.camera.left = -7;
  sun.shadow.camera.right = 7;
  sun.shadow.camera.top = 6;
  sun.shadow.camera.bottom = -4;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 20;
  sun.shadow.bias = -0.0006;
  sun.shadow.radius = 2;
  sun.shadow.camera.updateProjectionMatrix();
  scene.add(sun);
  scene.add(sun.target);
  view.sun = sun;
  scene.add(new THREE.HemisphereLight(0x9fc0ff, 0x141414, 0.35));

  // One desk: the same millwork as the r128 slice, against the window wall.
  const woodTop = pbr({
    map: assets.woodDiff,
    normalMap: assets.woodNor,
    armMap: assets.woodArm,
    color: 0x8d7048,
    envIntensity: 0.9,
  });
  view.woodMaterials.push(woodTop);
  const steel = new THREE.MeshStandardMaterial({ color: 0x1c222b, roughness: 0.3, metalness: 0.95, envMapIntensity: 1.1 });
  const group = new THREE.Group();
  group.position.set(0, 0, -2.5);
  const top = new THREE.Mesh(withUv2(new THREE.BoxGeometry(2.1, 0.07, 0.9), 2, 0.9), woodTop);
  top.position.y = 0.75;
  top.castShadow = true;
  top.receiveShadow = true;
  group.add(top);
  for (const side of [-1, 1]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.75, 0.82), steel);
    leg.position.set(side * 0.96, 0.375, 0);
    leg.castShadow = true;
    group.add(leg);
  }
  const screen = canvasTexture(512, 320, (context, width, height) => {
    context.fillStyle = '#08101a';
    context.fillRect(0, 0, width, height);
    const palette = ['#7dd3fc', '#f5a524', '#a7f3d0', '#f08bb4', '#c4b5fd'];
    for (let line = 0; line < 20; line += 1) {
      context.fillStyle = palette[line % palette.length];
      context.globalAlpha = 0.8;
      context.fillRect(20 + (line % 5) * 14, 34 + line * 13, 80 + ((line * 61) % 220), 5);
      context.globalAlpha = 1;
    }
  });
  const bezel = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.6, 0.04), new THREE.MeshStandardMaterial({ color: 0x0c1116, roughness: 0.5, metalness: 0.6 }));
  bezel.position.set(0, 1.32, -0.26);
  bezel.rotation.x = -0.06;
  bezel.castShadow = true;
  group.add(bezel);
  const monitor = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.54), new THREE.MeshBasicMaterial({ map: screen }));
  monitor.position.set(0, 1.32, -0.235);
  monitor.rotation.x = -0.06;
  group.add(monitor);
  const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.28, 12), steel);
  stand.position.set(0, 0.92, -0.24);
  group.add(stand);

  const chairGltf = assets.chair;
  if (chairGltf) {
    const box = new THREE.Box3().setFromObject(chairGltf.scene);
    const height = box.max.y - box.min.y || 1;
    const chairModel = chairGltf.scene.clone(true);
    chairModel.scale.setScalar(0.98 / height);
    chairModel.position.set(0.1, 0, 0.95);
    chairModel.rotation.y = Math.PI;
    chairModel.traverse((child) => {
      if (child.isMesh) {
        child.castShadow = true;
        child.receiveShadow = true;
      }
    });
    group.add(chairModel);
  }
  scene.add(group);
  view.desk = { x: 0, z: -2.5 };
}

/* ---------- the human ---------- */

function findBone(root, name) {
  let found = null;
  root.traverse((object) => {
    if (found || !object.isBone) return;
    if (String(object.name).toLowerCase().endsWith(name.toLowerCase())) found = object;
  });
  return found;
}

function firstSkinned(root) {
  let found = null;
  root.traverse((object) => {
    if (!found && object.isSkinnedMesh) found = object;
  });
  return found;
}

function dressModel(root, scaleTo = 1.7, tint = null) {
  const box = new THREE.Box3().setFromObject(root);
  const height = box.max.y - box.min.y || 1;
  root.scale.setScalar(scaleTo / height);
  root.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;
    child.frustumCulled = false;
    if (tint && child.material && child.material.color) {
      child.material = child.material.clone();
      child.material.color.setRGB(tint[0], tint[1], tint[2]);
    }
    if (child.material && 'envMapIntensity' in child.material) child.material.envMapIntensity = 0.9;
  });
  return root;
}

function makeCharacter({ root, clips, name, position, yaw = 0, height = 1.7, tint = null }) {
  const prepared = dressModel(root, height, tint);
  const holder = new THREE.Group();
  holder.add(prepared);
  holder.position.set(position.x, 0, position.z);
  holder.rotation.y = yaw;
  view.scene.add(holder);
  const mixer = new THREE.AnimationMixer(prepared);
  const actions = {};
  for (const clip of clips || []) actions[String(clip.name).toLowerCase()] = mixer.clipAction(clip);
  return { name, holder, root: prepared, mixer, actions, current: null, yaw, speed: 0, bones: {
    leftUpLeg: findBone(prepared, 'LeftUpLeg'),
    rightUpLeg: findBone(prepared, 'RightUpLeg'),
    leftLeg: findBone(prepared, 'LeftLeg'),
    rightLeg: findBone(prepared, 'RightLeg'),
    leftForeArm: findBone(prepared, 'LeftForeArm'),
    rightForeArm: findBone(prepared, 'RightForeArm'),
    spine2: findBone(prepared, 'Spine2'),
    head: findBone(prepared, 'Head'),
  } };
}

/** Put a clip made for one rig onto another: Idle / Walk / Run from the donor. */
function retargetFor(targetRoot, donorRoot, clips) {
  const target = firstSkinned(targetRoot);
  const source = firstSkinned(donorRoot);
  if (!target || !source) return [];
  // The two rigs are not in the same units: a track that carries the donor's
  // own scale would throw the person out of the room, so the heights decide
  // the scale the retarget is given.
  const targetBox = new THREE.Box3().setFromObject(targetRoot);
  const donorBox = new THREE.Box3().setFromObject(donorRoot);
  const targetHeight = targetBox.max.y - targetBox.min.y || 1;
  const donorHeight = donorBox.max.y - donorBox.min.y || 1;
  const scale = targetHeight / donorHeight;
  state.retargeted.push(`units: person ${targetHeight.toFixed(2)} · donor ${donorHeight.toFixed(2)} · scale ${scale.toFixed(4)}`);
  const options = { hip: 'mixamorigHips', scale, useFirstFramePosition: true, preserveMatrix: true, preservePosition: true };
  const out = [];
  for (const clip of clips || []) {
    const name = String(clip.name).toLowerCase();
    if (!['idle', 'walk', 'run'].some((key) => name.includes(key))) continue;
    try {
      const retargeted = SkeletonUtils.retargetClip(target, source, clip, options);
      // The clips carry the donor's own root movement; the person is driven by
      // this page's movement and holder, so only the rotations are kept.
      retargeted.tracks = retargeted.tracks.filter((track) => !track.name.endsWith('.position'));
      retargeted.name = clip.name;
      out.push(retargeted);
      state.retargeted.push(`${clip.name}: ${retargeted.tracks.length} tracks`);
    } catch (error) {
      note(`retarget ${clip.name}: ${error.message}`);
    }
  }
  return out;
}

function play(character, name, fade = 0.25) {
  const target = character.actions[name];
  if (!target) return;
  if (character.current === target) return;
  const previous = character.actions[character.current] || null;
  target.reset();
  target.enabled = true;
  target.setEffectiveWeight(1);
  target.play();
  if (previous && previous !== target) previous.crossFadeTo(target, fade, false);
  character.current = target;
}

function buildPeople() {
  const assets = view.assets;
  const human = assets.person;
  const donor = assets.clips;
  const clipsInDonor = donor ? donor.animations || [] : [];
  let clips = [];
  let character = 'none';

  if (human) {
    clips = retargetFor(human.scene, donor ? donor.scene : null, clipsInDonor);
    character = clips.length ? 'Michelle + retargeted clips' : 'Michelle (no clip)';
  }
  if (!human || !clips.length) {
    // The fallback that is known to work on both engines: the humanoid with its
    // own Idle / Walk / Run, so the prototype is never left without a person.
    const fallback = assets.mannequin;
    if (fallback) {
      clips = (fallback.animations || []).map((clip) => clip);
      character = 'Xbot (fallback)';
      const root = fallback.scene;
      const hero = makeCharacter({ root, clips, name: 'Founder', position: { x: 0.4, z: 0.6 }, yaw: Math.PI, height: 1.74 });
      view.hero = hero;
      state.character = character;
      state.clips = clips.map((clip) => clip.name);
      return;
    }
  }
  if (!human) return;

  const hero = makeCharacter({ root: human.scene, clips, name: 'Founder', position: { x: 0.4, z: 0.6 }, yaw: Math.PI, height: 1.7 });
  view.hero = hero;
  // A second person, dressed and placed elsewhere, with its own mixer.
  const clone = SkeletonUtils.clone(human.scene);
  const second = makeCharacter({
    root: clone,
    clips,
    name: 'Colleague',
    position: { x: -2.1, z: 1.3 },
    yaw: 1.1,
    height: 1.78,
    tint: [0.86, 0.92, 1.0],
  });
  view.workers.push(second);
  state.character = character;
  state.clips = clips.map((clip) => clip.name);
}

/* ---------- post processing ---------- */

const Vignette = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 } },
  vertexShader: `varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float time; varying vec2 vUv;
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      vec2 uv = vUv - 0.5;
      float vignette = smoothstep(0.92, 0.3, length(uv));
      color.rgb *= mix(0.68, 1.0, vignette);
      float grain = fract(sin(dot(vUv * (time + 1.0), vec2(12.9898, 78.233))) * 43758.5453);
      color.rgb += (grain - 0.5) * 0.02;
      gl_FragColor = color;
    }`,
};

/* ---------- post-processing pipelines ---------- */

function pipelinePasses() {
  return Object.keys(view.passes).filter((key) => view.passes[key] && view.passes[key].enabled !== false);
}

function disposePipeline() {
  if (view.composer) {
    for (const pass of view.composer.passes) {
      try {
        if (pass && typeof pass.dispose === 'function') pass.dispose();
      } catch {
        /* pass already released */
      }
    }
    try {
      if (typeof view.composer.dispose === 'function') view.composer.dispose();
    } catch {
      /* already released */
    }
  }
  view.composer = null;
  view.passes = {};
  view.pipelineName = 'direct';
}

function sizeComposer() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  if (!view.composer) return;
  view.composer.setPixelRatio(view.scale);
  view.composer.setSize(width, height);
  // SSAO, bloom and DOF work at the CSS resolution: the blur and AO passes
  // never pay for the device pixel ratio, only the colour pass does.
  if (view.passes.ssao) view.passes.ssao.setSize(width, height);
  if (view.passes.bloom) view.passes.bloom.setSize(width, height);
  if (view.passes.dof) view.passes.dof.setSize(width, height);
}

function buildPipeline(tier) {
  disposePipeline();
  // Half-float render targets are what the composer, bloom and SSAO need: when
  // the device cannot render to them the page falls back to the direct renderer
  // with ACES tone mapping on the canvas, never to a black frame.
  const useComposer = Boolean(tier.composer && view.caps && view.caps.halfFloat);
  if (!useComposer) {
    view.pipelineName = 'direct';
    return;
  }
  const width = window.innerWidth;
  const height = window.innerHeight;
  const composer = new EffectComposer(view.renderer);
  const renderPass = new RenderPass(view.scene, view.camera);
  const originalRender = renderPass.render.bind(renderPass);
  renderPass.render = (renderer, writeBuffer, readBuffer, deltaTime, maskActive) => {
    originalRender(renderer, writeBuffer, readBuffer, deltaTime, maskActive);
    view.metrics.mainCalls = renderer.info.render.calls;
    view.metrics.mainTriangles = renderer.info.render.triangles;
  };
  composer.addPass(renderPass);
  view.passes.render = renderPass;
  if (tier.ssao) {
    try {
      const ssao = new SSAOPass(view.scene, view.camera, width, height);
      ssao.kernelRadius = 8;
      ssao.minDistance = 0.0015;
      ssao.maxDistance = 0.05;
      composer.addPass(ssao);
      view.passes.ssao = ssao;
    } catch (error) {
      note(`SSAO: ${error.message}`);
    }
  }
  if (tier.bloom) {
    try {
      const bloom = new UnrealBloomPass(new THREE.Vector2(width, height), 0.32, 0.6, 0.9);
      composer.addPass(bloom);
      view.passes.bloom = bloom;
    } catch (error) {
      note(`Bloom: ${error.message}`);
    }
  }
  if (tier.dof && view.passes.ssao) {
    try {
      // The depth of field reads SSAO's own depth buffer instead of rendering
      // the scene a third time with a depth material.
      const dof = new DepthOfFieldPass({
        depthTexture: view.passes.ssao.normalRenderTarget.depthTexture,
        camera: view.camera,
        focus: 4.4,
        aperture: 0.00035,
        maxblur: 0.006,
      });
      composer.addPass(dof);
      view.passes.dof = dof;
    } catch (error) {
      note(`DOF: ${error.message}`);
    }
  }
  try {
    const vignette = new ShaderPass(Vignette);
    composer.addPass(vignette);
    view.passes.vignette = vignette;
  } catch (error) {
    note(`Vignette: ${error.message}`);
  }
  try {
    composer.addPass(new OutputPass());
  } catch (error) {
    note(`Output: ${error.message}`);
  }
  view.composer = composer;
  view.pipelineName = tier.ssao && view.passes.ssao && view.passes.dof ? 'composer-ultra' : 'composer-bloom';
  sizeComposer();
}

function estimateTextureMB() {
  let bytes = 0;
  for (const record of view.textureRecords) {
    if (!record || record.active === false) continue;
    bytes += record.width * record.height * 4 * (4 / 3);
  }
  bytes += view.envBytes || 0;
  return Math.round((bytes / 1048576) * 10) / 10;
}

function estimateRenderTargetMB() {
  if (!view.renderer) return 0;
  let bytes = 0;
  const tier = TIERS[state.tier];
  if (view.sun && tier.shadows && view.sun.shadow) {
    bytes += view.sun.shadow.mapSize.x * view.sun.shadow.mapSize.x * 4;
  }
  const composer = view.composer;
  if (composer) {
    const pixels = composer.renderTarget1.width * composer.renderTarget1.height;
    bytes += pixels * 8 * 2; // read and write HalfFloat buffers
    const add = (rt) => {
      if (rt && rt.width && rt.height) bytes += rt.width * rt.height * 8;
    };
    const bloom = view.passes.bloom;
    if (bloom) {
      add(bloom.renderTargetBright);
      for (const rt of bloom.renderTargetsHorizontal || []) add(rt);
      for (const rt of bloom.renderTargetsVertical || []) add(rt);
    }
    const ssao = view.passes.ssao;
    if (ssao) {
      add(ssao.normalRenderTarget);
      add(ssao.ssaoRenderTarget);
      add(ssao.blurRenderTarget);
      bytes += ssao.normalRenderTarget.width * ssao.normalRenderTarget.height * 4; // depth texture
    }
  }
  return Math.round((bytes / 1048576) * 10) / 10;
}

/* ---------- movement ---------- */

function clampToRoom(holder) {
  const margin = 0.45;
  holder.position.x = Math.max(-ROOM.w / 2 + margin, Math.min(ROOM.w / 2 - margin, holder.position.x));
  holder.position.z = Math.max(-ROOM.d / 2 + margin, Math.min(ROOM.d / 2 - margin, holder.position.z));
  const desk = view.desk;
  if (holder.position.x > desk.x - 1.1 && holder.position.x < desk.x + 1.1 && holder.position.z > desk.z - 0.55 && holder.position.z < desk.z + 0.55) {
    holder.position.z = desk.z + 0.55;
  }
}

function updateHero(dt) {
  const hero = view.hero;
  if (!hero) return;
  let forward = 0;
  let strafe = 0;
  if (view.keys.has('w') || view.keys.has('arrowup')) forward += 1;
  if (view.keys.has('s') || view.keys.has('arrowdown')) forward -= 1;
  if (view.keys.has('a') || view.keys.has('arrowleft')) strafe -= 1;
  if (view.keys.has('d') || view.keys.has('arrowright')) strafe += 1;
  const running = view.keys.has('shift');
  const length = Math.hypot(forward, strafe);
  const speed = length > 0.05 ? (running ? 3.3 : 1.6) : 0;
  if (speed > 0) {
    const norm = Math.min(1, length) / length;
    const yaw = view.orbit.yaw;
    const dirX = Math.sin(yaw) * forward * norm + Math.cos(yaw) * strafe * norm;
    const dirZ = Math.cos(yaw) * forward * norm - Math.sin(yaw) * strafe * norm;
    hero.holder.position.x += dirX * speed * dt;
    hero.holder.position.z += dirZ * speed * dt;
    clampToRoom(hero.holder);
    hero.yaw = Math.atan2(dirX, dirZ);
    hero.holder.rotation.y = hero.yaw;
    play(hero, running ? 'run' : 'walk');
  } else {
    play(hero, 'idle');
  }
  hero.speed = speed;
}

function updateColleague(dt, time) {
  const worker = view.workers[0];
  if (!worker) return;
  const target = { x: -2.6 + Math.sin(time * 0.24) * 1.5, z: 1.2 + Math.cos(time * 0.19) * 0.9 };
  const dx = target.x - worker.holder.position.x;
  const dz = target.z - worker.holder.position.z;
  const distance = Math.hypot(dx, dz);
  if (distance > 0.12) {
    const speed = 1.1;
    worker.holder.position.x += (dx / distance) * speed * dt;
    worker.holder.position.z += (dz / distance) * speed * dt;
    worker.yaw = Math.atan2(dx, dz);
    worker.holder.rotation.y = worker.yaw;
    play(worker, 'walk');
    worker.speed = speed;
  } else {
    play(worker, 'idle');
    worker.speed = 0;
  }
}

/**
 * The height of a skinned model in its bind pose is not the height it stands at
 * once it is posed, so the first posed frame is measured and the model is scaled
 * to the height a person really is.
 */
function fitHeight(character, target) {
  character.holder.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(character.root, true);
  const height = box.max.y - box.min.y;
  if (!Number.isFinite(height) || height < 0.2) return;
  const factor = target / height;
  if (factor > 0.25 && factor < 4) {
    character.root.scale.multiplyScalar(factor);
    state.retargeted.push(`fit: posed ${height.toFixed(2)} -> ${target.toFixed(2)} (x${factor.toFixed(2)})`);
  } else {
    state.retargeted.push(`fit: posed ${height.toFixed(2)}, left as it is`);
  }
}

function updateCamera(dt) {
  const orbit = view.orbit;
  const lerp = Math.min(1, dt * 9);
  orbit.yaw += (orbit.targetYaw - orbit.yaw) * lerp;
  orbit.pitch += (orbit.targetPitch - orbit.pitch) * lerp;
  orbit.distance += (orbit.targetDistance - orbit.distance) * lerp;
  const hero = view.hero;
  const focus = hero ? hero.holder.position : new THREE.Vector3(0, 0, 0);
  const target = new THREE.Vector3(focus.x, 1.4, focus.z);
  const cos = Math.cos(orbit.pitch);
  const wantedX = target.x - Math.sin(orbit.yaw) * cos * orbit.distance;
  const wantedZ = target.z - Math.cos(orbit.yaw) * cos * orbit.distance;
  view.camera.position.set(
    Math.max(-ROOM.w / 2 + 0.4, Math.min(ROOM.w / 2 - 0.4, wantedX)),
    Math.min(ROOM.h - 0.35, Math.max(0.6, target.y + Math.sin(orbit.pitch) * orbit.distance)),
    Math.max(-ROOM.d / 2 + 0.4, Math.min(ROOM.d / 2 - 0.4, wantedZ)),
  );
  view.camera.lookAt(target);
  if (view.passes.dof) view.passes.dof.uniforms.focus.value = view.camera.position.distanceTo(target);
}

function bindControls() {
  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(key)) {
      view.keys.add(key);
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', (event) => view.keys.delete(event.key.toLowerCase()));
  window.addEventListener('blur', () => view.keys.clear());
  const canvas = el.canvas;
  canvas.addEventListener('pointerdown', (event) => {
    view.drag = { id: event.pointerId, x: event.clientX, y: event.clientY };
    canvas.setPointerCapture?.(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!view.drag || view.drag.id !== event.pointerId) return;
    const dx = event.clientX - view.drag.x;
    const dy = event.clientY - view.drag.y;
    view.drag.x = event.clientX;
    view.drag.y = event.clientY;
    view.orbit.targetYaw -= dx * 0.006;
    view.orbit.targetPitch = Math.max(0.05, Math.min(1.05, view.orbit.targetPitch + dy * 0.004));
  });
  const release = (event) => {
    if (view.drag && view.drag.id === event.pointerId) view.drag = null;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      view.orbit.targetDistance = Math.max(2.2, Math.min(8.5, view.orbit.targetDistance * (1 + event.deltaY * 0.0012)));
    },
    { passive: false },
  );
}

/* ---------- the loop, the HUD and the diagnostics ---------- */

let lastFrame = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - (lastFrame || now)) / 1000, 0.05);
  lastFrame = now;
  if (document.hidden) return;
  view.clock += dt;

  updateHero(dt);
  updateColleague(dt, view.clock);
  if (view.hero) view.hero.mixer.update(dt);
  for (const worker of view.workers) worker.mixer.update(dt);
  // Once the pose is real, the person is measured and scaled to a real height.
  if (!view.fitted && view.clock > 0.15) {
    view.fitted = true;
    if (view.hero) fitHeight(view.hero, 1.72);
    for (const worker of view.workers) fitHeight(worker, 1.68);
  }
  updateCamera(dt);
  if (view.passes.vignette) view.passes.vignette.uniforms.time.value = view.clock;

  const info = view.renderer.info;
  info.autoReset = false;
  info.reset();
  view.metrics.mainCalls = 0;
  view.metrics.mainTriangles = 0;
  if (view.composer) {
    view.composer.render();
  } else {
    view.renderer.render(view.scene, view.camera);
    view.metrics.mainCalls = info.render.calls;
    view.metrics.mainTriangles = info.render.triangles;
  }
  view.metrics.frameCalls = info.render.calls;
  view.metrics.frameTriangles = info.render.triangles;

  if (dt > 0) {
    view.frames.push(dt * 1000);
    if (view.frames.length > 60) view.frames.shift();
  }
  if (now - view.lastHud > 500) {
    view.lastHud = now;
    const average = view.frames.length ? view.frames.reduce((total, value) => total + value, 0) / view.frames.length : 0;
    state.fps = average > 0 ? Math.round(1000 / average) : 0;
    el.fps.textContent = `${state.fps} fps`;
    renderStats();
    if (state.adaptive && !state.applyingTier && now - view.lastAdapt > 3000) {
      view.lastAdapt = now;
      if (state.fps && state.fps < 30 && state.tier !== 'low') {
        applyTier(state.tier === 'ultra' ? 'high' : 'low', true);
      }
    }
  }
}

function renderStats() {
  const tier = TIERS[state.tier];
  const info = view.renderer ? view.renderer.info : null;
  const target = view.composer
    ? `${view.composer.renderTarget1.width}×${view.composer.renderTarget1.height}`
    : `${el.canvas.width}×${el.canvas.height}`;
  const rows = [
    ['engine', 'three r160 (ES modules)'],
    ['character', state.character],
    ['clips', state.clips.join(', ') || 'none'],
    ['quality', `${tier.label}${state.adaptive ? ' (auto)' : ''}${state.fallback ? ` · ${state.fallback}` : ''}`],
    ['fps', String(state.fps)],
    ['draw calls', `${view.metrics.frameCalls} (main ${view.metrics.mainCalls})`],
    ['triangles', `${view.metrics.frameTriangles.toLocaleString()} (main ${view.metrics.mainTriangles.toLocaleString()})`],
    ['textures', info ? `${info.memory.textures} · ${estimateTextureMB().toFixed(1)} MB est` : '–'],
    ['texture set', state.textureTier],
    ['pipeline', view.pipelineName],
    ['ssao', view.passes.ssao && view.passes.ssao.enabled ? 'on' : 'off'],
    ['depth of field', view.passes.dof && view.passes.dof.enabled ? 'on' : 'off'],
    ['shadows', tier.shadows ? `${tier.shadow}² ${tier.shadowType}` : 'off'],
    ['pixel ratio', `${view.scale.toFixed(2)} · ${target}`],
    ['render targets', `${estimateRenderTargetMB().toFixed(1)} MB est`],
    ['gpu', view.gpu || 'unknown'],
  ];
  if (performance.memory) rows.push(['js heap', `${Math.round(performance.memory.usedJSHeapSize / 1048576)} MB`]);
  el.stats.innerHTML = rows.map(([key, value]) => `<dt>${key}</dt><dd>${value}</dd>`).join('');
  const people = [
    { name: 'Founder', state: view.hero && view.hero.speed > 2.6 ? 'running' : view.hero && view.hero.speed > 0.05 ? 'walking' : 'standing' },
    { name: 'Colleague', state: view.workers[0] && view.workers[0].speed > 0.05 ? 'walking' : 'standing' },
  ];
  state.people = people;
  el.people.innerHTML = people
    .map((person) => `<li><strong>${person.name}</strong> <span>${person.state}</span></li>`)
    .join('');
}

function statsSnapshot() {
  const tier = TIERS[state.tier];
  const info = view.renderer ? view.renderer.info : null;
  const composer = view.composer;
  return {
    engine: 'three r160',
    character: state.character,
    clips: state.clips,
    retargeted: state.retargeted,
    tier: state.tier,
    viewport: [window.innerWidth, window.innerHeight],
    adaptive: state.adaptive,
    fallback: state.fallback,
    pipeline: view.pipelineName,
    passes: pipelinePasses(),
    composer: Boolean(composer),
    composerTargetPx: composer ? [composer.renderTarget1.width, composer.renderTarget1.height] : null,
    canvasPx: view.renderer ? [el.canvas.width, el.canvas.height] : null,
    fps: state.fps,
    drawCalls: view.metrics.frameCalls,
    triangles: view.metrics.frameTriangles,
    callsMain: view.metrics.mainCalls,
    callsFrame: view.metrics.frameCalls,
    trisMain: view.metrics.mainTriangles,
    trisFrame: view.metrics.frameTriangles,
    textures: info ? info.memory.textures : 0,
    sceneTextures: view.textureRecords.filter((record) => record.active !== false).length + (view.envBytes ? 1 : 0),
    textureSet: state.textureTier,
    textureMemoryMBEst: estimateTextureMB(),
    renderTargetMBEst: estimateRenderTargetMB(),
    pixelRatio: view.scale,
    dprCap: tier.dpr,
    pixelBudgetMP: tier.pixelBudget,
    ssao: Boolean(view.passes.ssao && view.passes.ssao.enabled),
    dof: Boolean(view.passes.dof && view.passes.dof.enabled),
    bloom: Boolean(view.passes.bloom && view.passes.bloom.enabled),
    shadows: tier.shadows,
    shadowMap: tier.shadows ? tier.shadow : 0,
    shadowType: tier.shadows ? tier.shadowType : 'off',
    lights: {
      pointVisible: view.panelLights.filter((light) => light.visible).length,
      pointTotal: view.panelLights.length,
    },
    halfFloat: Boolean(view.caps && view.caps.halfFloat),
    capabilities: view.caps
      ? {
          webgl2: view.caps.webgl2,
          halfFloat: view.caps.halfFloat,
          colorBufferFloat: view.caps.colorBufferFloat,
          colorBufferHalfFloat: view.caps.colorBufferHalfFloat,
          maxTextureSize: view.caps.maxTextureSize,
          coarsePointer: view.caps.coarsePointer,
          hardwareConcurrency: view.caps.hardwareConcurrency,
          deviceMemory: view.caps.deviceMemory,
          dpr: view.caps.dpr,
        }
      : null,
    gpu: view.gpu,
    heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
    people: state.people.map((person) => `${person.name}: ${person.state}`),
    errors: state.errors,
  };
}

window.hqNext = {
  stats: statsSnapshot,
  setTier(name) {
    state.adaptive = false;
    return applyTier(name, true);
  },
};

function boot() {
  initRenderer();
  bindControls();
  el.quality.textContent = TIERS[state.tier].label;
  el.quality.addEventListener('click', () => {
    state.adaptive = false;
    const next = TIER_ORDER[(TIER_ORDER.indexOf(state.tier) + 1) % TIER_ORDER.length];
    applyTier(next, true);
  });
  el.loading.hidden = false;
  el.loadingText.textContent = `Loading the r160 engine, the human and the ${state.tier} lighting…`;
  loadAssets(state.tier)
    .then(() => {
      buildRoom();
      buildPeople();
      applyTierSettings(state.tier);
      if (view.hero) play(view.hero, 'idle');
      for (const worker of view.workers) play(worker, 'idle');
      state.ready = true;
      view.lastAdapt = performance.now();
      el.sub.textContent = `${state.character} · ${state.clips.length} clips`;
      el.loading.hidden = true;
      renderStats();
      requestAnimationFrame(frame);
    })
    .catch((error) => {
      note(String(error && error.message ? error.message : error));
      el.loadingText.textContent = `Could not start the prototype: ${String(error && error.message ? error.message : error)}`;
    });
}

boot();

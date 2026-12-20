/* ONE ROOM — Startup HQ, the vertical slice.
 *
 * One room of the permanent HQ, built to the standard a modern game is held to:
 * ready-made assets (Khronos models, Poly Haven PBR textures, a Poly Haven HDRI)
 * on a real three.js PBR pipeline — image-based lighting, ACES tone mapping,
 * bloom and a vignette — with a rigged founder the player walks as, and two
 * employees of their own.
 *
 * The architecture is ONE ROOM's: the room is a room of the same HQ, its people
 * are the mission's people when a mission exists (`/api/room/journal`), and the
 * same static server serves it. Nothing here invents company activity: an
 * employee without a task is shown as being in the room, not as working on one.
 */

const THREE = window.THREE;
const $ = (selector) => document.querySelector(selector);

const el = {
  canvas: $('#scene'),
  fps: $('#fps'),
  quality: $('#quality'),
  record: $('#record'),
  people: $('#people'),
  stats: $('#stats'),
  hint: $('#hint'),
  touch: $('#touch'),
  knob: $('#knob'),
  loading: $('#loading'),
  loadingText: $('#loading-text'),
  sub: $('#sub'),
};

const ROOM = { w: 13, d: 9, h: 3.4 };
const DESK_X = [-3.8, 0, 3.8];
const DESK_Z = -2.7;

const PROFILES = {
  ultra: {
    label: 'Ultra',
    dpr: 2,
    shadow: 2048,
    shadows: true,
    bloom: true,
    composer: true,
    aniso: 8,
    area: true,
    floor2k: true,
  },
  high: {
    label: 'High',
    dpr: 1.5,
    shadow: 1024,
    shadows: true,
    bloom: true,
    composer: true,
    aniso: 4,
    area: true,
    floor2k: true,
  },
  low: {
    label: 'Low',
    dpr: 1,
    shadow: 512,
    shadows: false,
    bloom: false,
    composer: false,
    aniso: 2,
    area: false,
    floor2k: false,
  },
};

const ASSETS = {
  woodDiff: '/room/assets/textures/wood_floor_diff_1k.jpg',
  woodNor: '/room/assets/textures/wood_floor_nor_gl_1k.jpg',
  woodArm: '/room/assets/textures/wood_floor_arm_1k.jpg',
  woodDiff2: '/room/assets/textures/wood_floor_diff_2k.jpg',
  woodNor2: '/room/assets/textures/wood_floor_nor_gl_2k.jpg',
  woodArm2: '/room/assets/textures/wood_floor_arm_2k.jpg',
  wallDiff: '/room/assets/textures/plaster_diff_1k.jpg',
  wallNor: '/room/assets/textures/plaster_nor_gl_1k.jpg',
  wallArm: '/room/assets/textures/plaster_arm_1k.jpg',
  env: '/room/assets/hdri/studio_small_09_1k.hdr',
  // The people: a human in casual clothes (Michelle), a humanoid (Xbot) and the
  // armoured Soldier, each a fallback for the one before it.
  person: '/room/assets/models/Michelle.glb',
  humanoid: '/room/assets/models/Xbot.glb',
  soldier: '/room/assets/models/Soldier.glb',
  chair: '/room/assets/models/SheenChair.glb',
  sofa: '/room/assets/models/GlamVelvetSofa.glb',
  lamp: '/room/assets/models/IridescenceLamp.glb',
};

const state = {
  profile: 'ultra',
  adaptive: true,
  fps: 0,
  drawCalls: 0,
  triangles: 0,
  textures: 0,
  people: [],
  errors: [],
  ready: false,
  recording: false,
  sitting: false,
};

const view = {
  renderer: null,
  scene: null,
  camera: null,
  composer: null,
  bloom: null,
  sun: null,
  maxAnisotropy: 4,
  maps: {},
  models: {},
  hero: null,
  npcs: [],
  keys: new Set(),
  orbit: { yaw: 2.55, pitch: 0.3, distance: 4.2, targetYaw: 2.55, targetPitch: 0.3, targetDistance: 4.2 },
  stick: { active: false, x: 0, y: 0, id: null },
  clock: 0,
  frameTimes: [],
  lastQualityCheck: 0,
};

function setError(message) {
  state.errors.push(String(message));
  if (el.sub) el.sub.textContent = String(message).slice(0, 120);
}

/* ---------- renderer ---------- */

function initRenderer() {
  const renderer = new THREE.WebGLRenderer({ canvas: el.canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  view.renderer = renderer;
  view.maxAnisotropy = Math.min(renderer.capabilities.getMaxAnisotropy ? renderer.capabilities.getMaxAnisotropy() : 4, 8);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x05070a);
  view.scene = scene;

  const camera = new THREE.PerspectiveCamera(52, window.innerWidth / window.innerHeight, 0.05, 120);
  camera.position.set(2.4, 2.4, 3.6);
  view.camera = camera;

  applyProfile(state.profile, true);
  window.addEventListener('resize', onResize);
  onResize();
}

function onResize() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  const profile = PROFILES[state.profile];
  if (view.renderer) {
    view.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.dpr));
    view.renderer.setSize(width, height, false);
  }
  if (view.camera) {
    view.camera.aspect = width / Math.max(height, 1);
    view.camera.updateProjectionMatrix();
  }
  if (view.composer) view.composer.setSize(width, height);
  if (view.bloom) view.bloom.setSize(width, height);
}

function applyProfile(name, quiet = false) {
  if (!PROFILES[name]) return;
  state.profile = name;
  const profile = PROFILES[name];
  if (!quiet) state.adaptive = false;
  if (el.quality) {
    el.quality.textContent = state.adaptive ? `${profile.label} · auto` : profile.label;
    el.quality.classList.toggle('on', name !== 'ultra');
  }
  if (!view.renderer) return;
  view.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, profile.dpr));
  view.renderer.shadowMap.enabled = profile.shadows;
  // The composer draws into a linear target and converts at its last pass. Without
  // it (the lowest tier) the canvas is drawn straight, so the renderer converts.
  view.renderer.outputEncoding = profile.composer ? THREE.LinearEncoding : THREE.sRGBEncoding;
  if (view.sun) {
    view.sun.castShadow = profile.shadows;
    useShadowSize(profile.shadow);
  }
  for (const entry of Object.values(view.maps)) {
    if (entry && entry.isTexture) entry.anisotropy = Math.min(view.maxAnisotropy, profile.aniso);
  }
  if (view.bloom) view.bloom.enabled = profile.bloom;
  // The area lights are the ceiling panels of the high tiers; a phone on the low
  // tier keeps the point lights and the environment only.
  for (const light of view.areaLights || []) light.visible = profile.area;
  // The floor keeps its 2K maps on the high tiers and its 1K maps on the low one.
  const floor = view.floorMaterial;
  if (floor) {
    const set = profile.floor2k
      ? [view.maps.woodDiff2, view.maps.woodNor2, view.maps.woodArm2]
      : [view.maps.woodDiff, view.maps.woodNor, view.maps.woodArm];
    if (floor.map !== set[0]) {
      floor.map = set[0];
      floor.normalMap = set[1];
      floor.aoMap = set[2];
      floor.roughnessMap = set[2];
      floor.metalnessMap = set[2];
      floor.needsUpdate = true;
    }
  }
  onResize();
}

function useShadowSize(size) {
  if (!view.sun) return;
  if (view.sun.shadow.mapSize.x === size) return;
  view.sun.shadow.mapSize.set(size, size);
  if (view.sun.shadow.map) {
    view.sun.shadow.map.dispose();
    view.sun.shadow.map = null;
  }
}

/* ---------- assets ---------- */

function loadTexture(url, srgb, fallbackColour) {
  return new Promise((resolve) => {
    new THREE.TextureLoader().load(
      url,
      (texture) => {
        texture.wrapS = THREE.RepeatWrapping;
        texture.wrapT = THREE.RepeatWrapping;
        texture.encoding = srgb ? THREE.sRGBEncoding : THREE.LinearEncoding;
        texture.anisotropy = Math.min(view.maxAnisotropy, PROFILES[state.profile].aniso);
        resolve(texture);
      },
      undefined,
      () => {
        setError(`texture failed: ${url.split('/').pop()}`);
        const canvas = document.createElement('canvas');
        canvas.width = 4;
        canvas.height = 4;
        const context = canvas.getContext('2d');
        context.fillStyle = fallbackColour || '#333';
        context.fillRect(0, 0, 4, 4);
        resolve(new THREE.CanvasTexture(canvas));
      },
    );
  });
}

function loadModel(url) {
  return new Promise((resolve) => {
    new THREE.GLTFLoader().load(
      url,
      (gltf) => resolve(gltf),
      undefined,
      () => {
        setError(`model failed: ${url.split('/').pop()}`);
        resolve(null);
      },
    );
  });
}

function loadEnvironment() {
  return new Promise((resolve) => {
    new THREE.RGBELoader()
      .setDataType(THREE.UnsignedByteType)
      .load(
        ASSETS.env,
        (texture) => {
          const pmrem = new THREE.PMREMGenerator(view.renderer);
          pmrem.compileEquirectangularShader();
          const target = pmrem.fromEquirectangular(texture);
          texture.dispose();
          pmrem.dispose();
          resolve(target.texture);
        },
        undefined,
        () => {
          setError('HDRI failed to load');
          resolve(null);
        },
      );
  });
}

async function loadAssets() {
  const [
    woodDiff,
    woodNor,
    woodArm,
    woodDiff2,
    woodNor2,
    woodArm2,
    wallDiff,
    wallNor,
    wallArm,
    env,
    person,
    humanoid,
    soldier,
    chair,
    sofa,
    lamp,
  ] = await Promise.all([
    loadTexture(ASSETS.woodDiff, true, '#5b4630'),
    loadTexture(ASSETS.woodNor, false, '#8080ff'),
    loadTexture(ASSETS.woodArm, false, '#c0c0ff'),
    loadTexture(ASSETS.woodDiff2, true, '#5b4630'),
    loadTexture(ASSETS.woodNor2, false, '#8080ff'),
    loadTexture(ASSETS.woodArm2, false, '#c0c0ff'),
    loadTexture(ASSETS.wallDiff, true, '#b9b6ae'),
    loadTexture(ASSETS.wallNor, false, '#8080ff'),
    loadTexture(ASSETS.wallArm, false, '#c0c0ff'),
    loadEnvironment(),
    loadModel(ASSETS.person),
    loadModel(ASSETS.humanoid),
    loadModel(ASSETS.soldier),
    loadModel(ASSETS.chair),
    loadModel(ASSETS.sofa),
    loadModel(ASSETS.lamp),
  ]);
  view.maps = { woodDiff, woodNor, woodArm, woodDiff2, woodNor2, woodArm2, wallDiff, wallNor, wallArm };
  view.models = { person, humanoid, soldier, chair, sofa, lamp, env };
  if (env) view.scene.environment = env;
  // The humanoid with real clips (Xbot, r128) is the character: Michelle.glb is
  // a newer file whose materials and missing walk clip r128 renders wrong. The
  // armoured Soldier stays as the last fallback so the room is never empty.
  const chosen = humanoid || person || soldier || null;
  view.models.character = chosen;
  view.models.characterName = humanoid ? 'Xbot' : person ? 'Michelle' : soldier ? 'Soldier' : 'none';
  view.models.clips = chosen ? (chosen.animations || []).map((clip) => clip.name) : [];
}

/* ---------- materials ---------- */

function tile(geometry, su, sv) {
  const uv = geometry.attributes.uv;
  if (!uv) return geometry;
  const values = new Float32Array(uv.count * 2);
  for (let index = 0; index < uv.count; index += 1) {
    values[index * 2] = uv.getX(index) * su;
    values[index * 2 + 1] = uv.getY(index) * sv;
  }
  geometry.setAttribute('uv', new THREE.BufferAttribute(values, 2));
  geometry.setAttribute('uv2', new THREE.BufferAttribute(new Float32Array(values), 2));
  return geometry;
}

function pbrMaterial({ map, normalMap, armMap, color = 0xffffff, roughness = 1, metalness = 0, normalScale = 1, envIntensity = 1 }) {
  const material = new THREE.MeshStandardMaterial({ color, roughness, metalness });
  if (map) material.map = map;
  if (normalMap) {
    material.normalMap = normalMap;
    material.normalScale = new THREE.Vector2(normalScale, normalScale);
  }
  if (armMap) {
    material.aoMap = armMap;
    material.aoMapIntensity = 0.9;
    material.roughnessMap = armMap;
    material.metalnessMap = armMap;
    material.metalness = 1;
    material.roughness = 1;
  }
  material.envMapIntensity = envIntensity;
  return material;
}

function canvasTexture(width, height, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  draw(context, width, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.encoding = THREE.sRGBEncoding;
  texture.anisotropy = Math.min(view.maxAnisotropy, 4);
  return texture;
}

/** A screen: a dark editor with coloured code, so the monitors carry real detail. */
function screenTexture(kind) {
  return canvasTexture(512, 320, (context, width, height) => {
    const background = context.createLinearGradient(0, 0, 0, height);
    background.addColorStop(0, kind === 'plan' ? '#0d1a2b' : '#0b0f17');
    background.addColorStop(1, kind === 'plan' ? '#081120' : '#05080d');
    context.fillStyle = background;
    context.fillRect(0, 0, width, height);
    context.fillStyle = 'rgba(255,255,255,0.06)';
    context.fillRect(0, 0, width, 26);
    ['#e5484d', '#f5a524', '#1fa6a0'].forEach((colour, index) => {
      context.fillStyle = colour;
      context.beginPath();
      context.arc(18 + index * 16, 13, 4.5, 0, Math.PI * 2);
      context.fill();
    });
    if (kind === 'plan') {
      context.fillStyle = '#e9eef6';
      context.font = '600 20px -apple-system, system-ui, sans-serif';
      context.fillText('Startup HQ', 22, 66);
      const rows = [
        ['strategy', 0.9, '#f5a524'],
        ['research', 0.7, '#5bc8c0'],
        ['product', 0.55, '#8fb8f5'],
        ['build', 0.85, '#7da7d9'],
        ['launch', 0.3, '#f08bb4'],
      ];
      rows.forEach(([label, value, colour], index) => {
        const y = 104 + index * 34;
        context.fillStyle = 'rgba(255,255,255,0.08)';
        context.fillRect(22, y, 400, 14);
        context.fillStyle = colour;
        context.fillRect(22, y, 400 * value, 14);
        context.fillStyle = 'rgba(233,238,246,0.75)';
        context.font = '13px -apple-system, system-ui, sans-serif';
        context.fillText(label, 430, y + 12);
      });
      return;
    }
    const palette = ['#7dd3fc', '#f5a524', '#a7f3d0', '#f08bb4', '#c4b5fd', '#93c5fd'];
    for (let line = 0; line < 22; line += 1) {
      const indent = [0, 2, 4, 6, 4, 2][line % 6] * 8 + 18;
      const width2 = 60 + ((line * 57) % 220);
      context.fillStyle = palette[line % palette.length];
      context.globalAlpha = 0.75;
      context.fillRect(indent, 44 + line * 12, width2, 5);
      context.globalAlpha = 1;
    }
  });
}

function windowTexture() {
  return canvasTexture(1024, 512, (context, width, height) => {
    const sky = context.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#091425');
    sky.addColorStop(0.55, '#123049');
    sky.addColorStop(1, '#1d3f57');
    context.fillStyle = sky;
    context.fillRect(0, 0, width, height);
    let seed = 9137;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2147483648;
      return seed / 2147483648;
    };
    for (let building = 0; building < 42; building += 1) {
      const w = 20 + random() * 46;
      const h = 60 + random() * 300;
      const x = building * 26 - 20;
      context.fillStyle = '#050a12';
      context.fillRect(x, height - h, w, h);
      for (let row = 0; row < Math.floor(h / 18); row += 1) {
        for (let column = 0; column < Math.floor(w / 12); column += 1) {
          if (random() > 0.55) {
            context.fillStyle = random() > 0.4 ? 'rgba(245,165,36,0.85)' : 'rgba(160,200,255,0.7)';
            context.fillRect(x + 4 + column * 12, height - h + 8 + row * 18, 6, 9);
          }
        }
      }
    }
    context.fillStyle = 'rgba(245,165,36,0.10)';
    context.fillRect(0, height - 90, width, 90);
  });
}

function whiteboardTexture() {
  return canvasTexture(1024, 640, (context, width, height) => {
    context.fillStyle = '#f3f0e8';
    context.fillRect(0, 0, width, height);
    context.fillStyle = '#18222e';
    context.font = '700 52px -apple-system, system-ui, sans-serif';
    context.fillText('STARTUP HQ', 48, 92);
    context.fillStyle = '#f5a524';
    context.fillRect(48, 112, 420, 6);
    context.fillStyle = '#2b3745';
    context.font = '34px -apple-system, system-ui, sans-serif';
    const lines = ['1. strategy', '2. product', '3. build', '4. launch', '5. grow'];
    lines.forEach((line, index) => context.fillText(line, 56, 200 + index * 62));
    context.strokeStyle = '#1fa6a0';
    context.lineWidth = 5;
    context.beginPath();
    context.moveTo(560, 470);
    context.lineTo(700, 380);
    context.lineTo(820, 430);
    context.lineTo(940, 300);
    context.stroke();
    context.fillStyle = 'rgba(24,34,46,0.5)';
    context.font = '24px -apple-system, system-ui, sans-serif';
    context.fillText('idea → company', 600, 560);
  });
}

/* ---------- the room ---------- */

function buildRoom() {
  const scene = view.scene;
  const wood = (su, sv) =>
    pbrMaterial({
      map: view.maps.woodDiff,
      normalMap: view.maps.woodNor,
      armMap: view.maps.woodArm,
      normalScale: 1.1,
      envIntensity: 0.8,
    });
  const plaster = pbrMaterial({
    map: view.maps.wallDiff,
    normalMap: view.maps.wallNor,
    armMap: view.maps.wallArm,
    color: 0xbfc4c9,
    normalScale: 0.8,
    envIntensity: 0.6,
  });

  const floorMaps = PROFILES[state.profile].floor2k
    ? { map: view.maps.woodDiff2, normalMap: view.maps.woodNor2, armMap: view.maps.woodArm2 }
    : { map: view.maps.woodDiff, normalMap: view.maps.woodNor, armMap: view.maps.woodArm };
  const floorMaterial = pbrMaterial({ ...floorMaps, normalScale: 1.2, envIntensity: 0.85 });
  const floor = new THREE.Mesh(tile(new THREE.PlaneGeometry(ROOM.w, ROOM.d), ROOM.w / 2.2, ROOM.d / 2.2), floorMaterial);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  floor.name = 'floor';
  scene.add(floor);
  view.floorMaterial = floorMaterial;

  const ceilingMaterial = pbrMaterial({ map: view.maps.wallDiff, armMap: view.maps.wallArm, color: 0x6f7783, envIntensity: 0.4 });
  const ceiling = new THREE.Mesh(tile(new THREE.PlaneGeometry(ROOM.w, ROOM.d), ROOM.w / 2.2, ROOM.d / 2.2), ceilingMaterial);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.y = ROOM.h;
  scene.add(ceiling);

  const back = new THREE.Mesh(tile(new THREE.PlaneGeometry(ROOM.w, ROOM.h), ROOM.w / 2.6, ROOM.h / 2.6), plaster);
  back.position.set(0, ROOM.h / 2, -ROOM.d / 2);
  back.receiveShadow = true;
  scene.add(back);

  const left = new THREE.Mesh(tile(new THREE.PlaneGeometry(ROOM.d, ROOM.h), ROOM.d / 2.6, ROOM.h / 2.6), plaster.clone());
  left.position.set(-ROOM.w / 2, ROOM.h / 2, 0);
  left.rotation.y = Math.PI / 2;
  left.receiveShadow = true;
  scene.add(left);

  const right = new THREE.Mesh(tile(new THREE.PlaneGeometry(ROOM.d, ROOM.h), ROOM.d / 2.6, ROOM.h / 2.6), plaster.clone());
  right.position.set(ROOM.w / 2, ROOM.h / 2, 0);
  right.rotation.y = -Math.PI / 2;
  right.receiveShadow = true;
  scene.add(right);

  // The glass wall with a doorway in the middle: the HQ continues behind it.
  const glass = new THREE.MeshPhysicalMaterial({
    color: 0xa9c9ff,
    roughness: 0.04,
    metalness: 0,
    transparent: true,
    opacity: 0.2,
    clearcoat: 1,
    clearcoatRoughness: 0.05,
    envMapIntensity: 1.6,
    side: THREE.DoubleSide,
  });
  const panelWidth = (ROOM.w - 1.8) / 2;
  for (const side of [-1, 1]) {
    const panel = new THREE.Mesh(new THREE.PlaneGeometry(panelWidth, ROOM.h), glass);
    panel.position.set(side * (panelWidth / 2 + 0.9), ROOM.h / 2, ROOM.d / 2);
    scene.add(panel);
    const frame = new THREE.Mesh(
      new THREE.BoxGeometry(panelWidth, 0.05, 0.06),
      new THREE.MeshStandardMaterial({ color: 0x1b222c, roughness: 0.35, metalness: 0.9 }),
    );
    frame.position.set(side * (panelWidth / 2 + 0.9), ROOM.h - 0.03, ROOM.d / 2);
    scene.add(frame);
  }
  for (const x of [-ROOM.w / 2 + 0.06, -0.9, 0.9, ROOM.w / 2 - 0.06]) {
    const mullion = new THREE.Mesh(
      new THREE.BoxGeometry(0.06, ROOM.h, 0.06),
      new THREE.MeshStandardMaterial({ color: 0x1b222c, roughness: 0.35, metalness: 0.9 }),
    );
    mullion.position.set(x, ROOM.h / 2, ROOM.d / 2);
    scene.add(mullion);
  }

  // What the glass looks into: the hall of the HQ beyond it, so the glass has
  // a room behind it instead of the void.
  const hall = new THREE.Mesh(
    new THREE.PlaneGeometry(ROOM.w, ROOM.h),
    new THREE.MeshBasicMaterial({ color: 0x1a2330 }),
  );
  hall.position.set(0, ROOM.h / 2, ROOM.d / 2 + 2.6);
  hall.rotation.y = Math.PI;
  scene.add(hall);
  for (const x of [-4.2, 0, 4.2]) {
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(2.4, 0.16, 0.1),
      new THREE.MeshBasicMaterial({ color: 0x2f4a63 }),
    );
    strip.position.set(x, 2.6, ROOM.d / 2 + 2.5);
    scene.add(strip);
  }

  // The window: a night city, the one thing that is brighter than the room.
  const windowMap = windowTexture();
  const windowPane = new THREE.Mesh(
    new THREE.PlaneGeometry(4.6, 2.3),
    new THREE.MeshBasicMaterial({ map: windowMap }),
  );
  windowPane.position.set(-ROOM.w / 2 + 0.02, 1.75, -0.4);
  windowPane.rotation.y = Math.PI / 2;
  scene.add(windowPane);
  const windowFrame = new THREE.Mesh(
    new THREE.BoxGeometry(0.08, 2.44, 4.74),
    new THREE.MeshStandardMaterial({ color: 0x151b24, roughness: 0.4, metalness: 0.8 }),
  );
  windowFrame.position.set(-ROOM.w / 2 + 0.05, 1.75, -0.4);
  scene.add(windowFrame);

  // The whiteboard on the other wall, with the plan written on it.
  const board = new THREE.Mesh(
    new THREE.PlaneGeometry(3.4, 2.1),
    new THREE.MeshStandardMaterial({ map: whiteboardTexture(), color: 0x9a9a9d, roughness: 0.8, metalness: 0.02, envMapIntensity: 0.5 }),
  );
  board.position.set(ROOM.w / 2 - 0.03, 1.65, -0.6);
  board.rotation.y = -Math.PI / 2;
  scene.add(board);

  // Light panels in the ceiling: real lights with visible fixtures.
  const glow = new THREE.MeshBasicMaterial({ color: 0xfff1d6 });
  const fixtures = [
    [-3.6, -2],
    [0, -2],
    [3.6, -2],
    [-2.4, 2.2],
    [2.4, 2.2],
  ];
  for (const [x, z] of fixtures) {
    const fixture = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.05, 0.34), glow);
    fixture.position.set(x, ROOM.h - 0.06, z);
    scene.add(fixture);
  }

  // Lighting: HDRI environment for reflections, a sun through the window with
  // shadows, warm panels, and a cool fill — cinematic, not flat.
  const sun = new THREE.DirectionalLight(0xffd9a8, 2.1);
  sun.position.set(-7, 5.2, -1.2);
  sun.target.position.set(1.5, 0.6, 1.4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(PROFILES[state.profile].shadow, PROFILES[state.profile].shadow);
  sun.shadow.camera.left = -7;
  sun.shadow.camera.right = 7;
  sun.shadow.camera.top = 6;
  sun.shadow.camera.bottom = -4;
  sun.shadow.camera.near = 0.5;
  sun.shadow.camera.far = 22;
  sun.shadow.bias = -0.0006;
  sun.shadow.radius = 2;
  sun.shadow.camera.updateProjectionMatrix();
  view.scene.add(sun);
  view.scene.add(sun.target);
  view.sun = sun;

  for (const [x, z] of fixtures) {
    const lamp = new THREE.PointLight(0xffe4b8, 0.55, 8.5, 2);
    lamp.position.set(x, ROOM.h - 0.3, z);
    view.scene.add(lamp);
  }

  const fill = new THREE.PointLight(0x8fc7ff, 0.7, 12, 2);
  fill.position.set(-4.6, 2.4, 3.2);
  view.scene.add(fill);

  const hemi = new THREE.HemisphereLight(0x9fc0ff, 0x1a1a1a, 0.18);
  view.scene.add(hemi);

  // A rug under the meeting corner, so the floor is not one flat plane.
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(3.6, 2.4),
    pbrMaterial({ map: view.maps.wallDiff, armMap: view.maps.wallArm, color: 0x2a3340, envIntensity: 0.35 }),
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(3.2, 0.02, 2.2);
  rug.receiveShadow = true;
  scene.add(rug);

  // --- architecture: the details that make a room read as a real one ---
  const trimMaterial = new THREE.MeshStandardMaterial({ color: 0x1a1f26, roughness: 0.5, metalness: 0.35, envMapIntensity: 0.7 });
  const panelMaterial = pbrMaterial({ map: view.maps.wallDiff, armMap: view.maps.wallArm, color: 0x3b4653, envIntensity: 0.4 });

  // Skirting along the four walls: a floor meets a wall at a shadow line.
  const skirt = 0.14;
  for (const [w, d, x, z] of [
    [ROOM.w, 0.05, 0, -ROOM.d / 2 + 0.03],
    [ROOM.w, 0.05, 0, ROOM.d / 2 - 0.03],
    [0.05, ROOM.d, -ROOM.w / 2 + 0.03, 0],
    [0.05, ROOM.d, ROOM.w / 2 - 0.03, 0],
  ]) {
    const board = new THREE.Mesh(new THREE.BoxGeometry(w, skirt, d), trimMaterial);
    board.position.set(x, skirt / 2, z);
    scene.add(board);
  }

  // A bulkhead and two ceiling beams: the ceiling is built, not one flat plane.
  const bulkhead = new THREE.Mesh(new THREE.BoxGeometry(ROOM.w, 0.3, 0.55), trimMaterial);
  bulkhead.position.set(0, ROOM.h - 0.16, -ROOM.d / 2 + 0.32);
  scene.add(bulkhead);
  for (const z of [-2.5, 0.7]) {
    const beam = new THREE.Mesh(new THREE.BoxGeometry(ROOM.w, 0.22, 0.28), trimMaterial);
    beam.position.set(0, ROOM.h - 0.12, z);
    scene.add(beam);
  }

  // Acoustic panels on the back wall behind the desks.
  for (let index = 0; index < 5; index += 1) {
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.92, 1.5, 0.05), panelMaterial);
    panel.position.set(-4.9 + index * 1.2, 2.15, -ROOM.d / 2 + 0.05);
    scene.add(onAddShadow(panel));
  }

  // The wall clock: a steel rim and a real face drawn on a canvas.
  const clockFace = canvasTexture(256, 256, (context, w, h) => {
    context.fillStyle = '#0d1218';
    context.beginPath();
    context.arc(w / 2, h / 2, w / 2 - 4, 0, Math.PI * 2);
    context.fill();
    context.strokeStyle = '#e9eef6';
    context.lineWidth = 4;
    for (let tick = 0; tick < 12; tick += 1) {
      const angle = (tick / 12) * Math.PI * 2;
      context.beginPath();
      context.moveTo(w / 2 + Math.cos(angle) * (w / 2 - 26), h / 2 + Math.sin(angle) * (h / 2 - 26));
      context.lineTo(w / 2 + Math.cos(angle) * (w / 2 - 15), h / 2 + Math.sin(angle) * (h / 2 - 15));
      context.stroke();
    }
    context.strokeStyle = '#f5a524';
    context.lineWidth = 7;
    context.beginPath();
    context.moveTo(w / 2, h / 2);
    context.lineTo(w / 2 + 42, h / 2 - 48);
    context.stroke();
    context.strokeStyle = '#e9eef6';
    context.lineWidth = 5;
    context.beginPath();
    context.moveTo(w / 2, h / 2);
    context.lineTo(w / 2 - 54, h / 2 - 10);
    context.stroke();
  });
  const clock = new THREE.Mesh(
    new THREE.CircleGeometry(0.36, 36),
    new THREE.MeshStandardMaterial({ map: clockFace, roughness: 0.45, metalness: 0.1 }),
  );
  clock.position.set(4.9, 2.5, -ROOM.d / 2 + 0.06);
  scene.add(clock);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.38, 0.03, 10, 40), trimMaterial);
  rim.position.copy(clock.position);
  scene.add(rim);

  // The shaft of city light that comes through the window.
  const shaft = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 4.4),
    new THREE.MeshBasicMaterial({
      map: canvasTexture(64, 256, (context, w, h) => {
        const gradient = context.createLinearGradient(0, 0, 0, h);
        gradient.addColorStop(0, 'rgba(255,214,150,0.55)');
        gradient.addColorStop(1, 'rgba(255,214,150,0)');
        context.fillStyle = gradient;
        context.fillRect(0, 0, w, h);
      }),
      transparent: true,
      opacity: 0.3,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  shaft.position.set(-4.1, 1.75, -0.4);
  shaft.rotation.y = Math.PI / 2.4;
  shaft.rotation.z = -0.26;
  scene.add(shaft);

  // Rectangular panel lights were tried and removed: in three.js r128 their shader
  // patch turned every glTF material in the room black. The ceiling lights are the
  // point lights above, which the same materials render correctly.
  view.areaLights = [];
}

/** Furniture the code builds still throws a shadow and takes one. */
function onAddShadow(object) {
  object.castShadow = true;
  object.receiveShadow = true;
  return object;
}

/* ---------- the desks ---------- */

function buildDesks() {
  const scene = view.scene;
  const woodTop = pbrMaterial({
    map: view.maps.woodDiff,
    normalMap: view.maps.woodNor,
    armMap: view.maps.woodArm,
    color: 0x9a7b53,
    normalScale: 1,
    envIntensity: 0.9,
  });
  const steel = new THREE.MeshStandardMaterial({ color: 0x20262f, roughness: 0.32, metalness: 0.95, envMapIntensity: 1.1 });
  const trim = new THREE.MeshStandardMaterial({ color: 0x0d1116, roughness: 0.5, metalness: 0.6 });

  const chair = view.models.chair;
  let chairScale = 1;
  if (chair) {
    const box = new THREE.Box3().setFromObject(chair.scene);
    const height = box.max.y - box.min.y || 1;
    chairScale = 0.98 / height;
  }
  const lampModel = view.models.lamp;
  let lampScale = 1;
  if (lampModel) {
    const box = new THREE.Box3().setFromObject(lampModel.scene);
    const height = box.max.y - box.min.y || 1;
    lampScale = 0.52 / height;
  }

  const screenPlan = screenTexture('plan');
  const screenCode = screenTexture('code');

  DESK_X.forEach((x, index) => {
    const group = new THREE.Group();
    group.position.set(x, 0, DESK_Z);

    const top = new THREE.Mesh(tile(new THREE.BoxGeometry(2, 0.07, 0.9), 2, 0.9), woodTop);
    top.position.y = 0.75;
    top.castShadow = true;
    top.receiveShadow = true;
    group.add(top);

    for (const side of [-1, 1]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.75, 0.82), steel);
      leg.position.set(side * 0.92, 0.375, 0);
      leg.castShadow = true;
      group.add(leg);
    }
    const rail = new THREE.Mesh(new THREE.BoxGeometry(1.84, 0.05, 0.05), steel);
    rail.position.set(0, 0.34, -0.38);
    group.add(rail);

    // The monitor: a stand, a frame, and an emissive screen that carries UI.
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.26, 12), trim);
    stand.position.set(0, 0.9, -0.24);
    group.add(stand);
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.02, 0.18), trim);
    foot.position.set(0, 0.79, -0.24);
    group.add(foot);
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.55, 0.04), trim);
    bezel.position.set(0, 1.28, -0.26);
    bezel.rotation.x = -0.06;
    bezel.castShadow = true;
    group.add(bezel);
    const screen = new THREE.Mesh(
      new THREE.PlaneGeometry(0.86, 0.49),
      new THREE.MeshBasicMaterial({ map: index === 1 ? screenPlan : screenCode, toneMapped: false }),
    );
    screen.position.set(0, 1.28, -0.235);
    screen.rotation.x = -0.06;
    group.add(screen);

    const keyboard = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.02, 0.2), trim);
    keyboard.position.set(0, 0.795, 0.06);
    group.add(keyboard);
    const mouse = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 10), trim);
    mouse.scale.set(1, 0.55, 1.5);
    mouse.position.set(0.45, 0.8, 0.06);
    group.add(mouse);

    if (chair) {
      const seat = chair.scene.clone(true);
      seat.scale.setScalar(chairScale);
      seat.position.set(0, 0, 0.92);
      seat.rotation.y = Math.PI;
      seat.traverse((child) => {
        if (child.isMesh) {
          child.castShadow = true;
          child.receiveShadow = true;
        }
      });
      group.add(seat);
    }
    if (lampModel && index < 2) {
      const deskLamp = lampModel.scene.clone(true);
      deskLamp.scale.setScalar(lampScale);
      deskLamp.position.set(index === 0 ? -0.78 : 0.78, 0.79, -0.3);
      deskLamp.traverse((child) => {
        if (child.isMesh) child.castShadow = true;
      });
      group.add(deskLamp);
      const lampLight = new THREE.PointLight(0xffc98a, 0.5, 2.6, 2);
      lampLight.position.set(index === 0 ? -0.78 : 0.78, 1.05, -0.24);
      group.add(lampLight);
    }

    // The shadow the desk leaves on the floor, so it sits there.
    group.add(contactShadow(2.5, 1.6, 0, -0.05, 0.42));
    scene.add(group);
  });

  buildLounge(chair, chairScale, lampModel, lampScale);
}

/** A soft dark patch: the shadow a piece of furniture leaves on the floor. */
function contactShadow(width, depth, x, z, strength = 0.35) {
  const texture = canvasTexture(128, 128, (context, w, h) => {
    const gradient = context.createRadialGradient(w / 2, h / 2, w * 0.05, w / 2, h / 2, w * 0.5);
    gradient.addColorStop(0, `rgba(0,0,0,${strength})`);
    gradient.addColorStop(1, 'rgba(0,0,0,0)');
    context.fillStyle = gradient;
    context.fillRect(0, 0, w, h);
  });
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(width, depth),
    new THREE.MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(x, 0.013, z);
  mesh.renderOrder = 1;
  return mesh;
}

/** The lounge corner: a sofa, a low table and a lamp — a second place to be. */
function buildLounge(chair, chairScale, lampModel, lampScale) {
  const scene = view.scene;
  const sofa = view.models.sofa;
  const loungeX = 3.4;
  const loungeZ = 2.7;

  if (sofa) {
    const box = new THREE.Box3().setFromObject(sofa.scene);
    const width = box.max.x - box.min.x || 1;
    const model = sofa.scene.clone(true);
    model.scale.setScalar(2.3 / width);
    model.position.set(loungeX, 0, loungeZ);
    model.rotation.y = Math.PI;
    model.traverse((child) => {
      if (!child.isMesh) return;
      child.castShadow = true;
      child.receiveShadow = true;
    });
    scene.add(model);
    scene.add(contactShadow(2.8, 1.7, loungeX, loungeZ, 0.4));
  }

  const wood = pbrMaterial({
    map: view.maps.woodDiff2,
    normalMap: view.maps.woodNor2,
    armMap: view.maps.woodArm2,
    color: 0x8a6f4c,
    envIntensity: 0.8,
  });
  const steel = new THREE.MeshStandardMaterial({ color: 0x1b212a, roughness: 0.3, metalness: 0.95, envMapIntensity: 1.1 });
  const tableZ = loungeZ - 1.2;

  const table = new THREE.Mesh(tile(new THREE.CylinderGeometry(0.46, 0.46, 0.05, 32), 1, 1), wood);
  table.position.set(loungeX, 0.42, tableZ);
  scene.add(onAddShadow(table));
  const tableLeg = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.42, 16), steel);
  tableLeg.position.set(loungeX, 0.21, tableZ);
  scene.add(tableLeg);
  const tableFoot = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.28, 0.02, 24), steel);
  tableFoot.position.set(loungeX, 0.01, tableZ);
  scene.add(tableFoot);

  const ceramic = new THREE.MeshStandardMaterial({ color: 0xe9eef6, roughness: 0.35, metalness: 0.05 });
  for (const offset of [-0.16, 0.12]) {
    const cup = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.035, 0.09, 20), ceramic);
    cup.position.set(loungeX + offset, 0.49, tableZ + offset * 0.4);
    scene.add(onAddShadow(cup));
  }
  const notebook = new THREE.Mesh(
    new THREE.BoxGeometry(0.2, 0.02, 0.28),
    new THREE.MeshStandardMaterial({ color: 0x25303c, roughness: 0.7 }),
  );
  notebook.position.set(loungeX - 0.24, 0.455, tableZ + 0.16);
  notebook.rotation.y = 0.3;
  scene.add(onAddShadow(notebook));
  scene.add(contactShadow(1.2, 1.2, loungeX, tableZ, 0.36));

  if (lampModel) {
    const floorLamp = lampModel.scene.clone(true);
    floorLamp.scale.setScalar(lampScale * 3.2);
    floorLamp.position.set(loungeX + 1.6, 0.82, loungeZ + 0.2);
    floorLamp.traverse((child) => {
      if (child.isMesh) child.castShadow = true;
    });
    scene.add(floorLamp);
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.82, 12), steel);
    stem.position.set(loungeX + 1.6, 0.41, loungeZ + 0.2);
    scene.add(stem);
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.22, 0.03, 20), steel);
    base.position.set(loungeX + 1.6, 0.015, loungeZ + 0.2);
    scene.add(base);
    const glow = new THREE.PointLight(0xffc98a, 0.9, 4.6, 2);
    glow.position.set(loungeX + 1.6, 1.45, loungeZ + 0.2);
    scene.add(glow);
  }

  if (chair && chairScale) {
    const side = chair.scene.clone(true);
    side.scale.setScalar(chairScale);
    side.position.set(loungeX - 1.95, 0, loungeZ - 0.15);
    side.rotation.y = 0.9;
    side.traverse((child) => {
      if (child.isMesh) child.castShadow = true;
    });
    scene.add(side);
    scene.add(contactShadow(1.1, 1.1, loungeX - 1.95, loungeZ - 0.15, 0.3));
  }
}

/* ---------- the people ---------- */

function findBone(root, name) {
  let found = null;
  root.traverse((object) => {
    if (found || !object.isBone) return;
    if (String(object.name).toLowerCase().endsWith(name.toLowerCase())) found = object;
  });
  return found;
}

function prepareModel(gltf) {
  let height = 1.8;
  const box = new THREE.Box3().setFromObject(gltf.scene);
  const size = box.max.y - box.min.y;
  if (Number.isFinite(size) && size > 0.1) height = size;
  const scale = 1.78 / height;
  gltf.scene.traverse((child) => {
    if (!child.isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;
    child.frustumCulled = false;
    if (child.material) {
      child.material.envMapIntensity = 0.9;
      if (child.material.roughness !== undefined) child.material.roughness = Math.min(1, child.material.roughness * 0.95 + 0.05);
    }
  });
  return scale;
}

function createCharacter({ root, scale, clips, name, isHero, height = 1.72, hairColour = null }) {
  const holder = new THREE.Group();
  // People are not one copy of the same body: the height differs a little, and
  // so do the hair and the badge they wear.
  root.scale.setScalar(scale * (height / 1.78));
  if (hairColour) {
    root.traverse((child) => {
      if (!child.isMesh || !child.material) return;
      if (!/hair|fringe|pony/i.test(String(child.name))) return;
      child.material = child.material.clone();
      if (child.material.color) child.material.color.setHex(hairColour);
      child.material.needsUpdate = true;
    });
  }
  holder.add(root);
  // The badge on the chest of the spine: every person in the room wears one.
  const chest = findBone(root, 'Spine2') || findBone(root, 'Spine');
  if (chest) {
    const badge = new THREE.Mesh(
      new THREE.BoxGeometry(0.07, 0.095, 0.008),
      new THREE.MeshStandardMaterial({
        color: isHero ? 0xf5a524 : 0x1fa6a0,
        emissive: isHero ? 0xf5a524 : 0x1fa6a0,
        emissiveIntensity: 0.22,
        roughness: 0.42,
        metalness: 0.15,
      }),
    );
    badge.position.set(0, 0.02, 0.14);
    badge.rotation.x = 0.08;
    chest.add(badge);
  }
  view.scene.add(holder);
  const mixer = new THREE.AnimationMixer(root);
  const actions = {};
  for (const clip of clips || []) actions[String(clip.name).toLowerCase()] = mixer.clipAction(clip);
  const character = {
    name,
    isHero,
    holder,
    root,
    mixer,
    actions,
    current: null,
    currentName: 'idle',
    // A model with no walk clip is still walked: its legs are posed by the gait
    // below, driven by the speed it is really moving at.
    procedural: !actions.walk,
    walkSpeed: 1.05 + Math.random() * 0.45,
    speed: 0,
    state: 'idle',
    sitting: false,
    seat: null,
    timer: 1.5,
    routeIndex: 0,
    yaw: 0,
    phase: Math.random() * 6,
    bones: {
      spine: findBone(root, 'Spine'),
      spine2: findBone(root, 'Spine2'),
      leftUpLeg: findBone(root, 'LeftUpLeg'),
      rightUpLeg: findBone(root, 'RightUpLeg'),
      leftLeg: findBone(root, 'LeftLeg'),
      rightLeg: findBone(root, 'RightLeg'),
      leftForeArm: findBone(root, 'LeftForeArm'),
      rightForeArm: findBone(root, 'RightForeArm'),
      leftArm: findBone(root, 'LeftArm'),
      rightArm: findBone(root, 'RightArm'),
      head: findBone(root, 'Head'),
      neck: findBone(root, 'Neck'),
    },
  };
  return character;
}

function playAction(character, name, fade = 0.22) {
  character.currentName = name;
  // A character with no clip of its own is posed by the gait and the sit pose.
  if (character.procedural) return;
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

/** The walk itself, when the model has no walk clip: a gait from the speed. */
function applyGait(character, time) {
  const bones = character.bones;
  const speed = character.speed || 0;
  if (character.sitting) return;
  if (!character.procedural) return;
  const moving = speed > 0.05;
  const stride = moving ? (speed > 2.6 ? 1 : 0.62) : 0;
  const phase = time * (speed > 2.6 ? 8.5 : 5.6) + character.phase;
  const swing = Math.sin(phase) * 0.62 * stride;
  const kneeLeft = Math.max(0, Math.cos(phase)) * 0.85 * stride;
  const kneeRight = Math.max(0, Math.cos(phase + Math.PI)) * 0.85 * stride;
  const breathe = Math.sin(time * 1.6 + character.phase) * 0.02;
  const set = (bone, x, y, z) => {
    if (!bone) return;
    bone.rotation.x = x;
    bone.rotation.y = y;
    bone.rotation.z = z;
  };
  if (!moving) {
    // A body at rest: arms down at the sides, breathing — never a T-pose.
    set(bones.leftArm, -0.04, 0, -1.2);
    set(bones.rightArm, -0.04, 0, 1.2);
    set(bones.leftForeArm, -0.22, 0.1, 0);
    set(bones.rightForeArm, -0.22, -0.1, 0);
    set(bones.leftUpLeg, 0, 0, 0.03);
    set(bones.rightUpLeg, 0, 0, -0.03);
    set(bones.leftLeg, 0, 0, 0);
    set(bones.rightLeg, 0, 0, 0);
    if (bones.spine2) bones.spine2.rotation.x = breathe;
    if (bones.head) bones.head.rotation.x = -breathe;
    return;
  }
  set(bones.leftUpLeg, swing, 0, 0.04);
  set(bones.rightUpLeg, -swing, 0, -0.04);
  set(bones.leftLeg, kneeLeft, 0, 0);
  set(bones.rightLeg, kneeRight, 0, 0);
  // The arms hang down and swing with the opposite leg, never out to the sides.
  set(bones.leftArm, -swing * 0.5, 0, -1.16);
  set(bones.rightArm, swing * 0.5, 0, 1.16);
  set(bones.leftForeArm, -0.28 - Math.max(0, swing) * 0.35, 0.1, 0);
  set(bones.rightForeArm, -0.28 - Math.max(0, -swing) * 0.35, -0.1, 0);
  if (bones.spine2) bones.spine2.rotation.x = breathe;
  if (bones.head) bones.head.rotation.x = -breathe;
}

function buildCharacters() {
  const model = view.models.character;
  if (!model) {
    setError('character model did not load');
    return;
  }
  const scale = prepareModel(model);
  const clips = model.animations || [];
  const hero = createCharacter({
    root: model.scene,
    scale,
    clips,
    name: 'Founder',
    isHero: true,
    height: 1.72,
  });
  hero.holder.position.set(0, 0, 0.5);
  hero.yaw = Math.PI;
  view.hero = hero;

  const routes = [
    [
      { x: DESK_X[0], z: DESK_Z + 0.75, sit: true },
      { x: -1.4, z: 0.6 },
      { x: 3.4, z: 0.9 },
      { x: 0.4, z: 1.1 },
    ],
    [
      { x: DESK_X[2], z: DESK_Z + 0.75, sit: true },
      { x: 2.2, z: 1.4 },
      { x: -3.4, z: 2.6 },
      { x: -1.2, z: -0.4 },
    ],
  ];
  const looks = [
    { height: 1.78, hairColour: 0x6b4a2c },
    { height: 1.66, hairColour: 0x241a14 },
  ];
  routes.forEach((route, index) => {
    const clone = THREE.SkeletonUtils ? THREE.SkeletonUtils.clone(model.scene) : model.scene.clone(true);
    const character = createCharacter({
      root: clone,
      scale,
      clips,
      name: `Employee ${index + 1}`,
      isHero: false,
      height: looks[index].height,
      hairColour: looks[index].hairColour,
    });
    character.route = route;
    character.holder.position.set(route[1].x, 0, route[1].z);
    character.state = 'walk';
    view.npcs.push(character);
  });
}

/** The seated pose: the character sits on the chair, not stands through it. */
function applySitPose(character, now) {
  const bones = character.bones;
  const typing = character.state === 'work';
  const sway = character.sitting && typing ? Math.sin(now * 0.006 + character.phase) * 0.14 : 0;
  const set = (bone, x, y, z) => {
    if (!bone) return;
    bone.rotation.x = x;
    bone.rotation.y = y;
    bone.rotation.z = z;
  };
  if (!character.sitting) return;
  set(bones.leftUpLeg, -1.42, 0.08, 0.1);
  set(bones.rightUpLeg, -1.42, -0.08, -0.1);
  set(bones.leftLeg, 1.5, 0, 0);
  set(bones.rightLeg, 1.5, 0, 0);
  set(bones.spine, 0.1, 0, 0);
  set(bones.leftForeArm, -0.95 + sway, 0.2, 0);
  set(bones.rightForeArm, -0.95 - sway, -0.2, 0);
  set(bones.head, 0.06 + sway * 0.4, 0, 0);
}

function sitDown(character, seat) {
  character.sitting = true;
  character.seat = seat;
  character.speed = 0;
  character.mixer.setTime(0);
  character.mixer.stopAllAction();
  character.current = null;
  character.holder.position.set(seat.x, 0, seat.z);
  character.holder.position.y = -0.44;
  character.yaw = Math.PI;
  character.holder.rotation.y = character.yaw;
}

function standUp(character) {
  character.sitting = false;
  character.seat = null;
  character.holder.position.y = 0;
  const bones = character.bones;
  for (const bone of Object.values(bones)) {
    if (bone) bone.rotation.set(0, 0, 0);
  }
  playAction(character, 'idle', 0.1);
}

/* ---------- movement ---------- */

const OBSTACLES = DESK_X.map((x) => ({ x0: x - 1.02, x1: x + 1.02, z0: DESK_Z - 0.5, z1: DESK_Z + 0.5 }));

function clampToRoom(position) {
  const margin = 0.45;
  position.x = Math.max(-ROOM.w / 2 + margin, Math.min(ROOM.w / 2 - margin, position.x));
  position.z = Math.max(-ROOM.d / 2 + margin, Math.min(ROOM.d / 2 - margin, position.z));
  for (const box of OBSTACLES) {
    if (position.x > box.x0 && position.x < box.x1 && position.z > box.z0 && position.z < box.z1) {
      const left = position.x - box.x0;
      const right = box.x1 - position.x;
      const front = position.z - box.z0;
      const back = box.z1 - position.z;
      const min = Math.min(left, right, front, back);
      if (min === left) position.x = box.x0;
      else if (min === right) position.x = box.x1;
      else if (min === front) position.z = box.z0;
      else position.z = box.z1;
    }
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
  forward += view.stick.y;
  strafe += view.stick.x;
  const running = view.keys.has('shift');

  if (hero.sitting) {
    if (Math.abs(forward) + Math.abs(strafe) < 0.05) return;
    standUp(hero);
  }

  const length = Math.hypot(forward, strafe);
  const speed = length > 0.05 ? (running ? 3.6 : 1.75) : 0;
  if (speed > 0) {
    const norm = Math.min(1, length) / length;
    const yaw = view.orbit.yaw;
    const dirX = Math.sin(yaw) * forward * norm + Math.cos(yaw) * strafe * norm;
    const dirZ = Math.cos(yaw) * forward * norm - Math.sin(yaw) * strafe * norm;
    hero.holder.position.x += dirX * speed * dt;
    hero.holder.position.z += dirZ * speed * dt;
    clampToRoom(hero.holder.position);
    const wanted = Math.atan2(dirX, dirZ);
    let diff = wanted - hero.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    hero.yaw += diff * Math.min(1, dt * 10);
    hero.holder.rotation.y = hero.yaw;
    hero.state = running ? 'run' : 'walk';
    playAction(hero, running ? 'run' : 'walk');
  } else {
    hero.state = 'idle';
    playAction(hero, 'idle');
  }
  hero.speed = speed;
}

function updateNpc(npc, dt, now) {
  npc.speed = 0;
  if (npc.sitting) {
    npc.timer -= dt;
    if (npc.timer <= 0) standUp(npc);
    return;
  }
  // Two employees who meet stop and talk: each faces the other and gestures.
  if (npc.state === 'talk') {
    npc.timer -= dt;
    const partner = view.npcs.find((other) => other !== npc);
    if (partner) {
      const dx = partner.holder.position.x - npc.holder.position.x;
      const dz = partner.holder.position.z - npc.holder.position.z;
      npc.yaw = Math.atan2(dx, dz);
      npc.holder.rotation.y = npc.yaw;
    }
    playAction(npc, 'idle');
    if (npc.timer <= 0) {
      npc.state = 'pause';
      npc.timer = 1.2;
    }
    return;
  }
  if (npc.state === 'approach') {
    const partner = view.npcs.find((other) => other !== npc);
    if (!partner || partner.sitting) {
      npc.state = 'pause';
      npc.timer = 1;
      return;
    }
    const dx = partner.holder.position.x - npc.holder.position.x;
    const dz = partner.holder.position.z - npc.holder.position.z;
    const distance = Math.hypot(dx, dz) || 1;
    if (distance < 1.05) {
      npc.state = 'talk';
      npc.timer = 5 + Math.random() * 5;
      return;
    }
    const speed = npc.walkSpeed || 1.15;
    npc.holder.position.x += (dx / distance) * speed * dt;
    npc.holder.position.z += (dz / distance) * speed * dt;
    npc.yaw = Math.atan2(dx, dz);
    npc.holder.rotation.y = npc.yaw;
    npc.speed = speed;
    npc.state = 'walk';
    playAction(npc, 'walk');
    return;
  }
  if (npc.state === 'pause') {
    npc.timer -= dt;
    playAction(npc, 'idle');
    // Someone passing turns a head: an employee at rest faces the founder.
    const hero = view.hero;
    if (hero) {
      const dx = hero.holder.position.x - npc.holder.position.x;
      const dz = hero.holder.position.z - npc.holder.position.z;
      if (Math.hypot(dx, dz) < 1.6) {
        npc.yaw = Math.atan2(dx, dz);
        npc.holder.rotation.y = npc.yaw;
      }
    }
    if (npc.timer <= 0) {
      const partner = view.npcs.find((other) => other !== npc);
      if (partner && !partner.sitting && partner.state !== 'talk' && Math.random() < 0.45) {
        npc.state = 'approach';
        return;
      }
      npc.routeIndex = (npc.routeIndex + 1) % npc.route.length;
      npc.state = 'walk';
    }
    return;
  }
  const target = npc.route[npc.routeIndex];
  const dx = target.x - npc.holder.position.x;
  const dz = target.z - npc.holder.position.z;
  const distance = Math.hypot(dx, dz);
  if (distance < 0.16) {
    if (target.sit) {
      sitDown(npc, { x: target.x, z: target.z - 0.02 });
      npc.state = 'work';
      npc.timer = 9 + Math.random() * 7;
      return;
    }
    npc.state = 'pause';
    npc.timer = 1.4 + Math.random() * 2.4;
    return;
  }
  const speed = npc.walkSpeed || 1.25;
  npc.holder.position.x += (dx / distance) * speed * dt;
  npc.holder.position.z += (dz / distance) * speed * dt;
  const wanted = Math.atan2(dx, dz);
  let diff = wanted - npc.yaw;
  while (diff > Math.PI) diff -= Math.PI * 2;
  while (diff < -Math.PI) diff += Math.PI * 2;
  npc.yaw += diff * Math.min(1, dt * 7);
  npc.holder.rotation.y = npc.yaw;
  npc.speed = speed;
  npc.state = 'walk';
  playAction(npc, 'walk');
}

/** Talking: one arm rises and the head moves, on top of the standing pose. */
function applyTalkPose(character, now) {
  if (character.sitting || character.state !== 'talk') return;
  const bones = character.bones;
  const wave = Math.sin(now * 0.0045 + character.phase);
  if (bones.rightArm) {
    bones.rightArm.rotation.x = -0.3;
    bones.rightArm.rotation.z = -0.45;
  }
  if (bones.rightForeArm) bones.rightForeArm.rotation.x = -1.15 - wave * 0.28;
  if (bones.leftArm) {
    bones.leftArm.rotation.x = -0.2;
    bones.leftArm.rotation.z = 0.5;
  }
  if (bones.leftForeArm) bones.leftForeArm.rotation.x = -0.85 + wave * 0.16;
  if (bones.head) bones.head.rotation.x = 0.05 + wave * 0.07;
  if (bones.spine2) bones.spine2.rotation.x = 0.04 + wave * 0.03;
}

/* ---------- camera and input ---------- */

function updateCamera(dt) {
  const orbit = view.orbit;
  const lerp = Math.min(1, dt * 9);
  orbit.yaw += (orbit.targetYaw - orbit.yaw) * lerp;
  orbit.pitch += (orbit.targetPitch - orbit.pitch) * lerp;
  orbit.distance += (orbit.targetDistance - orbit.distance) * lerp;

  const hero = view.hero;
  const focus = hero ? hero.holder.position : new THREE.Vector3(0, 0, 0);
  const height = hero ? (hero.sitting ? 0.95 : 1.32) : 1.4;
  const target = new THREE.Vector3(focus.x, height, focus.z);
  const distance = orbit.distance;
  const cosPitch = Math.cos(orbit.pitch);
  const wantedX = target.x - Math.sin(orbit.yaw) * cosPitch * distance;
  const wantedZ = target.z - Math.cos(orbit.yaw) * cosPitch * distance;
  // The camera stays in the room: the walls are not something to look through.
  view.camera.position.set(
    Math.max(-ROOM.w / 2 + 0.4, Math.min(ROOM.w / 2 - 0.4, wantedX)),
    Math.min(ROOM.h - 0.35, Math.max(0.55, target.y + Math.sin(orbit.pitch) * distance)),
    Math.max(-ROOM.d / 2 + 0.4, Math.min(ROOM.d / 2 - 0.4, wantedZ)),
  );
  view.camera.lookAt(target);
}

function toggleSit() {
  const hero = view.hero;
  if (!hero) return;
  if (hero.sitting) {
    standUp(hero);
    state.sitting = false;
    return;
  }
  let nearest = null;
  let best = 1.6;
  for (let index = 0; index < DESK_X.length; index += 1) {
    const seat = { x: DESK_X[index], z: DESK_Z + 0.92 };
    const distance = Math.hypot(hero.holder.position.x - seat.x, hero.holder.position.z - seat.z);
    if (distance < best) {
      best = distance;
      nearest = seat;
    }
  }
  if (!nearest) return;
  sitDown(hero, nearest);
  hero.state = 'work';
  state.sitting = true;
}

function initControls() {
  window.addEventListener('keydown', (event) => {
    const key = event.key.toLowerCase();
    if (key === 'e') toggleSit();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'shift'].includes(key)) {
      view.keys.add(key);
      event.preventDefault();
    }
  });
  window.addEventListener('keyup', (event) => {
    view.keys.delete(event.key.toLowerCase());
  });
  window.addEventListener('blur', () => view.keys.clear());

  const canvas = el.canvas;
  let dragId = null;
  let lastX = 0;
  let lastY = 0;
  canvas.addEventListener('pointerdown', (event) => {
    if (event.pointerType === 'touch' && event.clientX < window.innerWidth * 0.55 && event.clientY > window.innerHeight * 0.5) return;
    dragId = event.pointerId;
    lastX = event.clientX;
    lastY = event.clientY;
    canvas.setPointerCapture?.(event.pointerId);
  });
  canvas.addEventListener('pointermove', (event) => {
    if (dragId !== event.pointerId) return;
    const dx = event.clientX - lastX;
    const dy = event.clientY - lastY;
    lastX = event.clientX;
    lastY = event.clientY;
    view.orbit.targetYaw -= dx * 0.006;
    view.orbit.targetPitch = Math.max(0.05, Math.min(1.1, view.orbit.targetPitch + dy * 0.004));
  });
  const release = (event) => {
    if (dragId === event.pointerId) dragId = null;
  };
  canvas.addEventListener('pointerup', release);
  canvas.addEventListener('pointercancel', release);
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      view.orbit.targetDistance = Math.max(2.2, Math.min(9, view.orbit.targetDistance * (1 + event.deltaY * 0.0012)));
    },
    { passive: false },
  );

  // The thumbstick of a phone: the left half of the screen walks the founder.
  const pad = el.touch;
  const stick = view.stick;
  const move = (event) => {
    if (!stick.active || stick.id !== event.pointerId) return;
    const rect = pad.getBoundingClientRect();
    const dx = (event.clientX - (rect.left + rect.width / 2)) / (rect.width / 2);
    const dy = (event.clientY - (rect.top + rect.height / 2)) / (rect.height / 2);
    const limit = Math.hypot(dx, dy) > 1 ? 1 / Math.hypot(dx, dy) : 1;
    stick.x = dx * limit;
    stick.y = -dy * limit;
    el.knob.style.transform = `translate(${stick.x * 34}px, ${-stick.y * 34}px)`;
  };
  pad.addEventListener('pointerdown', (event) => {
    stick.active = true;
    stick.id = event.pointerId;
    pad.setPointerCapture?.(event.pointerId);
    move(event);
  });
  pad.addEventListener('pointermove', move);
  const dropStick = (event) => {
    if (stick.id !== event.pointerId) return;
    stick.active = false;
    stick.x = 0;
    stick.y = 0;
    el.knob.style.transform = 'translate(0, 0)';
  };
  pad.addEventListener('pointerup', dropStick);
  pad.addEventListener('pointercancel', dropStick);
}

/* ---------- post processing ---------- */

const VignetteShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, strength: { value: 0.85 } },
  vertexShader: `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform float strength;
    varying vec2 vUv;
    void main() {
      vec4 color = texture2D(tDiffuse, vUv);
      vec2 uv = vUv - 0.5;
      float vignette = smoothstep(0.9, 0.28, length(uv));
      color.rgb *= mix(0.62, 1.0, mix(1.0, vignette, strength));
      float grain = fract(sin(dot(vUv * (time + 1.0), vec2(12.9898, 78.233))) * 43758.5453);
      color.rgb += (grain - 0.5) * 0.022;
      gl_FragColor = color;
    }`,
};

function initPost() {
  if (!THREE.EffectComposer || !THREE.RenderPass || !THREE.UnrealBloomPass) {
    setError('post processing scripts did not load');
    return;
  }
  const composer = new THREE.EffectComposer(view.renderer);
  composer.addPass(new THREE.RenderPass(view.scene, view.camera));
  const bloom = new THREE.UnrealBloomPass(new THREE.Vector2(window.innerWidth, window.innerHeight), 0.3, 0.55, 0.9);
  composer.addPass(bloom);
  view.bloom = bloom;
  if (THREE.ShaderPass) {
    const vignette = new THREE.ShaderPass(VignetteShader);
    composer.addPass(vignette);
    view.vignette = vignette;
  }
  if (THREE.GammaCorrectionShader) composer.addPass(new THREE.ShaderPass(THREE.GammaCorrectionShader));
  view.composer = composer;
  composer.setSize(window.innerWidth, window.innerHeight);
}

/* ---------- the people of the real mission ---------- */

async function readPeople() {
  const rows = [
    { name: 'Founder', state: state.sitting ? 'at desk' : 'walking the room' },
    { name: 'Employee 1', state: 'in the room' },
    { name: 'Employee 2', state: 'in the room' },
  ];
  try {
    const list = await fetch('/api/missions').then((response) => response.json());
    const mission = (list.missions || [])[0];
    if (mission) {
      const payload = await fetch(`/api/room/world?mission=${encodeURIComponent(mission.id)}`).then((response) => response.json());
      const actors = (payload.world && payload.world.actors) || [];
      const staff = actors.filter((actor) => actor.id.startsWith('chief_') || actor.taskId);
      staff.slice(0, 2).forEach((actor, index) => {
        if (rows[index + 1]) rows[index + 1] = { name: actor.name, state: `${actor.state}${actor.taskStatus ? ` · ${actor.taskStatus}` : ''}` };
      });
      if (el.sub) el.sub.textContent = `${mission.title.slice(0, 40)} · ${actors.length} in the HQ`;
    } else if (el.sub) {
      el.sub.textContent = 'vertical slice · no mission running';
    }
  } catch {
    if (el.sub) el.sub.textContent = 'vertical slice · offline';
  }
  state.people = rows;
  if (el.people) {
    el.people.innerHTML = rows
      .map((person) => `<li><strong></strong> <span></span></li>`)
      .join('');
    const items = el.people.querySelectorAll('li');
    rows.forEach((person, index) => {
      const item = items[index];
      if (!item) return;
      item.children[0].textContent = person.name;
      item.children[1].textContent = person.state;
    });
  }
}

/* ---------- the loop ---------- */

let lastFrame = 0;

function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min((now - (lastFrame || now)) / 1000, 0.05);
  lastFrame = now;
  view.clock += dt;

  if (view.hero) {
    updateHero(dt);
    view.hero.mixer.update(dt);
    // The pose comes after the clip: the gait and the seated pose sit on top of
    // what the clip animated, so a model with no walk clip still walks.
    applyGait(view.hero, view.clock);
    applySitPose(view.hero, now);
  }
  for (const npc of view.npcs) {
    updateNpc(npc, dt, now);
    npc.mixer.update(dt);
    applyGait(npc, view.clock);
    applySitPose(npc, now);
    applyTalkPose(npc, now);
  }
  updateCamera(dt);

  if (view.vignette) view.vignette.uniforms.time.value = view.clock;
  if (view.composer && PROFILES[state.profile].composer) view.composer.render();
  else if (view.renderer) view.renderer.render(view.scene, view.camera);

  measure(now, dt);
}

function measure(now, dt) {
  if (dt > 0) {
    view.frameTimes.push(dt * 1000);
    if (view.frameTimes.length > 60) view.frameTimes.shift();
  }
  if (now - (view.lastHud || 0) < 500) return;
  view.lastHud = now;
  const times = view.frameTimes;
  const average = times.length ? times.reduce((total, value) => total + value, 0) / times.length : 0;
  state.fps = average > 0 ? Math.round(1000 / average) : 0;
  const info = view.renderer ? view.renderer.info : null;
  state.drawCalls = info ? info.render.calls : 0;
  state.triangles = info ? info.render.triangles : 0;
  state.textures = info ? info.memory.textures : 0;
  if (el.fps) el.fps.textContent = `${state.fps} fps`;
  renderStats();
  adapt(now);
}

function adapt(now) {
  if (!state.adaptive) return;
  if (now - (view.lastAdapt || 0) < 3000) return;
  view.lastAdapt = now;
  if (state.fps && state.fps < 34 && state.profile !== 'low') {
    applyProfile(state.profile === 'ultra' ? 'high' : 'low', true);
  }
}

function renderStats() {
  if (!el.stats) return;
  const profile = PROFILES[state.profile];
  const rows = [
    ['quality', `${profile.label}${state.adaptive ? ' (auto)' : ''}`],
    ['fps', String(state.fps)],
    ['draw calls', String(state.drawCalls)],
    ['triangles', state.triangles.toLocaleString()],
    ['textures', String(state.textures)],
    ['shadows', profile.shadows ? `${profile.shadow}² PCF soft` : 'off'],
    ['bloom', profile.bloom ? 'on' : 'off'],
    ['pixel ratio', String(Math.min(window.devicePixelRatio || 1, profile.dpr))],
  ];
  if (performance.memory) rows.push(['js heap', `${Math.round(performance.memory.usedJSHeapSize / 1048576)} MB`]);
  el.stats.innerHTML = rows.map(([key, value]) => `<dt>${key}</dt><dd>${value}</dd>`).join('');
}

/* ---------- recording and controls of the interface ---------- */

function record() {
  if (state.recording) return;
  if (!el.canvas.captureStream || !window.MediaRecorder) {
    if (el.sub) el.sub.textContent = 'recording is not available in this browser';
    return;
  }
  try {
    const stream = el.canvas.captureStream(30);
    const chunks = [];
    const recorder = new MediaRecorder(stream, { mimeType: 'video/webm' });
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size) chunks.push(event.data);
    };
    recorder.onstop = () => {
      state.recording = false;
      if (el.record) el.record.textContent = 'Record 6 s';
      const blob = new Blob(chunks, { type: 'video/webm' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'one-room-startup-hq.webm';
      document.body.appendChild(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 4000);
    };
    recorder.start();
    state.recording = true;
    if (el.record) el.record.textContent = 'Recording…';
    setTimeout(() => recorder.stop(), 6000);
  } catch (error) {
    setError(`recording failed: ${error.message}`);
  }
}

function bindInterface() {
  el.quality.addEventListener('click', () => {
    const order = ['ultra', 'high', 'low'];
    const next = order[(order.indexOf(state.profile) + 1) % order.length];
    state.adaptive = false;
    applyProfile(next, true);
    renderStats();
  });
  el.record.addEventListener('click', record);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) view.keys.clear();
  });
}

window.startupHq = {
  stats() {
    const profile = PROFILES[state.profile];
    return {
      fps: state.fps,
      profile: state.profile,
      adaptive: state.adaptive,
      drawCalls: state.drawCalls,
      triangles: state.triangles,
      textures: state.textures,
      shadows: profile.shadows,
      shadowMap: profile.shadows ? profile.shadow : 0,
      pixelRatio: Math.min(window.devicePixelRatio || 1, profile.dpr),
      heapMB: performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : null,
      people: state.people.map((person) => `${person.name}: ${person.state}`),
      sitting: state.sitting,
      character: view.models.characterName || null,
      clips: view.models.clips || [],
      floorMaps: PROFILES[state.profile].floor2k ? '2K' : '1K',
      areaLights: (view.areaLights || []).filter((light) => light.visible).length,
      gpu: (() => {
        try {
          const gl = view.renderer.getContext();
          const info = gl.getExtension('WEBGL_debug_renderer_info');
          return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
        } catch {
          return null;
        }
      })(),
      errors: state.errors,
    };
  },
  toggleSit,
  record,
  setProfile(name) {
    state.adaptive = false;
    applyProfile(name, true);
  },
};

/* ---------- boot ---------- */

function showLoading(text) {
  if (el.loadingText) el.loadingText.textContent = text;
  if (el.loading) el.loading.hidden = false;
}

function hideLoading() {
  if (el.loading) el.loading.hidden = true;
}

async function boot() {
  if (!THREE || !THREE.WebGLRenderer) throw new Error('Three.js did not load');
  bindInterface();
  initRenderer();
  showLoading('Loading textures, HDRI, models and lighting…');
  await loadAssets();
  buildRoom();
  buildDesks();
  buildCharacters();
  initPost();
  initControls();
  await readPeople();
  renderStats();
  hideLoading();
  state.ready = true;
  requestAnimationFrame(frame);
}

boot().catch((error) => {
  setError(String(error && error.message ? error.message : error));
  showLoading(`Could not start the slice: ${String(error && error.message ? error.message : error)}`);
});

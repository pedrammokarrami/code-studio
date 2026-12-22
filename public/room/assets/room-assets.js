/* Startup Campus — room-specific 3D equipment.
 *
 * The thirteen rooms already have the common desk, monitor, chair, lamp, plant,
 * whiteboard and glazing built by world.js. This module adds the equipment
 * station that each room was missing: one real, room-specific object in the free
 * outer corner opposite the plant and the whiteboard. It never edits the common
 * world, its lighting, its shadows or the performance budgets.
 *
 * All geometry is procedural and created in this repository; no external asset is
 * downloaded here. The builder accepts THREE from the caller so `node:test` can
 * check the data and the placement without a browser.
 */

export const ASSET_LICENSES = [
  {
    id: 'startup-campus-procedural',
    name: 'Startup Campus procedural equipment',
    licence: 'Same licence as this repository (original work)',
    source: 'authored in public/room/assets/room-assets.js',
    files: 'all meshes built by buildRoomAssets: boxes, cylinders and cones',
  },
];

const LICENCE = ASSET_LICENSES[0].id;

/**
 * One equipment station per room, in the same order as DEPARTMENTS. `recipe`
 * names the real object built in the free outer corner; `lod` states which
 * parts are kept at each tier. Positions are derived from the room layout, so
 * the station stays beside the outer wall and opposite the plant.
 */
export const ROOM_ASSETS = Object.freeze([
  {
    id: 'strategy-decision-table',
    room: 'strategy',
    label: 'Decision table',
    labelFa: 'میز تصمیم‌گیری',
    kind: 'table',
    recipe: 'table',
    description: 'A round leadership table with two stools, a decision screen and an accent card.',
    lod: { high: 7, medium: 7, low: 3 },
    licence: LICENCE,
  },
  {
    id: 'research-source-shelf',
    room: 'research',
    label: 'Source shelf',
    labelFa: 'قفسهٔ منابع',
    kind: 'shelf',
    recipe: 'shelf',
    description: 'A source cabinet with bound research files and a source monitor on top.',
    lod: { high: 6, medium: 6, low: 3 },
    licence: LICENCE,
  },
  {
    id: 'product-prototype-bench',
    room: 'product',
    label: 'Prototype bench',
    labelFa: 'میز نمونه‌سازی',
    kind: 'bench',
    recipe: 'bench',
    description: 'A prototype bench with a 3D printer, its glowing window and a build monitor.',
    lod: { high: 7, medium: 7, low: 4 },
    licence: LICENCE,
  },
  {
    id: 'engineering-build-rack',
    room: 'engineering',
    label: 'Build rack',
    labelFa: 'رک ساخت',
    kind: 'rack',
    recipe: 'rack',
    description: 'A build rack with status LEDs and a live build monitor.',
    lod: { high: 6, medium: 6, low: 3 },
    licence: LICENCE,
  },
  {
    id: 'design-drafting-table',
    room: 'design',
    label: 'Drafting table',
    labelFa: 'میز طراحی',
    kind: 'easel',
    recipe: 'easel',
    description: 'A drafting table with a tablet and an accent tool tray.',
    lod: { high: 6, medium: 6, low: 3 },
    licence: LICENCE,
  },
  {
    id: 'marketing-campaign-camera',
    room: 'marketing',
    label: 'Campaign camera',
    labelFa: 'دوربین کمپین',
    kind: 'camera',
    recipe: 'camera',
    description: 'A camera on a tripod beside a campaign display panel.',
    lod: { high: 7, medium: 7, low: 4 },
    licence: LICENCE,
  },
  {
    id: 'sales-crm-terminal',
    room: 'sales',
    label: 'CRM terminal',
    labelFa: 'پایانهٔ CRM',
    kind: 'terminal',
    recipe: 'terminal',
    description: 'A small CRM desk with a monitor, a phone and a keyboard.',
    lod: { high: 7, medium: 7, low: 4 },
    licence: LICENCE,
  },
  {
    id: 'finance-ledger-cabinet',
    room: 'finance',
    label: 'Ledger cabinet',
    labelFa: 'کمد دفاتر',
    kind: 'cabinet',
    recipe: 'cabinet',
    description: 'A ledger cabinet with accent handles and bound ledger binders.',
    lod: { high: 6, medium: 6, low: 3 },
    licence: LICENCE,
  },
  {
    id: 'legal-filing-cabinet',
    room: 'legal',
    label: 'Filing cabinet',
    labelFa: 'کمد بایگانی',
    kind: 'cabinet',
    recipe: 'cabinet',
    description: 'A policy filing cabinet with accent handles and policy binders.',
    lod: { high: 6, medium: 6, low: 3 },
    licence: LICENCE,
  },
  {
    id: 'support-headset-station',
    room: 'support',
    label: 'Headset station',
    labelFa: 'ایستگاه هدست',
    kind: 'station',
    recipe: 'station',
    description: 'A help-desk station with a monitor, headset and reply keyboard.',
    lod: { high: 7, medium: 7, low: 4 },
    licence: LICENCE,
  },
  {
    id: 'operations-planning-stand',
    room: 'operations',
    label: 'Planning stand',
    labelFa: 'پایهٔ برنامه‌ریزی',
    kind: 'stand',
    recipe: 'stand',
    description: 'A planning stand with a Kanban board and real accent cards.',
    lod: { high: 7, medium: 7, low: 3 },
    licence: LICENCE,
  },
  {
    id: 'creative-studio-softbox',
    room: 'creative',
    label: 'Studio softbox',
    labelFa: 'سافت‌باکس استودیو',
    kind: 'softbox',
    recipe: 'softbox',
    description: 'A studio light stand with an glowing softbox and camera mount.',
    lod: { high: 6, medium: 6, low: 3 },
    licence: LICENCE,
  },
  {
    id: 'data-data-rack',
    room: 'data',
    label: 'Data rack',
    labelFa: 'رک داده',
    kind: 'rack',
    recipe: 'rack',
    description: 'A data rack with status LEDs and a metrics chart display.',
    lod: { high: 6, medium: 6, low: 3 },
    licence: LICENCE,
  },
]);

const STATION_DEPTH = 0.62;

/** The real equipment of one room, or null when it has none. */
export function assetForRoom(roomId) {
  return ROOM_ASSETS.find((asset) => asset.room === roomId) || null;
}

/** The level of detail to draw at a distance and on a quality tier. */
export function assetLod(asset, { distance = 0, quality = 'high' } = {}) {
  if (!asset) return 'low';
  if (quality === 'low') return 'low';
  if (distance > 18) return 'low';
  if (distance > 9 || quality === 'medium') return asset.lod?.medium ? 'medium' : 'high';
  return 'high';
}

/**
 * Where the equipment station stands: the free outer corner opposite the plant
 * and whiteboard, beside the outer wall, clear of the three desks and the head.
 */
export function stationPosition(room) {
  const north = room.side === 'north';
  const back = north ? -1 : 1;
  const freeSide = north ? 1 : -1;
  const x = room.x + freeSide * (room.w / 2 - 0.74);
  const z = room.z + back * (room.d / 2 - 0.72);
  return {
    x: Number(x.toFixed(3)),
    y: 0,
    z: Number(z.toFixed(3)),
    inward: -back,
    freeSide,
    back,
  };
}

/** The manifest the room inspector and the licence record read. */
export function assetManifest() {
  return ROOM_ASSETS.map((asset) => ({
    id: asset.id,
    room: asset.room,
    label: asset.label,
    labelFa: asset.labelFa,
    kind: asset.kind,
    description: asset.description,
    lod: asset.lod,
    licence: asset.licence,
    source: 'procedural geometry in this repository',
  }));
}

/**
 * Build every room's equipment station into the scene as one group.
 * `rooms` is `world.rooms` (or `view.roomList`): the same thirteen-room floor
 * plan the server sent. Nothing is created for a room without an asset.
 */
export function buildRoomAssets({ THREE, scene, rooms, quality = 'high' } = {}) {
  if (!THREE || !scene || !Array.isArray(rooms) || !rooms.length) return null;
  const level = ['high', 'medium', 'low'].includes(quality) ? quality : 'high';
  const detail = level !== 'low';
  const root = new THREE.Group();
  root.name = 'campus-room-assets';
  root.userData = { kind: 'roomAssets', quality: level };
  scene.add(root);

  const geometries = new Map();
  const geometry = (key, make) => {
    if (!geometries.has(key)) geometries.set(key, make());
    return geometries.get(key);
  };
  const box = (w, h, d) => geometry(`box:${w}:${h}:${d}`, () => new THREE.BoxGeometry(w, h, d));
  const cylinder = (top, bottom, h, segments = 12) =>
    geometry(`cyl:${top}:${bottom}:${h}:${segments}`, () => new THREE.CylinderGeometry(top, bottom, h, segments));
  const cone = (radius, h, segments = 12) =>
    geometry(`cone:${radius}:${h}:${segments}`, () => new THREE.ConeGeometry(radius, h, segments));

  const metal = new THREE.MeshStandardMaterial({ color: 0x1b2028, roughness: 0.32, metalness: 0.92 });
  const steel = new THREE.MeshStandardMaterial({ color: 0x6e7884, roughness: 0.42, metalness: 0.8 });
  const dark = new THREE.MeshStandardMaterial({ color: 0x0c1016, roughness: 0.55, metalness: 0.3 });
  const wood = new THREE.MeshStandardMaterial({ color: 0x5a3c22, roughness: 0.52, metalness: 0.02 });
  const paper = new THREE.MeshStandardMaterial({ color: 0xe6ebf1, roughness: 0.78, metalness: 0 });
  const glass = new THREE.MeshStandardMaterial({ color: 0xa9c6df, roughness: 0.08, metalness: 0, transparent: true, opacity: 0.28 });
  const warm = new THREE.MeshBasicMaterial({ color: 0xffe4b8 });
  const meshes = [];
  const byRoom = new Map();

  for (const room of rooms) {
    const asset = assetForRoom(room.id);
    if (!asset) continue;
    const at = stationPosition(room);
    const inward = at.inward;
    const accent = new THREE.MeshStandardMaterial({
      color: Number.parseInt(String(room.color || '#8fb8f5').replace('#', ''), 16) || 0x8fb8f5,
      emissive: Number.parseInt(String(room.color || '#8fb8f5').replace('#', ''), 16) || 0x8fb8f5,
      emissiveIntensity: 0.16,
      roughness: 0.46,
      metalness: 0.12,
    });
    const glow = new THREE.MeshBasicMaterial({
      color: Number.parseInt(String(room.color || '#8fb8f5').replace('#', ''), 16) || 0x8fb8f5,
    });
    const group = new THREE.Group();
    group.name = `asset:${asset.id}`;
    group.userData = { kind: 'roomAsset', roomId: room.id, assetId: asset.id, equipment: asset.recipe };
    group.position.set(at.x, 0, at.z);
    root.add(group);
    const add = (shape, material, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const mesh = new THREE.Mesh(shape, material);
      mesh.position.set(x, y, z);
      mesh.rotation.set(rx, ry, rz);
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.frustumCulled = true;
      mesh.name = `asset:${asset.id}:part`;
      mesh.userData = { kind: 'roomAssetPart', roomId: room.id, assetId: asset.id };
      group.add(mesh);
      meshes.push(mesh);
      return mesh;
    };
    const depth = STATION_DEPTH;

    if (asset.recipe === 'table') {
      add(cylinder(0.54, 0.56, 0.055, 20), wood, 0, 0.77, 0);
      add(cylinder(0.085, 0.11, 0.72, 12), steel, 0, 0.37, 0);
      add(box(0.58, 0.34, 0.035), dark, 0, 1.16, inward * 0.2);
      add(box(0.5, 0.27, 0.02), glow, 0, 1.16, inward * 0.225);
      add(box(0.3, 0.12, 0.045), accent, 0, 0.84, inward * 0.12);
      if (detail) {
        add(box(0.36, 0.44, 0.36), metal, -0.82, 0.23, inward * 0.3);
        add(box(0.36, 0.44, 0.36), metal, 0.82, 0.23, inward * 0.3);
      }
    } else if (asset.recipe === 'shelf') {
      add(box(1.04, 0.96, 0.46), dark, 0, 0.5, 0);
      add(box(0.22, 0.3, 0.22), accent, -0.32, 1.12, inward * 0.04);
      add(box(0.22, 0.3, 0.22), paper, 0, 1.12, inward * 0.04);
      add(box(0.22, 0.3, 0.22), accent, 0.32, 1.12, inward * 0.04);
      if (detail) {
        add(box(0.46, 0.28, 0.03), glow, 0, 1.58, inward * 0.1);
        add(box(0.06, 0.3, 0.06), steel, 0, 1.36, inward * 0.1);
      }
    } else if (asset.recipe === 'bench') {
      add(box(1.12, 0.06, 0.62), wood, 0, 0.86, 0);
      add(box(0.07, 0.83, 0.52), steel, -0.49, 0.43, 0);
      add(box(0.07, 0.83, 0.52), steel, 0.49, 0.43, 0);
      add(box(0.52, 0.4, 0.44), metal, -0.2, 1.09, 0);
      add(box(0.32, 0.19, 0.025), glow, -0.2, 1.12, inward * 0.23);
      add(box(0.36, 0.25, 0.03), glow, 0.3, 1.28, inward * 0.12);
      if (detail) add(box(0.08, 0.24, 0.08), steel, 0.3, 1.12, inward * 0.12);
    } else if (asset.recipe === 'rack') {
      add(box(0.72, 1.88, 0.5), dark, 0, 0.95, 0);
      add(box(0.32, 0.045, 0.025), glow, 0, 1.32, inward * 0.26);
      add(box(0.32, 0.045, 0.025), glow, 0, 1.52, inward * 0.26);
      add(box(0.32, 0.045, 0.025), glow, 0, 1.72, inward * 0.26);
      add(box(0.42, 0.26, 0.03), accent, 0, 0.98, inward * 0.26);
      if (detail) add(box(0.1, 0.1, 0.02), steel, 0.24, 0.42, inward * 0.26);
    } else if (asset.recipe === 'easel') {
      add(box(0.96, 0.055, 0.66), wood, 0, 0.92, 0);
      add(box(0.07, 0.9, 0.56), steel, -0.42, 0.46, 0);
      add(box(0.07, 0.9, 0.56), steel, 0.42, 0.46, 0);
      add(box(0.44, 0.3, 0.025), glow, 0, 1.07, inward * 0.08, -inward * 0.22);
      add(box(0.24, 0.09, 0.18), accent, 0, 0.97, inward * 0.22);
      if (detail) add(box(0.06, 0.08, 0.6), steel, 0, 1.02, 0);
    } else if (asset.recipe === 'camera') {
      add(cylinder(0.026, 0.032, 1.2, 10), dark, 0, 0.6, 0);
      add(cone(0.18, 0.72, 10), steel, 0, 0.82, 0);
      add(box(0.24, 0.18, 0.3), dark, 0, 1.34, inward * 0.04);
      add(box(0.13, 0.13, 0.16), accent, 0, 1.34, inward * 0.19);
      add(box(0.68, 0.36, 0.03), glow, 0, 1.62, inward * 0.16);
      if (detail) {
        add(box(0.64, 0.045, 0.045), steel, 0, 1.42, inward * 0.16);
        add(box(0.045, 0.7, 0.045), steel, 0.26, 1.08, inward * 0.16);
      }
    } else if (asset.recipe === 'terminal') {
      add(box(0.98, 0.055, 0.52), wood, 0, 0.76, 0);
      add(box(0.07, 0.73, 0.46), steel, -0.42, 0.37, 0);
      add(box(0.07, 0.73, 0.46), steel, 0.42, 0.37, 0);
      add(box(0.48, 0.31, 0.03), glow, 0, 1.06, inward * 0.12);
      add(box(0.07, 0.25, 0.07), steel, 0, 0.9, inward * 0.12);
      add(box(0.19, 0.045, 0.09), accent, 0.32, 0.82, inward * 0.05);
      if (detail) add(box(0.42, 0.02, 0.15), dark, -0.08, 0.8, inward * 0.2);
    } else if (asset.recipe === 'cabinet') {
      add(box(0.78, 1.36, 0.5), dark, 0, 0.68, 0);
      add(box(0.3, 0.05, 0.025), accent, -0.18, 0.86, inward * 0.26);
      add(box(0.3, 0.05, 0.025), accent, 0.18, 0.86, inward * 0.26);
      add(box(0.3, 0.32, 0.22), paper, -0.22, 1.52, 0);
      add(box(0.3, 0.32, 0.22), accent, 0.14, 1.52, 0);
      if (detail) add(box(0.1, 0.025, 0.02), steel, -0.2, 1.24, inward * 0.26);
    } else if (asset.recipe === 'station') {
      add(box(0.96, 0.055, 0.5), wood, 0, 0.76, 0);
      add(box(0.07, 0.73, 0.44), steel, -0.41, 0.37, 0);
      add(box(0.07, 0.73, 0.44), steel, 0.41, 0.37, 0);
      add(box(0.42, 0.29, 0.03), glow, 0, 1.06, inward * 0.1);
      add(box(0.2, 0.14, 0.12), accent, 0.32, 0.9, inward * 0.08);
      if (detail) {
        add(cylinder(0.055, 0.07, 0.08, 12), accent, 0.32, 1.09, inward * 0.08);
        add(box(0.4, 0.02, 0.14), dark, -0.08, 0.8, inward * 0.2);
      }
    } else if (asset.recipe === 'stand') {
      add(box(1.24, 0.94, 0.055), paper, 0, 1.32, inward * 0.14);
      add(box(0.06, 1.28, 0.06), steel, -0.48, 0.66, inward * 0.14);
      add(box(0.06, 1.28, 0.06), steel, 0.48, 0.66, inward * 0.14);
      add(box(0.22, 0.16, 0.025), accent, -0.3, 1.5, inward * 0.175);
      add(box(0.22, 0.16, 0.025), glow, 0, 1.5, inward * 0.175);
      add(box(0.22, 0.16, 0.025), accent, 0.3, 1.5, inward * 0.175);
      if (detail) add(box(0.3, 0.18, 0.025), dark, 0, 1.16, inward * 0.175);
    } else if (asset.recipe === 'softbox') {
      add(cylinder(0.03, 0.04, 1.55, 10), dark, 0, 0.78, 0);
      add(box(0.58, 0.46, 0.36), dark, 0, 1.68, inward * 0.08);
      add(box(0.48, 0.36, 0.025), warm, 0, 1.68, inward * 0.27);
      add(box(0.24, 0.18, 0.22), accent, 0.34, 1.4, inward * 0.02);
      if (detail) {
        add(box(0.062, 0.062, 0.062), steel, -0.3, 1.6, inward * 0.08);
        add(box(0.062, 0.062, 0.062), steel, 0.3, 1.6, inward * 0.08);
      }
    }

    const count = group.children.length;
    byRoom.set(room.id, { assetId: asset.id, kind: asset.kind, station: at, parts: count });
    if (count > (asset.lod?.[level] || count) && level === 'low') {
      // Low keeps only its declared parts; the rest stay built for a tier switch.
      group.children.slice(asset.lod.low).forEach((mesh) => {
        mesh.visible = false;
      });
    }
  }

  return {
    root,
    quality: level,
    rooms: rooms.length,
    assets: ROOM_ASSETS.length,
    meshes: meshes.length,
    byRoom,
    dispose() {
      if (scene) scene.remove(root);
      for (const geometry of geometries.values()) geometry.dispose?.();
      for (const material of [metal, steel, dark, wood, paper, glass, warm]) material.dispose?.();
      for (const mesh of meshes) mesh.material?.dispose?.();
    },
  };
}

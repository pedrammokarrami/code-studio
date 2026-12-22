import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEPARTMENTS, hqLayout } from '../server/hq.js';
import {
  ASSET_LICENSES,
  ROOM_ASSETS,
  assetForRoom,
  assetLod,
  assetManifest,
  buildRoomAssets,
  stationPosition,
} from '../public/room/assets/room-assets.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const LICENSES_ID = ASSET_LICENSES[0]?.id;

function fakeThree() {
  class Geometry {
    constructor(...args) {
      this.args = args;
      this.disposed = false;
    }
    dispose() {
      this.disposed = true;
    }
  }
  class Material {
    constructor(options) {
      Object.assign(this, options);
      this.disposed = false;
    }
    dispose() {
      this.disposed = true;
    }
  }
  const node = () => ({
    children: [],
    userData: {},
    visible: true,
    position: {
      x: 0,
      y: 0,
      z: 0,
      set(x, y, z) {
        this.x = x;
        this.y = y;
        this.z = z;
      },
    },
    rotation: {
      x: 0,
      y: 0,
      z: 0,
      set(x, y, z) {
        this.x = x;
        this.y = y;
        this.z = z;
      },
    },
    add(child) {
      this.children.push(child);
      child.parent = this;
    },
    remove(child) {
      this.children = this.children.filter((item) => item !== child);
    },
  });
  class Group {
    constructor() {
      Object.assign(this, node());
    }
  }
  class Mesh {
    constructor(geometry, material) {
      Object.assign(this, node());
      this.geometry = geometry;
      this.material = material;
    }
  }
  return {
    Group,
    Mesh,
    BoxGeometry: Geometry,
    CylinderGeometry: Geometry,
    ConeGeometry: Geometry,
    MeshStandardMaterial: Material,
    MeshBasicMaterial: Material,
  };
}

function fakeScene() {
  const objects = [];
  return {
    objects,
    add(object) {
      objects.push(object);
    },
    remove(object) {
      const at = objects.indexOf(object);
      if (at >= 0) objects.splice(at, 1);
    },
  };
}

test('every one of the thirteen rooms has one real equipment asset', () => {
  assert.equal(ROOM_ASSETS.length, 13);
  assert.equal(new Set(ROOM_ASSETS.map((asset) => asset.id)).size, 13);
  assert.equal(new Set(ROOM_ASSETS.map((asset) => asset.room)).size, 13);
  assert.deepEqual(
    ROOM_ASSETS.map((asset) => asset.room),
    DEPARTMENTS.map((department) => department.id),
  );
  for (const department of DEPARTMENTS) {
    const asset = assetForRoom(department.id);
    assert.ok(asset, `${department.id} has an asset`);
    assert.ok(asset.id.startsWith(`${department.id}-`) && asset.id.length > department.id.length + 1, `${department.id} asset id belongs to the room`);
    assert.ok(asset.label && asset.labelFa, `${department.id} asset has both labels`);
    assert.ok(asset.description.length > 20, `${department.id} asset describes the real object`);
    assert.ok(['table', 'shelf', 'bench', 'rack', 'easel', 'camera', 'terminal', 'cabinet', 'station', 'stand', 'softbox'].includes(asset.kind));
    assert.ok(asset.lod.high >= asset.lod.low && asset.lod.low >= 2, `${asset.id} declares a real LOD`);
    assert.equal(asset.licence, LICENSES_ID);
  }
});

test('the manifest and the licence record name every new asset', () => {
  const manifest = assetManifest();
  assert.equal(manifest.length, 13);
  for (const asset of manifest) {
    assert.equal(asset.source, 'procedural geometry in this repository');
    assert.ok(ASSET_LICENSES.some((licence) => licence.id === asset.licence));
  }
});

test('every station stands inside its room, opposite the plant and clear of the desks', () => {
  for (const room of hqLayout().rooms) {
    const at = stationPosition(room);
    assert.ok(Math.abs(at.x - room.x) <= room.w / 2 - 0.5, `${room.id} station is inside the room in x`);
    assert.ok(Math.abs(at.z - room.z) <= room.d / 2 - 0.5, `${room.id} station is inside the room in z`);
    const north = room.side === 'north';
    const plantX = room.x - (north ? 1 : -1) * (room.w / 2 - 0.62);
    assert.ok(Math.sign(at.x - room.x) === -Math.sign(plantX - room.x), `${room.id} station faces the free side, not the plant`);
    for (const desk of room.desks) {
      const clearX = Math.abs(at.x - desk[0]) > 1.63 || Math.abs(at.z - desk[2]) > 0.95;
      assert.ok(clearX, `${room.id} station is clear of a desk`);
    }
    assert.ok(Math.hypot(at.x - room.head[0], at.z - room.head[2]) > 0.8, `${room.id} station is clear of the head`);
  }
});

test('the asset builder draws each room station and keeps fewer parts on low', async () => {
  const THREE = fakeThree();
  const scene = fakeScene();
  const rooms = hqLayout().rooms;
  const layer = buildRoomAssets({ THREE, scene, rooms, quality: 'high' });
  assert.ok(layer);
  assert.equal(layer.assets, 13);
  assert.equal(layer.root.children.length, 13);
  assert.equal(scene.objects[0], layer.root);
  assert.equal(layer.root.name, 'campus-room-assets');
  assert.equal(layer.root.userData.kind, 'roomAssets');
  for (const group of layer.root.children) {
    const asset = ROOM_ASSETS.find((item) => group.userData.assetId === item.id);
    assert.ok(asset);
    assert.equal(group.children.length, asset.lod.high, `${asset.id} draws its high parts`);
    assert.ok(group.children.every((mesh) => mesh.castShadow === false && mesh.receiveShadow === false));
    assert.equal(group.userData.roomId, asset.room);
  }
  layer.dispose();
  assert.equal(scene.objects.length, 0);

  const lowScene = fakeScene();
  const low = buildRoomAssets({ THREE, scene: lowScene, rooms, quality: 'low' });
  assert.equal(low.quality, 'low');
  for (const group of low.root.children) {
    const asset = ROOM_ASSETS.find((item) => group.userData.assetId === item.id);
    assert.equal(group.children.filter((mesh) => mesh.visible).length, asset.lod.low, `${asset.id} keeps its low parts`);
    assert.ok(group.children.length >= asset.lod.low);
  }
  low.dispose();

  assert.equal(assetLod(ROOM_ASSETS[0], { quality: 'low' }), 'low');
  assert.equal(assetLod(ROOM_ASSETS[0], { distance: 24 }), 'low');
  assert.equal(assetLod(ROOM_ASSETS[0], { distance: 12, quality: 'high' }), 'medium');
  assert.equal(assetLod(ROOM_ASSETS[0], { distance: 2, quality: 'high' }), 'high');
  assert.equal(assetLod(null), 'low');
});

test('the room client imports the asset layer without touching the shared world', async () => {
  const room = await fsp.readFile(path.join(root, 'public', 'room', 'room.js'), 'utf8');
  assert.ok(room.includes("from './assets/room-assets.js'"), 'room.js imports the asset layer');
  assert.ok(room.includes('syncRoomAssets()'), 'room.js installs and refreshes the asset layer');
  assert.ok(room.includes('view.assetLayer = buildRoomAssets'));
  const world = await fsp.readFile(path.join(root, 'public', 'room', 'world.js'), 'utf8');
  assert.ok(!world.includes('campus-room-assets'), 'the shared world is not edited for the new assets');
  const manifest = JSON.parse(
    await fsp.readFile(path.join(root, 'public', 'room', 'assets', 'manifests', 'rooms.json'), 'utf8'),
  );
  assert.equal(manifest.assets.length, 13);
  for (const entry of manifest.assets) {
    const asset = assetForRoom(entry.room);
    assert.equal(asset.id, entry.id);
    assert.deepEqual(asset.lod, entry.lod);
  }
});

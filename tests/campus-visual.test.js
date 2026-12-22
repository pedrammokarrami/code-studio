import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { DEPARTMENTS, hqLayout } from '../server/hq.js';
import {
  MATERIAL_PACKAGES,
  VISUAL_IDENTITY,
  buildVisualIdentity,
  identityPosition,
  visualIdentityFor,
} from '../public/room/visual.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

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
  class Color {
    constructor(value) {
      this.value = value;
    }
  }
  class Object3D {
    constructor() {
      this.position = {
        x: 0,
        y: 0,
        z: 0,
        set(x, y, z) {
          this.x = x;
          this.y = y;
          this.z = z;
        },
      };
      this.rotation = {
        x: 0,
        y: 0,
        z: 0,
        set(x, y, z) {
          this.x = x;
          this.y = y;
          this.z = z;
        },
      };
      this.scale = {
        x: 1,
        y: 1,
        z: 1,
        set(x, y, z) {
          this.x = x;
          this.y = y;
          this.z = z;
        },
      };
      this.matrix = {};
    }
    updateMatrix() {
      this.matrix = {
        x: this.position.x,
        y: this.position.y,
        z: this.position.z,
        sx: this.scale.x,
        sy: this.scale.y,
        sz: this.scale.z,
        ry: this.rotation.y,
      };
    }
  }
  class Group {
    constructor() {
      Object.assign(this, {
        children: [],
        name: '',
        userData: {},
        add(child) {
          this.children.push(child);
          child.parent = this;
        },
      });
    }
  }
  class InstancedMesh {
    constructor(geometry, material, count) {
      this.geometry = geometry;
      this.material = material;
      this.count = count;
      this.children = [];
      this.userData = {};
      this.name = '';
      this.castShadow = true;
      this.receiveShadow = true;
      this.frustumCulled = true;
      this.instanceMatrix = { needsUpdate: false };
      this.instanceColor = null;
      this.matrices = [];
      this.colors = [];
    }
    setMatrixAt(index, matrix) {
      this.matrices[index] = matrix;
    }
    setColorAt(index, color) {
      if (!this.instanceColor) this.instanceColor = { needsUpdate: false };
      this.colors[index] = color;
    }
  }
  return {
    Group,
    Mesh: class Mesh {
      constructor() {}
    },
    InstancedMesh,
    BoxGeometry: Geometry,
    RingGeometry: Geometry,
    Object3D,
    Color,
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

test('the visual identity uses the real thirteen departments and their colours', () => {
  assert.equal(VISUAL_IDENTITY.length, 13);
  assert.equal(MATERIAL_PACKAGES.glass.backplate.metalness, 0.45);
  assert.equal(MATERIAL_PACKAGES.spacing.plateWidth, 0.64);
  assert.deepEqual(
    VISUAL_IDENTITY.map((identity) => identity.id),
    DEPARTMENTS.map((department) => department.id),
  );
  for (const department of DEPARTMENTS) {
    const identity = visualIdentityFor(department.id);
    assert.ok(identity, `${department.id} has an identity`);
    assert.equal(identity.hex, department.color);
    assert.equal(identity.label, department.nameEn);
    assert.equal(identity.labelFa, department.name);
    assert.equal(identity.glyph, department.glyph);
    assert.ok(identity.material.includes('·'));
    assert.ok(identity.surface.includes('glass'));
    assert.ok(identity.trim.length > 0);
    assert.match(identity.hex, /^#[0-9a-f]{6}$/);
  }
  assert.equal(visualIdentityFor('missing'), null);
});

test('every plaque is on the outer wall beside the window, opposite the plant and inside its room', () => {
  for (const room of hqLayout().rooms) {
    const at = identityPosition(room);
    assert.ok(Math.abs(at.x - room.x) <= room.w / 2 - 0.4, `${room.id} plaque is inside in x`);
    assert.ok(Math.abs(at.z - room.z) <= room.d / 2 - 0.1, `${room.id} plaque is inside in z`);
    assert.ok(at.y >= 1.7 && at.y <= 2.4, `${room.id} plaque is at the wall sign height`);
    const north = room.side === 'north';
    const back = north ? -1 : 1;
    const outerZ = room.z + back * (room.d / 2);
    assert.ok(Math.abs(at.z - outerZ) <= 0.2, `${room.id} plaque sits on the outer wall`);
    const plantX = room.x - (north ? 1 : -1) * (room.w / 2 - 0.62);
    assert.ok(Math.sign(at.x - room.x) === -Math.sign(plantX - room.x), `${room.id} plaque faces the free side, not the plant`);
    assert.equal(at.rotationY, north ? 0 : Math.PI);
    assert.equal(at.inward, north ? 1 : -1);
  }
});

test('the identity layer adds at most three instanced draw calls and respects the tiers', () => {
  const THREE = fakeThree();
  const scene = fakeScene();
  const rooms = hqLayout().rooms;
  const high = buildVisualIdentity({ THREE, scene, rooms, quality: 'high' });
  assert.ok(high);
  assert.equal(high.quality, 'high');
  assert.equal(high.assets, 13);
  assert.equal(high.drawCalls, 3);
  assert.equal(high.root.children.length, 3);
  assert.equal(high.instances.plates, 13);
  assert.equal(high.instances.bars, 26);
  assert.equal(high.instances.rings, 13);
  assert.equal(high.root.name, 'campus-visual-identity');
  assert.equal(scene.objects[0], high.root);
  const [plates, bars, rings] = high.root.children;
  for (const mesh of high.root.children) {
    assert.equal(mesh.castShadow, false, 'the identity layer changes no shadow map');
    assert.equal(mesh.receiveShadow, false);
    assert.equal(mesh.frustumCulled, false, 'one instanced mesh spans every room');
    assert.equal(mesh.userData.kind, 'visualIdentity');
    assert.equal(mesh.instanceMatrix.needsUpdate, true);
  }
  for (const room of rooms) {
    const entry = high.byRoom.get(room.id);
    assert.ok(entry);
    assert.equal(entry.parts, 4);
    assert.equal(entry.hex, room.color);
    assert.ok(entry.material.length > 10);
    assert.equal(entry.position[1], 2.05);
    assert.equal(entry.surface.includes('glass'), true);
  }
  const creative = rooms.find((room) => room.id === 'creative');
  const creativeIndex = rooms.indexOf(creative);
  assert.equal(rings.matrices[creativeIndex].ry, Math.PI, 'a south-room ring faces into its room');
  assert.equal(plates.material.roughness, 0.28);
  assert.equal(plates.material.metalness, 0.45);
  assert.equal(bars.colors[0].value, Number.parseInt(rooms[0].color.slice(1), 16));
  assert.equal(rings.colors[0].value, Number.parseInt(rooms[0].color.slice(1), 16));

  const disposeGeometry = plates.geometry;
  const disposeMaterial = plates.material;
  high.dispose();
  assert.equal(scene.objects.length, 0);
  assert.equal(disposeGeometry.disposed, true);
  assert.equal(disposeMaterial.disposed, true);

  const medium = buildVisualIdentity({ THREE, scene: fakeScene(), rooms, quality: 'medium' });
  assert.equal(medium.quality, 'medium');
  assert.equal(medium.drawCalls, 2);
  assert.equal(medium.root.children.length, 2);
  assert.equal(medium.instances.bars, 26);
  assert.equal(medium.instances.rings, 0);
  assert.equal(medium.byRoom.get('strategy').parts, 3);

  const lowScene = fakeScene();
  const low = buildVisualIdentity({ THREE, scene: lowScene, rooms, quality: 'low' });
  assert.equal(low.quality, 'low');
  assert.equal(low.drawCalls, 2);
  assert.equal(low.root.children.length, 2);
  assert.equal(low.instances.bars, 13);
  assert.equal(low.instances.rings, 0);
  assert.equal(low.byRoom.get('strategy').parts, 2);
  low.dispose();
  assert.equal(lowScene.objects.length, 0);

  assert.equal(buildVisualIdentity({}), null);
  assert.equal(buildVisualIdentity({ THREE, scene: fakeScene(), rooms: [] }), null);
});

test('the visual identity is loaded by the room, styled after room.css, and never changes the world or performance files', async () => {
  const page = await fsp.readFile(path.join(root, 'public', 'room', 'index.html'), 'utf8');
  assert.match(page, /href="\/room\/room\.css"/);
  assert.match(page, /href="\/room\/campus\.css"/);
  assert.ok(page.indexOf('/room/room.css') < page.indexOf('/room/campus.css'), 'campus.css loads after room.css');
  const css = await fsp.readFile(path.join(root, 'public', 'room', 'campus.css'), 'utf8');
  assert.match(css, /\.sheet-body \.station-note/);
  assert.match(css, /:focus-visible/);
  assert.match(css, /min-height: 44px/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
  assert.match(css, /@media \(max-width: 720px\)/);
  assert.ok(!/https?:\/\//.test(css), 'no font or stylesheet is fetched from another origin');
  assert.ok(!/@import/.test(css));

  const room = await fsp.readFile(path.join(root, 'public', 'room', 'room.js'), 'utf8');
  assert.ok(room.includes("from './visual.js'"), 'room.js imports the visual layer');
  assert.ok(room.includes('buildVisualIdentity({'), 'room.js builds the identity layer');
  assert.ok(room.includes('syncVisualIdentity();'), 'the identity layer is synchronised');
  assert.ok(room.includes('view.identityLayer = buildVisualIdentity'));
  assert.ok(room.includes('view.identityQuality === state.quality'));
  assert.ok(room.includes('identityLayer: null'));

  const visual = await fsp.readFile(path.join(root, 'public', 'room', 'visual.js'), 'utf8');
  assert.ok(!/(PointLight|SpotLight|DirectionalLight|AmbientLight|HemisphereLight)\(/.test(visual), 'no light is added');
  assert.ok(!visual.includes('castShadow = true'), 'no shadow caster is added');
  assert.ok(!visual.includes('shadowMap'), 'the shadow map is untouched');
  assert.ok(!/fetch\(/.test(visual), 'the identity layer needs no network');
  assert.ok(visual.includes('InstancedMesh'), 'the layer is instanced for performance');

  const world = await fsp.readFile(path.join(root, 'public', 'room', 'world.js'), 'utf8');
  assert.ok(!world.includes('campus-visual-identity'));
  assert.ok(!world.includes('buildVisualIdentity'));
  const performance = await fsp.readFile(path.join(root, 'public', 'room', 'performance.js'), 'utf8');
  assert.ok(!performance.includes('buildVisualIdentity'));
  assert.ok(!performance.includes('campus-visual-identity'));
});

test('the visual design names every department and records the honest screenshot status', async () => {
  const design = await fsp.readFile(path.join(root, 'docs', 'campus', 'VISUAL-DESIGN.md'), 'utf8');
  const materials = await fsp.readFile(path.join(root, 'docs', 'campus', 'MATERIALS.md'), 'utf8');
  for (const department of DEPARTMENTS) {
    assert.ok(design.includes(department.nameEn), `VISUAL-DESIGN names ${department.nameEn}`);
    assert.ok(design.includes(department.id), `VISUAL-DESIGN names ${department.id}`);
    assert.ok(design.includes(department.color), `VISUAL-DESIGN records ${department.color}`);
    assert.ok(materials.includes(department.id), `MATERIALS names ${department.id}`);
    assert.ok(materials.includes(department.color), `MATERIALS records ${department.color}`);
  }
  assert.match(design, /PARTIAL/);
  assert.match(design, /evidence\/campus/);
  assert.match(design, /prefers-reduced-motion/);
  assert.match(design, /44 px/);
});

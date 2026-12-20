import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { runCommand } from '../server/util.js';
import {
  TIERS,
  TEXTURE_SETS,
  TEXTURE_KEYS,
  MODEL_ASSETS,
  ENV_TEXTURE,
  computePixelScale,
  pickInitialTier,
  textureSetMemoryMB,
  estimateRenderTargetsMB,
} from '../public/room/next/perf-policy.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const room = path.join(root, 'public', 'room');
const next = path.join(room, 'next');

test('the three tiers have independent pipelines within the graphics budget', () => {
  assert.deepEqual(Object.keys(TIERS).sort(), ['high', 'low', 'ultra']);
  // Ultra keeps the full cinematic chain; High is a bloom-only pipeline; Low
  // renders directly without a composer at all.
  assert.equal(TIERS.ultra.composer, true);
  assert.equal(TIERS.ultra.ssao, true);
  assert.equal(TIERS.ultra.dof, true);
  assert.equal(TIERS.ultra.bloom, true);
  assert.equal(TIERS.ultra.textures, '2k');
  assert.equal(TIERS.high.composer, true);
  assert.equal(TIERS.high.ssao, false);
  assert.equal(TIERS.high.dof, false);
  assert.equal(TIERS.high.bloom, true);
  assert.equal(TIERS.high.textures, '1k');
  assert.equal(TIERS.low.composer, false);
  assert.equal(TIERS.low.bloom, false);
  assert.equal(TIERS.low.ssao, false);
  assert.equal(TIERS.low.dof, false);
  assert.equal(TIERS.low.textures, '1k');
  assert.equal(TIERS.low.shadows, false);
  assert.equal(TIERS.low.pointLights, 1);
  assert.ok(TIERS.low.pixelBudget <= 1.2);
  assert.ok(TIERS.high.pixelBudget <= 2.5);
  assert.ok(TIERS.ultra.pixelBudget <= 4.0);
  assert.ok(TIERS.low.anisotropy < TIERS.high.anisotropy);
  assert.ok(TIERS.high.anisotropy < TIERS.ultra.anisotropy);
});

test('the pixel scale follows the DPR cap and the pixel budget', () => {
  // desktop 1280x800 at DPR 1: the budget is far above the viewport
  assert.equal(computePixelScale('ultra', 1280, 800, 1), 1);
  // phone at DPR 3: Low is capped to 1, High to 1.5
  assert.equal(computePixelScale('low', 390, 844, 3), 1);
  assert.equal(computePixelScale('high', 390, 844, 3), 1.5);
  // a 1440x900 retina desktop: the 4 MP budget wins over DPR 2
  const retina = computePixelScale('ultra', 1440, 900, 2);
  assert.ok(retina < 2 && retina > 1.7, `retina scale ${retina}`);
  assert.ok(1440 * 900 * retina * retina <= 4.0 * 1e6 + 5000);
  // an iPad at DPR 2: High's 2.5 MP budget wins over the DPR cap
  const tablet = computePixelScale('high', 1024, 1366, 2);
  assert.ok(tablet < 1.5 && tablet > 1.3, `tablet scale ${tablet}`);
  assert.ok(1024 * 1366 * tablet * tablet <= 2.5 * 1e6 + 5000);
  // never below the floor, never above the DPR cap
  assert.ok(computePixelScale('low', 3840, 2160, 1) >= 0.25);
  assert.ok(computePixelScale('ultra', 100, 100, 1) <= 1);
});

test('the initial tier follows the device capabilities', () => {
  assert.equal(pickInitialTier({ coarsePointer: true, hardwareConcurrency: 4, deviceMemory: 8, maxTextureSize: 8192, halfFloat: true }), 'low');
  assert.equal(pickInitialTier({ coarsePointer: true, hardwareConcurrency: 8, deviceMemory: 8, maxTextureSize: 8192, halfFloat: true }), 'high');
  assert.equal(pickInitialTier({ coarsePointer: true, hardwareConcurrency: 8, deviceMemory: 2, maxTextureSize: 8192, halfFloat: true }), 'low');
  assert.equal(pickInitialTier({ coarsePointer: false, hardwareConcurrency: 8, maxTextureSize: 8192, halfFloat: true }), 'ultra');
  assert.equal(pickInitialTier({ coarsePointer: false, hardwareConcurrency: 8, maxTextureSize: 8192, halfFloat: false }), 'high');
});

test('every texture the two sets name exists with its licence', async () => {
  const licences = await fsp.readFile(path.join(room, 'assets', 'LICENSES.md'), 'utf8');
  const seen = new Set();
  for (const [kind, set] of Object.entries(TEXTURE_SETS)) {
    for (const key of TEXTURE_KEYS) {
      const url = set[key];
      assert.ok(url.startsWith('/room/assets/textures/'), `${kind}.${key} is local`);
      if (kind === '1k') assert.ok(url.includes('_1k.jpg'), `${key} of the 1k set is 1K`);
      if (kind === '2k') assert.ok(url.includes('_2k.jpg'), `${key} of the 2k set is 2K`);
      const file = path.join(room, 'assets', 'textures', path.basename(url));
      const stat = await fsp.stat(file);
      assert.ok(stat.size > 0, `${path.basename(url)} exists`);
      assert.ok(licences.includes(path.basename(url)), `${path.basename(url)} has its licence recorded`);
      seen.add(url);
    }
  }
  assert.equal(seen.size, 12, 'two distinct six-map sets');
  assert.ok((await fsp.stat(path.join(room, 'assets', 'hdri', path.basename(ENV_TEXTURE)))).size > 0);
  for (const url of Object.values(MODEL_ASSETS)) {
    assert.ok((await fsp.stat(path.join(room, 'assets', 'models', path.basename(url)))).size > 0, `${url} exists`);
  }
});

test('the texture memory estimates fit the budget without shipping 2K to phones', async () => {
  const budgets = JSON.parse(await fsp.readFile(path.join(root, 'docs', 'validation', 'one-room-graphics-budget.json'), 'utf8'));
  const low = budgets.budgets.hqSingleRoom.low;
  const high = budgets.budgets.hqSingleRoom.high;
  const ultra = budgets.budgets.hqSingleRoom.ultra;
  const overhead = 10; // HDRI + canvas textures, estimated
  assert.ok(textureSetMemoryMB('1k') + overhead <= low.textureMemoryMB, '1K set fits the Low budget');
  assert.ok(textureSetMemoryMB('1k') + overhead <= high.textureMemoryMB, '1K set fits the High budget');
  assert.ok(textureSetMemoryMB('2k') + overhead <= ultra.textureMemoryMB, '2K set fits the Ultra budget');
  assert.ok(textureSetMemoryMB('2k') > high.textureMemoryMB, 'the 2K set alone would break the High budget');
  assert.equal(TIERS.low.textures, '1k');
  assert.equal(TIERS.high.textures, '1k');
  assert.equal(TIERS.ultra.textures, '2k');
  // the render-target estimate stays inside the report's caps at each budget
  const lowRt = estimateRenderTargetsMB({ pixels: 390 * 844, halfFloat: true, ssao: false, bloom: false, shadowMap: 0 });
  assert.ok(lowRt <= low.renderTargetMemoryMB);
  const ultraRt = estimateRenderTargetsMB({ pixels: 1280 * 800, halfFloat: true, ssao: true, bloom: true, shadowMap: 2048 });
  assert.ok(ultraRt <= ultra.renderTargetMemoryMB, `ultra render targets ${ultraRt} MB`);
});

test('the r160 page wires the composer pixel ratio, half-float fallback and real counters', async () => {
  const source = await fsp.readFile(path.join(next, 'hq-next.js'), 'utf8');
  assert.match(source, /info\.autoReset\s*=\s*false/);
  assert.match(source, /info\.reset\(\)/);
  assert.match(source, /setPixelRatio\(view\.scale\)/);
  assert.match(source, /composer\.setPixelRatio\(/);
  assert.match(source, /computePixelScale\(/);
  assert.match(source, /pickInitialTier\(/);
  assert.match(source, /halfFloat\s*=\s*webgl2/);
  assert.match(source, /state\.fallback\s*=\s*'no-half-float'/);
  assert.match(source, /callsMain:/);
  assert.match(source, /callsFrame:/);
  assert.match(source, /trisMain:/);
  assert.match(source, /trisFrame:/);
  assert.match(source, /textureMemoryMBEst:/);
  assert.match(source, /renderTargetMBEst:/);
  assert.match(source, /applyTextureTier\(/);
  assert.match(source, /disposeTextureSet\(/);
  assert.match(source, /DepthOfFieldPass/);
  assert.ok(!source.includes("from './jsm/postprocessing/BokehPass.js'"), 'the BokehPass depth render is replaced');
  assert.match(source, /ssao\.normalRenderTarget\.depthTexture/);
  // every relative import of the page resolves inside public/room/next
  for (const match of source.matchAll(/from '(\.[^']+)'/g)) {
    const target = path.resolve(next, match[1]);
    const stat = await fsp.stat(target);
    assert.ok(stat.size > 0, `${match[1]} exists`);
  }
  const checked = await runCommand(process.execPath, ['--check', path.join(next, 'hq-next.js')], { cwd: root, timeoutMs: 30000 });
  assert.equal(checked.exitCode, 0, checked.output);
});

test('the shared-depth depth of field pass parses and uses the depth texture', async () => {
  const file = path.join(next, 'jsm', 'postprocessing', 'DepthOfFieldPass.js');
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /DEPTH_PACKING:\s*0/);
  assert.match(source, /uniform highp sampler2D tDepth/);
  assert.match(source, /from '\.\/Pass\.js'/);
  assert.match(source, /from '\.\.\/shaders\/BokehShader\.js'/);
  const checked = await runCommand(process.execPath, ['--check', file], { cwd: root, timeoutMs: 30000 });
  assert.equal(checked.exitCode, 0, checked.output);
});

test('the r128 slice and the thirteen-room world were not touched by the graphics pass', async () => {
  const roomSource = await fsp.readFile(path.join(room, 'room.js'), 'utf8');
  // the thirteen-room world still owns its own simple materials and quality switch
  assert.match(roomSource, /MeshLambertMaterial/);
  assert.match(roomSource, /function setQuality\(/);
  const slice = await fsp.readFile(path.join(room, 'hq.html'), 'utf8');
  assert.match(slice, /\/room\/hq\.js/);
  assert.match(slice, /\/room\/three\.min\.js/);
});

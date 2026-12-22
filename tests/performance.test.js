import assert from 'node:assert/strict';
import test from 'node:test';
import {
  estimateGeometryBytes,
  estimateTextureBytes,
  gpuSampleMs,
  gpuTimerSupported,
  heapTrend,
  nextQualityScale,
  nextRenderScale,
  overdrawSummary,
  pixelRatioFor,
  quantile,
  renderPixels,
  scaleFloorFor,
  shadowUpdateDue,
  summarizeFrames,
  summarizeLongTasks,
  sustainedTrend,
  tierRenderProfile,
} from '../public/room/performance.js';

test('the nearest-rank quantile reads the real samples, sorted', () => {
  assert.equal(quantile([], 0.5), null);
  assert.equal(quantile([50, 10, 40, 20, 30], 0.5), 30);
  assert.equal(quantile([50, 10, 40, 20, 30], 0.95), 50);
  assert.equal(quantile([50, 10, 40, 20, 30], 1), 50);
  assert.equal(quantile([50, 10, 40, 20, 30], 0), 10);
  assert.equal(quantile([5, Number.NaN, Infinity, 15], 0.5), 5, 'non-finite samples are not a frame time');
  assert.equal(quantile([Number.NaN], 0.5), null);
});

test('the frame summary reports median, P95, P99, low fps and the share inside the budget', () => {
  const samples = Array.from({ length: 100 }, (_, index) => ({
    interval: index === 99 ? 90 : 20 + index * 0.2,
    jsMs: 1 + index * 0.01,
    drawMs: 10 + index * 0.1,
    at: index * 25,
  }));
  const summary = summarizeFrames(samples, { targetMs: 33.3 });
  assert.equal(summary.frames, 100);
  assert.equal(summary.windowMs, 2475);
  assert.equal(summary.frameMedianMs, 29.8);
  assert.equal(summary.frameP95Ms, 38.8);
  assert.equal(summary.frameP99Ms, 39.6);
  assert.equal(summary.frameMaxMs, 90);
  assert.equal(summary.fpsMedian, 33.6);
  assert.equal(summary.fpsLow, 25.3, 'fpsLow reads the P99 interval');
  assert.equal(summary.withinTargetPct, 67, 'the 67 frames up to 33.3 ms are inside the budget');
  assert.equal(summary.workWithinTargetPct, 100);
  assert.equal(summary.jsMedianMs, 1.5);
  assert.equal(summary.drawMedianMs, 14.9);
  assert.equal(summary.workMedianMs, 16.4);
  assert.equal(summary.gpuSamples, 0);
  assert.equal(summary.gpuMedianMs, null, 'no GPU sample is claimed without a real timer sample');

  const gpu = summarizeFrames([{ interval: 20, jsMs: 1, drawMs: 5, gpuMs: 4.5, at: 0 }, { interval: 20, jsMs: 1, drawMs: 5, gpuMs: 2.5, at: 20 }], { targetMs: 16.7 });
  assert.equal(gpu.gpuSamples, 2);
  assert.equal(gpu.gpuMedianMs, 2.5);
  assert.equal(gpu.gpuP95Ms, 4.5);
  assert.equal(gpu.withinTargetPct, 0);

  const empty = summarizeFrames([], { targetMs: 33.3 });
  assert.equal(empty.frames, 0);
  assert.equal(empty.frameMedianMs, null);
  assert.equal(empty.fpsMedian, null);
  assert.equal(empty.withinTargetPct, null);
  assert.deepEqual(summarizeFrames(null), empty);
});

test('long tasks are summarised from the browser’s own entries, never invented', () => {
  const summary = summarizeLongTasks([
    { start: 100, duration: 80 },
    { start: 400, duration: 120.4 },
    { start: 900, duration: 0.5 },
  ]);
  // 0.5 ms is kept as measured (the browser reports the entries it reports).
  assert.equal(summary.count, 3);
  assert.equal(summary.totalMs, 201);
  assert.equal(summary.maxMs, 120);
  assert.equal(summary.medianMs, 80);
  assert.equal(summary.recent.length, 3);
  assert.equal(summary.recent[0].durationMs, 80);
  const empty = summarizeLongTasks(null);
  assert.equal(empty.count, 0);
  assert.equal(empty.totalMs, 0);
  assert.equal(empty.medianMs, null);
});

test('the adaptive render scale holds inside the band, steps down 15 % to 0.6 and up 8 % to 1', () => {
  assert.equal(nextRenderScale(30, 30, 1), 1, 'a device on target keeps its scale');
  assert.equal(nextRenderScale(26, 30, 1), 1, 'inside the 85 % band the scale does not move');
  assert.equal(nextRenderScale(34, 30, 1), 1, 'inside the 115 % band the scale does not move');
  assert.equal(nextRenderScale(10, 30, 1), 0.85, 'a miss steps down by 15 %');
  assert.equal(nextRenderScale(10, 30, 0.7), 0.6, 'the floor is 0.6');
  assert.equal(nextRenderScale(10, 30, 0.6), 0.6, 'below the floor it stays at 0.6');
  assert.equal(nextRenderScale(60, 30, 0.6), 0.648, 'a held device steps back up by 8 %');
  assert.equal(nextRenderScale(60, 30, 1), 1, 'it never goes above 1');
  assert.equal(nextRenderScale(Number.NaN, 30, 0.8), 0.8, 'a missing fps keeps the scale');
  assert.equal(nextRenderScale(10, 0, 0.8), 0.8, 'a missing target keeps the scale');
  assert.equal(nextRenderScale(10, 30, 0.1), 0.6, 'a scale under the floor is raised to the floor');
  assert.equal(nextRenderScale(10, 30, 2), 0.85, 'a scale above 1 is clamped before the step');
  assert.equal(nextRenderScale(30, 30, 1, {}, 20), 1, 'a P95 inside the 33.3 ms budget keeps the scale');
  assert.equal(nextRenderScale(30, 30, 1, {}, 36), 0.85, 'a P95 over the budget steps down even at 30 fps average');
  assert.equal(nextRenderScale(60, 55, 1, { down: 0.25 }, 20), 0.75, 'a High P95 over 18.2 ms steps down by the tier step');
  assert.equal(nextRenderScale(60, 55, 1, {}, 18), 1, 'a High P95 inside 18.2 ms holds and does not step up past 1');
  assert.equal(nextRenderScale(65, 55, 0.6, {}, 17), 0.648, 'a P95 inside the budget allows the step back up');
  assert.equal(nextRenderScale(10, 30, 0.6, {}, 40), 0.6, 'the floor stays 0.6 on a P95 miss');
});

test('each tier keeps its own pixel ratio cap and transmission scale, and Low is unchanged', () => {
  const low = tierRenderProfile('low');
  assert.equal(low.pixelRatioCap, 1);
  assert.equal(low.scaleFloor, 0.6);
  assert.equal(low.scaleDown, 0.15);
  assert.equal(low.scaleUp, 0.08);
  assert.equal(low.scaleHoldMs, 6000);
  assert.equal(low.adaptMs, 2500);
  assert.equal(low.transmissionScale, 0.5);
  assert.deepEqual(tierRenderProfile('unknown'), low, 'an unknown tier falls back to Low');

  const medium = tierRenderProfile('medium');
  const high = tierRenderProfile('high');
  assert.equal(medium.pixelRatioCap, 1.2);
  assert.equal(high.pixelRatioCap, 1.3);
  assert.ok(medium.transmissionScale < 0.75, 'the medium transmission target is smaller than Phase 3');
  assert.ok(high.transmissionScale < 1, 'the high transmission target is smaller than Phase 3');
  assert.ok(medium.scaleHoldMs < 6000 && high.scaleHoldMs < 6000, 'medium and high adapt faster than Low');
  assert.ok(medium.adaptMs < low.adaptMs && high.adaptMs < low.adaptMs, 'medium and high measure the adaptive step sooner');
  assert.ok(medium.scaleDown > low.scaleDown && high.scaleDown > low.scaleDown);
  assert.equal(medium.scaleFloor, low.scaleFloor, 'the adaptive floor stays 0.6 on every tier');

  assert.equal(pixelRatioFor('low', 2, 1), 1, 'Low keeps the reference pixel ratio 1 on a DPR 2 phone');
  assert.equal(pixelRatioFor('low', 2, 0.85), 0.85);
  assert.equal(pixelRatioFor('medium', 2, 1), 1.2);
  assert.equal(pixelRatioFor('medium', 1, 1), 1, 'a DPR 1 device is never drawn above its own pixels');
  assert.equal(pixelRatioFor('high', 2, 1), 1.3);
  assert.ok(Math.abs(pixelRatioFor('high', 2, 0.85) - 1.105) < 1e-9);
  assert.equal(pixelRatioFor('high', 3, 1), 1.3, 'the tier cap holds above DPR 2');
  assert.equal(pixelRatioFor('medium', 0, 1), 1, 'a missing DPR is treated as 1');
  assert.equal(pixelRatioFor('high', 2, Number.NaN), 1.3, 'a missing scale is treated as 1');
  assert.ok(Math.abs(pixelRatioFor('high', 2, 1, true) - 0.585) < 1e-9, 'a software renderer still draws at 0.45');
  assert.equal(pixelRatioFor('low', 2, 0.5, true), 0.28, 'the software floor stays 0.28');
});

test('the sustained trend flags a real drift over 10 %, and says when it is stable', () => {
  const flat = Array.from({ length: 30 }, () => ({ interval: 33.3 }));
  const stable = sustainedTrend(flat);
  assert.equal(stable.samples, 30);
  assert.equal(stable.stable, true);
  assert.equal(stable.thermalSuspect, false);
  assert.equal(stable.driftPct, 0);

  const rising = Array.from({ length: 30 }, (_, index) => ({ interval: index < 15 ? 20 : 26 }));
  const hot = sustainedTrend(rising);
  assert.equal(hot.firstMedianMs, 20);
  assert.equal(hot.lastMedianMs, 26);
  assert.equal(hot.driftPct, 30);
  assert.equal(hot.stable, false);
  assert.equal(hot.thermalSuspect, true, 'a rise over 10 % is suspected thermal throttling');

  const falling = sustainedTrend(Array.from({ length: 30 }, (_, index) => ({ interval: index < 15 ? 40 : 30 })));
  assert.equal(falling.driftPct, -25);
  assert.equal(falling.stable, true, 'a fall is not thermal throttling');
  assert.equal(falling.thermalSuspect, false);

  const few = sustainedTrend([{ interval: 20 }]);
  assert.equal(few.samples, 1);
  assert.equal(few.stable, null);
  assert.equal(few.thermalSuspect, null);
});

test('the heap trend reads growth and peak from the real heap samples', () => {
  const steady = heapTrend([{ heapMB: 25 }, { heapMB: 26 }, { heapMB: 25.5 }]);
  assert.equal(steady.firstMB, 25);
  assert.equal(steady.lastMB, 25.5);
  assert.equal(steady.peakMB, 26);
  assert.equal(steady.growthMB, 0.5);
  assert.equal(steady.stable, true);
  const growing = heapTrend([{ heapMB: 20 }, { heapMB: 50 }, { heapMB: 75 }]);
  assert.equal(growing.growthMB, 55);
  assert.equal(growing.stable, false);
  const empty = heapTrend([]);
  assert.equal(empty.samples, 0);
  assert.equal(empty.stable, null);
});

test('overdraw is read from the additive probe’s real pixel values', () => {
  // 4 pixels: 0 layers, 1 layer, 3 layers, 7 layers.
  const pixels = new Uint8Array(4 * 4);
  pixels[4] = 2;
  pixels[8] = 6;
  pixels[12] = 14;
  const summary = overdrawSummary(pixels, 2, 2);
  assert.equal(summary.width, 2);
  assert.equal(summary.height, 2);
  assert.equal(summary.coveredPct, 75);
  assert.equal(summary.layersPerScreen, 2.75, '11 layers over 4 screen pixels');
  assert.equal(summary.averageLayers, 3.67, '11 layers over the 3 covered pixels');
  assert.equal(summary.maxLayers, 7);
  assert.equal(summary.over2Pct, 50);
  assert.equal(summary.over3Pct, 50);
  assert.equal(summary.over5Pct, 25);

  const unit = overdrawSummary(Uint8Array.from([0, 0, 0, 0, 4, 0, 0, 0]), 2, 1, { unit: 4 });
  assert.equal(unit.coveredPct, 50);
  assert.equal(unit.maxLayers, 1);

  const missing = overdrawSummary(null, 160, 90);
  assert.equal(missing.coveredPct, 0);
  assert.equal(missing.layersPerScreen, 0);
  const short = overdrawSummary(new Uint8Array(10), 160, 90);
  assert.equal(short.coveredPct, 0, 'a partial readback is not counted as a full screen');
});

test('texture and geometry estimates count each unique object once', () => {
  const photo = { uuid: 'photo', image: { width: 1024, height: 512 } };
  const tiny = { uuid: 'tiny', image: { width: 1, height: 1 } };
  const placeholder = { uuid: 'none', image: null };
  const textures = estimateTextureBytes([photo, photo, tiny, placeholder, null]);
  assert.equal(textures.textures, 3);
  assert.equal(textures.bytes, 1024 * 512 * 4 + 4);
  const video = { uuid: 'video', image: { videoWidth: 320, videoHeight: 240 } };
  assert.equal(estimateTextureBytes([video]).bytes, 320 * 240 * 4);
  assert.equal(estimateTextureBytes([video], 3).bytes, 320 * 240 * 3);

  const position = { array: new Float32Array(9) };
  const index = { array: new Uint16Array(6) };
  const geometry = { uuid: 'box', attributes: { position }, index };
  const other = { uuid: 'other', attributes: { position: { array: new Float32Array(3) } } };
  const geometries = estimateGeometryBytes([geometry, geometry, other, { uuid: 'empty' }]);
  assert.equal(geometries.geometries, 3);
  assert.equal(geometries.bytes, 9 * 4 + 6 * 2 + 3 * 4);
  assert.equal(estimateGeometryBytes([geometry]).bytes, 48);
  assert.equal(estimateGeometryBytes([]).geometries, 0);
});

test('the render pixels match the drawing buffer the renderer really sets', () => {
  const low = renderPixels(393, 852, 0.45);
  assert.equal(low.css, Math.round(393 * 852));
  assert.equal(low.width, Math.floor(393 * 0.45));
  assert.equal(low.height, Math.floor(852 * 0.45));
  assert.equal(low.pixels, low.width * low.height);
  assert.equal(low.pixelRatio, 0.45);
  const high = renderPixels(1280, 800, 2);
  assert.equal(high.width, 2560);
  assert.equal(high.height, 1600);
  assert.equal(high.pixels, 2560 * 1600);
  const fallback = renderPixels(100, 50, 0);
  assert.equal(fallback.pixelRatio, 1);
  assert.equal(fallback.width, 100);
  assert.equal(fallback.height, 50);
});

test('the GPU timer is only claimed when the context really has the extension', () => {
  class FakeWebGL2 {}
  const withTimer = {
    getExtension(name) {
      return name === 'EXT_disjoint_timer_query_webgl2' ? {} : null;
    },
  };
  const withoutTimer = {
    getExtension() {
      return null;
    },
  };
  const throwing = {
    getExtension() {
      throw new Error('denied');
    },
  };
  Object.setPrototypeOf(withTimer, FakeWebGL2.prototype);
  Object.setPrototypeOf(withoutTimer, FakeWebGL2.prototype);
  Object.setPrototypeOf(throwing, FakeWebGL2.prototype);
  assert.equal(gpuTimerSupported(withTimer, FakeWebGL2), true);
  assert.equal(gpuTimerSupported(withoutTimer, FakeWebGL2), false);
  assert.equal(gpuTimerSupported(throwing, FakeWebGL2), false);
  assert.equal(gpuTimerSupported(withTimer, undefined), false, 'a WebGL1 context has no WebGL2 timer');
  assert.equal(gpuTimerSupported(null, FakeWebGL2), false);

  assert.equal(gpuSampleMs(true, false, 2500000), 2.5);
  assert.equal(gpuSampleMs(true, false, 123456), 0.123);
  assert.equal(gpuSampleMs(false, false, 2500000), null, 'an unavailable result is not a sample');
  assert.equal(gpuSampleMs(true, true, 2500000), null, 'a disjoint timer result is dropped');
  assert.equal(gpuSampleMs(true, false, -1), null);
  assert.equal(gpuSampleMs(true, false, Number.NaN), null);
});

test('every tier has a quality floor in real device pixels per CSS pixel', () => {
  const low = tierRenderProfile('low');
  const medium = tierRenderProfile('medium');
  const high = tierRenderProfile('high');
  assert.equal(low.pixelRatioFloor, 0.6);
  assert.equal(medium.pixelRatioFloor, 0.85);
  assert.equal(high.pixelRatioFloor, 1);
  assert.ok(medium.pixelRatioFloor > low.pixelRatioFloor && high.pixelRatioFloor > medium.pixelRatioFloor);
  assert.ok(high.pixelRatioFloor <= high.pixelRatioCap, 'the floor never asks for more pixels than the cap');
  assert.equal(low.targetFps, 30);
  assert.equal(medium.targetFps, 45);
  assert.equal(high.targetFps, 55);

  // The scale floor that reaches the quality floor on a real device.
  assert.equal(scaleFloorFor('low', 2), 0.6, 'Low keeps its Phase 3 floor exactly');
  assert.equal(scaleFloorFor('low', 1), 0.6);
  assert.equal(scaleFloorFor('high', 2), 0.77, 'High keeps 1.0 device px per CSS px: 0.77 × 1.3 = 1.001');
  assert.equal(scaleFloorFor('high', 1), 1, 'on a DPR 1 device High stays at 1:1 and steps the tier down instead');
  assert.equal(scaleFloorFor('medium', 2), 0.709);
  assert.equal(scaleFloorFor('medium', 1), 0.85);
  assert.equal(scaleFloorFor('high', 3), 0.77, 'the cap holds above DPR 2 as well');
  assert.equal(scaleFloorFor('high', 2, true), 0.6, 'a software renderer keeps its own 0.6 floor');

  // The floor is a real pixel ratio: at it the renderer is never under its
  // quality floor, which is exactly what Mission 02 lost at 0.78.
  assert.ok(pixelRatioFor('high', 2, scaleFloorFor('high', 2)) >= high.pixelRatioFloor);
  assert.ok(pixelRatioFor('medium', 2, scaleFloorFor('medium', 2)) >= medium.pixelRatioFloor);
  assert.ok(pixelRatioFor('low', 2, scaleFloorFor('low', 2)) >= low.pixelRatioFloor);
  const buffer = renderPixels(393, 852, pixelRatioFor('high', 2, scaleFloorFor('high', 2)));
  assert.ok(buffer.height >= 852, 'the High buffer at the floor is at least the CSS height, never 664');
});

test('the tier scale steps down only on a sustained miss and never under its floor', () => {
  const floor = scaleFloorFor('high', 2);
  const high = { ...tierRenderProfile('high'), scaleFloor: 0.6 };
  // 55 fps budget is 18.2 ms: a P95 of 24 ms misses it by more than 5 %.
  const first = nextQualityScale({ fps: 60, p95Ms: 24 }, { scale: 1 }, high);
  assert.equal(first.changed, false, 'one jittery window is not a miss on medium/high');
  assert.equal(first.reason, 'hold');
  assert.equal(first.missWindows, 1);
  assert.equal(first.scale, 1);

  const second = nextQualityScale({ fps: 60, p95Ms: 24 }, { scale: 1, missWindows: 1, sinceChangeMs: 5000 }, high);
  assert.equal(second.changed, true);
  assert.equal(second.reason, 'p95-miss');
  assert.equal(second.scale, 0.75, 'the tier steps down by its own 25 %');
  assert.equal(second.missWindows, 0);

  const held = nextQualityScale({ fps: 20, p95Ms: 40 }, { scale: 0.9, missWindows: 1, sinceChangeMs: 200 }, high);
  assert.equal(held.changed, false, 'a miss inside the hold window keeps the scale');
  assert.equal(held.reason, 'hold');

  const fpsMiss = nextQualityScale({ fps: 40, p95Ms: 16 }, { scale: 1, missWindows: 1, sinceChangeMs: 5000 }, { ...high, p95MissRatio: 2 });
  assert.equal(fpsMiss.changed, true);
  assert.equal(fpsMiss.reason, 'fps-miss', 'a median fps under the 85 % band is a miss of its own');

  // A step never crosses the tier's real floor: on the DPR 2 iPhone the
  // quality floor of High is 0.77, so the 25 % step from 1 stops on it.
  const floored = { ...tierRenderProfile('high'), scaleFloor: floor };
  const stop = nextQualityScale({ fps: 60, p95Ms: 24 }, { scale: 1, missWindows: 1, sinceChangeMs: 5000 }, floored);
  assert.equal(stop.changed, true);
  assert.equal(stop.scale, floor, 'the 25 % step from 1 stops on the 0.77 floor, never at 0.75');
  assert.equal(stop.atFloor, true);
  assert.equal(pixelRatioFor('high', 2, stop.scale) >= 1, true, 'the floor is 1.001 device px per CSS px, never 0.975');

  // At the floor a miss lowers nothing: the picture keeps its quality.
  const atFloor = nextQualityScale({ fps: 60, p95Ms: 24 }, { scale: floor, missWindows: 1, sinceChangeMs: 5000 }, floored);
  assert.equal(atFloor.changed, false);
  assert.equal(atFloor.reason, 'quality-floor');
  assert.equal(atFloor.scale, floor);
  assert.equal(atFloor.atFloor, true);
});

test('the resolution comes back only after the whole restore window, never oscillating', () => {
  const high = { ...tierRenderProfile('high'), scaleFloor: scaleFloorFor('high', 2) };
  const good = { fps: 60, p95Ms: 16 };

  const firstGood = nextQualityScale(good, { scale: 0.8, goodWindows: 0, sinceChangeMs: 9000 }, high);
  assert.equal(firstGood.changed, false);
  assert.equal(firstGood.reason, 'restore-wait');
  assert.equal(firstGood.goodWindows, 1);

  const notHeld = nextQualityScale(good, { scale: 0.8, goodWindows: 2, sinceChangeMs: 1000 }, high);
  assert.equal(notHeld.changed, false, 'the time since the last step still holds the restore');
  assert.equal(notHeld.reason, 'restore-wait');
  assert.equal(notHeld.goodWindows, 3);

  const restored = nextQualityScale(good, { scale: 0.8, goodWindows: 3, sinceChangeMs: 6000 }, high);
  assert.equal(restored.changed, true);
  assert.equal(restored.reason, 'restore');
  assert.equal(restored.scale, 0.896, 'the restore steps up by the tier 12 %');
  assert.equal(restored.goodWindows, 0);

  const top = nextQualityScale(good, { scale: 1, goodWindows: 3, sinceChangeMs: 6000 }, high);
  assert.equal(top.changed, false, 'the scale never goes above 1');
  assert.equal(top.reason, 'inside-budget');

  // Between the down threshold (85 % of target) and the restore threshold
  // (the target itself) nothing moves: the band that keeps it steady.
  const band = nextQualityScale({ fps: 50, p95Ms: 17 }, { scale: 0.8, goodWindows: 3, sinceChangeMs: 9000 }, high);
  assert.equal(band.changed, false, 'a tier that is only just inside its budget is not restored');
  assert.equal(band.reason, 'inside-budget');

  // Low keeps its Phase 3 rule: the room itself calls nextRenderScale there,
  // and the tier profile still carries that rule unchanged.
  const low = tierRenderProfile('low');
  assert.equal(low.targetFps, 30);
  assert.equal(low.scaleFloor, 0.6);
  assert.equal(low.scaleDown, 0.15);
  assert.equal(low.scaleUp, 0.08);
  assert.equal(low.scaleHoldMs, 6000);
  assert.equal(low.missWindows, 1, 'Low reacts to the first window, as it did before');
  assert.equal(scaleFloorFor('low', 2), low.scaleFloor);
});

test('the static shadow map is redrawn only for a moved caster and at the tier interval', () => {
  const low = tierRenderProfile('low');
  const medium = tierRenderProfile('medium');
  const high = tierRenderProfile('high');
  assert.equal(low.shadowIntervalMs, 0, 'Low has no shadow map to redraw');
  assert.equal(medium.shadowIntervalMs, 170);
  assert.equal(high.shadowIntervalMs, 120);
  assert.ok(high.shadowIntervalMs < medium.shadowIntervalMs, 'High redraws its shadow more often than Medium');

  // Idle frames with no moved caster never redraw the map.
  assert.equal(shadowUpdateDue(false, 1000, 0, high), false);
  assert.equal(shadowUpdateDue(false, 100000, 0, low), false);
  // A moved caster redraws at most once per the tier interval.
  assert.equal(shadowUpdateDue(true, 100, 0, high), false, 'the 120 ms interval has not passed yet');
  assert.equal(shadowUpdateDue(true, 119, 0, high), false);
  assert.equal(shadowUpdateDue(true, 120, 0, high), true);
  assert.equal(shadowUpdateDue(true, 239, 120, high), false);
  assert.equal(shadowUpdateDue(true, 240, 120, high), true);
  assert.equal(shadowUpdateDue(true, 169, 0, medium), false);
  assert.equal(shadowUpdateDue(true, 170, 0, medium), true);
  assert.equal(shadowUpdateDue(true, 1000, 0, low), false, 'Low has no shadow map to redraw');
  assert.equal(shadowUpdateDue(true, Number.NaN, 0, high), false);
  assert.equal(shadowUpdateDue(true, 500, Number.NaN, high), true, 'the first moved caster draws at once');
});

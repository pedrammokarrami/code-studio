/* ONE ROOM — performance measuring, as pure functions (Phase 3).
 *
 * No three.js import: every rule the page uses to summarise real frame times,
 * long tasks, the GPU timer query, overdraw and the adaptive render scale is a
 * pure function here, so `node:test` can check it without a browser. The room
 * only feeds it measurements it really took; nothing here invents a number.
 */

/** The nearest-rank quantile of a list of numbers (q in 0..1). */
export function quantile(values, q) {
  if (!Array.isArray(values) || !values.length) return null;
  const sorted = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (!sorted.length) return null;
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}

function round1(value) {
  return value === null || value === undefined || !Number.isFinite(value) ? null : Math.round(value * 10) / 10;
}

/**
 * Summarise the rendered frames of the page's own loop:
 *   samples: [{ interval, jsMs, drawMs, gpuMs? }]
 * `interval` is the start-to-start time of rendered frames (frame pacing),
 * `jsMs` the page's own JS, `drawMs` the time render() took (the CPU side of
 * the submission; in SwiftShader that is the CPU rasteriser), and `gpuMs` only
 * when a GL timer query really returned a value. No CPU time is ever put in the
 * GPU fields. `targetMs` is the frame budget of the tier (16.7 ms at 60 fps,
 * 33.3 ms at 30 fps) used for the share of frames inside the budget.
 */
export function summarizeFrames(samples, { targetMs = 33.3 } = {}) {
  const list = Array.isArray(samples) ? samples : [];
  const intervals = list.map((one) => one.interval).filter((value) => Number.isFinite(value) && value > 0);
  const js = list.map((one) => one.jsMs).filter((value) => Number.isFinite(value));
  const draws = list.map((one) => one.drawMs).filter((value) => Number.isFinite(value));
  const works = list.map((one) => one.jsMs + one.drawMs).filter((value) => Number.isFinite(value));
  const gpus = list.map((one) => one.gpuMs).filter((value) => Number.isFinite(value) && value >= 0);
  const medianInterval = quantile(intervals, 0.5);
  const p95 = quantile(intervals, 0.95);
  const within = targetMs > 0 && intervals.length ? intervals.filter((value) => value <= targetMs).length : 0;
  const workWithin = targetMs > 0 && works.length ? works.filter((value) => value <= targetMs).length : 0;
  return {
    frames: intervals.length,
    windowMs: list.length >= 2 ? Math.round((list[list.length - 1].at || 0) - (list[0].at || 0)) : 0,
    frameMedianMs: round1(medianInterval),
    frameP95Ms: round1(p95),
    frameP99Ms: round1(quantile(intervals, 0.99)),
    frameMaxMs: round1(intervals.length ? Math.max(...intervals) : null),
    fpsMedian: medianInterval ? round1(1000 / medianInterval) : null,
    fpsLow: quantile(intervals, 0.99) ? round1(1000 / quantile(intervals, 0.99)) : null,
    withinTargetPct: intervals.length ? Math.round((within / intervals.length) * 100) : null,
    workWithinTargetPct: works.length ? Math.round((workWithin / works.length) * 100) : null,
    jsMedianMs: round1(quantile(js, 0.5)),
    jsP95Ms: round1(quantile(js, 0.95)),
    jsP99Ms: round1(quantile(js, 0.99)),
    drawMedianMs: round1(quantile(draws, 0.5)),
    drawP95Ms: round1(quantile(draws, 0.95)),
    drawP99Ms: round1(quantile(draws, 0.99)),
    workMedianMs: round1(quantile(works, 0.5)),
    workP95Ms: round1(quantile(works, 0.95)),
    workP99Ms: round1(quantile(works, 0.99)),
    gpuSamples: gpus.length,
    gpuMedianMs: round1(quantile(gpus, 0.5)),
    gpuP95Ms: round1(quantile(gpus, 0.95)),
    gpuP99Ms: round1(quantile(gpus, 0.99)),
  };
}

/** Main-thread long tasks (PerformanceObserver 'longtask'), as measured. */
export function summarizeLongTasks(entries) {
  const list = Array.isArray(entries) ? entries : [];
  const durations = list.map((one) => Number(one.duration) || 0).filter((value) => value > 0);
  const total = durations.reduce((sum, value) => sum + value, 0);
  return {
    count: durations.length,
    totalMs: Math.round(total),
    maxMs: durations.length ? Math.round(Math.max(...durations)) : 0,
    medianMs: round1(quantile(durations, 0.5)),
    recent: list.slice(-6).map((one) => ({ startMs: Math.round(one.start || 0), durationMs: Math.round(one.duration || 0) })),
  };
}

/**
 * The render budget of one quality tier (Mission 02 rendering performance).
 * Low is the reference and keeps the Phase 3 behaviour exactly (pixel ratio 1,
 * 15 % down, 8 % up, floor 0.6, held 6 s, transmission target at 0.5).
 * Medium and high cap the pixel ratio lower, draw the transmission target at a
 * much smaller fraction (the glass shade is tiny and already mipmap-blurred)
 * and adapt faster, so a phone that cannot hold the tier steps its internal
 * resolution down in seconds instead of minutes. No feature is removed: the
 * same scene, lights, shadows, textures and viewports stay on every tier.
 */
export const RENDER_TIERS = Object.freeze({
  low: Object.freeze({
    pixelRatioCap: 1,
    scaleFloor: 0.6,
    scaleDown: 0.15,
    scaleUp: 0.08,
    scaleHoldMs: 6000,
    adaptMs: 2500,
    transmissionScale: 0.5,
  }),
  medium: Object.freeze({
    pixelRatioCap: 1.2,
    scaleFloor: 0.6,
    scaleDown: 0.25,
    scaleUp: 0.08,
    scaleHoldMs: 1000,
    adaptMs: 1000,
    transmissionScale: 0.3,
  }),
  high: Object.freeze({
    pixelRatioCap: 1.3,
    scaleFloor: 0.6,
    scaleDown: 0.25,
    scaleUp: 0.08,
    scaleHoldMs: 1000,
    adaptMs: 1000,
    transmissionScale: 0.4,
  }),
});

/** One tier's render budget, Low when the name is unknown. */
export function tierRenderProfile(level) {
  return RENDER_TIERS[level] || RENDER_TIERS.low;
}

/**
 * The renderer's pixel ratio for one tier: the device pixel ratio capped by
 * the tier (never above 1 on low, 1.2 on medium, 1.3 on high), times the
 * adaptive render scale. A software renderer draws at 0.45 of that (at least
 * 0.28), exactly as before. Low is unchanged: 1 on a real GPU.
 */
export function pixelRatioFor(level, devicePixelRatio, renderScale = 1, software = false) {
  const tier = tierRenderProfile(level);
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const scale = Number.isFinite(renderScale) && renderScale > 0 ? renderScale : 1;
  const scaled = Math.min(dpr, tier.pixelRatioCap) * scale;
  return software ? Math.max(0.28, scaled * 0.45) : scaled;
}

/**
 * The next adaptive render scale for the measured fps of a tier's window.
 * `scale` stays the same inside the band (85 % of the target to 115 % of it),
 * steps down by 15 % (to a floor of 0.6) when the device misses the target,
 * and steps up by 8 % when it holds above it. Returned unchanged inside the
 * band, so the scale never oscillates around one value. When a real P95
 * frame time (`p95Ms`) is given and misses the tier's frame budget by more
 * than 5 % — the criterion the target is stated in — it also steps down even
 * if the average fps is inside the band: a tier that is smooth on average but
 * spikes above 18.2 ms / 22.2 ms is not inside its P95 target. Low passes no
 * P95, so the reference tier keeps its exact Phase 3 rule.
 */
export function nextRenderScale(fps, target, scale, { floor = 0.6, down = 0.15, up = 0.08 } = {}, p95Ms = null) {
  const current = Math.max(floor, Math.min(1, Number.isFinite(scale) && scale > 0 ? scale : 1));
  if (!Number.isFinite(target) || target <= 0) return current;
  const p95Miss = Number.isFinite(p95Ms) && p95Ms > (1000 / target) * 1.05;
  if ((p95Miss || (Number.isFinite(fps) && fps < target * 0.85)) && current > floor) {
    return Math.max(floor, Math.round(current * (1 - down) * 1000) / 1000);
  }
  if (!p95Miss && Number.isFinite(fps) && fps > target * 1.15 && current < 1) {
    return Math.min(1, Math.round(current * (1 + up) * 1000) / 1000);
  }
  return current;
}

/**
 * A sustained session's frame pacing: the median of the first third and of the
 * last third. A rise over 10 % is flagged as suspected thermal throttling
 * (a real device test confirms the cause; this only reads the frames).
 */
export function sustainedTrend(samples) {
  const list = (Array.isArray(samples) ? samples : []).filter((one) => Number.isFinite(one.interval) && one.interval > 0);
  if (list.length < 6) {
    return { samples: list.length, firstMedianMs: null, lastMedianMs: null, driftPct: null, stable: null, thermalSuspect: null };
  }
  const third = Math.max(1, Math.floor(list.length / 3));
  const firstMedian = quantile(list.slice(0, third).map((one) => one.interval), 0.5);
  const lastMedian = quantile(list.slice(-third).map((one) => one.interval), 0.5);
  const drift = firstMedian ? ((lastMedian - firstMedian) / firstMedian) * 100 : 0;
  return {
    samples: list.length,
    firstMedianMs: round1(firstMedian),
    lastMedianMs: round1(lastMedian),
    driftPct: Math.round(drift * 10) / 10,
    stable: drift <= 10,
    thermalSuspect: drift > 10,
  };
}

/** The heap of a sustained session: growth from first to last and the peak. */
export function heapTrend(samples) {
  const values = (Array.isArray(samples) ? samples : []).map((one) => one.heapMB).filter((value) => Number.isFinite(value));
  if (!values.length) return { samples: 0, firstMB: null, lastMB: null, peakMB: null, growthMB: null, stable: null };
  const first = values[0];
  const last = values[values.length - 1];
  const peak = Math.max(...values);
  const growth = last - first;
  return {
    samples: values.length,
    firstMB: round1(first),
    lastMB: round1(last),
    peakMB: round1(peak),
    growthMB: round1(growth),
    stable: growth < 40 && peak - first < 60,
  };
}

/**
 * Overdraw from an additive probe render. Every fragment adds 2/255 to the red
 * channel of a cleared (black) target, so a pixel value of 2 × layers means the
 * pixel was drawn `layers` times. `pixels` is the real RGBA readback, row by row.
 */
export function overdrawSummary(pixels, width, height, { unit = 2 } = {}) {
  const total = Math.max(0, width * height);
  if (!pixels || !total || pixels.length < total * 4) {
    return { width, height, coveredPct: 0, layersPerScreen: 0, averageLayers: 0, maxLayers: 0, over2Pct: 0, over3Pct: 0, over5Pct: 0 };
  }
  let sum = 0;
  let covered = 0;
  let max = 0;
  let over2 = 0;
  let over3 = 0;
  let over5 = 0;
  for (let index = 0; index < total; index += 1) {
    const layers = pixels[index * 4] / unit;
    if (layers <= 0) continue;
    covered += 1;
    sum += layers;
    if (layers > max) max = layers;
    if (layers >= 2) over2 += 1;
    if (layers >= 3) over3 += 1;
    if (layers >= 5) over5 += 1;
  }
  return {
    width,
    height,
    coveredPct: Math.round((covered / total) * 100),
    layersPerScreen: Math.round((sum / total) * 100) / 100,
    averageLayers: covered ? Math.round((sum / covered) * 100) / 100 : 0,
    maxLayers: Math.round(max * 10) / 10,
    over2Pct: Math.round((over2 / total) * 100),
    over3Pct: Math.round((over3 / total) * 100),
    over5Pct: Math.round((over5 / total) * 100),
  };
}

/** Estimated decoded RGBA bytes of a texture image (an estimate, not GPU memory). */
export function estimateTextureBytes(textures, bytesPerPixel = 4) {
  const unique = new Map();
  for (const texture of textures || []) {
    if (!texture) continue;
    const key = texture.uuid || texture;
    if (unique.has(key)) continue;
    const image = texture.image || texture.source?.data || null;
    const width = Number(image && (image.width || image.videoWidth)) || 0;
    const height = Number(image && (image.height || image.videoHeight)) || 0;
    if (width <= 0 || height <= 0) {
      unique.set(key, 0);
      continue;
    }
    unique.set(key, width * height * bytesPerPixel);
  }
  let bytes = 0;
  for (const value of unique.values()) bytes += value;
  return { textures: unique.size, bytes };
}

/** Estimated bytes held by geometries' attribute arrays (real byteLengths, JS arrays). */
export function estimateGeometryBytes(geometries) {
  const unique = new Map();
  for (const geometry of geometries || []) {
    if (!geometry) continue;
    const key = geometry.uuid || geometry;
    if (unique.has(key)) continue;
    let bytes = 0;
    for (const attribute of Object.values(geometry.attributes || {})) {
      if (attribute && attribute.array && attribute.array.byteLength) bytes += attribute.array.byteLength;
    }
    if (geometry.index && geometry.index.array && geometry.index.array.byteLength) bytes += geometry.index.array.byteLength;
    unique.set(key, bytes);
  }
  let bytes = 0;
  for (const value of unique.values()) bytes += value;
  return { geometries: unique.size, bytes };
}

/** The pixels of the canvas the renderer is really drawing into (not CSS pixels). */
export function renderPixels(width, height, pixelRatio) {
  const ratio = Number.isFinite(pixelRatio) && pixelRatio > 0 ? pixelRatio : 1;
  // three sets canvas.width/height with Math.floor(width * pixelRatio).
  const pxWidth = Math.floor(width * ratio);
  const pxHeight = Math.floor(height * ratio);
  return {
    css: Math.round(width * height),
    width: pxWidth,
    height: pxHeight,
    pixels: pxWidth * pxHeight,
    pixelRatio: ratio,
  };
}

/**
 * Whether the WebGL2 context offers EXT_disjoint_timer_query_webgl2. The GPU
 * timer is only claimed when the extension really exists; otherwise the room's
 * render() time is CPU submission time and no GPU millisecond is reported.
 */
export function gpuTimerSupported(context, WebGL2 = globalThis.WebGL2RenderingContext) {
  try {
    if (!context || !WebGL2 || !(context instanceof WebGL2)) return false;
    return Boolean(context.getExtension('EXT_disjoint_timer_query_webgl2'));
  } catch {
    return false;
  }
}

/**
 * A GPU timer sample in milliseconds from a query result in nanoseconds, or
 * null when the query is not available or the GPU timer was disjoint.
 */
export function gpuSampleMs(resultAvailable, disjoint, nanoseconds) {
  if (!resultAvailable || disjoint) return null;
  const value = Number(nanoseconds);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round((value / 1e6) * 1000) / 1000;
}

/* ONE ROOM — Android physical device validation harness (Mission 03)
 *
 * Paste this whole file into Chrome's DevTools console on the physical Android
 * phone, on the ONE ROOM page, after the mission has reached COMPLETED.
 * It only reads the room's own measurements (window.oneRoom) and never changes
 * the app. It prints every step, keeps the result in window.__oneRoomAndroid
 * and puts the JSON on the clipboard (copy()).
 *
 * It was written for the Android run and has never been run on a real Android:
 * nothing it would print is claimed in the report until it has.
 */
(async () => {
  const room = window.oneRoom;
  if (!room) {
    console.error('[android-validation] window.oneRoom is missing: open the ONE ROOM page first');
    return null;
  }
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const log = (...args) => console.log('[android-validation]', ...args);
  const round = (value) => (typeof value === 'number' ? Math.round(value * 10) / 10 : null);

  // A WebGL context lost or restored is counted for the whole session.
  const context = { lost: 0, restored: 0 };
  const canvas = document.querySelector('canvas');
  if (canvas) {
    canvas.addEventListener('webglcontextlost', () => { context.lost += 1; }, false);
    canvas.addEventListener('webglcontextrestored', () => { context.restored += 1; }, false);
  } else {
    log('no canvas found: the room may be on the flat plan (stats().flat)');
  }

  // The exact device, Android version and Chrome version the browser reports.
  let highEntropy = null;
  try {
    if (navigator.userAgentData && navigator.userAgentData.getHighEntropyValues) {
      highEntropy = await navigator.userAgentData.getHighEntropyValues([
        'model', 'platform', 'platformVersion', 'uaFullVersion', 'architecture', 'bitness', 'fullVersionList',
      ]);
    }
  } catch (caught) {
    highEntropy = { error: String(caught && caught.message ? caught.message : caught) };
  }

  const result = {
    harness: 'android-one-room-validation.js v1 (ONE ROOM Mission 03)',
    startedAt: new Date().toISOString(),
    device: {
      userAgent: navigator.userAgent,
      userAgentData: highEntropy,
      platform: navigator.platform || null,
      languages: navigator.languages || [navigator.language],
      viewport: { width: window.innerWidth, height: window.innerHeight },
      screen: { width: window.screen.width, height: window.screen.height },
      devicePixelRatio: window.devicePixelRatio || 1,
      hardwareConcurrency: Number(navigator.hardwareConcurrency) || null,
      deviceMemoryGB: Number(navigator.deviceMemory) || null,
      touch: Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches),
      startQuality: room.benchmark().quality,
      benchmark: room.benchmark(),
      stats: room.stats(),
    },
    tiers: {},
    overdraw: {},
    sustained: null,
    context,
  };
  log('device', JSON.stringify(result.device));

  // Low, medium and high at the fixed completed state.
  for (const tier of ['low', 'medium', 'high']) {
    room.setQuality(tier);
    await sleep(3000);      // let the tier settle; the founder's choice is held
    room.profileReset();    // clean window: frames, GPU samples, long tasks
    await sleep(6000);      // fill the room's own ~240-frame window
    const profile = room.profile();
    result.tiers[tier] = { profile, stats: room.stats(), context: { ...context } };
    log(tier, 'profile', JSON.stringify(profile));
  }

  // The overdraw probe of the fixed view at each tier.
  for (const tier of ['low', 'medium', 'high']) {
    room.setQuality(tier);
    await sleep(2000);
    const probe = room.overdraw();
    result.overdraw[tier] = probe;
    log(tier, 'overdraw', JSON.stringify(probe));
  }

  // 10 minutes in low with an independent requestAnimationFrame sampler.
  room.setQuality('low');
  await sleep(2000);
  room.profileReset();
  const frames = [];
  let last = 0;
  let running = true;
  const tick = (time) => {
    if (last) frames.push(time - last);
    last = time;
    if (running) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);

  const started = performance.now();
  const waits = [30000, 30000, 60000, 60000, 60000, 60000];
  const windows = [];
  for (let index = 0; index < waits.length; index += 1) {
    await sleep(waits[index]);
    const sorted = frames.slice().sort((a, b) => a - b);
    const quantile = (q) => {
      if (!sorted.length) return null;
      return round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]);
    };
    const entry = {
      win: index + 1,
      atSeconds: round((performance.now() - started) / 1000),
      samples: sorted.length,
      rafMedianMs: quantile(0.5),
      rafP95Ms: quantile(0.95),
      rafP99Ms: quantile(0.99),
      rafMaxMs: sorted.length ? round(sorted[sorted.length - 1]) : null,
      profile: room.profile(),
      stats: room.stats(),
      context: { ...context },
    };
    frames.length = 0;      // the next window is independent
    windows.push(entry);
    log('window', JSON.stringify(entry));
  }
  running = false;
  result.sustained = {
    quality: 'low',
    continuousSeconds: round((performance.now() - started) / 1000),
    waitSeconds: waits.reduce((total, value) => total + value, 0),
    windows,
  };
  result.endedAt = new Date().toISOString();

  window.__oneRoomAndroid = result;
  const text = JSON.stringify(result, null, 2);
  if (typeof copy === 'function') copy(text);
  log('done: window.__oneRoomAndroid holds the result; copy() put the JSON on the clipboard');
  return result;
})();

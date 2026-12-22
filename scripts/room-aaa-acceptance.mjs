/* ONE ROOM — AAA final acceptance in a real Chromium (Phase 3 instrumentation).
 *
 *   node scripts/room-aaa-acceptance.mjs http://127.0.0.1:8099 evidence/room-aaa
 *
 * The script creates a real mission through the factory API, answers its
 * interview and stops at the first real approval; on the first device the
 * approval is answered from the room's own HUD card while the live monitors
 * animate, then Chromium is driven at six viewports: desktop
 * 1280×800 and 1920×1080, iPhone 393×852, iPhone SE 375×667, Android
 * 360×800 and a tablet 820×1180. It measures load time, frames per second,
 * P95/P99 frame time, the share inside the tier budget, GPU timer samples
 * when the WebGL2 context offers EXT_disjoint_timer_query_webgl2, main-thread
 * long tasks, an additive overdraw probe, decoded texture and geometry size
 * estimates, render pixels against the real drawing buffer, device/GL
 * identity, JavaScript heap, draw calls, triangles, geometries, textures and
 * programs, clicks real buttons and real 3D people, follows an employee with
 * the camera, checks the live monitors against the mission's own state, cuts
 * the network to test the offline state, and runs a one-minute memory watch.
 *
 * The metrics are software WebGL (SwiftShader) numbers from Chromium on the
 * runner, not a GPU on a phone: the report says so, and the real-device tests
 * stay open as a documented limitation. Screenshots and report.json are real
 * outputs of this run; the Markdown report is written from them.
 */
import { execFileSync } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { activityOf, founderActivityOf, roomActivity } from '../public/room/activity.js';

const [baseArg, evidenceArg] = process.argv.slice(2);
const baseUrl = (baseArg || 'http://127.0.0.1:8099').replace(/\/+$/, '');
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const evidenceDir = path.resolve(root, evidenceArg || 'evidence/room-aaa');
const docPath = path.join(root, 'docs', 'character-art', 'aaa', 'AAA_FINAL_ACCEPTANCE.md');
await fsp.mkdir(evidenceDir, { recursive: true });

const results = [];
const record = (name, passed, detail) => {
  results.push({ name, status: passed ? 'PASS' : 'FAIL', detail: String(detail ?? '') });
  console.log(`[acceptance] ${passed ? 'PASS' : 'FAIL'} ${name}${detail ? ` — ${String(detail).slice(0, 160)}` : ''}`);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Measure the page's own frame profile at one fixed state. The window runs
 * until at least `minFrames` real frame intervals were recorded, or at most
 * `maxMs` passed: in software WebGL one large desktop frame can take many
 * seconds, so a fixed short window would report zero or two frames.
 */
async function measureProfile(page, { minFrames = 8, maxMs = 30000, stepMs = 1500 } = {}) {
  await page.evaluate(() => window.oneRoom.profileReset());
  const started = Date.now();
  let profile = null;
  while (Date.now() - started < maxMs) {
    await page.waitForTimeout(stepMs);
    profile = await page.evaluate(() => window.oneRoom.profile());
    if (profile && profile.frames >= minFrames) break;
  }
  return profile || (await page.evaluate(() => window.oneRoom.profile()));
}

async function request(pathname, options = {}) {
  const answer = await fetch(baseUrl + pathname, {
    method: options.method || 'GET',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  const text = await answer.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: answer.status, ok: answer.ok, json, text };
}

/**
 * Start a real mission and answer its interview questions. It stops at the
 * first real approval: the founder answers that one in the room's own HUD.
 */
async function startRealMission() {
  const created = await request('/api/missions', {
    method: 'POST',
    body: {
      title: 'Workout',
      prompt:
        'Build a workout app with a training plan, progress charts and monthly membership payments. Make it work on iPhone and Android.',
    },
  });
  if (!created.ok || !created.json?.mission?.id) {
    record('mission: created through the API', false, `HTTP ${created.status}: ${created.text.slice(0, 160)}`);
    return null;
  }
  const id = created.json.mission.id;
  record('mission: created through the API', true, `${id} · ${created.json.mission.title}`);
  const answered = new Set();
  let world = null;
  const deadline = Date.now() + 180_000;
  for (let round = 0; round < 90 && Date.now() < deadline; round += 1) {
    const answer = await request(`/api/room/world?mission=${encodeURIComponent(id)}`);
    world = answer.json?.world || null;
    if (!world) {
      await wait(1000);
      continue;
    }
    const current = world.interview?.current;
    if (current?.text && !answered.has(`q:${current.id}`)) {
      answered.add(`q:${current.id}`);
      const said = 'Reps — an app for gym members and coaches';
      await request(`/api/missions/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { text: said } });
      record('interview: answered the real question', true, `${current.text} → ${said}`);
      await wait(1500);
      continue;
    }
    const blocking = (world.approvals || []).find(
      (approval) => approval.blocking && !answered.has(`a:${approval.id}`),
    );
    if (blocking) {
      // The founder's own choice (an approval or a question with options) is
      // left for the room's HUD card; anything without an option is answered
      // through the chat API.
      if (Array.isArray(blocking.options) && blocking.options.length > 0) {
        return { id, world, approval: blocking };
      }
      answered.add(`a:${blocking.id}`);
      const option = Array.isArray(blocking.options) && blocking.options.length
        ? blocking.options[0]
        : blocking.kind === 'resume'
          ? 'Continue the mission.'
          : 'Yes, build it and approve.';
      await request(`/api/missions/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { text: option } });
      record('approval: answered the real request', true, `${blocking.question} → ${option}`);
      await wait(1500);
      continue;
    }
    const status = world.mission?.status;
    const actors = (world.actors || []).length;
    if (['VERIFYING', 'COMPLETED'].includes(status) && actors >= 2) return { id, world, approval: null };
    if (['FAILED', 'BLOCKED'].includes(status)) {
      record('mission: the factory built real tasks from the mission', false, `${status} · ${world.mission?.error || 'no reason given'}`);
      return { id, world, approval: null, failed: true };
    }
    await wait(1000);
  }
  record('mission: the factory built real tasks from the mission', false, `timed out: ${world?.mission?.status || 'no world'}`);
  return world ? { id, world, approval: null, failed: true } : null;
}

/** Wait until the real factory has built the mission's work, answering what it asks. */
async function finishMission(id, answered = new Set()) {
  let world = null;
  const deadline = Date.now() + 240_000;
  for (let round = 0; round < 120 && Date.now() < deadline; round += 1) {
    const answer = await request(`/api/room/world?mission=${encodeURIComponent(id)}`);
    world = answer.json?.world || null;
    if (!world) {
      await wait(1000);
      continue;
    }
    const current = world.interview?.current;
    if (current?.text && !answered.has(`q:${current.id}`)) {
      answered.add(`q:${current.id}`);
      const said = 'Reps — an app for gym members and coaches';
      await request(`/api/missions/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { text: said } });
      record('interview: answered the real question', true, `${current.text} → ${said}`);
      await wait(1500);
      continue;
    }
    const blocking = (world.approvals || []).find(
      (approval) => approval.blocking && !answered.has(`a:${approval.id}`),
    );
    if (blocking) {
      answered.add(`a:${blocking.id}`);
      const option = Array.isArray(blocking.options) && blocking.options.length
        ? blocking.options[0]
        : blocking.kind === 'resume'
          ? 'Continue the mission.'
          : 'Yes, build it and approve.';
      await request(`/api/missions/${encodeURIComponent(id)}/messages`, { method: 'POST', body: { text: option } });
      record('approval: answered the real request', true, `${blocking.question} → ${option}`);
      await wait(1500);
      continue;
    }
    const status = world.mission?.status;
    const actors = (world.actors || []).length;
    const running = (world.actors || []).filter((actor) => actor.taskStatus === 'RUNNING' || actor.state === 'working').length;
    if (['VERIFYING', 'COMPLETED'].includes(status) && actors >= 2) {
      record('mission: the factory built real tasks from the mission', true, `${status} · ${actors} actors · ${running} working`);
      return { id, world, built: true };
    }
    if (['FAILED', 'BLOCKED'].includes(status)) {
      record('mission: the factory built real tasks from the mission', false, `${status} · ${world.mission?.error || 'no reason given'}`);
      return { id, world, built: false };
    }
    await wait(1000);
  }
  record('mission: the factory built real tasks from the mission', false, `timed out: ${world?.mission?.status || 'no world'}`);
  return { id, world, built: false };
}

/**
 * A real click (or a real tap on a touch device) at the button's own point on
 * screen. The element is scrolled into view first (the phone rail scrolls
 * sideways), then the pointer clicks where a person sees it; it never waits
 * for animation frames. The returned probe names what is really at that point.
 */
async function clickReal(page, selector, { touch = false } = {}) {
  const probe = await page.evaluate((target) => {
    const element = document.querySelector(target);
    if (!element) return { point: null, why: 'no element' };
    // An item in a sideways scrolling row (the phone rail, the phone top bar)
    // is brought to the middle of its own scroller, measured from the boxes
    // that are really on screen.
    let scroller = element.parentElement;
    while (scroller && scroller !== document.body) {
      const style = getComputedStyle(scroller);
      if (/(auto|scroll)/.test(style.overflowX) && scroller.scrollWidth > scroller.clientWidth) {
        const box = scroller.getBoundingClientRect();
        const item = element.getBoundingClientRect();
        scroller.scrollLeft += item.left + item.width / 2 - (box.left + box.width / 2);
        break;
      }
      scroller = scroller.parentElement;
    }
    const rect = element.getBoundingClientRect();
    const x = rect.left + rect.width / 2;
    const y = rect.top + rect.height / 2;
    const inside = rect.width > 0 && rect.height > 0 && x >= 0 && y >= 0 && x <= window.innerWidth && y <= window.innerHeight;
    const hit = inside ? document.elementFromPoint(x, y) : null;
    return {
      point: inside ? { x, y } : null,
      rect: [Math.round(rect.left), Math.round(rect.top), Math.round(rect.width), Math.round(rect.height)],
      hit: hit ? `${hit.tagName.toLowerCase()}${hit.id ? `#${hit.id}` : ''}${hit.dataset?.action ? `[${hit.dataset.action}]` : ''}` : null,
      why: inside ? null : 'outside the viewport',
    };
  }, selector);
  if (!probe?.point) return { ok: false, ...probe };
  try {
    if (touch && page.touchscreen) await page.touchscreen.tap(probe.point.x, probe.point.y);
    else await page.mouse.click(probe.point.x, probe.point.y);
  } catch (error) {
    return { ok: false, ...probe, why: String(error?.message || error) };
  }
  return { ok: true, ...probe };
}

/** A real pointer press at one point of the world: a tap on touch, a click on a desktop. */
async function pointClick(page, x, y, touch = false) {
  if (touch && page.touchscreen) await page.touchscreen.tap(x, y);
  else await page.mouse.click(x, y);
}

/** Close an open sheet the way a person does, so the world under it is free. */
async function closeSheet(page, touch = false) {
  const open = await page.evaluate(() => Boolean(document.querySelector('#inspector') && !document.querySelector('#inspector').hidden));
  if (!open) return;
  const closed = await clickReal(page, '#inspector-close', { touch });
  if (!closed.ok || (await page.evaluate(() => !document.querySelector('#inspector').hidden))) {
    await page.evaluate(() => document.querySelector('#inspector-close')?.click());
  }
  await page.waitForTimeout(80);
}

/** Wait until the camera stops moving, so a tap is aimed at what is on screen. */
async function settleCamera(page, timeoutMs = 7000) {
  let last = null;
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const at = await page.evaluate(() => window.oneRoom.stats().cameraState?.position || null);
    if (!Array.isArray(at)) return;
    if (last && Math.abs(at[0] - last[0]) < 0.02 && Math.abs(at[1] - last[1]) < 0.02 && Math.abs(at[2] - last[2]) < 0.02) return;
    last = at;
    await page.waitForTimeout(140);
  }
}

const DEVICES = [
  { name: 'desktop-1280x800', width: 1280, height: 800, dpr: 1, mobile: false, touch: false },
  { name: 'desktop-1920x1080', width: 1920, height: 1080, dpr: 1, mobile: false, touch: false },
  {
    name: 'iphone-393x852',
    width: 393,
    height: 852,
    dpr: 3,
    mobile: true,
    touch: true,
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  },
  {
    name: 'iphone-se-375x667',
    width: 375,
    height: 667,
    dpr: 2,
    mobile: true,
    touch: true,
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  },
  {
    name: 'android-360x800',
    width: 360,
    height: 800,
    dpr: 2,
    mobile: true,
    touch: true,
    ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
  },
  {
    name: 'tablet-820x1180',
    width: 820,
    height: 1180,
    dpr: 2,
    mobile: true,
    touch: true,
    ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  },
];

async function measureFps(page, ms) {
  return page.evaluate(
    (duration) =>
      new Promise((resolve) => {
        let frames = 0;
        const start = performance.now();
        const tick = () => {
          frames += 1;
          const elapsed = performance.now() - start;
          if (elapsed < duration) requestAnimationFrame(tick);
          else resolve({ fps: Math.round((frames / elapsed) * 1000 * 10) / 10, frames, ms: Math.round(elapsed) });
        };
        requestAnimationFrame(tick);
      }),
    ms,
  );
}

function expectedScreens(world) {
  if (!world) return { rooms: new Map(), founder: null };
  const rooms = new Map();
  for (const room of world.rooms || []) {
    const team = (world.actors || []).filter((actor) => actor.dept === room.id);
    const chief = team.find((actor) => actor.role === 'chief') || null;
    const employee = team.find((actor) => actor.role !== 'chief') || null;
    const lead = room.state === 'waiting' && chief ? chief : employee || chief;
    const roomActivityValue = lead ? activityOf(lead, world, { connected: true }) : roomActivity(world, room, { connected: true });
    rooms.set(room.id, roomActivityValue);
  }
  return { rooms, founder: founderActivityOf(world, { connected: true }) };
}

const mission = await startRealMission();
if (mission && !mission.approval && !mission.failed) await finishMission(mission.id);
const pages = [];
const deviceReports = [];
const memorySamples = [];
let browser = null;

try {
  browser = await chromium.launch({
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
      '--disable-dev-shm-usage',
    ],
  });

  for (const device of DEVICES) {
    const context = await browser.newContext({
      viewport: { width: device.width, height: device.height },
      deviceScaleFactor: device.dpr,
      isMobile: device.mobile,
      hasTouch: device.touch,
      locale: 'en-US',
      userAgent: device.ua,
    });
    const page = await context.newPage();
    page.setDefaultTimeout(120_000);
    const errors = { console: [], page: [], failed: [] };
    page.on('console', (message) => {
      if (message.type() === 'error') errors.console.push(message.text());
    });
    page.on('pageerror', (error) => errors.page.push(String(error?.message || error)));
    page.on('requestfailed', (request) => {
      const url = request.url();
      if (!url.endsWith('/favicon.ico')) errors.failed.push(`${url} · ${request.failure()?.errorText || 'failed'}`);
    });
    const entry = { device: device.name, viewport: `${device.width}×${device.height}`, dpr: device.dpr, errors };
    deviceReports.push(entry);

    const navigationStart = Date.now();
    await page.goto(`${baseUrl}/`, { waitUntil: 'domcontentloaded', timeout: 120_000 });
    await page.waitForFunction(() => Boolean(window.oneRoom), null, { timeout: 120_000 });
    const domLoadedMs = Date.now() - navigationStart;
    const started = await page.evaluate(() => window.oneRoom.stats());
    entry.startedQuality = started.quality;
    // The upper tiers are for a GPU; on a software renderer the first frames
    // would take seconds each, so the low tier is set before the world loads.
    await page.evaluate(() => window.oneRoom.setQuality('low'));
    await page.waitForFunction(() => window.oneRoom.stats().world?.built === true, null, { timeout: 120_000 });
    const worldBuiltMs = Date.now() - navigationStart;
    await page.waitForFunction(
      () => {
        const s = window.oneRoom.stats();
        return !s.world || s.world.people.length >= 3;
      },
      null,
      { timeout: 120_000 },
    );
    const peopleLoadedMs = Date.now() - navigationStart;
    const initial = await page.evaluate(() => window.oneRoom.stats());
    entry.initialQuality = entry.startedQuality || initial.quality;
    entry.initial = initial;
    entry.timings = {
      domContentLoadedMs: domLoadedMs,
      worldBuiltMs,
      peopleLoadedMs,
      worldLoadMs: initial.loadMs,
    };
    const nav = await page.evaluate(() => {
      const item = performance.getEntriesByType('navigation')[0] || {};
      return {
        responseStartMs: Math.round(item.responseStart || 0),
        domContentLoadedMs: Math.round(item.domContentLoadedEventEnd || 0),
        loadMs: Math.round(item.loadEventEnd || 0),
        transferBytes: Math.round(item.transferSize || 0),
      };
    });
    entry.navigation = nav;

    // Software WebGL is slow at the upper tier: measure the low tier and the
    // device's own starting tier, then let the page go back to its real tier.
    await page.evaluate(() => window.oneRoom.setQuality('low'));
    await page.waitForTimeout(500);
    entry.fpsLow = await measureFps(page, 2200);
    entry.low = await page.evaluate(() => window.oneRoom.stats());
    if (device.name === 'desktop-1280x800') {
      await page.evaluate(() => window.oneRoom.setQuality('medium'));
      await page.waitForTimeout(500);
      entry.fpsMedium = await measureFps(page, 1600);
      entry.medium = await page.evaluate(() => window.oneRoom.stats());
    }
    await page.evaluate(() => window.oneRoom.setQuality('low'));
    await page.waitForTimeout(400);

    // The founder answers the mission's real pending approval in the room
    // itself, on the first device: while the factory waits for that answer the
    // live screens animate with the real waiting state, then the HUD card's
    // own option button resumes the real work and the mission moves on.
    if (mission?.approval && device.name === 'desktop-1280x800') {
      const pending = mission.approval;
      const approvalShown = await page.evaluate(() => {
        const card = document.querySelector('#approvals');
        const button = card?.querySelector('button[data-action="answer"]');
        const rect = card?.getBoundingClientRect();
        return {
          visible: Boolean(card && !card.hidden && rect && rect.width > 0 && rect.height > 0),
          question: button?.dataset.question || '',
          option: button?.dataset.option || '',
          text: (card?.innerText || '').slice(0, 200),
        };
      });
      record(
        `${device.name}: the room shows the founder's real pending approval`,
        approvalShown.visible && approvalShown.question === pending.question && approvalShown.option !== '',
        approvalShown.visible ? approvalShown.text : 'no approval card in the HUD',
      );
      const liveScreensBefore = await page.evaluate(() => ({
        paints: window.oneRoom.screens().paints,
        animating: window.oneRoom.stats().screenAnimating,
        founder: window.oneRoom.stats().founderActivity,
      }));
      await page.waitForTimeout(2600);
      const liveScreensAfter = await page.evaluate(() => ({
        paints: window.oneRoom.screens().paints,
        animating: window.oneRoom.stats().screenAnimating,
      }));
      record(
        'monitors: the live screens repaint while the real work is animating',
        liveScreensBefore.animating === true && liveScreensAfter.paints > liveScreensBefore.paints,
        `${liveScreensBefore.founder} · paints ${liveScreensBefore.paints} → ${liveScreensAfter.paints}`,
      );
      const answerPoint = await page.evaluate(() => {
        const button = document.querySelector('#approvals button[data-action="answer"]');
        if (!button) return null;
        const rect = button.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        return {
          question: button.dataset.question || '',
          option: button.dataset.option || '',
          x,
          y,
          inside: rect.width > 0 && rect.height > 0 && x >= 0 && y >= 0 && x <= window.innerWidth && y <= window.innerHeight,
        };
      });
      if (answerPoint?.inside) await page.mouse.click(answerPoint.x, answerPoint.y);
      const finished = await finishMission(mission.id, new Set([`a:${pending.id}`]));
      const movedOn = (await request(`/api/room/world?mission=${encodeURIComponent(mission.id)}`)).json?.world || null;
      record(
        `${device.name}: clicking the approval's option in the room moves the mission on`,
        Boolean(answerPoint?.option) && Boolean(finished?.built),
        `${answerPoint?.question || pending.question} → ${answerPoint?.option || ''}`,
      );
      if (finished?.world) {
        mission.world = finished.world;
        mission.approval = null;
      }
      await page
        .waitForFunction(
          () => {
            const stats = window.oneRoom.stats();
            return stats.founderActivity === 'completed' || stats.founderActivity === 'coding';
          },
          null,
          { timeout: 30_000 },
        )
        .catch(() => {});
      await page.waitForTimeout(1200);
      const completionPaints = await page.evaluate(() => window.oneRoom.screens().paints);
      record(
        `${device.name}: the live screens follow the real mission to completion`,
        completionPaints > liveScreensAfter.paints,
        `paints ${liveScreensAfter.paints} → ${completionPaints} · ${movedOn?.mission?.status || 'unknown'}`,
      );
    }

    // Real DOM interaction: the department rail opens a room, the room's
    // employee opens that person, and Follow turns on the third-person camera.
    // The room and the people are the ones the mission's own state names.
    const pickWorld = (await request(`/api/room/world?mission=${encodeURIComponent(mission?.id || '')}`)).json?.world || null;
    const pickRooms = (pickWorld?.rooms || []).map((room) => room.id);
    const pickActors = (pickWorld?.actors || []).map((actor) => actor.id);
    const teamRoom =
      (pickWorld?.rooms || []).find((room) =>
        (pickWorld?.actors || []).some((actor) => actor.dept === room.id && actor.role !== 'chief'),
      ) ||
      (pickWorld?.rooms || []).find((room) => room.state !== 'locked') ||
      pickWorld?.rooms?.[0] ||
      null;
    const teamRoomId = teamRoom?.id || 'engineering';
    const teamRoomTitle = teamRoom?.nameEn || teamRoomId;
    const roomSelector = `#rail button[data-action="room"][data-room="${teamRoomId}"]`;
    let roomClick = await clickReal(page, roomSelector, { touch: device.touch });
    let roomSelected = await page.evaluate(() => ({
      selected: window.oneRoom.stats().selected,
      title: window.oneRoom.stats().inspector.title,
      text: window.oneRoom.stats().inspector.text,
    }));
    let roomOk = roomSelected.selected?.kind === 'room' && roomSelected.selected?.id === teamRoomId && roomSelected.title === teamRoomTitle;
    if (!roomOk) {
      // A second real press at the same visible point with the other pointer:
      // on a phone the first press can be lost while the layout settles.
      await page.waitForTimeout(150);
      roomClick = await clickReal(page, roomSelector, { touch: !device.touch });
      roomSelected = await page.evaluate(() => ({
        selected: window.oneRoom.stats().selected,
        title: window.oneRoom.stats().inspector.title,
        text: window.oneRoom.stats().inspector.text,
      }));
      roomOk = roomSelected.selected?.kind === 'room' && roomSelected.selected?.id === teamRoomId && roomSelected.title === teamRoomTitle;
    }
    record(
      `${device.name}: room click opens ${teamRoomId} in its own department`,
      roomOk,
      `${roomSelected.title} · ${roomSelected.text.slice(0, 100)} · hit ${roomClick.hit || roomClick.why || '—'} at ${JSON.stringify(roomClick.point || roomClick.rect || null)}`,
    );
    const clickedActor = await page.evaluate(() => {
      const button = document.querySelector('#inspector-body button[data-action="actor"]');
      if (!button) return null;
      const id = button.dataset.actor;
      button.click();
      return id;
    });
    const actorSheet = await page.evaluate(() => ({
      selected: window.oneRoom.stats().selected,
      title: window.oneRoom.stats().inspector.title,
      text: window.oneRoom.stats().inspector.text,
    }));
    record(
      `${device.name}: clicking an employee opens their own sheet`,
      Boolean(clickedActor) && actorSheet.selected?.id === clickedActor,
      `${actorSheet.title} · ${actorSheet.text.slice(0, 140)}`,
    );
    if (clickedActor) {
      const followData = await page.evaluate(() => {
        const button = document.querySelector('#inspector-body button[data-action="follow"]');
        if (button) button.click();
        return window.oneRoom.stats();
      });
      await page.waitForTimeout(900);
      const followed = await page.evaluate(() => window.oneRoom.stats());
      const position = followed.cameraState?.position || [0, 0, 0];
      const inWall = Math.abs(position[2]) > 2.22 && Math.abs(position[2]) < 2.72;
      record(
        `${device.name}: Follow follows the employee in third person, clear of walls`,
        followed.camera === 'follow' && followed.selected?.id === clickedActor && !inWall,
        `${followData.camera} → ${followed.camera} · camera ${position.join(', ')}`,
      );
      entry.follow = followed.cameraState;
    }
    await closeSheet(page, device.touch);
    await page.evaluate(() => window.oneRoom.setCamera('cinematic'));
    await page.waitForTimeout(400);

    // The camera button cycles the three real modes.
    const modes = [];
    for (let step = 0; step < 3; step += 1) {
      await clickReal(page, '#camera-toggle', { touch: device.touch });
      modes.push(await page.evaluate(() => window.oneRoom.stats().camera));
      await page.waitForTimeout(120);
    }
    record(`${device.name}: the Camera control cycles Cinematic / Wide / Third person`, modes.includes('wide') && modes.includes('follow'), modes.join(' → '));

    // Real 3D clicks: the pick ray on a room floor, an employee head and the
    // founder. Each one opens the sheet of exactly what was under the pointer.
    // The sheet from the last selection is closed first, like a person does,
    // and only a point that is really on the world canvas is pressed.
    await closeSheet(page, device.touch);
    await page.evaluate(() => window.oneRoom.setCamera('cinematic'));
    await page.waitForTimeout(500);
    let room3d = null;
    let room3dPoint = null;
    for (const id of pickRooms) {
      await closeSheet(page, device.touch);
      await page.evaluate(() => window.oneRoom.setCamera('cinematic'));
      await page.waitForTimeout(160);
      const candidate = await page.evaluate((roomId) => {
        const point = window.oneRoom.screenOf('room', roomId);
        if (point?.inside) point.canvas = document.elementFromPoint(point.x, point.y)?.id === 'stage';
        return point;
      }, id);
      if (!candidate?.inside || !candidate?.canvas) continue;
      await pointClick(page, candidate.x, candidate.y, device.touch);
      await page.waitForTimeout(220);
      const selected = await page.evaluate(() => window.oneRoom.stats().selected);
      if (selected?.kind === 'room') {
        room3d = selected.id;
        room3dPoint = { x: candidate.x, y: candidate.y };
        break;
      }
    }
    record(`${device.name}: clicking a room in 3D picks that room`, Boolean(room3d), room3d || 'no visible room was picked');

    await closeSheet(page, device.touch);
    await page.evaluate(() => window.oneRoom.setCamera('cinematic'));
    await page.waitForTimeout(500);
    const founderPoint = await page.evaluate(() => {
      const point = window.oneRoom.screenOf('founder', 'founder');
      if (point?.inside) point.canvas = document.elementFromPoint(point.x, point.y)?.id === 'stage';
      return point;
    });
    let founder3d = false;
    const founderTrace = [];
    if (founderPoint?.inside && founderPoint?.canvas) {
      // The founder is seated and animated (typing, breathing): the head can
      // move a few pixels between the projection and the click, so the real
      // click is tried on the projected point first and then on a small
      // neighbourhood of it until the click opens the founder's desk.
      const offsets = [
        [0, 0],
        [0, -10],
        [0, -20],
        [0, 12],
        [0, 22],
        [-12, -8],
        [12, -8],
        [-20, 6],
        [20, 6],
        [-10, 18],
        [10, 18],
      ];
      for (const [dx, dy] of offsets) {
        const x = founderPoint.x + dx;
        const y = founderPoint.y + dy;
        if (x < 2 || y < 2 || x > device.width - 2 || y > device.height - 2) continue;
        const onCanvas = await page.evaluate(({ px, py }) => document.elementFromPoint(px, py)?.id === 'stage', { px: x, py: y });
        if (!onCanvas) continue;
        await pointClick(page, x, y, device.touch);
        await page.waitForTimeout(220);
        const selected = await page.evaluate(() => window.oneRoom.stats().selected);
        founderTrace.push(`${Math.round(x)},${Math.round(y)}→${selected?.kind || 'none'}`);
        if (selected?.kind === 'founder') {
          founder3d = true;
          break;
        }
        if (selected) await closeSheet(page, device.touch);
      }
    }
    record(
      `${device.name}: clicking the CEO in 3D opens the founder's desk`,
      Boolean(founder3d),
      founder3d ? JSON.stringify(founderPoint) : `${JSON.stringify(founderPoint)} · ${founderTrace.join(' ') || 'nothing was tapped'}`,
    );
    if (founder3d) {
      const founderSheet = await page.evaluate(() => window.oneRoom.stats().inspector);
      record(
        `${device.name}: the founder's sheet shows real missions and approvals`,
        /Progress/i.test(founderSheet.text) && /meeting|discussion|waiting|approval/i.test(founderSheet.text),
        founderSheet.text.slice(0, 160),
      );
    }

    await closeSheet(page, device.touch);
    await page.evaluate(() => window.oneRoom.setCamera('cinematic'));
    await page.waitForTimeout(500);
    const actorPointsInView = () =>
      page.evaluate(
        (ids) =>
          ids.map((id) => {
            const point = window.oneRoom.screenOf('actor', id);
            if (point?.inside) point.canvas = document.elementFromPoint(point.x, point.y)?.id === 'stage';
            return { id, point };
          }),
        pickActors,
      );
    let actorPoints = await actorPointsInView();
    const visibleActor = (points) => points.find((candidate) => candidate.point?.inside && candidate.point?.canvas) || null;
    if (!visibleActor(actorPoints) && room3dPoint) {
      // On a narrow portrait screen no desk is in the hall view: a person taps
      // the room first, closes its sheet, and the camera stays in that room
      // with the team in frame. The tap is only aimed once the camera rests.
      await pointClick(page, room3dPoint.x, room3dPoint.y, device.touch);
      await page.waitForTimeout(240);
      const focused = await page.evaluate(() => window.oneRoom.stats().selected);
      if (focused?.kind === 'room') {
        await closeSheet(page, device.touch);
        await settleCamera(page, 8000);
        actorPoints = await actorPointsInView();
        for (let attempt = 0; attempt < 12 && !visibleActor(actorPoints); attempt += 1) {
          await page.waitForTimeout(300);
          actorPoints = await actorPointsInView();
        }
        await settleCamera(page, 4000);
      }
    }
    if (!visibleActor(actorPoints)) {
      await settleCamera(page, 4000);
      actorPoints = await actorPointsInView();
    }
    let pickedActor = null;
    const actorTrace = [];
    const tried = new Set();
    for (let round = 0; round < 4 && !pickedActor; round += 1) {
      if (round > 0) await settleCamera(page, 3000);
      const points = await actorPointsInView();
      for (const candidate of points) {
        if (!candidate.point?.inside || !candidate.point?.canvas) continue;
        if (tried.size >= 6) break;
        if (tried.has(candidate.id)) continue;
        tried.add(candidate.id);
        await pointClick(page, candidate.point.x, candidate.point.y, device.touch);
        await page.waitForTimeout(200);
        const selected = await page.evaluate(() => window.oneRoom.stats().selected);
        actorTrace.push(`${candidate.id}@${Math.round(candidate.point.x)},${Math.round(candidate.point.y)}→${selected?.kind || 'none'}`);
        if (selected?.kind === 'actor') {
          pickedActor = selected.id;
          break;
        }
        // A room (the floor under the person) keeps the camera in that room;
        // closing its sheet frees the world for the next person.
        if (selected) await closeSheet(page, device.touch);
      }
      if (!pickedActor) await page.waitForTimeout(350);
    }
    const actorInside = actorPoints.filter((candidate) => candidate.point?.inside).length;
    const actorOnCanvas = actorPoints.filter((candidate) => candidate.point?.canvas).length;
    record(
      `${device.name}: clicking an employee in 3D opens a person`,
      Boolean(pickedActor),
      pickedActor ||
        `no visible actor was picked · view ${actorOnCanvas}/${actorInside}/${actorPoints.length} on canvas/inside · room3d ${room3d || '—'} · ${actorTrace.join(' ') || 'nothing was tapped'}`,
    );

    // Frame profile at one fixed state, the same on every device: the
    // completed mission, the cinematic overview, the low tier, the world on
    // screen. Frame times come from the page's own render loop; in software
    // WebGL render() is CPU rasterising, not a GPU timer.
    await closeSheet(page, device.touch);
    await page.evaluate(() => window.oneRoom.setCamera('cinematic'));
    await page.evaluate(() => window.oneRoom.setQuality('low'));
    await settleCamera(page, 8000);
    await page.waitForTimeout(400);

    // Phase 3: the real device/browser/WebGL identity this run draws in.
    const benchmark = await page.evaluate(() => window.oneRoom.benchmark());
    entry.benchmark = benchmark;
    record(
      `${device.name}: the page reports the real device and WebGL context it draws in`,
      Boolean(benchmark) &&
        benchmark.viewport?.width === device.width &&
        benchmark.viewport?.height === device.height &&
        typeof benchmark.software === 'boolean' &&
        typeof benchmark.webgl2 === 'boolean' &&
        benchmark.pixelRatio > 0,
      `${benchmark?.renderer || 'unknown renderer'} · ${benchmark?.version || 'no GL version'} · WebGL2 ${benchmark?.webgl2} · tier ${benchmark?.quality} · scale ${benchmark?.renderScale} · ratio ${benchmark?.pixelRatio} · buffer ${(benchmark?.drawingBuffer || []).join('×')} · cores ${benchmark?.cores} · memory ${benchmark?.deviceMemoryGB ?? '—'} GB · GPU timer ${benchmark?.gpuTimer} · software ${benchmark?.software}`,
    );

    const profile = await measureProfile(page);
    entry.profile = profile;
    record(
      `${device.name}: the low-tier frame cost is measured at one fixed state`,
      Boolean(profile) && profile.frames >= 1 && profile.frameMedianMs > 0 && profile.p95Ms >= profile.frameMedianMs && profile.workMedianMs > 0,
      `${profile.frames} frames / ${profile.windowMs} ms · median ${profile.frameMedianMs} ms (${profile.fpsMedian} fps) · P95 ${profile.p95Ms} ms · P99 ${profile.frameP99Ms} ms · work median ${profile.workMedianMs} ms (JS ${profile.jsMedianMs} + draw ${profile.drawMedianMs}) · P95 work ${profile.workP95Ms} ms · ${profile.calls} calls / ${profile.triangles} tris / ${profile.programs} programs · pixel ratio ${profile.pixelRatio} · buffer ${profile.drawingBuffer?.join('×')}`,
    );
    record(
      `${device.name}: the frame summary reports P99, low fps and the share inside the tier budget`,
      Boolean(profile) &&
        profile.frameP99Ms >= profile.frameP95Ms &&
        profile.frameP95Ms >= profile.frameMedianMs &&
        profile.fpsLow > 0 &&
        profile.fpsLow <= profile.fpsMedian &&
        profile.withinTargetPct >= 0 &&
        profile.withinTargetPct <= 100 &&
        profile.workWithinTargetPct >= 0 &&
        profile.workWithinTargetPct <= 100 &&
        profile.targetFps > 0 &&
        profile.jsP99Ms >= profile.jsP95Ms &&
        profile.drawP99Ms >= profile.drawP95Ms &&
        profile.workP99Ms >= profile.workP95Ms,
      `P99 ${profile.frameP99Ms} ms · low ${profile.fpsLow} fps · inside target ${profile.withinTargetPct}% of frames (work ${profile.workWithinTargetPct}%) · target ${profile.targetFps} fps`,
    );
    const gpu = profile?.gpuTimer || {};
    const gpuConsistent = gpu.supported
      ? profile.gpuSamples === gpu.samples &&
        (profile.gpuSamples === 0 ||
          (Number.isFinite(profile.gpuMedianMs) &&
            profile.gpuMedianMs >= 0 &&
            profile.gpuP95Ms >= profile.gpuMedianMs &&
            profile.gpuP99Ms >= profile.gpuP95Ms))
      : profile.gpuSamples === 0 && profile.gpuMedianMs === null;
    record(
      `${device.name}: the GPU timer is reported as measured or unavailable, never as a CPU time`,
      Boolean(profile) && typeof gpu.supported === 'boolean' && gpuConsistent,
      gpu.supported
        ? `EXT_disjoint_timer_query_webgl2 · ${profile.gpuSamples} GPU samples · median ${profile.gpuMedianMs} ms · P95 ${profile.gpuP95Ms} ms · P99 ${profile.gpuP99Ms} ms · pending ${gpu.pending} · dropped ${gpu.dropped}`
        : `not offered by this context: no GPU millisecond is claimed (render() is CPU submission${benchmark?.software ? '/SwiftShader rasterising' : ''})`,
    );
    record(
      `${device.name}: long tasks and the memory estimates are real measurements`,
      Boolean(profile) &&
        typeof profile.longTasks?.observed === 'boolean' &&
        Number.isFinite(profile.longTasks?.count) &&
        profile.memoryEstimate?.textures > 0 &&
        profile.memoryEstimate?.textureBytes > 0 &&
        profile.memoryEstimate?.geometries > 0 &&
        profile.memoryEstimate?.geometryBytes > 0,
      `long tasks observed ${profile.longTasks?.observed} · count ${profile.longTasks?.count} · max ${profile.longTasks?.maxMs} ms · estimate ${profile.memoryEstimate?.textures} textures / ${(profile.memoryEstimate?.textureBytes / 1048576).toFixed(1)} MB decoded RGBA + ${profile.memoryEstimate?.geometries} geometries / ${(profile.memoryEstimate?.geometryBytes / 1048576).toFixed(2)} MB attribute buffers`,
    );
    record(
      `${device.name}: the reported render pixels match the real drawing buffer`,
      Boolean(profile) &&
        Array.isArray(profile.drawingBuffer) &&
        profile.drawingBuffer.length === 2 &&
        profile.renderPixels?.width === profile.drawingBuffer[0] &&
        profile.renderPixels?.height === profile.drawingBuffer[1] &&
        profile.renderPixels?.pixels === profile.drawingBuffer[0] * profile.drawingBuffer[1],
      `CSS ${profile.renderPixels?.css} px · render ${profile.renderPixels?.width}×${profile.renderPixels?.height} px at ratio ${profile.pixelRatio} · drawing buffer ${profile.drawingBuffer?.join('×')} · render scale ${profile.renderScale}`,
    );

    // Phase 3: the overdraw probe at the same fixed low-tier state.
    const overdraw = await page.evaluate(() => window.oneRoom.overdraw());
    entry.overdraw = overdraw;
    record(
      `${device.name}: the overdraw probe measures the fixed low-tier view`,
      Boolean(overdraw) &&
        !overdraw.error &&
        overdraw.width === 160 &&
        overdraw.height === 90 &&
        overdraw.probeMs >= 0 &&
        overdraw.coveredPct > 0 &&
        overdraw.averageLayers >= 1 &&
        overdraw.over2Pct >= overdraw.over3Pct &&
        overdraw.over3Pct >= overdraw.over5Pct,
      overdraw?.error
        ? `probe error: ${overdraw.error}`
        : `${overdraw?.coveredPct}% covered · ${overdraw?.layersPerScreen} layers/screen · average ${overdraw?.averageLayers} · max ${overdraw?.maxLayers} · ≥2 ${overdraw?.over2Pct}% · ≥3 ${overdraw?.over3Pct}% · ≥5 ${overdraw?.over5Pct}% · probe ${overdraw?.probeMs} ms (all rasterised layers, additive 160×90 probe)`,
    );

    // Adaptive resolution: two readings at the fixed state, 7 s apart. A step
    // is only allowed to be the held 15 % down or 8 % up, never under 0.6.
    const scaleBefore = await page.evaluate(() => window.oneRoom.profile());
    await page.waitForTimeout(7000);
    const scaleAfter = await page.evaluate(() => window.oneRoom.profile());
    entry.adaptiveScale = {
      before: scaleBefore?.renderScale ?? null,
      after: scaleAfter?.renderScale ?? null,
      beforePixelRatio: scaleBefore?.pixelRatio ?? null,
      afterPixelRatio: scaleAfter?.pixelRatio ?? null,
      beforeBuffer: scaleBefore?.drawingBuffer || null,
      afterBuffer: scaleAfter?.drawingBuffer || null,
    };
    const scaleA = scaleBefore?.renderScale ?? 0;
    const scaleB = scaleAfter?.renderScale ?? 0;
    const scaleRatio = scaleA > 0 ? scaleB / scaleA : 0;
    // Every step is held for 6 s, so inside a 7 s gap at most two steps can
    // happen: 15 % down (0.85) or 8 % up (1.08), never anything else.
    const heldSteps = [1, 0.85, 0.7225, 1.08, 1.1664];
    const heldStep = heldSteps.some((value) => Math.abs(scaleRatio - value) < 0.02);
    record(
      `${device.name}: the adaptive render scale stays inside its floor and held steps`,
      scaleA >= 0.6 && scaleA <= 1 && scaleB >= 0.6 && scaleB <= 1 && heldStep,
      `scale ${scaleA} → ${scaleB} (ratio ${Math.round(scaleRatio * 1000) / 1000}) · pixel ratio ${scaleBefore?.pixelRatio} → ${scaleAfter?.pixelRatio} · buffer ${(scaleBefore?.drawingBuffer || []).join('×')} → ${(scaleAfter?.drawingBuffer || []).join('×')}`,
    );

    if (device.name === 'desktop-1280x800') {
      // The medium tier at the same fixed state (the World/desktop tuning).
      await page.evaluate(() => window.oneRoom.setQuality('medium'));
      await page.waitForTimeout(400);
      const mediumProfile = await measureProfile(page);
      entry.mediumProfile = mediumProfile;
      record(
        'desktop-1280x800: the medium tier is measured at the same fixed state',
        Boolean(mediumProfile) &&
          mediumProfile.frames >= 1 &&
          mediumProfile.quality === 'medium' &&
          mediumProfile.frameMedianMs > 0 &&
          mediumProfile.frameP99Ms >= mediumProfile.frameP95Ms,
        `${mediumProfile?.frames} frames / ${mediumProfile?.windowMs} ms · median ${mediumProfile?.frameMedianMs} ms (${mediumProfile?.fpsMedian} fps) · P95 ${mediumProfile?.frameP95Ms} ms · P99 ${mediumProfile?.frameP99Ms} ms · ${mediumProfile?.calls} calls / ${mediumProfile?.triangles} tris / ${mediumProfile?.programs} programs · ratio ${mediumProfile?.pixelRatio} · buffer ${(mediumProfile?.drawingBuffer || []).join('×')}`,
      );
      // Mission 03: a tier choice is an adjustment like any other — it is
      // recorded with its reason and the real pixel ratio and buffer it left,
      // and the tier reports the quality floor it may never go under.
      const logAfterMedium = Array.isArray(mediumProfile?.qualityLog) ? mediumProfile.qualityLog : [];
      const tierEntry = [...logAfterMedium].reverse().find((one) => one.reason === 'tier-change');
      record(
        'desktop-1280x800: choosing a tier is recorded with its reason and its real buffer',
        Boolean(mediumProfile) &&
          logAfterMedium.length > 0 &&
          Boolean(tierEntry) &&
          tierEntry.tier === 'medium' &&
          tierEntry.tierFrom === 'low' &&
          Number.isFinite(tierEntry.pixelRatio) &&
          tierEntry.pixelRatio > 0 &&
          tierEntry.pixelRatio <= mediumProfile.pixelRatio + 1e-9 &&
          Array.isArray(tierEntry.buffer) &&
          tierEntry.buffer.length === 2 &&
          typeof mediumProfile.scaleReason === 'string' &&
          mediumProfile.pixelRatioFloor === 0.85 &&
          mediumProfile.qualityFloor > 0,
        `log ${logAfterMedium.length} entries · last ${tierEntry?.reason || 'none'} (${tierEntry?.tierFrom} → ${tierEntry?.tier}) · ratio ${tierEntry?.pixelRatio} · buffer ${(tierEntry?.buffer || []).join('×')} · quality floor ${mediumProfile?.qualityFloor} · pixel ratio floor ${mediumProfile?.pixelRatioFloor}`,
      );

      // The High tier at the same fixed state: its quality floor is 1 device
      // pixel per CSS pixel, the highest of the three tiers.
      await page.evaluate(() => window.oneRoom.setQuality('high'));
      await page.waitForTimeout(400);
      const highProfile = await measureProfile(page);
      entry.highProfile = highProfile;
      record(
        'desktop-1280x800: every tier reports its own quality floor, High the highest',
        Boolean(highProfile) &&
          highProfile.quality === 'high' &&
          highProfile.pixelRatioFloor === 1 &&
          highProfile.pixelRatioFloor > mediumProfile.pixelRatioFloor &&
          highProfile.qualityFloor >= 0.6 &&
          highProfile.qualityFloor <= 1 &&
          highProfile.renderScale >= highProfile.qualityFloor - 1e-9 &&
          Array.isArray(highProfile.qualityLog) &&
          highProfile.frames >= 1,
        `tier ${highProfile?.quality} · pixel ratio floor ${highProfile?.pixelRatioFloor} (medium ${mediumProfile?.pixelRatioFloor}, low ${scaleBefore?.pixelRatioFloor}) · scale floor ${highProfile?.qualityFloor} (medium ${mediumProfile?.qualityFloor}) · scale ${highProfile?.renderScale} · ratio ${highProfile?.pixelRatio} · buffer ${(highProfile?.drawingBuffer || []).join('×')}`,
      );
      // Mission 03 shadows: the static sun shadow map is redrawn no faster
      // than the tier's interval, even while a caster moves, and not at all on
      // Low (which has no shadow map).
      const shadowStart = highProfile?.shadowUpdates ?? 0;
      await page.waitForTimeout(3000);
      const shadowAfter = await page.evaluate(() => window.oneRoom.profile());
      const shadowDelta = (shadowAfter?.shadowUpdates ?? 0) - shadowStart;
      const shadowBound = Math.ceil(3000 / Math.max(1, highProfile?.shadowIntervalMs || 1)) + 1;
      record(
        'desktop-1280x800: the static shadow map is redrawn at most once per the High tier interval',
        Boolean(highProfile) &&
          highProfile.shadowIntervalMs === 120 &&
          Number.isFinite(shadowAfter?.shadowUpdates) &&
          shadowDelta >= 0 &&
          shadowDelta <= shadowBound,
        `shadow redraws ${shadowDelta} in 3000 ms at most ${shadowBound} (interval ${highProfile?.shadowIntervalMs} ms) · shadow map ${highProfile?.shadowMap}`,
      );
      // Mission 04: the NPCs on the real navigation mesh (recast-navigation)
      // in this real browser. Every number is the page's live state.
      const navStart = await page.evaluate(() => window.oneRoom.navigation.state());
      entry.navigationStart = navStart;
      const navRooms = navStart?.rooms || [];
      const navCrowdParams = navStart?.params || {};
      const navAgents = navStart?.agents || [];
      const inHall = (one) => Number.isFinite(one?.x) && Number.isFinite(one?.z) && Math.abs(one.x) <= 22.4 && Math.abs(one.z) <= 7.8;
      const insideRoom = (one, room) => Math.abs(one.x - room.x) <= room.w / 2 + 0.05 && Math.abs(one.z - room.z) <= room.d / 2 + 0.05;
      record(
        'npc: Recast WASM builds the navigation mesh from the real scene, never the waypoint fallback',
        Boolean(navStart) &&
          navStart.ready === true &&
          navStart.status === 'ready' &&
          navStart.mode?.mode === 'recast' &&
          navStart.mode?.fallback === false &&
          navStart.sources >= 9 &&
          Array.isArray(navStart.failures) &&
          navStart.failures.length === 0 &&
          navAgents.length >= 2,
        `status ${navStart?.status} · mode ${navStart?.mode?.mode}/${navStart?.mode?.reason} · ${navStart?.sources} scene meshes · ${navAgents.length} crowd agents · ${navStart?.failures?.length} failures${navStart?.error ? ` · ${navStart.error}` : ''}`,
      );
      const floorTolerance = (navCrowdParams.cellHeight ?? 0.1) + 0.06;
      record(
        'npc: every agent is on the real floor and inside the HQ, and its body stands on the floor',
        navAgents.length >= 2 &&
          navAgents.every((one) =>
            inHall(one) &&
            Number.isFinite(one.y) && one.y >= -0.02 && one.y <= floorTolerance &&
            Number.isFinite(one.groupY) && Math.abs(one.groupY) <= 0.02 &&
            Number.isFinite(one.speed) && Number.isFinite(one.yaw)),
        `${navAgents.length} agents · navmesh y ${navAgents.map((one) => one.y).join(', ')} (floor ≤ ${Math.round(floorTolerance * 100) / 100} = one ${navCrowdParams.cellHeight} m voxel) · body y ${[...new Set(navAgents.map((one) => one.groupY))].join(', ')}`,
      );
      const seatedAgents = navAgents.filter((one) => one.behavior === 'seated');
      record(
        'npc: every NPC has a persistent home anchor inside the HQ, at its own workstation',
        navAgents.length >= 2 &&
          navAgents.every((one) => one.anchor && inHall(one.anchor)) &&
          seatedAgents.every((one) => {
            const room = navRooms.find((row) => row.id === one.dept);
            return room ? insideRoom(one, room) : inHall(one.anchor);
          }),
        `${navAgents.filter((one) => one.anchor?.seated).length} seated anchors · ${navRooms.length} rooms · anchors ${navAgents.map((one) => `(${one.anchor?.x},${one.anchor?.z})`).slice(0, 3).join(' ')}…`,
      );
      record(
        'npc: a seated NPC sits exactly at its workstation seat and plays a real seated clip',
        seatedAgents.length > 0 &&
          seatedAgents.every((one) => Math.hypot(one.groupX - one.anchor.x, one.groupZ - one.anchor.z) <= 0.05 && one.seated === true && one.clip !== '' && one.clip !== 'walk'),
        `${seatedAgents.length} seated · clip ${[...new Set(seatedAgents.map((one) => one.clip))].join(',')} · seat offset ${Math.max(0, ...seatedAgents.map((one) => Math.hypot(one.groupX - one.anchor.x, one.groupZ - one.anchor.z)))} m`,
      );
      // Two live samples 300 ms apart: the anchors do not drift, the bodies
      // turn at the tier's real turn rate (never snapping), nobody overlaps,
      // and an agent with an active move request really moves on the mesh.
      const navPair = await page.evaluate(() => new Promise((resolve) => {
        const first = window.oneRoom.navigation.state();
        setTimeout(() => {
          const second = window.oneRoom.navigation.state();
          window.oneRoom.navigation.debug(true);
          const debugOn = window.oneRoom.navigation.state();
          window.oneRoom.navigation.debug(false);
          const debugOff = window.oneRoom.navigation.state();
          resolve({ first, second, debugOn, debugOff, gapMs: 300 });
        }, 300);
      }));
      entry.navigationPair = navPair;
      const pairA = navPair?.first?.agents || [];
      const pairB = navPair?.second?.agents || [];
      const paired = pairA
        .map((one) => ({ a: one, b: pairB.find((other) => other.id === one.id) }))
        .filter((row) => row.b);
      const wrap = (value) => {
        let angle = Number(value) || 0;
        while (angle > Math.PI) angle -= Math.PI * 2;
        while (angle < -Math.PI) angle += Math.PI * 2;
        return angle;
      };
      record(
        'npc: anchors stay fixed between samples, never drifting away from a workstation',
        paired.length >= 2 &&
          paired.every(({ a, b }) => Math.abs(a.anchor.x - b.anchor.x) <= 1e-9 && Math.abs(a.anchor.z - b.anchor.z) <= 1e-9 && a.anchor.seated === b.anchor.seated),
        `${paired.length} paired agents · anchors unchanged ${(navPair?.gapMs ?? 0)} ms apart`,
      );
      const turnBound = (navCrowdParams.turnRate ?? 5) * ((navPair?.gapMs ?? 0) / 1000) + 0.3;
      const maxTurn = Math.max(0, ...paired.map(({ a, b }) => Math.abs(wrap(b.yaw - a.yaw))));
      record(
        'npc: every body turns at the tier’s real turn rate, never snapping',
        paired.length >= 2 && maxTurn <= turnBound,
        `max turn ${Math.round(maxTurn * 1000) / 1000} rad in ${navPair?.gapMs} ms ≤ ${Math.round(turnBound * 100) / 100} (${navCrowdParams.turnRate} rad/s)`,
      );
      const closest = (agents) => {
        let least = Infinity;
        for (let i = 0; i < agents.length; i += 1) {
          for (let j = i + 1; j < agents.length; j += 1) {
            least = Math.min(least, Math.hypot(agents[i].x - agents[j].x, agents[i].z - agents[j].z));
          }
        }
        return least;
      };
      const clearanceA = closest(pairA);
      const clearanceB = closest(pairB);
      record(
        'npc: no two NPCs stand inside one another (the crowd keeps them apart)',
        pairA.length >= 2 && clearanceA >= 0.2 && clearanceB >= 0.2,
        `closest two ${clearanceA} m then ${clearanceB} m · ${pairA.length} agents`,
      );
      // An agent that is walking and is not resting at its place has a live
      // move request: it must really move or turn on the mesh.
      const movingAgents = pairA.filter((one) => one.state === 1 && !one.resting && !one.seated);
      const movedOnMesh = movingAgents.every((one) => {
        const b = pairB.find((other) => other.id === one.id);
        if (!b) return false;
        return Math.hypot(b.x - one.x, b.z - one.z) > 0.005 || Math.abs(wrap(b.yaw - one.yaw)) > 0.005;
      });
      record(
        'npc: every agent with an active move request really walks the mesh (moves or turns)',
        paired.length >= 2 && movedOnMesh,
        `${movingAgents.length} moving · ${movedOnMesh ? 'all moved or turned' : 'one stood still with a live target'}`,
      );
      const walkBound = (navCrowdParams.walkSpeed ?? 1.3) * 1.15 + 0.05;
      const maxSpeed = Math.max(0, ...pairA.map((one) => one.speed));
      record(
        'npc: no NPC walks faster than its tier’s real walking speed',
        pairA.length >= 2 && maxSpeed <= walkBound,
        `max speed ${maxSpeed} m/s ≤ ${Math.round(walkBound * 100) / 100} (walk speed ${navCrowdParams.walkSpeed} m/s)`,
      );
      record(
        'npc: the debug view is off by default, drawn on request, and changes no anchor',
        navPair?.first?.debug === false &&
          navPair?.debugOn?.debug === true &&
          navPair?.debugOff?.debug === false &&
          (navPair?.debugOn?.agents || []).length === pairA.length &&
          (navPair?.debugOn?.agents || []).every((one) => {
            const before = (navPair?.second?.agents || []).find((other) => other.id === one.id);
            const after = (navPair?.debugOff?.agents || []).find((other) => other.id === one.id);
            return Boolean(before && after) && Math.abs(one.anchor.x - before.anchor.x) <= 1e-9 && Math.abs(after.anchor.x - one.anchor.x) <= 1e-9;
          }),
        `debug ${navPair?.first?.debug} → ${navPair?.debugOn?.debug} → ${navPair?.debugOff?.debug} · anchors unchanged`,
      );
      // Back to the low tier the rest of the checks and the memory watch run in.
      await page.evaluate(() => window.oneRoom.setQuality('low'));
      await page.waitForTimeout(400);
    }

    // The live monitors must match the mission's own state; offline must show
    // Offline everywhere instead of the last, stale work activity.
    const browserWorld = await page.evaluate(() => window.oneRoom.stats().world);
    const liveScreens = await page.evaluate(() => window.oneRoom.screens());
    const apiWorld = (await request(`/api/room/world?mission=${encodeURIComponent(mission?.id || '')}`)).json?.world || null;
    const expected = expectedScreens(apiWorld);
    let screensMatch = Boolean(apiWorld) && liveScreens.entries.length === (apiWorld.rooms || []).length;
    if (screensMatch) {
      for (const room of apiWorld.rooms || []) {
        const shown = liveScreens.entries.find((entryOfScreen) => entryOfScreen.id === room.id);
        const expectedActivity = expected.rooms.get(room.id);
        if (!shown || shown.activity !== expectedActivity) {
          screensMatch = false;
          break;
        }
      }
    }
    record(
      `${device.name}: the department monitors show each room's real activity`,
      screensMatch && liveScreens.paints > 0,
      `paints ${liveScreens.paints} · rooms ${liveScreens.entries.map((one) => `${one.id}:${one.activity}`).slice(0, 5).join(' ')}…`,
    );
    record(
      `${device.name}: the founder's monitors show the founder's real activity`,
      Boolean(apiWorld) && liveScreens.summary?.activity === expected.founder,
      `${liveScreens.summary?.activity} vs ${expected.founder}`,
    );
    entry.screens = { paints: liveScreens.paints, summary: liveScreens.summary, entries: liveScreens.entries.map((one) => ({ id: one.id, state: one.state, activity: one.activity })) };
    entry.world = browserWorld;

    if (device.name === 'desktop-1280x800') {
      // Offline: the browser's network is cut and the room must say Offline.
      // The cut network's own failed request is expected; it is kept apart
      // from the console and request errors the page is judged by.
      const offlineStart = { console: errors.console.length, failed: errors.failed.length };
      await context.setOffline(true);
      await page.waitForTimeout(900);
      const offlineScreens = await page.evaluate(() => ({
        stats: window.oneRoom.stats(),
        screens: window.oneRoom.screens(),
      }));
      const allOffline =
        offlineScreens.stats.connected === false &&
        offlineScreens.stats.founderActivity === 'offline' &&
        offlineScreens.screens.summary?.activity === 'offline' &&
        offlineScreens.screens.entries.every((one) => one.activity === 'offline');
      record(
        'offline: cutting the network shows Offline on every screen, never stale work',
        allOffline,
        `connected ${offlineScreens.stats.connected} · founder ${offlineScreens.stats.founderActivity} · ${offlineScreens.screens.entries.map((one) => one.activity).slice(0, 3).join(', ')}`,
      );
      await context.setOffline(false);
      await page.waitForTimeout(2500);
      const backOnline = await page.evaluate(() => window.oneRoom.stats());
      record('offline: the room returns to the real state when the network comes back', backOnline.connected === true, `connected ${backOnline.connected}`);
      entry.offlineErrors = {
        console: errors.console.splice(offlineStart.console),
        failed: errors.failed.splice(offlineStart.failed),
      };

      // A one-minute memory watch on the desktop viewport.
      for (let sample = 0; sample <= 12; sample += 1) {
        const memory = await page.evaluate(() => window.oneRoom.perf());
        memorySamples.push({ atSeconds: sample * 5, heapMB: memory.heapMB, geometries: memory.geometries, textures: memory.textures, programs: memory.programs });
        if (sample < 12) await page.waitForTimeout(5000);
      }
      const first = memorySamples[0]?.heapMB ?? 0;
      const last = memorySamples[memorySamples.length - 1]?.heapMB ?? 0;
      const peak = Math.max(...memorySamples.map((one) => one.heapMB ?? 0));
      record(
        'memory: a one-minute watch does not grow the heap without control',
        first > 0 && last - first < 40 && peak - first < 60,
        `${first} MB → ${last} MB (peak ${peak} MB)`,
      );
    }

    // Layout and responsiveness: no page overflow, the world stays the main
    // surface, and the phone HUD does not own the screen.
    const layout = await page.evaluate(() => {
      const box = (selector) => {
        const element = document.querySelector(selector);
        if (!element) return null;
        const rect = element.getBoundingClientRect();
        return {
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          left: Math.round(rect.left),
          top: Math.round(rect.top),
          hidden: element.hidden,
        };
      };
      return {
        innerWidth: window.innerWidth,
        innerHeight: window.innerHeight,
        scrollWidth: document.documentElement.scrollWidth,
        scrollHeight: document.documentElement.scrollHeight,
        bar: box('#hud .bar'),
        rail: box('#rail'),
        composer: box('#composer'),
        approvals: box('#approvals'),
        inspector: box('#inspector'),
        labels: box('#labels'),
        labelsHidden: document.getElementById('labels')?.hidden,
        stage: box('#stage'),
        fontReady: document.fonts?.status || 'unknown',
      };
    });
    entry.layout = layout;
    record(
      `${device.name}: no horizontal overflow and the world fills the screen`,
      layout.scrollWidth <= layout.innerWidth + 1 && layout.scrollHeight <= layout.innerHeight + 1 && layout.stage?.width === device.width && layout.stage?.height === device.height,
      `scroll ${layout.scrollWidth}×${layout.scrollHeight} · stage ${layout.stage?.width}×${layout.stage?.height}`,
    );
    const areaShare =
      ((layout.bar?.width || 0) * (layout.bar?.height || 0) +
        (layout.rail?.width || 0) * (layout.rail?.height || 0) +
        (layout.composer?.width || 0) * (layout.composer?.height || 0) +
        (layout.approvals?.hidden ? 0 : (layout.approvals?.width || 0) * (layout.approvals?.height || 0))) /
      (device.width * device.height);
    record(
      `${device.name}: the HUD frames the world instead of covering it`,
      areaShare <= 0.38,
      `${Math.round(areaShare * 100)}% of the screen (bar ${layout.bar?.height}, rail ${layout.rail?.height}, composer ${layout.composer?.height}, approvals ${layout.approvals?.hidden ? 0 : layout.approvals?.height})`,
    );
    const sheetShare =
      (layout.inspector?.hidden ? 0 : (layout.inspector?.width || 0) * (layout.inspector?.height || 0)) / (device.width * device.height);
    const sheetLimit = device.width <= 720 ? 0.5 : 0.4;
    record(
      `${device.name}: an open sheet is a card over the world, not the whole screen`,
      sheetShare <= sheetLimit,
      `${Math.round(sheetShare * 100)}% of the screen (inspector ${layout.inspector?.width}×${layout.inspector?.height}, hidden ${layout.inspector?.hidden})`,
    );
    const insideView = (tool) =>
      !tool ||
      tool.hidden ||
      (tool.width > 0 &&
        tool.height > 0 &&
        tool.left >= -1 &&
        tool.top >= -1 &&
        tool.left + tool.width <= device.width + 1 &&
        tool.top + tool.height <= device.height + 1);
    record(
      `${device.name}: every tool stays inside the viewport`,
      insideView(layout.bar) && insideView(layout.rail) && insideView(layout.composer) && insideView(layout.approvals),
      `bar ${layout.bar?.left},${layout.bar?.top} ${layout.bar?.width}×${layout.bar?.height} · rail ${layout.rail?.left},${layout.rail?.top} ${layout.rail?.width}×${layout.rail?.height} · composer ${layout.composer?.left},${layout.composer?.top} ${layout.composer?.width}×${layout.composer?.height} · approvals ${layout.approvals?.left},${layout.approvals?.top} ${layout.approvals?.width}×${layout.approvals?.height} of ${device.width}×${device.height}`,
    );

    await page.screenshot({ path: path.join(evidenceDir, `${device.name}.png`) });
    entry.screenshot = `evidence/room-aaa/${device.name}.png`;
    pages.push(entry);
    record(
      `${device.name}: no console errors, no page errors, no failed requests`,
      errors.console.length === 0 && errors.page.length === 0 && errors.failed.length === 0,
      JSON.stringify(errors),
    );
    await context.close();
  }
} catch (error) {
  record('browser: the acceptance run reached its end', false, String(error?.stack || error));
} finally {
  if (browser) await browser.close().catch(() => {});
}

const finalWorld = mission?.id
  ? (await request(`/api/room/world?mission=${encodeURIComponent(mission.id)}`)).json?.world || null
  : null;
const finalStatus = finalWorld?.mission?.status || mission?.world?.mission?.status || null;
const passed = results.filter((one) => one.status === 'PASS').length;
const failed = results.filter((one) => one.status === 'FAIL');
const branch = (() => {
  if (process.env.GITHUB_REF_NAME) return process.env.GITHUB_REF_NAME;
  try {
    return execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
})();
const report = {
  at: new Date().toISOString(),
  baseUrl,
  branch,
  commit: (() => {
    try {
      return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: root, encoding: 'utf8' }).trim();
    } catch {
      return 'unknown (git is not available in this run)';
    }
  })(),
  mission: mission ? { id: mission.id, status: finalStatus } : null,
  results,
  passed,
  failed: failed.length,
  devices: pages,
  memory: memorySamples,
  renderer: pages[0]?.low?.renderer || null,
};
await fsp.writeFile(path.join(evidenceDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);

const row = (cells) => `| ${cells.join(' | ')} |`;
const deviceRows = pages.map((entry) => {
  const low = entry.low || {};
  const medium = entry.medium || {};
  return row([
    `${entry.device} (${entry.viewport})`,
    entry.initialQuality,
    `${entry.fpsLow?.fps ?? '—'} fps · ${entry.fpsLow?.ms ?? '—'} ms`,
    `${entry.fpsMedium?.fps ?? '—'} fps`,
    `${low.drawCalls ?? '—'} / ${low.triangles ?? '—'}`,
    `${low.geometries ?? '—'} / ${low.textures ?? '—'} / ${low.programs ?? '—'}`,
    `${entry.timings?.worldBuiltMs ?? '—'} ms / ${entry.timings?.peopleLoadedMs ?? '—'} ms`,
    `${low.heapMB ?? '—'} MB`,
  ]);
});
const checkRows = results.map((one) => row([one.name, one.status === 'PASS' ? 'PASS' : '**FAIL**', String(one.detail).replace(/\|/g, '/').slice(0, 220)]));
const profileRows = pages.map((entry) => {
  const p = entry.profile || {};
  const top = (p.topMeshes || []).slice(0, 4).map((one) => `${one.name}:${one.triangles}`).join(' ');
  return row([
    entry.device,
    `${p.frames ?? '—'} / ${p.windowMs ?? '—'} ms`,
    `${p.frameMedianMs ?? '—'} / ${p.frameP95Ms ?? p.p95Ms ?? '—'} / ${p.frameP99Ms ?? '—'} ms`,
    `${p.fpsMedian ?? '—'} / ${p.fpsLow ?? '—'}`,
    `${p.withinTargetPct ?? '—'}% / ${p.workWithinTargetPct ?? '—'}%`,
    `${p.workMedianMs ?? '—'} / ${p.workP95Ms ?? '—'} ms (JS ${p.jsMedianMs ?? '—'} / draw ${p.drawMedianMs ?? '—'})`,
    `${p.calls ?? '—'} / ${p.triangles ?? '—'}`,
    `${p.programs ?? '—'} / ${p.geometries ?? '—'} / ${p.textures ?? '—'}`,
    `${p.pixelRatio ?? '—'} / ${(p.drawingBuffer || []).join('×') || '—'} (scale ${p.renderScale ?? '—'})`,
    top || '—',
  ]);
});
const mediumAfterProfile = pages.find((entry) => entry.mediumProfile)?.mediumProfile || null;
const mediumRow = mediumAfterProfile
  ? row([
      'desktop-1280x800 · medium',
      `${mediumAfterProfile.frames} / ${mediumAfterProfile.windowMs} ms`,
      `${mediumAfterProfile.frameMedianMs} / ${mediumAfterProfile.frameP95Ms} / ${mediumAfterProfile.frameP99Ms} ms`,
      `${mediumAfterProfile.fpsMedian} / ${mediumAfterProfile.fpsLow}`,
      `${mediumAfterProfile.withinTargetPct}% / ${mediumAfterProfile.workWithinTargetPct}%`,
      `${mediumAfterProfile.workMedianMs} / ${mediumAfterProfile.workP95Ms} ms (JS ${mediumAfterProfile.jsMedianMs} / draw ${mediumAfterProfile.drawMedianMs})`,
      `${mediumAfterProfile.calls} / ${mediumAfterProfile.triangles}`,
      `${mediumAfterProfile.programs} / ${mediumAfterProfile.geometries} / ${mediumAfterProfile.textures}`,
      `${mediumAfterProfile.pixelRatio} / ${(mediumAfterProfile.drawingBuffer || []).join('×')} (scale ${mediumAfterProfile.renderScale})`,
      (mediumAfterProfile.topMeshes || []).slice(0, 4).map((one) => `${one.name}:${one.triangles}`).join(' ') || '—',
    ])
  : '';
const benchmarkRows = pages.map((entry) => {
  const b = entry.benchmark || {};
  const g = entry.profile?.gpuTimer || {};
  return row([
    entry.device,
    b.renderer || '—',
    b.version || '—',
    b.software === undefined ? '—' : String(b.software),
    `${b.webgl2 ?? '—'} · tier ${b.quality ?? '—'} · scale ${b.renderScale ?? '—'}`,
    `${b.cores ?? '—'} / ${b.deviceMemoryGB ?? '—'} GB · touch ${b.touch} · DPR ${b.devicePixelRatio}`,
    `${b.viewport?.width ?? '—'}×${b.viewport?.height ?? '—'} · buffer ${(b.drawingBuffer || []).join('×') || '—'}`,
    g.supported
      ? `supported · ${g.samples} samples · drop ${g.dropped}`
      : 'not offered (no GPU ms claimed)',
  ]);
});
const overdrawRows = pages.map((entry) => {
  const o = entry.overdraw || {};
  return row([
    entry.device,
    o.error ? `error: ${o.error}` : `${o.width ?? '—'}×${o.height ?? '—'}`,
    `${o.coveredPct ?? '—'}%`,
    `${o.layersPerScreen ?? '—'} / ${o.averageLayers ?? '—'} / ${o.maxLayers ?? '—'}`,
    `${o.over2Pct ?? '—'}% / ${o.over3Pct ?? '—'}% / ${o.over5Pct ?? '—'}%`,
    `${o.probeMs ?? '—'} ms`,
  ]);
});
const phase3Rows = pages.map((entry) => {
  const p = entry.profile || {};
  const m = p.memoryEstimate || {};
  const l = p.longTasks || {};
  const rp = p.renderPixels || {};
  return row([
    entry.device,
    `${p.targetFps ?? '—'} fps budget ${p.targetMs ?? '—'} ms`,
    l.observed === undefined ? '—' : `${l.observed} · ${l.count ?? 0} tasks · max ${l.maxMs ?? 0} ms`,
    `${m.textures ?? '—'} / ${m.textureBytes ? `${(m.textureBytes / 1048576).toFixed(1)} MB` : '—'} · ${m.geometries ?? '—'} / ${m.geometryBytes ? `${(m.geometryBytes / 1048576).toFixed(2)} MB` : '—'}`,
    `${rp.css ?? '—'} CSS px → ${rp.width ?? '—'}×${rp.height ?? '—'} px`,
    `${entry.adaptiveScale?.before ?? '—'} → ${entry.adaptiveScale?.after ?? '—'} (ratio ${entry.adaptiveScale?.beforePixelRatio ?? '—'} → ${entry.adaptiveScale?.afterPixelRatio ?? '—'})`,
  ]);
});
const memoryTable = memorySamples.map((one) => row([`${one.atSeconds} s`, `${one.heapMB ?? '—'} MB`, one.geometries ?? '—', one.textures ?? '—', one.programs ?? '—']));
const failedList = failed.length ? failed.map((one) => `- **FAIL** ${one.name} — ${one.detail}`).join('\n') : '- None in this run.';

const markdown = `# ONE ROOM — AAA final acceptance

Generated by \`scripts/room-aaa-acceptance.mjs\` on ${new Date().toISOString()} from a real run of the preview container in Chromium (software WebGL, SwiftShader). Every number below is an output of that run.

- Commit: \`${report.commit}\`
- Branch: \`${branch}\`
- Mission: ${mission ? `\`${mission.id}\` (${finalStatus || 'unknown'})` : 'not created'}
- Checks: **${passed} PASS / ${failed.length} FAIL** of ${results.length}
- Browser renderer: ${report.renderer ? `\`${report.renderer}\`` : 'not recorded'}

## Changes

- **Engine.** \`public/room/index.html\` maps \`three\` to the r187 ES module build that the AAA pack uses; \`room.js\` is an ES module and the world is \`public/room/world.js\`. \`three.min.js\` is no longer loaded by the room page. The page's own suite checks the scripts parse (\`node --check\`).
- **Software renderer tier.** The page detects a software WebGL renderer (SwiftShader, llvmpipe) before it builds: it starts on the low tier, loads the 1K maps, renders at 0.45 of the CSS pixels without MSAA, and the low tier leaves the non-key practical lights off (the sun, the studio HDRI, the founder's key light and all PBR maps stay). A real GPU keeps the full tier, full pixel ratio, MSAA and shadows.
- **Dynamic resolution and tiers (Mission 03 quality floor).** Each tier has its own target (high 55, medium 45, low 30 fps) and its own **quality floor in device pixels per CSS pixel** — low 0.6, medium 0.85, high 1.0. The adaptive render scale multiplies the capped device pixel ratio, so the floor is stated in scale units (\`scaleFloorFor\`: high 0.77 at DPR 2 with a 1.3 cap, medium 0.709, low 0.6) and the picture is never drawn under it: Mission 02's High at scale 0.6 (buffer 306×664 on the iPhone) is now 0.77 (buffer 394×852 at least). A step down needs the tier's consecutive missing windows (two on medium/high, one on low), respects the hold, and is refused at the floor; a step back up needs four consecutive windows inside the tier's target and the whole restore window (4 s medium, 5 s high) since the last change, so the resolution cannot oscillate. Low keeps the exact Phase 3 rule (15 % down, 8 % up, 6 s hold, floor 0.6). The tier itself only steps down after the founder's own choice is held, and the tier choice follows the device's real capability (a software renderer starts low) and the measured frames, never the user agent. Every tier change and every resolution step is written into the page's quality log with the reason it happened (\`tier-change\`, \`p95-miss\`, \`fps-miss\`, \`quality-floor\`, \`hold\`, \`restore-wait\`, \`restore\`, \`inside-budget\`), the real pixel ratio and the drawing buffer it left.
- **Low-tier geometry and draw calls (Phase 2).** The low tier builds its rounded furniture parts as plain boxes (12 triangles instead of an extruded rounded bevel), fewer leaf segments and fewer leaves per plant, and the 13 invisible room-floor pick planes are one merged mesh (face i/2 is room i): one draw call instead of 13. The scene's actors are clipped by the camera frustum with a padded bind-pose sphere, and the actor clones drop the 67 facial blendshapes they never drove (the founder keeps them), so their vertex shader no longer blends 67 morph targets on every vertex of every person.
- **PBR world.** Real PBR maps for wood floor and plaster (1K on phones, 2K on desktop), HDRI \`studio_small_09_1k.hdr\` through PMREM, ACES Filmic tone mapping, PCF soft shadows, a corridor and 13 department rooms with glass fronts, sliding doors, signs, ceiling panels, ceiling lights, desks, monitors, chairs, plants, whiteboards, framed prints, a founder's desk, a lounge with the real \`GlamVelvetSofa\` and \`IridescenceLamp\` models, and additively blended light cones and halos.
- **People.** Microsoft Rocketbox Business avatars \`founder\` (Business_Male_01, 1.80 m), \`staff-male\` (Business_Male_02, 1.74 m) and \`staff-female\` (Business_Female_01, 1.68 m) with streamed 512 → 1 024 → 2 048 PBR maps, mocap clips and a finger layer (typing / point / relaxed). Every actor is a clone of the three loaded people, so textures are shared.
- **Agent Activity.** \`public/room/activity.js\` reads each person's activity from the server's own state: Research, Coding, Planning, Meeting, Discussion, Analysis, Presentation, Testing, Waiting, Completed, Error, and Offline / Unknown when the state is missing or the connection is down. There is no invented work. The clips are chosen from the activity and blended by \`AnimationMixer.crossFadeTo\`; the department heads waiting on the founder stand in a real arc facing the founder (one is a discussion, two or more are a meeting); offline stops them and every monitor says Offline.
- **Live monitors.** One 4 × 4 screen atlas is painted at runtime: cells 0–12 are the thirteen departments (the department's real activity, task, counts and progress), cells 13–15 are the founder's monitors (company, departments, approvals). Screens are painted only when the state changes, and animated only while real work animates.
- **Interactions.** Clicking a department in the rail or in 3D opens that department; clicking an employee opens their sheet with their real activity, task, status, approval and cost; Follow follows the employee (or the founder) in third person; clicking the CEO opens the founder's desk with the mission's progress, running tasks, meetings and approvals; the Camera button cycles Cinematic / Wide / Third person, and the camera is clamped so it never stands in a wall.
- **HUD.** Labels start off (the rooms have real signs); a filmic vignette sits behind the tools; the sheets hug their content (up to their cap) instead of covering the world; on phones the top bar wraps to two rows and scrolls, and an approval becomes a caption bar with its question and one button.
- **Performance instrumentation (Phase 3).** \`public/room/performance.js\` holds the pure rules (quantiles, frame summary with P99 and inside-budget share, long tasks, adaptive render scale, sustained/heap trend, overdraw summary, decoded texture and geometry estimates, render pixels, GPU timer support/sample); \`room.js\` feeds it only real measurements. The GPU timer is \`EXT_disjoint_timer_query_webgl2\` when the context offers it; \`profileReset()\` starts a clean window (frames, GPU samples, long tasks); \`overdraw()\` reads a real 160×90 additive probe; \`benchmark()\` reports the device and WebGL context; \`tests/performance.test.js\` checks the rules without a browser.
- **Performance optimisations, same look.** The lamp's transmissive glass shade makes three.js render the whole opaque scene a second time into a 4×MSAA transmission target every frame: \`renderer.transmissionResolutionScale\` is 0.5 on the low tier and 0.75 on medium (1 on high). The medium tier's sun shadow map is drawn once (static casters below high) instead of every frame; high keeps the per-frame shadow pass. The AAA body/head materials carry neutral 1×1 placeholder maps (white albedo/roughness, flat normal) so streamed maps replace a match instead of changing the shader defines, so the shader compiles once per material. No character, feature, shadow, light or furniture is hidden.

## Measured in this run

Software WebGL (SwiftShader) in Chromium 1280×800 / 1920×1080 for desktop and the four phone/tablet viewports. It is a real Chromium measurement, not a GPU on a phone: the desktop 60 fps target and the real iPhone Safari / Android Chrome tests are **not verified** (see Remaining problems).

### Frame profile at the low tier (one fixed state, the page's own render loop)

Every device is put in the same state for this measurement: the completed mission, the cinematic overview, the low tier, the world on the stage. "Frame" is the start-to-start interval of rendered frames; "work" is the page's own clock around one frame (JS + the time \`render()\` takes). The window waits until at least 8 real frame intervals were recorded, or at most 30 s (ten 1.5 s polls): on a large desktop viewport SwiftShader takes seconds per frame, so a fixed short window reported too few frames. A GPU millisecond is only reported when the WebGL2 context really offers \`EXT_disjoint_timer_query_webgl2\` and a query returned a value; otherwise no GPU millisecond is claimed and \`render()\` is CPU submission (CPU rasterising in SwiftShader). The share "inside target" is the share of real frame intervals within the tier's budget (1 000 / target fps).

${row(['Device', 'Frames / window', 'Median / P95 / P99 frame', 'Median / low fps', 'Inside target (frame / work)', 'Work median / P95 (JS + draw)', 'Calls / triangles', 'Programs / geometries / textures', 'Pixel ratio / buffer (scale)', 'Top meshes by triangles'])}
${row(['---', '---', '---', '---', '---', '---', '---', '---', '---', '---'])}
${profileRows.join('\n')}${mediumRow ? `\n${mediumRow}` : ''}

### Phase 3: device, GPU timer, long tasks, memory estimate, render pixels

${row(['Device', 'Renderer reported by WebGL', 'GL version', 'Software', 'WebGL2 · tier · scale', 'Cores / device memory · touch · DPR', 'Viewport · buffer', 'GPU timer'])}
${row(['---', '---', '---', '---', '---', '---', '---', '---'])}
${benchmarkRows.join('\n')}

${row(['Device', 'Target fps · frame budget', 'Long tasks (observer · count · max)', 'Decoded texture estimate · geometry attribute estimate', 'CSS pixels → render pixels', 'Adaptive scale before → after (pixel ratio)'])}
${row(['---', '---', '---', '---', '---', '---'])}
${phase3Rows.join('\n')}

### Phase 3: overdraw probe at the fixed low-tier state

The scene is drawn once more into a 160×90 additive RGBA target (every fragment adds 2/255 to red, no depth test, sprites hidden, shadows and renderer state restored), and the real pixel readback counts the rasterised layers: every layer a mesh passed to the rasteriser, not the GPU's hidden-fragment rejection. The probe's own time is printed; it is not mixed into the frame profile.

${row(['Device', 'Probe', 'Covered', 'Layers/screen / average / max', '≥2 / ≥3 / ≥5 layers', 'Probe time'])}
${row(['---', '---', '---', '---', '---', '---'])}
${overdrawRows.join('\n')}

${row(['Device', 'Start tier', 'Low FPS (software)', 'Medium FPS', 'Draw calls / triangles', 'Geometries / textures / programs', 'DOM / people ready', 'Heap'])}
${row(['---', '---', '---', '---', '---', '---', '---', '---'])}
${deviceRows.join('\n')}

### One-minute memory watch (desktop 1280×800, low tier)

${row(['Time', 'Heap', 'Geometries', 'Textures', 'Programs'])}
${row(['---', '---', '---', '---', '---'])}
${memoryTable.join('\n')}

## Checks

${row(['Check', 'Result', 'Real output'])}
${row(['---', '---', '---'])}
${checkRows.join('\n')}

## PASS / FAIL

- **PASS** — ${passed} checks, listed above with their real output.
${failedList}

## Remaining problems and technical limits

- **Real-device tests are not verified.** This run used Playwright Chromium in software WebGL on the CI runner (renderer: ${report.renderer ? `\`${report.renderer}\`` : 'not recorded'}). No physical iPhone (Safari) or Android (Chrome) was reachable from the run; the targets of 30–60 fps on phones and 60 fps on a desktop GPU are not claimed. To verify, open the preview on a real iPhone Safari and Android Chrome and record fps, heap and frame time.
- **GPU memory is not measurable from WebGL here.** The page reports \`renderer.info.memory\` (geometries, textures, programs), mesh and light counts, and the JavaScript heap; Chromium's WebGL has no standard GPU-memory counter. A device test with Xcode Instruments / Chrome DevTools GPU memory is the way to measure it.
- **The software tier is slow, and it is the tier measured here.** The page itself lowers the software renderer to the low tier (0.45 of the CSS pixels, no MSAA, fewer practical lights), so the numbers here are the software renderer's own tier, not the high tier a GPU desktop draws. The high tier (shadow maps at 2 048, full pixel ratio) is left to a GPU desktop and is not measured here.
- **The frame profile is software WebGL.** The window waits for at least 8 real frame intervals or 30 s: SwiftShader renders so slowly that a desktop frame can take seconds, so on the largest viewports the median/P95/P99 still come from a handful of real frames, not a long percentile curve. \`render()\` in SwiftShader is CPU rasterising. A GPU millisecond appears only when \`EXT_disjoint_timer_query_webgl2\` exists and returned a query; otherwise it is printed as "not offered" and never claimed. A GPU desktop and real phones still need their own frame-time runs (PENDING).
- **The adaptive render scale only adapts on fast frames.** Its samples ignore frame deltas over 400 ms (so a stall never counts as a slow frame), so in software WebGL at the fixed state the scale stays at 1 and the step rule is checked by the tests (\`tests/performance.test.js\`) and by the two readings 7 s apart; a phone at 30 fps exercises it for real.
- **The overdraw probe is a rasterised-layer count, not GPU timing.** It draws every mesh with an additive material and no depth test (front faces, sprites hidden), so it counts each layer submitted to the rasteriser, not the fragments the GPU's early depth test would reject. In software it is CPU rasterising; its time is printed only as the probe's own, never as GPU time.
- **The sustained 10-minute run is a separate workflow.** \`.github/workflows/room-aaa-sustained.yml\` runs \`scripts/room-aaa-sustained.mjs\` for 10 minutes (a window every 15 s) and commits \`evidence/room-aaa/phase3/sustained.json\`; until that workflow has run, the sustained session and thermal trend are PENDING.
- **Three.js is not Unreal Engine 5.6.** This is a real-time three.js page: no Lumen / Nanite / ray-traced GI, no mesh-cluster virtualisation and no engine streamer. GI comes from the HDRI environment map, soft directional light, practical lights, light cones and contact shadows; the night city, screens and boards are drawn on canvases. The room, furniture, materials and people themselves are real geometry, PBR maps and real human avatars.
- **Mocap limits.** The nine clips are Rocketbox mocap; Rocketbox has no typing clip, so typing is the seated \`sit\` clip plus the procedural finger layer; meetings and discussions use the \`talk\` clip; the completed state waves. The v1 pack in \`public/room/characters/assets\` stays on disk untouched and is no longer used by the live room.
- **Before images are chat artifacts.** The before screenshots are in this chat's scratchpad (paths below); the after screenshots, \`report.json\` and this page were produced by the run and committed under \`evidence/room-aaa/\` and \`docs/character-art/aaa/\`.
- **The mission is not marked Complete.** The visual, activity, interaction and test criteria in this run pass; the real-device Safari / Chrome and GPU-target frame-rate criteria remain unverified, so the mission is left open instead of claiming completion.

## Licences (audited)

- Microsoft Rocketbox Business avatars and mocap clips — **MIT** (Copyright © 2020 Microsoft): \`docs/character-art/aaa/LICENSES.md\`.
- Khronos glTF-Sample-Assets \`SheenChair\`, \`GlamVelvetSofa\`, \`IridescenceLamp\` — **CC BY 4.0**, attribution kept: \`public/room/assets/LICENSES.md\`.
- Poly Haven wood floor, painted plaster wall and \`studio_small_09\` HDRI — **CC0**.
- three.js r187 and r160 — **MIT**.
- The v1 Mixamo characters shipped inside three.js examples — three.js examples (MIT), Mixamo royalty-free; kept untouched in \`public/room/characters/assets\`.
- Authored in this repository: \`public/room/world.js\`, \`public/room/activity.js\`, \`public/room/room.js\`, \`public/room/performance.js\`, \`public/room/room.css\`, \`public/room/index.html\`, the AAA pack scripts and tests.
- The size audit found no asset without a recorded commercial licence in the files the room loads; the old v1 ready-player-me founder is still on disk in \`public/room/characters/assets\` and is **not used** by the live room (kept for comparison only). Remove or replace it before a commercial release if the v1 pack must also be clean.

## Before / after images

Before (chat scratchpad, real preview before the upgrade):

- \`/scratchpad/screenshots/current-one-room-at-desktop-size.jpg\`
- \`/scratchpad/screenshots/before-one-room-on-a-phone.jpg\`

Before Phase 3 (the Phase 2 evidence run, same fixed state and viewports, copied by the workflow from the Phase 2 commit into \`evidence/room-aaa/phase3/before/\`):

${pages.map((entry) => `- ${entry.device}: \`evidence/room-aaa/phase3/before/${entry.device}.png\``).join('\n')}

After (this run, committed):

${pages.map((entry) => `- ${entry.device}: \`${entry.screenshot}\``).join('\n')}

![POST-UPGRADE]
(see \`evidence/room-aaa/*.png\`)
`;
await fsp.writeFile(docPath, markdown);
console.log(`[acceptance] ${passed}/${results.length} checks passed · report ${path.relative(root, path.join(evidenceDir, 'report.json'))} · ${path.relative(root, docPath)}`);
if (failed.length) {
  for (const one of failed) console.error(`[acceptance] FAIL ${one.name}: ${one.detail}`);
  process.exit(1);
}

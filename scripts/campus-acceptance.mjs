/* Startup Campus — independent browser acceptance.
 *
 *   node scripts/campus-acceptance.mjs http://127.0.0.1:8099 evidence/campus
 *   node scripts/campus-acceptance.mjs http://127.0.0.1:8099 evidence/campus --require-campus
 *
 * This script never edits production code. It creates a real mission through
 * the factory API, answers the real interview and leaves the first blocking
 * founder approval to the room's own HUD card, then drives real Chromium at
 * desktop, iPhone, iPad and Android sizes. It checks room-by-room navigation,
 * interactions, actors, artifacts, accessibility, touch targets, missing
 * assets and broken references, and captures screenshots and a report.
 *
 * The new campus modules (interactive stations, 3D assets, digital employees,
 * visual identity layer) exist only after the campus branches are integrated.
 * On this branch they are honestly reported as PARTIAL (or FAIL with
 * --require-campus); nothing missing is claimed as passing. The 3D scene in
 * headless Chromium uses SwiftShader software WebGL: the report says so and
 * does not claim a real-device GPU result.
 */
import { chromium } from 'playwright';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const cli = process.argv.slice(2);
const flags = cli.filter((value) => value.startsWith('--'));
const words = cli.filter((value) => !value.startsWith('--'));
const baseUrl = (words[0] || 'http://127.0.0.1:8099').replace(/\/+$/, '');
const evidenceArg = words[1] || 'evidence/campus';
const evidenceDir = path.resolve(root, evidenceArg);
const requireCampus = process.env.CAMPUS_REQUIRE_NEW === '1' || flags.includes('--require-campus');
const startedAt = new Date().toISOString();

const PROFILES = [
  { name: 'desktop', touch: false, shotRooms: 13, options: { viewport: { width: 1280, height: 800 } } },
  {
    name: 'iphone',
    touch: true,
    shotRooms: 13,
    options: {
      viewport: { width: 393, height: 852 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    },
  },
  {
    name: 'ipad',
    touch: true,
    shotRooms: 3,
    options: {
      viewport: { width: 820, height: 1180 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      userAgent: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
    },
  },
  {
    name: 'android',
    touch: true,
    shotRooms: 3,
    options: {
      viewport: { width: 360, height: 800 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36',
    },
  },
];

const checks = [];
const defects = [];
const logs = [];
const screenshots = [];
const roomResults = new Map();
let missionId = null;
let missionWorld = null;

await fsp.mkdir(evidenceDir, { recursive: true });
for (const profile of PROFILES) await fsp.mkdir(path.join(evidenceDir, profile.name), { recursive: true });

function log(line) {
  const text = `[campus-qa] ${line}`;
  logs.push(text);
  console.log(text);
}

function record(name, status, detail = '', extra = {}) {
  const entry = { name, status, detail: String(detail || ''), ...extra };
  checks.push(entry);
  log(`${status} ${name}${detail ? ` — ${String(detail).slice(0, 220)}` : ''}`);
  if (status !== 'PASS') {
    defects.push({
      name,
      severity: status === 'FAIL' ? 'high' : 'medium',
      status: 'open',
      detail: String(detail || ''),
    });
  }
  return entry;
}

function setRoomResult(room, viewport, status, detail = '') {
  if (!roomResults.has(room.id)) {
    roomResults.set(room.id, { id: room.id, name: room.name, nameEn: room.nameEn, views: {} });
  }
  const entry = roomResults.get(room.id);
  const previous = entry.views[viewport];
  const rank = { PASS: 0, PARTIAL: 1, FAIL: 2 };
  if (!previous || (rank[status] ?? 0) > (rank[previous.status] ?? 0)) {
    entry.views[viewport] = { status, detail: String(detail || '') };
  }
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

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
  return { ok: answer.ok, status: answer.status, json, text };
}

async function shot(page, relative) {
  const file = path.join(evidenceDir, relative);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await page.screenshot({ path: file });
  screenshots.push(`${relative.split(path.sep).join('/')}`);
}

async function press(locator, touch) {
  if (touch && typeof locator.tap === 'function') await locator.tap({ timeout: 12000 });
  else await locator.click({ timeout: 12000 });
}

/** A real user closes the open sheet before choosing another room on the rail. */
async function closeSheet(page, touch) {
  const close = page.locator('#inspector-close');
  try {
    if (await close.isVisible()) {
      await press(close, touch);
      await page.waitForFunction(() => document.getElementById('inspector')?.hidden === true, null, { timeout: 4000 });
    }
  } catch {
    /* the sheet can be closed by its own button; never fail only for this */
  }
}

async function waitForRoom(page) {
  await page.waitForFunction(
    () => Boolean(window.oneRoom) && document.getElementById('world-loading')?.hidden === true,
    null,
    { timeout: 90000 },
  );
  await page.waitForTimeout(900);
}

async function createMission() {
  const created = await request('/api/missions', {
    method: 'POST',
    body: {
      prompt:
        'Build a workout app with a training plan, progress charts and monthly membership payments. Make it work on iPhone and Android.',
    },
  });
  if (!created.ok || !created.json?.mission?.id) {
    record('mission: created through the factory API', 'FAIL', `HTTP ${created.status}: ${created.text.slice(0, 200)}`);
    return null;
  }
  missionId = created.json.mission.id;
  record('mission: created through the factory API', 'PASS', `${missionId} · ${created.json.mission.title || ''}`);
  return missionId;
}

/**
 * Answer the real interview and every blocking approval without options until
 * the first blocking approval with real options, which the room's HUD answers.
 * Returns { id, world, approval } or { id, world, built, failed }.
 */
async function startMission() {
  const id = await createMission();
  if (!id) return null;
  const answered = new Set();
  let world = null;
  const deadline = Date.now() + 240000;
  for (let round = 0; round < 150 && Date.now() < deadline; round += 1) {
    const answer = await request(`/api/room/world?mission=${encodeURIComponent(id)}`);
    world = answer.json?.world || null;
    if (!world) {
      await wait(900);
      continue;
    }
    const current = world.interview?.current;
    if (current?.text && !answered.has(`q:${current.id}`)) {
      answered.add(`q:${current.id}`);
      await request(`/api/missions/${encodeURIComponent(id)}/messages`, {
        method: 'POST',
        body: { text: 'Reps — an app for gym members and coaches' },
      });
      await wait(900);
      continue;
    }
    const blocking = (world.approvals || []).find(
      (approval) => approval.blocking && !answered.has(`a:${approval.id}`),
    );
    if (blocking) {
      if (Array.isArray(blocking.options) && blocking.options.length) {
        missionWorld = world;
        return { id, world, approval: blocking, built: false };
      }
      answered.add(`a:${blocking.id}`);
      const choice = blocking.kind === 'resume' ? 'Continue the mission.' : 'Yes, build it and approve.';
      await request(`/api/missions/${encodeURIComponent(id)}/messages`, {
        method: 'POST',
        body: { text: choice },
      });
      await wait(900);
      continue;
    }
    const status = world.mission?.status;
    const actors = (world.actors || []).length;
    if (['VERIFYING', 'COMPLETED'].includes(status) && actors >= 2) {
      missionWorld = world;
      return { id, world, approval: null, built: true };
    }
    if (['FAILED', 'BLOCKED', 'CANCELLED'].includes(status)) {
      missionWorld = world;
      return { id, world, approval: null, built: false, failed: true };
    }
    await wait(900);
  }
  missionWorld = world;
  return { id, world, approval: null, built: false, failed: true };
}

async function finishMission(id, answered = new Set()) {
  let world = null;
  const deadline = Date.now() + 240000;
  for (let round = 0; round < 150 && Date.now() < deadline; round += 1) {
    const answer = await request(`/api/room/world?mission=${encodeURIComponent(id)}`);
    world = answer.json?.world || null;
    if (!world) {
      await wait(900);
      continue;
    }
    const current = world.interview?.current;
    if (current?.text && !answered.has(`q:${current.id}`)) {
      answered.add(`q:${current.id}`);
      await request(`/api/missions/${encodeURIComponent(id)}/messages`, {
        method: 'POST',
        body: { text: 'Reps — an app for gym members and coaches' },
      });
      await wait(900);
      continue;
    }
    const blocking = (world.approvals || []).find(
      (approval) => approval.blocking && !answered.has(`a:${approval.id}`),
    );
    if (blocking) {
      answered.add(`a:${blocking.id}`);
      const choice = Array.isArray(blocking.options) && blocking.options.length
        ? blocking.options[0]
        : blocking.kind === 'resume'
          ? 'Continue the mission.'
          : 'Yes, build it and approve.';
      await request(`/api/missions/${encodeURIComponent(id)}/messages`, {
        method: 'POST',
        body: { text: choice },
      });
      await wait(900);
      continue;
    }
    const status = world.mission?.status;
    const actors = (world.actors || []).length;
    if (['VERIFYING', 'COMPLETED'].includes(status) && actors >= 2) {
      missionWorld = world;
      return { world, built: true };
    }
    if (['FAILED', 'BLOCKED', 'CANCELLED'].includes(status)) {
      missionWorld = world;
      return { world, built: false, failed: true };
    }
    await wait(900);
  }
  missionWorld = world;
  return { world, built: false, failed: true };
}

async function answerApprovalInHud(browser, approval) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (error) => errors.push(String(error?.message || error)));
  let clicked = false;
  let detail = '';
  try {
    await page.goto(`${baseUrl}/`, { waitUntil: 'load', timeout: 90000 });
    await waitForRoom(page);
    await page.locator('#approvals .card').first().waitFor({ state: 'visible', timeout: 30000 });
    const question = (await page.locator('#approvals .card p').first().textContent()) || '';
    const option = page.locator('#approvals [data-action="answer"]').first();
    await option.waitFor({ state: 'visible', timeout: 15000 });
    await shot(page, 'desktop/approval-card.png');
    await press(option, false);
    await page.waitForTimeout(800);
    let gone = false;
    for (let round = 0; round < 20; round += 1) {
      const answer = await request(`/api/room/world?mission=${encodeURIComponent(missionId)}`);
      const list = answer.json?.world?.approvals || [];
      if (!list.some((item) => item.id === approval.id)) {
        gone = true;
        break;
      }
      await page.waitForTimeout(500);
    }
    clicked = gone;
    detail = `question “${String(question).slice(0, 80)}” · approval ${approval.id} ${gone ? 'answered and cleared in the mission' : 'still waiting'}`;
  } catch (error) {
    detail = String(error?.message || error);
  } finally {
    await context.close();
  }
  record('founder approval: answered from the room HUD card', clicked ? 'PASS' : 'FAIL', detail);
  return clicked;
}

async function inspectFeatures(page) {
  return page.evaluate(() => {
    const house = window.oneRoom?.stats?.() || {};
    const scene = window.oneRoom?.overview?.().scene || null;
    const assets = scene?.getObjectByName?.('campus-room-assets') || null;
    const visual = scene?.getObjectByName?.('campus-visual-identity') || null;
    return {
      hasStations: typeof window.oneRoom?.stations === 'function',
      hasStaff: typeof window.oneRoom?.staff === 'function',
      hasSetterStaff: typeof window.oneRoom?.setStaffActivity === 'function',
      hasSelectStation: typeof window.oneRoom?.selectStation === 'function',
      hotspotMesh: Boolean(house.hotspotMesh),
      hotspots: Number(house.hotspots) || 0,
      actors: Number(house.actors) || 0,
      rooms: Number(house.rooms) || 0,
      assets: assets
        ? {
            groups: assets.children.length,
            rooms: assets.children.map((group) => ({
              roomId: group.userData?.roomId || null,
              kind: group.userData?.kind || null,
              x: Number(group.position?.x) || 0,
              z: Number(group.position?.z) || 0,
              parts: group.children?.length || 0,
            })),
          }
        : null,
      visual: visual
        ? {
            children: visual.children.length,
            kind: visual.userData?.kind || null,
            names: visual.children.map((child) => child.name || ''),
            counts: visual.children.map((child) => Number(child.count) || 0),
          }
        : null,
      stations: typeof window.oneRoom?.stations === 'function' ? window.oneRoom.stations() : null,
      staff: typeof window.oneRoom?.staff === 'function' ? window.oneRoom.staff() : null,
    };
  });
}

async function inspectAccessibility(page, threshold) {
  return page.evaluate((minimum) => {
    const controls = [...document.querySelectorAll('button, a[href]')];
    const visible = controls.filter((element) => {
      const box = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return box.width > 0 && box.height > 0 && style.visibility !== 'hidden' && style.display !== 'none';
    });
    const unnamed = visible.filter((element) => {
      const name = element.getAttribute('aria-label') || element.getAttribute('title') || element.textContent.trim();
      return !name;
    });
    const small = visible.filter((element) => {
      const box = element.getBoundingClientRect();
      const inSheet = Boolean(element.closest('.sheet-body'));
      if (inSheet) return box.height < minimum;
      return box.width < 24 || box.height < 24;
    });
    return {
      visible: visible.length,
      unnamed: unnamed.length,
      small: small.length,
      examples: small.slice(0, 5).map((element) => {
        const box = element.getBoundingClientRect();
        return `${element.tagName.toLowerCase()} ${Math.round(box.width)}×${Math.round(box.height)} ${(element.textContent || '').trim().slice(0, 30)}`;
      }),
      overflow: document.documentElement.scrollWidth > window.innerWidth + 2,
    };
  }, threshold);
}

async function runViewport(browser, profile, rooms) {
  const context = await browser.newContext(profile.options);
  const page = await context.newPage();
  const pageErrors = [];
  const consoleErrors = [];
  const failedRequests = [];
  const badResponses = [];
  page.on('pageerror', (error) => pageErrors.push(String(error?.message || error)));
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  page.on('requestfailed', (request) => {
    const failure = request.failure()?.errorText || 'failed';
    if (!/ERR_ABORTED/.test(failure)) failedRequests.push(`${request.url()} — ${failure}`);
  });
  page.on('response', (response) => {
    try {
      if (response.status() >= 400 && new URL(response.url()).origin === new URL(baseUrl).origin) {
        badResponses.push(`${response.status()} ${response.url()}`);
      }
    } catch {
      /* a non-http request cannot be a broken same-origin reference */
    }
  });

  let loaded = false;
  try {
    await page.goto(`${baseUrl}/`, { waitUntil: 'load', timeout: 90000 });
    await waitForRoom(page);
    loaded = true;
  } catch (error) {
    record(`viewport ${profile.name}: room page loads`, 'FAIL', String(error?.message || error));
  }
  if (!loaded) {
    await context.close();
    return;
  }
  record(`viewport ${profile.name}: room page loads`, 'PASS', `${page.viewportSize()?.width}×${page.viewportSize()?.height}`);

  const stats = await page.evaluate(() => window.oneRoom.stats());
  const worldStats = stats.world || {};
  record(
    `viewport ${profile.name}: thirteen rooms exist and the real world built`,
    stats.rooms === 13 && worldStats.rooms === 13 && worldStats.built ? 'PASS' : 'FAIL',
    `rooms ${stats.rooms} · world rooms ${worldStats.rooms} · built ${Boolean(worldStats.built)} · actors ${stats.actors}`,
  );

  const campusCss = await page.evaluate(() =>
    [...document.styleSheets].some((sheet) => String(sheet.href || '').includes('/room/campus.css')),
  );
  const railButtons = await page.locator('#rail button[data-action="room"]').count();
  record(`viewport ${profile.name}: rail exposes all thirteen real rooms`, railButtons === 13 ? 'PASS' : 'FAIL', `${railButtons} buttons`);

  const features = await inspectFeatures(page);
  if (profile.name === 'desktop') {
    const optional = requireCampus ? 'FAIL' : 'PARTIAL';
    if (features.hasStations && features.hotspotMesh && features.hotspots === 78) {
      record(
        'campus: interactive stations and 78 pick targets exist',
        'PASS',
        `stations ${features.stations?.count ?? 0} · hotspots ${features.hotspots} · mesh ${features.hotspotMesh}`,
      );
      const items = features.stations?.items || [];
      const valid = items.length === 78
        && new Set(items.map((item) => item.id)).size === 78
        && items.every((item) => ['workstation', 'meeting', 'equipment', 'display'].includes(item.kind) && item.label && item.labelFa);
      record('campus: every station target has a unique id, kind and bilingual label', valid ? 'PASS' : 'FAIL', `${items.length} items`);
      const roomIds = new Set(rooms.map((room) => room.id));
      const six = rooms.every((room) => items.filter((item) => item.roomId === room.id).length === 6);
      record('campus: every room has three workstation, meeting, equipment and display stations', six && items.every((item) => roomIds.has(item.roomId)) ? 'PASS' : 'FAIL', `${rooms.length} rooms · ${items.length} stations`);
    } else {
      record(
        'campus: interactive stations and 78 pick targets exist',
        optional,
        `stations ${features.hasStations} · hotspots ${features.hotspots} · mesh ${features.hotspotMesh}`,
      );
    }
    if (features.hasStaff && features.hasSetterStaff) {
      const people = features.staff?.people || [];
      const count = features.staff?.count ?? 0;
      const valid = count === stats.actors
        && people.length === count
        && people.every((person) => person.profile && person.profile.id === person.id && person.behavior?.local === true);
      record(
        'campus: every real actor has a digital-employee profile and local behavior',
        valid ? 'PASS' : 'FAIL',
        `${count} people · actors ${stats.actors}`,
      );
      const disabled = await page.evaluate(() => window.oneRoom.setStaffActivity(false));
      await page.waitForTimeout(250);
      const off = await page.evaluate(() => window.oneRoom.staff());
      const enabled = await page.evaluate(() => window.oneRoom.setStaffActivity(true));
      record(
        'campus: the founder switch configures local employee activity',
        disabled === false && enabled === true && off.enabled === false && (off.people || []).every((person) => !person.errand)
          ? 'PASS'
          : 'FAIL',
        `disabled ${disabled} · enabled ${enabled} · errands off ${(off.people || []).filter((person) => person.errand).length}`,
      );
    } else {
      record(
        'campus: every real actor has a digital-employee profile and local behavior',
        optional,
        `staff ${features.hasStaff} · setter ${features.hasSetterStaff}`,
      );
    }
    if (features.assets) {
      const groups = features.assets.groups;
      const byRoom = new Map(rooms.map((room) => [room.id, room]));
      const inside = features.assets.rooms.every((group) => {
        const room = byRoom.get(group.roomId);
        if (!room) return false;
        return Math.abs(group.x - room.x) <= room.w / 2 && Math.abs(group.z - room.z) <= room.d / 2;
      });
      record(
        'campus: every room has its own 3D equipment station inside the room',
        groups === 13 && inside && features.assets.rooms.every((group) => group.kind === 'roomAsset' && group.parts > 0)
          ? 'PASS'
          : 'FAIL',
        `${groups} groups · inside ${inside} · parts ${features.assets.rooms.map((group) => group.parts).join(',')}`,
      );
    } else {
      record('campus: every room has its own 3D equipment station inside the room', optional, 'campus-room-assets not present');
    }
    if (features.visual) {
      const valid = features.visual.kind === 'visualIdentity'
        && features.visual.children >= 2
        && features.visual.children <= 3
        && features.visual.names.includes('identity-plates')
        && features.visual.names.includes('identity-bars')
        && features.visual.counts[features.visual.names.indexOf('identity-plates')] === 13;
      record(
        'campus: the department visual identity layer is built and instanced',
        valid ? 'PASS' : 'FAIL',
        `children ${features.visual.children} · names ${features.visual.names.join(',')} · counts ${features.visual.counts.join(',')}`,
      );
    } else {
      record('campus: the department visual identity layer is built and instanced', optional, 'campus-visual-identity not present');
    }
  }

  const roomList = rooms.map((room) => ({ id: room.id, name: room.name, nameEn: room.nameEn }));
  let roomPass = 0;
  let roomPartial = 0;
  let roomFail = 0;
  let actorTested = 0;
  let artifactTested = 0;
  let stationTested = 0;
  let stationUiFailures = 0;
  let actorUiFailures = 0;
  let artifactUiFailures = 0;
  let sampleRoom = null;

  for (let index = 0; index < roomList.length; index += 1) {
    const room = roomList[index];
    const selector = `#rail button[data-action="room"][data-room="${room.id}"]`;
    try {
      await closeSheet(page, profile.touch);
      await press(page.locator(selector).first(), profile.touch);
      await page.waitForFunction(
        (id) => {
          const selected = window.oneRoom.stats().selected;
          return selected?.kind === 'room' && selected?.id === id;
        },
        room.id,
        { timeout: 8000 },
      );
      const info = await page.evaluate(() => {
        const stats = window.oneRoom.stats();
        return {
          hidden: stats.inspector.hidden,
          title: stats.inspector.title,
          text: stats.inspector.text,
          selected: stats.selected,
          stationButtons: document.querySelectorAll('#inspector-body [data-action="station"]').length,
          actorButtons: document.querySelectorAll('#inspector-body [data-action="actor"]').length,
          artifactButtons: document.querySelectorAll('#inspector-body [data-action="artifact"]').length,
        };
      });
      const titleOk = info.title === room.name || info.title === room.nameEn;
      const navOk = !info.hidden && titleOk && info.selected?.kind === 'room' && info.selected?.id === room.id && info.text.length > 0;
      if (!sampleRoom && info.stationButtons + info.actorButtons + info.artifactButtons > 0) sampleRoom = selector;
      let roomStatus = navOk ? 'PASS' : 'FAIL';
      let roomDetail = `title “${info.title}” · stations ${info.stationButtons} · actors ${info.actorButtons} · artifacts ${info.artifactButtons}`;

      if (index < profile.shotRooms) await shot(page, `${profile.name}/room-${room.id}.png`);

      if (features.hasStations) {
        if (info.stationButtons !== 6) {
          roomStatus = 'FAIL';
          stationUiFailures += 1;
          roomDetail += ` · expected 6 station buttons`;
        } else {
          const stationCount = profile.name === 'desktop' ? 6 : 1;
          for (let stationIndex = 0; stationIndex < stationCount; stationIndex += 1) {
            if (stationIndex > 0 || index > 0) {
              await closeSheet(page, profile.touch);
              await press(page.locator(selector).first(), profile.touch);
              await page.waitForFunction(
                (id) => window.oneRoom.stats().selected?.kind === 'room' && window.oneRoom.stats().selected?.id === id,
                room.id,
                { timeout: 5000 },
              );
            }
            const stationButton = page.locator('#inspector-body [data-action="station"]').nth(stationIndex);
            await press(stationButton, profile.touch);
            await page.waitForFunction(
              () => window.oneRoom.stats().selected?.kind === 'station',
              null,
              { timeout: 5000 },
            );
            const panel = await page.evaluate(() => {
              const stats = window.oneRoom.stats();
              return { hidden: stats.inspector.hidden, title: stats.inspector.title, text: stats.inspector.text };
            });
            stationTested += 1;
            if (panel.hidden || !panel.title || panel.text.length < 8) {
              stationUiFailures += 1;
              roomStatus = 'FAIL';
            }
            if (profile.name === 'desktop' && index === 0 && stationIndex === 0) {
              await shot(page, `${profile.name}/station-${room.id}-0.png`);
            }
          }
        }
      } else if (roomStatus === 'PASS') {
        roomStatus = requireCampus ? 'FAIL' : 'PARTIAL';
        roomDetail += ' · interactive stations not in this branch';
      }

      if (info.actorButtons > 0) {
        await closeSheet(page, profile.touch);
        await press(page.locator(selector).first(), profile.touch);
        await page.waitForFunction(
          (id) => window.oneRoom.stats().selected?.kind === 'room' && window.oneRoom.stats().selected?.id === id,
          room.id,
          { timeout: 5000 },
        );
        await press(page.locator('#inspector-body [data-action="actor"]').first(), profile.touch);
        await page.waitForFunction(() => window.oneRoom.stats().selected?.kind === 'actor', null, { timeout: 5000 });
        const actorPanel = await page.evaluate(() => {
          const stats = window.oneRoom.stats();
          return { title: stats.inspector.title, text: stats.inspector.text, hidden: stats.inspector.hidden };
        });
        actorTested += 1;
        if (actorPanel.hidden || !actorPanel.title || actorPanel.text.length < 8) {
          actorUiFailures += 1;
          roomStatus = 'FAIL';
        } else if (profile.name === 'desktop' && actorTested === 1) {
          await shot(page, 'desktop/actor-sheet.png');
        }
      }
      if (info.artifactButtons > 0) {
        await closeSheet(page, profile.touch);
        await press(page.locator(selector).first(), profile.touch);
        await page.waitForFunction(
          (id) => window.oneRoom.stats().selected?.kind === 'room' && window.oneRoom.stats().selected?.id === id,
          room.id,
          { timeout: 5000 },
        );
        await press(page.locator('#inspector-body [data-action="artifact"]').first(), profile.touch);
        await page.waitForFunction(
          () => window.oneRoom.stats().inspector.text && window.oneRoom.stats().inspector.text.length >= 4,
          null,
          { timeout: 8000 },
        ).catch(() => {});
        const artifactPanel = await page.evaluate(() => {
          const stats = window.oneRoom.stats();
          return { title: stats.inspector.title, text: stats.inspector.text, hidden: stats.inspector.hidden };
        });
        artifactTested += 1;
        if (artifactPanel.hidden || artifactPanel.text.length < 4) {
          artifactUiFailures += 1;
          roomStatus = 'FAIL';
        } else if (profile.name === 'desktop' && artifactTested === 1) {
          await shot(page, 'desktop/artifact-sheet.png');
        }
      }

      setRoomResult(room, profile.name, roomStatus, roomDetail);
      if (roomStatus === 'FAIL') roomFail += 1;
      else if (roomStatus === 'PASS') roomPass += 1;
      else roomPartial += 1;
    } catch (error) {
      setRoomResult(room, profile.name, 'FAIL', String(error?.message || error));
      roomFail += 1;
      log(`FAIL room ${room.id} at ${profile.name}: ${String(error?.message || error)}`);
    }
    // Return to the first room for the next navigation and screenshot state.
  }

  record(
    `viewport ${profile.name}: room-by-room navigation and transitions`,
    roomFail === 0 && roomPass + roomPartial + roomFail === 13 ? 'PASS' : 'FAIL',
    `${roomPass} passed · ${roomPartial} partial · ${roomFail} failed of 13 · touch ${profile.touch}`,
  );
  if (features.hasStations) {
    record(
      `viewport ${profile.name}: station panels open from the room sheet`,
      stationUiFailures === 0 && stationTested > 0 ? 'PASS' : 'FAIL',
      `${stationTested} station interactions · ${stationUiFailures} failed`,
    );
  }
  if (actorTested > 0 || artifactTested > 0) {
    record(
      `viewport ${profile.name}: actor and artifact sheets open from the room`,
      actorUiFailures === 0 && artifactUiFailures === 0 ? 'PASS' : 'FAIL',
      `actors ${actorTested} (${actorUiFailures} failed) · artifacts ${artifactTested} (${artifactUiFailures} failed)`,
    );
  }

  // Desktop: real keyboard focus and Enter select a room, not only a pointer.
  if (profile.name === 'desktop' && roomList.length > 1) {
    try {
      const target = roomList[1];
      await page.locator(`#rail button[data-action="room"][data-room="${target.id}"]`).first().focus();
      await page.keyboard.press('Enter');
      await page.waitForFunction(
        (id) => window.oneRoom.stats().selected?.kind === 'room' && window.oneRoom.stats().selected?.id === id,
        target.id,
        { timeout: 5000 },
      );
      record('accessibility: keyboard Enter selects a room from the rail', 'PASS', `room ${target.id}`);
    } catch (error) {
      record('accessibility: keyboard Enter selects a room from the rail', 'FAIL', String(error?.message || error));
    }
    await closeSheet(page, false);
    await press(page.locator('#rail button[data-action="room"]').first(), false);
    await page.waitForTimeout(300);
  }
  // Leave an interactive room sheet open for the accessibility and touch checks.
  const sampleSelector = sampleRoom || `#rail button[data-action="room"][data-room="${roomList[0].id}"]`;
  const sampleId = sampleRoom
    ? sampleRoom.match(/data-room="([^"]+)"/)?.[1] || roomList[0].id
    : roomList[0].id;
  try {
    await closeSheet(page, profile.touch);
    await press(page.locator(sampleSelector).first(), profile.touch);
    await page.waitForFunction(
      (id) => window.oneRoom.stats().selected?.kind === 'room' && window.oneRoom.stats().selected?.id === id,
      sampleId,
      { timeout: 5000 },
    );
    await page.waitForTimeout(150);
  } catch (error) {
    log(`note: could not leave room ${sampleId} sheet open for accessibility: ${String(error?.message || error)}`);
  }

  const threshold = campusCss ? 44 : 30;
  const accessibility = await inspectAccessibility(page, threshold);
  record(
    `viewport ${profile.name}: every visible control has an accessible name`,
    accessibility.unnamed === 0 ? 'PASS' : 'FAIL',
    `${accessibility.visible} visible · ${accessibility.unnamed} unnamed`,
  );
  record(
    `viewport ${profile.name}: touch targets meet the ${threshold}px sheet target`,
    accessibility.small === 0 ? 'PASS' : 'FAIL',
    `${accessibility.small} small${accessibility.examples.length ? ` · ${accessibility.examples.join(' | ')}` : ''}`,
  );
  const focusRing = await page.evaluate(() => {
    let rules = 0;
    for (const sheet of document.styleSheets) {
      try {
        for (const rule of sheet.cssRules || []) {
          if (String(rule.selectorText || '').includes(':focus-visible')) rules += 1;
        }
      } catch {
        /* a stylesheet from another origin is not readable; the page has none */
      }
    }
    const control = document.querySelector('#rail button[data-action="room"]') || document.querySelector('button, a[href]');
    let outlineStyle = null;
    let outlineWidth = null;
    if (control) {
      control.focus({ preventScroll: true });
      const style = getComputedStyle(control);
      outlineStyle = style.outlineStyle;
      outlineWidth = style.outlineWidth;
    }
    return { rules, focused: Boolean(control && document.activeElement === control), outlineStyle, outlineWidth };
  });
  record(
    `viewport ${profile.name}: a visible focus ring is defined for real controls`,
    focusRing.rules > 0 && focusRing.focused ? 'PASS' : campusCss ? 'FAIL' : 'PARTIAL',
    `:focus-visible rules ${focusRing.rules} · focused ${focusRing.focused} · outline ${focusRing.outlineStyle || 'none'} ${focusRing.outlineWidth || ''}`.trim(),
  );
  record(
    `viewport ${profile.name}: the page fits its viewport without horizontal overflow`,
    accessibility.overflow ? 'FAIL' : 'PASS',
    accessibility.overflow ? 'scrollWidth is wider than the viewport' : `${page.viewportSize()?.width}px`,
  );
  record(
    `viewport ${profile.name}: the visual stylesheet is loaded after room.css`,
    campusCss ? 'PASS' : requireCampus ? 'FAIL' : 'PARTIAL',
    campusCss ? '/room/campus.css' : 'campus.css is not in this branch',
  );

  await page.emulateMedia({ reducedMotion: 'reduce' });
  const reducedMotion = await page.evaluate(() => {
    const sample = document.querySelector('.sheet-body button.item, .sheet-body .options .option, .sheet-body .item');
    const style = sample ? getComputedStyle(sample) : null;
    return {
      matches: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
      transition: style ? style.transitionDuration : null,
      sample: sample ? sample.tagName.toLowerCase() : null,
    };
  });
  record(
    `viewport ${profile.name}: prefers-reduced-motion stops the sheet transitions`,
    reducedMotion.matches && Number.parseFloat(reducedMotion.transition || '1') <= 0.001
      ? 'PASS'
      : campusCss
        ? 'FAIL'
        : 'PARTIAL',
    `matches ${reducedMotion.matches} · transition ${reducedMotion.transition ?? 'no sheet action'} · sample ${reducedMotion.sample || 'none'}`,
  );
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  if (profile.name === 'desktop') {
    const actors = await page.evaluate(() => window.oneRoom.stats().actors);
    record(
      'campus: at least one real actor sheet opened from a room',
      actorUiFailures > 0
        ? 'FAIL'
        : actorTested > 0 || actors === 0
          ? 'PASS'
          : 'PARTIAL',
      `${actorTested} actor sheet${actorTested === 1 ? '' : 's'} opened · ${actors} actors in the world`,
    );
    const artifacts = await page.evaluate(() => {
      const stats = window.oneRoom.stats();
      return stats.world?.artifacts ?? stats.actors;
    });
    record(
      'campus: at least one real artifact opened from a room',
      artifactTested > 0 && artifactUiFailures === 0 ? 'PASS' : artifactTested === 0 ? 'PARTIAL' : 'FAIL',
      `${artifactTested} artifact sheet${artifactTested === 1 ? '' : 's'} opened · ${artifacts} actors/artifacts reported`,
    );
  }

  const broken = [...pageErrors, ...consoleErrors, ...failedRequests, ...badResponses];
  record(
    `viewport ${profile.name}: no page error, console error or broken reference`,
    broken.length === 0 ? 'PASS' : 'FAIL',
    broken.length
      ? `${broken.length} problem${broken.length === 1 ? '' : 's'}: ${broken.slice(0, 4).join(' | ')}`
      : `page errors 0 · console errors 0 · failed requests 0 · bad responses 0`,
  );
  await shot(page, `${profile.name}/hq.png`);
  await context.close();
}

let browser = null;
let mission = null;
try {
  browser = await chromium.launch({
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  mission = await startMission();
  if (!mission) {
    record('mission: the factory started and built the campus', 'FAIL', 'no mission could be created');
  } else {
    const answered = new Set();
    if (mission.approval) {
      const clicked = await answerApprovalInHud(browser, mission.approval);
      answered.add(`a:${mission.approval.id}`);
      if (!clicked) {
        await request(`/api/missions/${encodeURIComponent(mission.id)}/messages`, {
          method: 'POST',
          body: { text: mission.approval.options?.[0] || 'Continue the mission.' },
        });
        record('founder approval: API fallback after the HUD did not clear it', 'PARTIAL', mission.approval.id);
      }
    } else {
      record('founder approval: no blocking approval was requested by this mission', 'PARTIAL', 'the approval HUD card was not exercised by this request');
    }
    const finished = await finishMission(mission.id, answered);
    record(
      'mission: the factory built real tasks and employees',
      finished.built ? 'PASS' : 'FAIL',
      `${finished.world?.mission?.status || 'no status'} · ${(finished.world?.actors || []).length} actors · ${(finished.world?.tasks ? Object.keys(finished.world.tasks).length : 0)} tasks · ${finished.world?.mission?.error || ''}`,
    );
    const world = finished.world;
    const rooms = world?.rooms || [];
    const roomIds = new Set(rooms.map((room) => room.id));
    const expected = ['strategy', 'research', 'product', 'engineering', 'design', 'marketing', 'sales', 'finance', 'legal', 'support', 'operations', 'creative', 'data'];
    record(
      'mission: the world still has the original thirteen rooms',
      rooms.length === 13 && expected.every((id) => roomIds.has(id)) ? 'PASS' : 'FAIL',
      `${rooms.length} rooms · ${[...roomIds].join(', ')}`,
    );
    for (const room of rooms) {
      if (!roomResults.has(room.id)) {
        roomResults.set(room.id, { id: room.id, name: room.name, nameEn: room.nameEn, views: {} });
      }
    }
    if (finished.built && rooms.length === 13) {
      for (const profile of PROFILES) await runViewport(browser, profile, rooms);
    } else {
      record('campus: browser acceptance at the four viewports', 'FAIL', 'the real world did not build; no browser run was claimed');
    }
  }
} catch (error) {
  record('campus: acceptance run completed', 'FAIL', String(error?.message || error));
} finally {
  if (browser) await browser.close();
}

const failCount = checks.filter((check) => check.status === 'FAIL').length;
const partialCount = checks.filter((check) => check.status === 'PARTIAL').length;
const passCount = checks.filter((check) => check.status === 'PASS').length;
const verdict = failCount > 0 ? 'FAIL' : partialCount > 0 ? 'PARTIAL' : 'PASS';
const finishedAt = new Date().toISOString();

const matrix = [];
for (const id of ['strategy', 'research', 'product', 'engineering', 'design', 'marketing', 'sales', 'finance', 'legal', 'support', 'operations', 'creative', 'data']) {
  const entry = roomResults.get(id) || { id, name: id, nameEn: id, views: {} };
  matrix.push({
    id,
    name: entry.name,
    nameEn: entry.nameEn,
    views: Object.fromEntries(
      PROFILES.map((profile) => [profile.name, entry.views[profile.name]?.status || 'FAIL']),
    ),
    details: Object.fromEntries(
      PROFILES.map((profile) => [profile.name, entry.views[profile.name]?.detail || 'not reached']),
    ),
  });
}

const report = {
  version: 1,
  startedAt,
  finishedAt,
  baseUrl,
  requireCampus,
  environment: {
    browser: 'Chromium (Playwright) with SwiftShader software WebGL',
    note: 'Headless Chromium uses the software WebGL rasteriser; no real-device GPU claim is made here.',
  },
  mission: {
    id: mission?.id || null,
    status: missionWorld?.mission?.status || null,
    title: missionWorld?.mission?.title || null,
    actors: (missionWorld?.actors || []).length,
    rooms: (missionWorld?.rooms || []).length,
  },
  verdict,
  summary: { pass: passCount, partial: partialCount, fail: failCount },
  rooms: matrix,
  checks,
  defects,
  screenshots,
};

await fsp.writeFile(path.join(evidenceDir, 'report.json'), JSON.stringify(report, null, 2));
await fsp.writeFile(path.join(evidenceDir, 'defects.json'), JSON.stringify(defects, null, 2));
logs.push(`[campus-qa] verdict ${verdict} · PASS ${passCount} · PARTIAL ${partialCount} · FAIL ${failCount}`);
await fsp.writeFile(path.join(evidenceDir, 'acceptance.log'), `${logs.join('\n')}\n`);

const cell = (status) => (status === 'PASS' ? 'PASS' : status === 'PARTIAL' ? 'PARTIAL' : 'FAIL');
const acceptance = `# Startup Campus — Acceptance

Generated by \`scripts/campus-acceptance.mjs\` on ${finishedAt}.

**Verdict: ${verdict}** — PASS ${passCount} · PARTIAL ${partialCount} · FAIL ${failCount}

- Base URL: ${baseUrl}
- Branch requirement: ${requireCampus ? 'new campus modules are required (integration)' : 'baseline features accepted; missing new modules are PARTIAL'}
- Mission: \`${mission?.id || 'none'}\` · ${missionWorld?.mission?.status || 'no status'} · ${(missionWorld?.actors || []).length} actors · ${(missionWorld?.rooms || []).length} rooms
- Browser: Chromium (Playwright), software WebGL (SwiftShader); no real-device GPU is claimed.

## Room-by-room matrix

| Room | id | Desktop | iPhone | iPad | Android |
| --- | --- | --- | --- | --- | --- |
${matrix.map((room) => `| ${room.nameEn} | \`${room.id}\` | ${cell(room.views.desktop)} | ${cell(room.views.iphone)} | ${cell(room.views.ipad)} | ${cell(room.views.android)} |`).join('\n')}

The matrix reads the real rail selection, the room sheet title and state and,
when present, the contextual station panel. A room that has no work is still a
real room in the world; its sheet says so rather than inventing activity.

## Acceptance criteria coverage

The checks below cover every required criterion:

- Thirteen rooms
- Navigation and transitions
- Room interactions
- Digital employees
- 3D environments
- Visual identity
- Placement and collisions
- Accessibility
- Touch targets
- Layout
- Missing assets
- Screenshots and report

Each row in the table states its real PASS, PARTIAL or FAIL result; nothing is
claimed before the browser run.

## Acceptance criteria

| Criterion | Status | Detail |
| --- | --- | --- |
${checks.map((check) => `| ${check.name.replace(/\|/g, '\\|')} | ${check.status} | ${check.detail.replace(/\|/g, '\\|').slice(0, 300)} |`).join('\n')}

## Evidence

- Machine-readable report: \`evidence/campus/report.json\`
- Defects: \`evidence/campus/defects.json\` and [\`DEFECT-REPORT.md\`](./DEFECT-REPORT.md)
- Log: \`evidence/campus/acceptance.log\`
- Screenshots (${screenshots.length}):
${screenshots.map((file) => `  - \`evidence/campus/${file}\``).join('\n')}

## Honest scope

- The browser tests run at real desktop, iPhone, iPad and Android viewports
  with touch emulation on the mobile profiles; they are not a physical-device
  benchmark. Existing physical-device evidence remains in \`evidence/room-aaa/\`.
- The new campus modules are absent on the QA branch itself and are reported
  PARTIAL there; \`--require-campus\` turns a missing module into FAIL on the
  integrated branch.
- No production code is changed by this script.
`;

const defectDoc = `# Startup Campus — Defect and Limitation Report

Generated by \`scripts/campus-acceptance.mjs\` on ${finishedAt}.

**Verdict: ${verdict}** — ${defects.length} open defect${defects.length === 1 ? '' : 's'} or limitation${defects.length === 1 ? '' : 's'} recorded from ${checks.length} checks.

| Status | Severity | Check | Detail |
| --- | --- | --- | --- |
${defects.length
  ? defects.map((item) => `| ${item.status} | ${item.severity} | ${item.name.replace(/\|/g, '\\|')} | ${item.detail.replace(/\|/g, '\\|').slice(0, 300)} |`).join('\n')
  : '| — | — | No open defect | Every recorded check was PASS. |'}

## Known limits of this run

- Headless Chromium uses SwiftShader software WebGL; the numbers and screenshots
  are real for that rasteriser, not a GPU or a physical touch device.
- The QA branch is independent of the campus implementation branches. The new
  interactive stations, 3D equipment, digital-employee behavior and visual
  identity are honestly PARTIAL here until the integration branch is run.
- A department room with no real work is dark and empty by design; opening its
  sheet and saying so is the correct behavior, not a defect.
- This script never edits production code and never fixes a defect in place.
- This QA branch does not fix production defects; it never invents a control
  or a passing result. Every defect and limitation it records is written to
  \`evidence/campus/defects.json\` and \`evidence/campus/report.json\`.
`;

await fsp.writeFile(path.join(root, 'docs', 'campus', 'CAMPUS-ACCEPTANCE.md'), acceptance);
await fsp.writeFile(path.join(root, 'docs', 'campus', 'DEFECT-REPORT.md'), defectDoc);

log(`done: ${verdict} · PASS ${passCount} · PARTIAL ${partialCount} · FAIL ${failCount}`);
process.exit(failCount > 0 || (requireCampus && partialCount > 0) ? 1 : 0);

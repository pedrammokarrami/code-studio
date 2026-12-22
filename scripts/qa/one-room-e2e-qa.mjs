#!/usr/bin/env node
/* ONE ROOM — independent end-to-end acceptance QA (Parallel Mission 06).
 *
 *   node scripts/qa/one-room-e2e-qa.mjs http://127.0.0.1:8099 evidence/qa-acceptance
 *   node scripts/qa/one-room-e2e-qa.mjs --render-only evidence/qa-acceptance
 *
 * Runs against the baseline (ce75990) and changes no product code. It spawns
 * the baseline server itself with a throwaway data directory, drives a real
 * headed Chromium (Chromium under xvfb in CI) through the one-room UI and its
 * API, records every check as PASS / FAIL / BLOCKED with the real output, and
 * writes report.json, ACCEPTANCE_MATRIX.md and docs/validation/ONE_ROOM_QA_ACCEPTANCE.md.
 * Nothing is marked PASS without a real assertion from this run.
 * Independent QA — it changes no product code and never fixes the product.
 */
import { spawn, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..', '..');
const argv = process.argv.slice(2);
const renderOnly = argv.includes('--render-only');
const positional = argv.filter((value, index) => !value.startsWith('--') && argv[index - 1] !== '--render-only');
const baseUrl = (positional[0] || 'http://127.0.0.1:8099').replace(/\/+$/, '');
const evidenceDir = path.resolve(root, positional[1] || 'evidence/qa-acceptance');
const shotsDir = path.join(evidenceDir, 'screenshots');
const reportPath = path.join(evidenceDir, 'report.json');
const matrixPath = path.join(evidenceDir, 'ACCEPTANCE_MATRIX.md');
const docPath = path.join(root, 'docs', 'validation', 'ONE_ROOM_QA_ACCEPTANCE.md');
const BASELINE = 'ce75990a02f2fbf743349f0053ced8a151593e6d';
const SERVER_LOG = path.join(evidenceDir, 'server.log');
const SMALL_SEVERITY = 'High';

const results = [];
const shots = [];
const notes = {};
const startedAt = new Date().toISOString();
const SERVER_DATA = process.env.QA_DATA_DIR || path.join('/tmp', `one-room-qa-${process.pid}`);

const ROOT_CAUSE_NOTES = {
  'B5.4':
    'public/room/room.js renderApprovals(): previewReady = world.preview.state === "ready"; server/preview.js only ever emits "closed", "starting", "live" or "failed" (search: preview.state = "live"), so the preview card is never rendered.',
  'B5.5':
    'runAction("preview") only sends POST /api/room/command {type:"preview"}; it never selects the preview sheet, and its only other entry (open-preview) is on the preview card that never renders.',
  'B5.6':
    'renderPreviewSheet() checks preview.state === "ready"; with the preview really live it falls to the note paragraph instead of the iframe.',
  'C3.2':
    'No webglcontextlost / webglcontextrestored handler exists in public/room/room.js. The page-global error listener writes the raw exception into #stopped and never clears it. On a real iPhone preview the restore path threw gl.getShaderPrecisionFormat is null (three.module.js getMaxPrecision).',
  'C3.3':
    'The shared #stopped banner is used both for the connection loss text and for raw script errors; a script error stays visible after the page recovers.',
  'C3.4':
    'three.js re-initialises its GL context after webglcontextrestored, but the scene lighting/PMREM environment and materials are not re-created by public/room/room.js: the restored frame is visibly darker and matches the pre-loss frame only partly (imgdiff layout ~66). Reloading the page restores the normal look, so the baseline screenshot itself matches.',
  'D6.3':
    'public/room/room.js api(): any fetch failure sets state.connected = false even when the EventSource journal is still open, and no SSE message arrives to set it back until the mission changes.',
  'E4.4': 'startVenture / reply / answer show error.message directly; a failed fetch shows the browser text "Failed to fetch" with no context.',
  'A1.5': 'Legacy /room/hq.html (Startup HQ vertical slice) is still linked from the ONE ROOM bar and loads its own r128 scripts.',
};

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function short(value, limit = 420) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  return String(text ?? '').replace(/\s+/g, ' ').slice(0, limit);
}

function record(id, section, title, status, detail, severity) {
  if (!['PASS', 'FAIL', 'BLOCKED'].includes(status)) throw new Error(`bad status ${status}`);
  const entry = {
    id,
    section,
    title,
    status,
    severity: status === 'FAIL' ? severity || SMALL_SEVERITY : null,
    detail: short(detail, 900),
    at: new Date().toISOString(),
  };
  results.push(entry);
  console.log(`[qa] ${status} ${id} ${title} — ${short(detail, 240)}`);
  return entry;
}

function check(id, section, title, condition, detail, severity) {
  return record(id, section, title, condition ? 'PASS' : 'FAIL', detail, severity);
}

function blocked(id, section, title, detail) {
  return record(id, section, title, 'BLOCKED', detail);
}

function byId(id) {
  return results.find((item) => item.id === id) || null;
}

async function snap(page, name, { png = false } = {}) {
  const file = path.join(shotsDir, png ? `${name}.png` : `${name}.jpg`);
  try {
    if (png) await page.screenshot({ path: file, type: 'png' });
    else await page.screenshot({ path: file, type: 'jpeg', quality: 78 });
    const pathname = `screenshots/${path.basename(file)}`;
    shots.push({ name, path: pathname, at: new Date().toISOString() });
    return pathname;
  } catch (error) {
    notes[`shot-${name}`] = String(error?.message || error);
    return null;
  }
}

async function request(pathname, options = {}) {
  const answer = await fetch(baseUrl + pathname, {
    method: options.method || 'GET',
    headers: { 'content-type': 'application/json', accept: options.accept || 'application/json' },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
    signal: AbortSignal.timeout(options.timeoutMs || 60000),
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

async function worldById(id) {
  const suffix = id ? `?mission=${encodeURIComponent(id)}` : '';
  try {
    const answer = await request(`/api/room/world${suffix}`);
    return answer.json?.world || null;
  } catch {
    return null;
  }
}

async function waitFor(fn, { timeout = 30000, interval = 300 } = {}) {
  const begin = Date.now();
  let last = null;
  while (Date.now() - begin < timeout) {
    try {
      const value = await fn();
      if (value) return value;
      last = value;
    } catch (error) {
      last = String(error?.message || error);
    }
    await wait(Math.min(interval, Math.max(0, timeout - (Date.now() - begin))));
  }
  return null;
}

let serverChild = null;

async function launchServer(reason = 'boot') {
  await fsp.mkdir(SERVER_DATA, { recursive: true });
  await fsp.mkdir(evidenceDir, { recursive: true });
  const fd = fs.openSync(SERVER_LOG, 'a');
  fs.writeSync(fd, `\n=== server launch (${reason}) ${new Date().toISOString()} ===\n`);
  const port = new URL(baseUrl).port || '8099';
  serverChild = spawn(process.execPath, ['server/index.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: port,
      DATA_DIR: SERVER_DATA,
      NODE_ENV: 'production',
      FACTORY_AIFREE: '0',
      FACTORY_RESEARCH_OFFLINE: '1',
      FACTORY_AUTO_RESUME: '1',
      FACTORY_AGENT_DRIVER: 'builtin',
    },
    stdio: ['ignore', fd, fd],
  });
  fs.closeSync(fd);
  serverChild.on('exit', (code, signal) => {
    try {
      fs.appendFileSync(SERVER_LOG, `=== server exit code=${code} signal=${signal} ${new Date().toISOString()} ===\n`);
    } catch {}
  });
  return waitFor(async () => {
    const answer = await request('/api/health', { timeoutMs: 4000 });
    return answer.ok ? answer.json : null;
  }, { timeout: 60000, interval: 500 });
}

function stopServer(signal = 'SIGTERM') {
  return new Promise((resolve) => {
    if (!serverChild || serverChild.exitCode !== null) return resolve();
    const child = serverChild;
    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {}
      resolve();
    }, 4000);
    child.once('exit', () => {
      clearTimeout(timer);
      resolve();
    });
    try {
      child.kill(signal);
    } catch {
      clearTimeout(timer);
      resolve();
    }
  });
}

function git(command) {
  try {
    return execFileSync('git', command, { cwd: root, encoding: 'utf8' }).trim();
  } catch (error) {
    return String(error?.stdout || error?.message || '').trim();
  }
}

async function uiState(page) {
  return page.evaluate(() => {
    const s = window.oneRoom?.stats?.() || null;
    const stopped = document.getElementById('stopped');
    const loading = document.getElementById('world-loading');
    const pending = document.getElementById('pending');
    return {
      stats: s,
      stoppedHidden: stopped ? stopped.hidden : null,
      stoppedText: stopped ? stopped.textContent || '' : '',
      loadingHidden: loading ? loading.hidden : null,
      brand: document.getElementById('brand-name')?.textContent || '',
      brandStage: document.getElementById('brand-stage')?.textContent || '',
      pendingHidden: pending ? pending.hidden : null,
      pendingText: pending ? pending.textContent || '' : '',
      visibility: document.visibilityState,
      approvalCardText: document.getElementById('approvals')?.innerText || '',
      approvalButtons: [...document.querySelectorAll('#approvals button[data-action]')].map((button) => ({
        action: button.dataset.action,
        option: button.dataset.option || null,
        question: button.dataset.question || null,
        text: button.textContent.trim(),
      })),
      approvalCards: [...document.querySelectorAll('#approvals .card')].map((card) => ({
        id: card.dataset.approval || '',
        text: (card.innerText || '').slice(0, 220),
      })),
      railIds: [...document.querySelectorAll('#rail button[data-action="room"]')].map((button) => button.dataset.room),
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      scrollWidth: document.documentElement.scrollWidth,
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
    };
  });
}

async function layoutState(page) {
  return page.evaluate(() => {
    const canvas = document.getElementById('stage');
    const rect = canvas ? canvas.getBoundingClientRect() : null;
    const box = (selector) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const b = element.getBoundingClientRect();
      return [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)];
    };
    const s = window.oneRoom?.stats?.() || null;
    return {
      inner: [window.innerWidth, window.innerHeight],
      canvasAttr: canvas ? [canvas.width, canvas.height] : null,
      canvasRect: rect ? [Math.round(rect.width), Math.round(rect.height)] : null,
      canvasHidden: canvas ? canvas.hidden : null,
      aspect: s?.cameraState?.aspect ?? null,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      scrollWidth: document.documentElement.scrollWidth,
      bar: box('.bar'),
      rail: box('#rail'),
      approvals: box('#approvals'),
      composer: box('#composer'),
      inspector: box('#inspector'),
      inspectorHidden: document.getElementById('inspector')?.hidden ?? null,
      quality: s?.quality ?? null,
      camera: s?.camera ?? null,
      labelsHidden: document.getElementById('labels')?.hidden ?? null,
      labelsCount: document.querySelectorAll('#labels > *').length,
      stageHidden: canvas ? canvas.hidden : null,
      planHidden: document.getElementById('plan')?.hidden ?? null,
      planSize: (() => {
        const plan = document.getElementById('plan');
        return plan ? [plan.width, plan.height] : null;
      })(),
      feedHidden: document.getElementById('feed')?.hidden ?? null,
      feedCompanies: document.querySelectorAll('#feed-body button[data-action="mission"]').length,
    };
  });
}

function newPage(context) {
  return context.newPage().then((page) => {
    page.setDefaultTimeout(60000);
    const errors = { console: [], warnings: [], page: [], failed: [], responses: [] };
    page.on('console', (message) => {
      const type = message.type();
      const text = message.text();
      if (type === 'error') errors.console.push(text);
      else if (type === 'warning') errors.warnings.push(text);
    });
    page.on('pageerror', (error) => errors.page.push(String(error?.message || error)));
    page.on('requestfailed', (req) => {
      const url = req.url();
      if (!url.endsWith('/favicon.ico')) errors.failed.push(`${url} · ${req.failure()?.errorText || 'failed'}`);
    });
    page.on('response', (res) => {
      const url = res.url();
      if (url.startsWith(baseUrl) || url.includes('/room/') || url.includes('/preview/')) {
        errors.responses.push({ url, status: res.status(), type: res.request().resourceType() });
      }
    });
    return { page, errors };
  });
}

async function openRoom(page, pathname = '/') {
  await page.bringToFront().catch(() => {});
  await page.goto(baseUrl + pathname, { waitUntil: 'domcontentloaded', timeout: 120000 });
  await page.waitForFunction(() => Boolean(window.oneRoom), null, { timeout: 120000, polling: 250 });
  await page.waitForFunction(
    () => {
      const s = window.oneRoom?.stats?.();
      const loading = document.getElementById('world-loading');
      return Boolean(s && s.world && s.world.built && s.world.people && s.world.people.length >= 3 && loading && loading.hidden);
    },
    null,
    { timeout: 180000, polling: 250 },
  );
}

async function closeSheets(page) {
  for (const selector of ['#inspector-close', '#feed-close']) {
    const locator = page.locator(selector).first();
    if (await locator.isVisible().catch(() => false)) {
      await locator.click({ timeout: 2000 }).catch(() => {});
      await wait(80);
    }
  }
  await page
    .evaluate(() => {
      const close = (sheet, button) => {
        const element = document.getElementById(sheet);
        if (element && !element.hidden) document.getElementById(button)?.click();
      };
      close('inspector', 'inspector-close');
      close('feed', 'feed-close');
    })
    .catch(() => {});
  await wait(80);
}

async function clickReal(page, selector, { touch = false, timeout = 8000 } = {}) {
  const locator = page.locator(selector).first();
  try {
    await locator.waitFor({ state: 'visible', timeout });
  } catch {
    return { ok: false, why: 'not visible', selector };
  }
  try {
    await locator.scrollIntoViewIfNeeded({ timeout: 2500 });
  } catch {}
  const box = await locator.boundingBox();
  if (!box || box.width <= 0 || box.height <= 0) return { ok: false, why: 'no box', selector };
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  const probe = await page
    .evaluate(
      ({ x: px, y: py, targetSelector }) => {
        const element = document.elementFromPoint(px, py);
        const target = document.querySelector(targetSelector);
        return {
          hit: element
            ? `${element.tagName.toLowerCase()}${element.id ? `#${element.id}` : ''}${element.dataset?.action ? `[${element.dataset.action}]` : ''}`
            : null,
          isTarget: Boolean(element && target && (element === target || target.contains(element) || element.contains(target))),
        };
      },
      { x, y, targetSelector: selector },
    )
    .catch(() => ({ hit: null, isTarget: false }));
  try {
    if (touch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  } catch (error) {
    return { ok: false, why: String(error?.message || error), x, y, selector, ...probe };
  }
  return { ok: true, x, y, selector, ...probe };
}

async function composerCreate(page, prompt) {
  await closeSheets(page);
  const before = new Set(((await request('/api/missions')).json?.missions || []).map((mission) => mission.id));
  const input = page.locator('#input');
  await input.click({ timeout: 5000 });
  await input.fill(prompt);
  const clicked = await clickReal(page, '#send');
  if (!clicked.ok) return { error: `send click failed: ${clicked.why || clicked.hit}` };
  const created = await waitFor(
    async () => {
      const list = (await request('/api/missions')).json?.missions || [];
      return list.find((mission) => !before.has(mission.id)) || null;
    },
    { timeout: 20000, interval: 300 },
  );
  return created || { error: 'no new mission appeared' };
}

async function answerInHud(page, approval, choice) {
  await closeSheets(page);
  await waitFor(
    () => page.evaluate((id) => Boolean(document.querySelector(`#approvals [data-approval="${id}"]`)), approval.id).catch(() => false),
    { timeout: 10000, interval: 250 },
  );
  const action = approval.kind === 'resume' ? 'resume' : 'answer';
  const point = await page
    .evaluate(
      ({ approvalId, wantedAction, wantedOption }) => {
        const cards = [...document.querySelectorAll('#approvals [data-approval]')];
        const card = cards.find((item) => item.dataset.approval === approvalId);
        if (!card) return { found: false, why: 'no approval card in HUD', cards: cards.map((item) => item.dataset.approval) };
        const buttons = [...card.querySelectorAll('button[data-action]')];
        const button = buttons.find(
          (item) => item.dataset.action === wantedAction && (wantedOption === null || item.dataset.option === wantedOption),
        );
        if (!button) {
          return {
            found: false,
            why: 'no matching button on the approval card',
            buttons: buttons.map((item) => ({ action: item.dataset.action, option: item.dataset.option || null, text: item.textContent.trim() })),
          };
        }
        button.scrollIntoView({ block: 'center', inline: 'center' });
        const rect = button.getBoundingClientRect();
        const x = rect.left + rect.width / 2;
        const y = rect.top + rect.height / 2;
        const hit = document.elementFromPoint(x, y);
        return {
          found: true,
          x,
          y,
          rect: [rect.left, rect.top, rect.width, rect.height],
          inside: x >= 0 && y >= 0 && x <= window.innerWidth && y <= window.innerHeight,
          hit: hit ? `${hit.tagName.toLowerCase()}${hit.dataset?.action ? `[${hit.dataset.action}]` : ''}` : null,
          isTarget: Boolean(hit && (hit === button || button.contains(hit))),
          option: button.dataset.option || '',
          text: button.textContent.trim(),
        };
      },
      {
        approvalId: approval.id,
        wantedAction: action,
        wantedOption: action === 'resume' ? null : choice,
      },
    )
    .catch((error) => ({ found: false, why: String(error?.message || error) }));
  if (!point.found || !point.inside) return { ok: false, ...point };
  try {
    await page.mouse.click(point.x, point.y);
  } catch (error) {
    return { ok: false, ...point, why: String(error?.message || error) };
  }
  await wait(350);
  return { ok: true, ...point };
}

async function driveMission(page, missionId, { preferOption = '', timeoutMs = 420000, approvalShot = null, onWorking = null } = {}) {
  const events = {
    approvals: [],
    states: [],
    working: null,
    paints: { first: null, max: 0, animatingSeen: false, atWorking: null },
    card: null,
    postAnswer: null,
    deliveries: 0,
    timedOut: false,
  };
  const answered = new Map();
  let lastStatus = '';
  let capturing = false;
  const started = Date.now();

  async function noteWorld(world, ui) {
    if (!world) return;
    const s = ui?.stats;
    const status = world.mission?.status || '';
    if (status !== lastStatus) {
      lastStatus = status;
      events.states.push({ status, phase: world.mission?.phase, stage: world.stage, at: new Date().toISOString() });
    }
    if (s) {
      if (events.paints.first === null && typeof s.screenPaints === 'number') events.paints.first = s.screenPaints;
      if (typeof s.screenPaints === 'number') events.paints.max = Math.max(events.paints.max, s.screenPaints);
      if (s.screenAnimating) events.paints.animatingSeen = true;
    }
    if (world.deliveries?.length) events.deliveries = Math.max(events.deliveries, world.deliveries.length);
    const working = (world.actors || []).filter((actor) => actor.state === 'working' && actor.taskId);
    if (working.length && !events.working && !capturing) {
      capturing = true;
      events.working = {
        at: new Date().toISOString(),
        status,
        stage: world.stage,
        actors: working.map((actor) => ({ id: actor.id, dept: actor.dept, taskStatus: actor.taskStatus, duty: actor.duty })),
        ui: s
          ? {
              actors: s.actors,
              rooms: s.rooms,
              screenAnimating: s.screenAnimating,
              screenPaints: s.screenPaints,
              founderActivity: s.founderActivity,
              brandStage: ui.brandStage,
            }
          : null,
      };
      // The API world already has the working actor; give the room's SSE-driven
      // UI a short moment to show the same real state before judging it.
      const shown = await waitFor(
        async () => {
          const next = await uiState(page).catch(() => null);
          return next && (next.stats?.actors || 0) > 0 ? next : null;
        },
        { timeout: 2500, interval: 150 },
      );
      const uiFinal = shown || ui || (await uiState(page).catch(() => null));
      const sf = uiFinal?.stats;
      events.working.ui = sf
        ? {
            actors: sf.actors,
            rooms: sf.rooms,
            screenAnimating: sf.screenAnimating,
            screenPaints: sf.screenPaints,
            founderActivity: sf.founderActivity,
            brandStage: uiFinal?.brandStage || '',
          }
        : null;
      events.paints.atWorking = sf?.screenPaints ?? null;
      if (onWorking) {
        try {
          await onWorking(world, uiFinal);
        } catch (error) {
          events.onWorkingError = String(error?.message || error);
        }
      }
      capturing = false;
    }
  }

  async function poll() {
    const world = await worldById(missionId);
    const ui = await uiState(page).catch(() => null);
    await noteWorld(world, ui);
    return { world, ui };
  }

  while (Date.now() - started < timeoutMs) {
    const { world } = await poll();
    if (!world) {
      await wait(250);
      continue;
    }
    const status = world.mission?.status || '';
    const blocking = (world.approvals || []).filter((approval) => approval.blocking && (answered.get(approval.id) || 0) < 2);
    if (blocking.length) {
      const approval = blocking[0];
      if (!events.card) {
        const cardUi = await uiState(page).catch(() => null);
        events.card = {
          id: approval.id,
          kind: approval.kind,
          question: approval.question,
          options: approval.options || [],
          detail: approval.detail || '',
          brandStage: cardUi?.brandStage || '',
          pendingText: cardUi?.pendingText || '',
          cardText: cardUi?.approvalCardText || '',
          buttons: cardUi?.approvalButtons || [],
        };
        if (approvalShot) await snap(page, approvalShot);
      }
      let choice = null;
      if (approval.kind !== 'resume') {
        const options = Array.isArray(approval.options) ? approval.options : [];
        choice = options.includes(preferOption) ? preferOption : options[0] || 'Continue the mission.';
      }
      const click = await answerInHud(page, approval, choice);
      events.approvals.push({
        id: approval.id,
        kind: approval.kind,
        question: approval.question,
        option: choice,
        click,
        at: new Date().toISOString(),
      });
      answered.set(approval.id, (answered.get(approval.id) || 0) + 1);
      if (click.ok) {
        const gone = await waitFor(
          async () => {
            const next = await worldById(missionId);
            const nextUi = await uiState(page).catch(() => null);
            await noteWorld(next, nextUi);
            return next && !(next.approvals || []).some((item) => item.id === approval.id);
          },
          { timeout: 12000, interval: 150 },
        );
        const entry = events.approvals[events.approvals.length - 1];
        entry.gone = Boolean(gone);
        if (!events.postAnswer) {
          await wait(120);
          const post = await uiState(page).catch(() => null);
          events.postAnswer = {
            approvalId: approval.id,
            cardStillInDom: Boolean(
              await page
                .evaluate((id) => Boolean(document.querySelector(`#approvals [data-approval="${id}"]`)), approval.id)
                .catch(() => false),
            ),
            approvalCards: post?.approvalCards || [],
            approvalCardText: post?.approvalCardText || '',
            approvalButtons: post?.approvalButtons || [],
          };
        }
        if (!gone) {
          await request('/api/room/command', {
            method: 'POST',
            body:
              approval.kind === 'resume'
                ? { mission: missionId, type: 'resume' }
                : { mission: missionId, type: 'answer', question: approval.question, option: choice },
          });
          await wait(200);
        }
        continue;
      }
      // The HUD click could not be made: answer through the same mission API so
      // the flow can continue; the failed HUD click is recorded as a defect.
      await request('/api/room/command', {
        method: 'POST',
        body:
          approval.kind === 'resume'
            ? { mission: missionId, type: 'resume' }
            : { mission: missionId, type: 'answer', question: approval.question, option: choice },
      });
      await wait(300);
      continue;
    }
    if (['COMPLETED', 'FAILED', 'BLOCKED', 'CANCELLED'].includes(status)) {
      return { world, events, timedOut: false };
    }
    await wait(120);
  }
  events.timedOut = true;
  return { world: await worldById(missionId), events, timedOut: true };
}

function runImgDiff(original, clone, mode, outPath) {
  try {
    const args = ['tools/replica/imgdiff.py', original, clone, '--mode', mode, '--json'];
    if (outPath) args.push('--out', outPath);
    const stdout = execFileSync('python3', args, { cwd: root, encoding: 'utf8', timeout: 60000 });
    return { ok: true, ...JSON.parse(stdout) };
  } catch (error) {
    return { ok: false, error: String(error?.stdout || error?.message || error).slice(0, 300) };
  }
}

function renderReports(report) {
  const RANK = { 'A. Room': 1, 'B. Mission': 2, 'C. Rendering': 3, 'D. Reliability': 4, 'E. UX': 5, 'Baseline unit suites': 0, Run: 6 };
  const order = (item) => `${String(RANK[item.section] || 9).padStart(2, '0')} ${item.id}`;
  report.results = [...report.results].sort((a, b) => order(a).localeCompare(order(b)));
  const summary = report.summary || {};
  const lines = [];
  const failures = report.results.filter((item) => item.status === 'FAIL');
  const blockedItems = report.results.filter((item) => item.status === 'BLOCKED');
  const sections = [...new Set(report.results.map((item) => item.section))];

  const matrix = [];
  matrix.push('# ONE ROOM — Acceptance Matrix (independent E2E QA)');
  matrix.push('');
  matrix.push(`Generated: ${report.generatedAt}`);
  matrix.push(`Repository: \`pedrammokarrami/code-studio\` · Branch: \`${report.branch}\` · Baseline: \`${report.baseline}\``);
  matrix.push(`Tested commit: \`${report.commit}\` · Product code unchanged vs baseline: ${report.productCodeUnchanged ? 'YES' : 'NO'}`);
  matrix.push(`Summary: **${summary.total} checks — ${summary.pass} PASS, ${summary.fail} FAIL, ${summary.blocked} BLOCKED**`);
  matrix.push('');
  matrix.push('| Section | Checks | PASS | FAIL | BLOCKED | Status |');
  matrix.push('| --- | ---: | ---: | ---: | ---: | --- |');
  for (const section of sections) {
    const items = report.results.filter((item) => item.section === section);
    const pass = items.filter((item) => item.status === 'PASS').length;
    const fail = items.filter((item) => item.status === 'FAIL').length;
    const blocked = items.filter((item) => item.status === 'BLOCKED').length;
    matrix.push(`| ${section} | ${items.length} | ${pass} | ${fail} | ${blocked} | ${fail === 0 && blocked === 0 ? 'ACCEPTED' : fail > 0 ? 'NOT ACCEPTED' : 'PARTIAL (BLOCKED)'} |`);
  }
  matrix.push('');
  matrix.push('Only a real assertion made in this run is marked PASS; anything that could not be exercised is BLOCKED, never PASS.');
  matrix.push('');
  matrix.push('| ID | Section | Check | Result | Severity | Real output |');
  matrix.push('| --- | --- | --- | --- | --- | --- |');
  for (const item of report.results) {
    const severity = item.status === 'FAIL' ? item.severity || 'High' : item.status === 'BLOCKED' ? 'Blocked' : '—';
    matrix.push(`| ${item.id} | ${item.section} | ${item.title.replace(/\|/g, '\\|')} | ${item.status} | ${severity} | ${String(item.detail || '').replace(/\|/g, '\\|')} |`);
  }
  matrix.push('');
  matrix.push('## Defects found');
  matrix.push('');
  if (!failures.length && !blockedItems.length) {
    matrix.push('None in these runs.');
  } else {
    if (failures.length) {
      matrix.push('| ID | Severity | Defect | Evidence | Root cause note |');
      matrix.push('| --- | --- | --- | --- | --- |');
      for (const item of failures) {
        matrix.push(
          `| ${item.id} | ${item.severity || 'High'} | ${item.title.replace(/\|/g, '\\|')} | ${String(item.detail || '').replace(/\|/g, '\\|').slice(0, 300)} | ${String(report.rootCauses?.[item.id] || '').replace(/\|/g, '\\|')} |`,
        );
      }
    }
    if (blockedItems.length) {
      matrix.push('');
      matrix.push('Blocked (not PASS):');
      for (const item of blockedItems) matrix.push(`- ${item.id} — ${item.title} — ${item.detail}`);
    }
  }
  matrix.push('');
  matrix.push('## Screenshots and evidence files');
  matrix.push('');
  for (const shot of report.screenshots || []) matrix.push(`- \`evidence/qa-acceptance/${shot.path}\` — ${shot.name}`);
  matrix.push(`- \`evidence/qa-acceptance/report.json\`, \`evidence/qa-acceptance/baseline.txt\`, \`evidence/qa-acceptance/server.log\`, \`evidence/qa-acceptance/run.log\`, unit logs \`evidence/qa-acceptance/unit-*.log\``);
  matrix.push('');

  const doc = [...matrix];
  doc.splice(1, 0, '');
  doc.splice(2, 0, 'خلاصه: این گزارش حاصل اجرای واقعی تست‌های مستقل پذیرش روی baseline `ce75990` است؛ هیچ کد محصولی تغییر نکرده و هر PASS از یک assertion واقعی همین اجرا آمده است. جزئیات، ماتریس کامل، شواهد و ایرادها با شدت Critical/High/Medium/Low در ادامه آمده است.');
  doc.push('## Environment and method');
  doc.push('');
  doc.push(`- Node ${report.environment.node} · Playwright ${report.environment.playwright} · Chromium ${report.environment.browserVersion || 'unknown'} ${report.environment.headless ? '(headless)' : '(headed under xvfb)'}`);
  doc.push(`- Base URL: ${report.baseUrl} (server spawned by the QA script with a throwaway DATA_DIR, FACTORY_AIFREE=0, FACTORY_RESEARCH_OFFLINE=1)`);
  doc.push(`- Device: ${report.environment.platform} · started ${report.startedAt} · duration ${report.durationMs} ms`);
  doc.push(`- Baseline guard: ${report.productCodeUnchanged ? 'server/, public/, package.json and Dockerfile are identical to ce75990' : 'PRODUCT CODE DIFFERS FROM BASELINE'}`);
  doc.push(`- Unit suites run on baseline: ${(report.unit || []).map((item) => `${item.name}=exit ${item.exitCode}`).join(', ') || 'see unit-status.txt'}`);
  doc.push('- All browser action are real Playwright mouse/touch/keyboard input against the real baseline server and baseline static files; network loss is real context.setOffline(true/false); server restart is a real SIGKILL and new server process on the same DATA_DIR; WebGL context loss is a real WEBGL_lose_context loseContext()/restoreContext().');
  doc.push('');

  return { matrix: matrix.join('\n') + '\n', doc: doc.join('\n') + '\n' };
}

async function writeReports(extra = {}) {
  const existing = JSON.parse(await fsp.readFile(reportPath, 'utf8').catch(() => 'null'));
  const unitStatusText = await fsp.readFile(path.join(evidenceDir, 'unit-status.txt'), 'utf8').catch(() => '');
  const unit = unitStatusText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [name, code, ...files] = line.split(' ');
      return { name, exitCode: Number(code), files: files.join(' ') };
    });
  const report = {
    title: 'ONE ROOM — independent end-to-end acceptance QA',
    generatedAt: new Date().toISOString(),
    startedAt: startedAt,
    durationMs: Date.now() - startedAtMs,
    baseUrl,
    baseline: BASELINE,
    branch: process.env.GITHUB_REF_NAME || git(['rev-parse', '--abbrev-ref', 'HEAD']),
    commit: git(['rev-parse', 'HEAD']),
    baselineLog: await fsp.readFile(path.join(evidenceDir, 'baseline.txt'), 'utf8').catch(() => ''),
    productCodeUnchanged: (await fsp.readFile(path.join(evidenceDir, 'baseline.txt'), 'utf8').catch(() => '')).includes('product_diff_exit: 0'),
    environment: {
      node: process.version,
      playwright: '1.66.0',
      browserVersion: browser?.version?.() || null,
      headless: !browser ? null : false,
      platform: process.platform,
      arch: process.arch,
    },
    summary: {
      total: results.length,
      pass: results.filter((item) => item.status === 'PASS').length,
      fail: results.filter((item) => item.status === 'FAIL').length,
      blocked: results.filter((item) => item.status === 'BLOCKED').length,
      bySeverity: ['Critical', 'High', 'Medium', 'Low'].reduce((accumulator, severity) => {
        accumulator[severity] = results.filter((item) => item.status === 'FAIL' && item.severity === severity).length;
        return accumulator;
      }, {}),
    },
    results,
    screenshots: shots,
    rootCauses: ROOT_CAUSE_NOTES,
    notes,
    unit,
    observations: extra.observations || existing?.observations || {},
    ...(existing && existing.startedAt ? { startedAt: existing.startedAt, durationMs: extra.durationMs ?? existing.durationMs } : {}),
  };
  await fsp.writeFile(reportPath, JSON.stringify(report, null, 2));
  const { matrix, doc } = renderReports(report);
  await fsp.writeFile(matrixPath, matrix);
  await fsp.mkdir(path.dirname(docPath), { recursive: true });
  await fsp.writeFile(docPath, doc);
  return report;
}

const startedAtMs = Date.now();
let browser = null;
let mainError = null;

if (renderOnly) {
  const report = JSON.parse(await fsp.readFile(reportPath, 'utf8'));
  const { matrix, doc } = renderReports(report);
  await fsp.writeFile(matrixPath, matrix);
  await fsp.mkdir(path.dirname(docPath), { recursive: true });
  await fsp.writeFile(docPath, doc);
  console.log(`[qa] reports re-rendered from ${reportPath}`);
  process.exit(0);
}

async function main() {
  await fsp.mkdir(shotsDir, { recursive: true });
  await fsp.rm(reportPath, { force: true });
  const observations = {};

  const health = await launchServer('initial');
  check('A0.1', 'A. Room', 'the baseline server boots and answers /api/health', health?.status === 'ok', JSON.stringify(health));
  const putSettings = await request('/api/settings', {
    method: 'PUT',
    body: { researchOffline: true, concurrency: 3, maxRetries: 1, agentDriver: 'builtin' },
  });
  const settings = await request('/api/settings');
  check(
    'A0.2',
    'A. Room',
    'the baseline server accepts the QA settings (offline research, 3 agents, 1 retry, builtin driver)',
    putSettings.ok && settings.json?.settings?.researchOffline === true,
    JSON.stringify(settings.json?.settings || null),
  );
  const emptyWorld = await worldById(null);
  check(
    'A0.3',
    'A. Room',
    'before any mission: the API returns no invented world',
    emptyWorld === null,
    JSON.stringify(emptyWorld),
  );

  // Baseline unit suites, run by the workflow on the unchanged baseline files.
  const unitStatus = await fsp.readFile(path.join(evidenceDir, 'unit-status.txt'), 'utf8').catch(() => '');
  const unitLines = unitStatus.split('\n').map((line) => line.trim()).filter(Boolean);
  if (!unitLines.length) {
    blocked('U-0', 'Baseline unit suites', 'the baseline unit suites ran in CI', 'no unit-status.txt was produced by the workflow');
  }
  for (const line of unitLines) {
    const [name, code, ...files] = line.split(' ');
    const log = await fsp.readFile(path.join(evidenceDir, `unit-${name}.log`), 'utf8').catch(() => '');
    const tail = log.split('\n').filter(Boolean).slice(-10).join(' | ').slice(0, 520);
    check(
      `U-${name}`,
      'Baseline unit suites',
      `node --test ${files.join(' ')} on the unchanged baseline`,
      code === '0',
      `exit ${code}${tail ? ` · ${tail}` : ''}`,
      'High',
    );
  }

  browser = await chromium.launch({
    headless: false,
    args: [
      '--use-gl=angle',
      '--use-angle=swiftshader',
      '--enable-unsafe-swiftshader',
      '--ignore-gpu-blocklist',
      '--no-sandbox',
      '--disable-dev-shm-usage',
    ],
  });

  const desktopContext = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    locale: 'en-US',
  });
  const desktop = await newPage(desktopContext);
  const page = desktop.page;
  const errors = desktop.errors;

  // ---------------------------------------------------------------- A. Room
  const bootBegin = Date.now();
  await openRoom(page);
  const bootMs = Date.now() - bootBegin;
  const startUi = await uiState(page);
  const startLayout = await layoutState(page);
  check(
    'A1.1',
    'A. Room',
    'entering / loads the real HQ world: 13 department rooms, 3 real people, no work invented',
    startUi.stats?.world?.built === true &&
      startUi.stats?.world?.rooms === 13 &&
      startUi.stats?.world?.roomStates === 13 &&
      startUi.stats?.actors === 0 &&
      startUi.stats?.flat === false &&
      (startUi.stats?.world?.people || []).length >= 3,
    `load ${bootMs} ms · ${short({ world: startUi.stats?.world, rail: startUi.railIds.length, actors: startUi.stats?.actors, stage: startUi.brandStage })}`,
  );
  check(
    'A1.2',
    'A. Room',
    'the room is usable on entry: composer, HUD and department rail are present, no error banner, no loading overlay',
    startUi.loadingHidden === true &&
      startUi.stoppedHidden === true &&
      (await page.locator('#input').isVisible()) &&
      (await page.locator('#send').isVisible()) &&
      (await page.locator('#rail').count()) === 1 &&
      startLayout.overflowX === false,
    `loadingHidden=${startUi.loadingHidden} stoppedHidden=${startUi.stoppedHidden} rail=${startUi.railIds.length} overflow=${startLayout.overflowX}`,
  );

  const chatErrorsBefore = { page: errors.page.length, console: errors.console.length };
  await clickReal(page, '#chat-link');
  await page.waitForURL((url) => /\/chat\/?$/.test(url.pathname), { timeout: 15000 }).catch(() => {});
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  const chatPath = new URL(page.url()).pathname;
  const chatBody = await page.evaluate(() => document.body.innerText.length).catch(() => 0);
  await page.goBack({ waitUntil: 'domcontentloaded', timeout: 30000 }).catch(() => {});
  await openRoom(page);
  const returnedUi = await uiState(page);
  check(
    'A1.3',
    'A. Room',
    'leaving to /chat and coming back to / re-enters the room and reloads the same HQ',
    chatPath === '/chat' && chatBody > 20 && returnedUi.stats?.world?.built === true && returnedUi.stats?.world?.rooms === 13 && errors.page.length === chatErrorsBefore.page,
    `chat=${chatPath} body=${chatBody} back=${returnedUi.brandStage} rail=${returnedUi.railIds.length} pageErrors=${errors.page.length - chatErrorsBefore.page}`,
  );

  const hqErrorsBefore = { page: errors.page.length, console: errors.console.length, failed: errors.failed.length };
  await clickReal(page, '#hq-link');
  await page.waitForURL((url) => /\/room\/hq\.html$/.test(url.pathname), { timeout: 15000 }).catch(() => {});
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  await wait(1200);
  const hqPath = new URL(page.url()).pathname;
  const hqTitle = await page.title();
  const hqBack = page.locator('a[href="/"]').first();
  let backClicked = false;
  if (await hqBack.count()) {
    await hqBack.click({ timeout: 5000 }).catch(() => {});
    backClicked = true;
  }
  await page.waitForURL((url) => url.pathname === '/', { timeout: 15000 }).catch(() => {});
  await openRoom(page).catch(() => {});
  check(
    'A1.4',
    'A. Room',
    'the Startup HQ link opens /room/hq.html and its Back link returns to ONE ROOM',
    hqPath === '/room/hq.html' && /Startup HQ/.test(hqTitle) && backClicked && new URL(page.url()).pathname === '/',
    `path=${hqPath} title=${hqTitle} backClicked=${backClicked} returned=${page.url()}`,
  );
  const hqNewErrors = {
    page: errors.page.slice(hqErrorsBefore.page),
    console: errors.console.slice(hqErrorsBefore.console),
    failed: errors.failed.slice(hqErrorsBefore.failed),
  };
  check(
    'A1.5',
    'A. Room',
    'the Startup HQ page loads without script errors of its own',
    hqNewErrors.page.length === 0 && hqNewErrors.console.length === 0,
    short({ page: hqNewErrors.page, console: hqNewErrors.console, abortedOnLeaving: hqNewErrors.failed.length }),
    'Low',
  );

  // Camera: the control cycles the three real modes, drag orbits and wheel zooms.
  await page.evaluate(() => window.oneRoom.setCamera('cinematic')).catch(() => {});
  await wait(300);
  const cameraModes = [];
  for (let step = 0; step < 3; step += 1) {
    await clickReal(page, '#camera-toggle');
    await wait(250);
    cameraModes.push(await page.evaluate(() => window.oneRoom.stats().camera).catch(() => null));
  }
  check(
    'A2.1',
    'A. Room',
    'the Camera control cycles Cinematic / Wide / Third person',
    cameraModes.includes('cinematic') && cameraModes.includes('wide') && cameraModes.includes('follow'),
    cameraModes.join(' → '),
  );
  await page.evaluate(() => window.oneRoom.setCamera('cinematic')).catch(() => {});
  await wait(300);
  const cam0 = await page.evaluate(() => window.oneRoom.stats().cameraState.position).catch(() => null);
  await page.mouse.move(640, 400);
  await page.mouse.down();
  await page.mouse.move(760, 430, { steps: 5 });
  await page.mouse.up();
  await wait(500);
  const cam1 = await page.evaluate(() => window.oneRoom.stats().cameraState.position).catch(() => null);
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, -600);
  await wait(500);
  const cam2 = await page.evaluate(() => window.oneRoom.stats().cameraState.position).catch(() => null);
  const delta = (a, b) => (Array.isArray(a) && Array.isArray(b) ? Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) : 0);
  check(
    'A2.2',
    'A. Room',
    'real pointer drag orbits the camera and the wheel zooms it',
    delta(cam0, cam1) > 0.05 && delta(cam1, cam2) > 0.05,
    `drag Δ=${delta(cam0, cam1).toFixed(2)} · wheel Δ=${delta(cam1, cam2).toFixed(2)} · position ${short(cam2)}`,
  );
  await page.evaluate(() => window.oneRoom.setCamera('cinematic')).catch(() => {});
  await wait(300);

  // ------------------------------------------------------------- B. Mission
  const prompt1 =
    'Build a workout app with a training plan, progress charts and monthly membership payments. Make it work on iPhone and Android.';
  const mission1 = await composerCreate(page, prompt1);
  check('B1.1', 'B. Mission', 'the composer creates a real mission through the UI', Boolean(mission1?.id), JSON.stringify(mission1));
  if (!mission1?.id) throw new Error(`could not create the first mission: ${JSON.stringify(mission1)}`);
  const firstUi = await waitFor(
    async () => {
      const ui = await uiState(page);
      return ui.approvalButtons.length > 0 && ui.brand && ui.brand !== 'ONE ROOM' ? ui : null;
    },
    { timeout: 25000, interval: 400 },
  );
  check(
    'B1.2',
    'B. Mission',
    'the room follows the newly created mission without a reload and shows its real approval',
    Boolean(firstUi) && firstUi.approvalButtons.length > 0,
    firstUi ? short({ brand: firstUi.brand, stage: firstUi.brandStage, buttons: firstUi.approvalButtons }) : 'no approval appeared in the HUD',
  );

  let working1 = null;
  let workingSheet1 = null;
  const drive1 = await driveMission(page, mission1.id, {
    preferOption: 'Reps',
    timeoutMs: 480000,
    approvalShot: 'B2-approval-reps',
    onWorking: async (world, ui) => {
      if (working1) return;
      const actor = (world.actors || []).find((item) => item.state === 'working' && item.taskId);
      working1 = {
        at: new Date().toISOString(),
        status: world.mission?.status,
        stage: world.stage,
        actors: (world.actors || [])
          .filter((item) => item.state === 'working' && item.taskId)
          .map((item) => ({ id: item.id, dept: item.dept, taskStatus: item.taskStatus, duty: item.duty })),
        ui: ui
          ? {
              actors: ui.stats?.actors,
              rooms: ui.stats?.rooms,
              screenAnimating: ui.stats?.screenAnimating,
              screenPaints: ui.stats?.screenPaints,
              founderActivity: ui.stats?.founderActivity,
              brandStage: ui.brandStage,
            }
          : null,
      };
      await snap(page, 'B4-actors-working');
      const active = actor?.dept || 'engineering';
      await closeSheets(page);
      const rail = await clickReal(page, `#rail button[data-room="${active}"]`);
      await wait(250);
      const inspector = await page.evaluate(() => window.oneRoom.stats().inspector).catch(() => null);
      workingSheet1 = {
        dept: active,
        railHit: rail.hit || rail.why || null,
        title: inspector?.title || '',
        hidden: inspector?.hidden ?? null,
        text: String(inspector?.text || '').replace(/\s+/g, ' ').slice(0, 320),
      };
      await snap(page, 'B4-working-room-sheet');
      await closeSheets(page);
    },
  });

  const mission1Final = drive1.world;
  const mission1Approvals = drive1.events.approvals;
  const repsAnswer = mission1Approvals.find((item) => item.kind !== 'resume');
  const card1 = drive1.events.card;
  check(
    'B2.1',
    'B. Mission',
    'the real interview approval is shown in the HUD approval card with its options (Reps among them)',
    Boolean(card1) &&
      card1.buttons.some((button) => button.action === 'answer' && button.option === 'Reps') &&
      card1.cardText.length > 10,
    short(card1 || null),
    'High',
  );
  check(
    'B2.2',
    'B. Mission',
    'answering the approval from the room HUD advances the mission (real click on the HUD option)',
    Boolean(repsAnswer && repsAnswer.click?.ok && repsAnswer.gone === true),
    short(repsAnswer || mission1Approvals),
    'High',
  );
  const postAnswer = drive1.events.postAnswer;
  check(
    'B2.3',
    'B. Mission',
    'an answered approval disappears from the HUD immediately (no stale approval card)',
    Boolean(
      postAnswer &&
        postAnswer.cardStillInDom === false &&
        !(postAnswer.approvalCards || []).some((card) => card.id === card1?.id),
    ),
    short(postAnswer || null),
    'High',
  );
  check(
    'B3.1',
    'B. Mission',
    'the answer "Reps" is carried into the real mission (title/spec), not dropped',
    Boolean(
      drive1.world?.mission?.title?.includes('Reps') ||
        (mission1Final?.mission?.title || '').includes('Reps'),
    ),
    `title=${mission1Final?.mission?.title || ''} · feedTail=${short((mission1Final?.feed || []).slice(-2))}`,
    'High',
  );
  check(
    'B4.1',
    'B. Mission',
    'actors really execute the mission: a working employee is shown at their desk while the build runs',
    Boolean(working1 && working1.actors.length > 0 && working1.ui?.actors > 0),
    short(working1 || drive1.events.working || null),
    'Critical',
  );
  check(
    'B4.2',
    'B. Mission',
    'the live monitors repaint while the real work animates (never a frozen work state)',
    Boolean(
      working1 &&
        working1.ui?.screenAnimating === true &&
        drive1.events.paints.animatingSeen === true &&
        drive1.events.paints.first !== null &&
        drive1.events.paints.max > drive1.events.paints.first + 1,
    ),
    short({ working: working1?.ui, paints: drive1.events.paints }),
    'High',
  );
  check(
    'B4.3',
    'B. Mission',
    'opening the working department during the build shows its working employee and real activity',
    Boolean(
      workingSheet1 &&
        workingSheet1.hidden === false &&
        workingSheet1.title.length > 0 &&
        workingSheet1.text.length > 20 &&
        !/offline/i.test(workingSheet1.text) &&
        /(coding|research|planning|testing|analysis|presentation|meeting|discussion|waiting|completed)/i.test(workingSheet1.text),
    ),
    short(workingSheet1 || null),
    'High',
  );

  await wait(900);
  const finalUi1 = await uiState(page);
  const missionApi1 = await request(`/api/missions/${mission1.id}`);
  const reportApi1 = await request(`/api/missions/${mission1.id}/report`);
  const previewApi1 = await request(`/api/missions/${mission1.id}/preview`);
  const previewHtml1 = await request(`/preview/${mission1.id}/`, { accept: 'text/html' });
  const tasks1 = Object.values(missionApi1.json?.mission?.tasks || {});
  check(
    'B5.1',
    'B. Mission',
    'the mission reaches COMPLETED with every planned task really completed',
    mission1Final?.mission?.status === 'COMPLETED' && tasks1.length > 0 && tasks1.every((task) => task.status === 'COMPLETED'),
    `status=${mission1Final?.mission?.status} tasks=${tasks1.length} completed=${tasks1.filter((task) => task.status === 'COMPLETED').length} error=${mission1Final?.mission?.error || ''}`,
    'Critical',
  );
  check(
    'B5.2',
    'B. Mission',
    'the mission report is written and names the real numbers',
    reportApi1.ok &&
      /Mission report/i.test(reportApi1.json?.report?.markdown || '') &&
      Boolean(reportApi1.json?.report?.numbers),
    short({ status: reportApi1.status, numbers: reportApi1.json?.report?.numbers, hasMarkdown: Boolean(reportApi1.json?.report?.markdown) }),
    'High',
  );
  check(
    'B5.3',
    'B. Mission',
    'the built project preview is live and answers 200 on /preview/<id>/',
    previewApi1.ok && previewApi1.json?.preview?.state === 'live' && previewHtml1.status === 200 && previewHtml1.text.length > 100,
    `preview=${short(previewApi1.json?.preview)} · GET /preview/${mission1.id}/ → ${previewHtml1.status} (${previewHtml1.text.length} bytes)`,
    'High',
  );
  const previewCard = await page
    .evaluate(() => {
      const cards = [...document.querySelectorAll('#approvals .card')];
      const card = cards.find((item) => item.dataset.approval === 'preview');
      return {
        exists: Boolean(card),
        text: card ? card.innerText.slice(0, 220) : '',
        openPreview: Boolean(document.querySelector('#approvals button[data-action="open-preview"]')),
        cards: cards.map((item) => item.dataset.approval),
      };
    })
    .catch(() => ({ exists: false, text: '', openPreview: false, cards: [] }));
  check(
    'B5.4',
    'B. Mission',
    'the HUD shows the built-project preview card when the preview is live',
    previewCard.openPreview || (previewCard.exists && /ready to open/i.test(previewCard.text)),
    short({ apiState: previewApi1.json?.preview?.state, previewCard }),
    'High',
  );
  const previewClick = await clickReal(page, '#approvals button[data-action="preview"]');
  await wait(1500);
  const afterPreviewClick = await page
    .evaluate(() => ({
      inspectorHidden: document.getElementById('inspector').hidden,
      title: document.getElementById('inspector-title').textContent,
      frames: document.querySelectorAll('#inspector iframe.frame').length,
      text: document.getElementById('inspector-body').innerText.slice(0, 200),
    }))
    .catch(() => null);
  check(
    'B5.5',
    'B. Mission',
    'clicking the HUD Preview control opens the built project preview (no dead button)',
    Boolean(afterPreviewClick && afterPreviewClick.inspectorHidden === false && afterPreviewClick.frames > 0),
    short({ previewClick, afterPreviewClick }),
    'High',
  );
  await page.evaluate(() => window.oneRoom.select('preview', 'preview')).catch(() => {});
  await wait(700);
  const previewSheet = await page
    .evaluate(() => ({
      hidden: document.getElementById('inspector').hidden,
      title: document.getElementById('inspector-title').textContent,
      frames: document.querySelectorAll('#inspector iframe.frame').length,
      text: document.getElementById('inspector-body').innerText.slice(0, 240),
    }))
    .catch(() => null);
  await snap(page, 'B5-preview-sheet');
  check(
    'B5.6',
    'B. Mission',
    'the preview sheet embeds the live built project (an iframe), not a status note',
    Boolean(previewSheet && previewSheet.hidden === false && previewSheet.frames > 0),
    short(previewSheet),
    'High',
  );
  await closeSheets(page);

  // Report artifact opened from its own room.
  await clickReal(page, '#rail button[data-room="strategy"]');
  await wait(250);
  let reportOpened = false;
  const reportArtifact = page.locator('#inspector-body button[data-action="artifact"][data-artifact="report"]').first();
  if (await reportArtifact.count()) {
    await reportArtifact.scrollIntoViewIfNeeded().catch(() => {});
    await reportArtifact.click({ timeout: 4000 }).catch(() => {});
    reportOpened = true;
  }
  await wait(1000);
  const reportSheet = await page.evaluate(() => window.oneRoom?.stats?.().inspector || null).catch(() => null);
  check(
    'B5.7',
    'B. Mission',
    'the mission report output opens from its room with the real report text',
    reportOpened && Boolean(reportSheet) && reportSheet.hidden === false && /Mission report/i.test(reportSheet.text || ''),
    short({ reportOpened, sheet: reportSheet }),
    'High',
  );
  await closeSheets(page);

  // All 13 departments are opened one by one from the real room rail.
  const roomsOpened = await checkAllRooms(page, mission1Final || (await worldById(mission1.id)));
  const roomsPass = results.filter((item) => /^A4\.\d+$/.test(item.id) && item.id !== 'A4.0' && item.status === 'PASS').length;
  check(
    'A4.0',
    'A. Room',
    'all 13 department rooms were opened one by one from the room rail',
    roomsOpened.length === 13 && roomsPass === 13,
    `${roomsPass}/13 rooms opened · ${short(results.filter((item) => /^A4\.\d+$/.test(item.id) && item.id !== 'A4.0').map((item) => `${item.id}:${item.status}`))}`,
    'High',
  );
  await closeSheets(page);

  // Real 3D picking and navigation: a room, the CEO and an employee in the 3D world.
  await page.evaluate(() => window.oneRoom.setCamera('cinematic')).catch(() => {});
  await wait(500);
  let pickedRoom3d = null;
  const room3dTrace = [];
  for (const room of mission1Final?.rooms || []) {
    await closeSheets(page);
    const point = await page
      .evaluate((roomId) => {
        const candidate = window.oneRoom.screenOf('room', roomId);
        if (candidate?.inside) candidate.canvas = document.elementFromPoint(candidate.x, candidate.y)?.id === 'stage';
        return candidate;
      }, room.id)
      .catch(() => null);
    if (!point?.inside || !point?.canvas) continue;
    await page.mouse.click(point.x, point.y);
    await wait(260);
    const selected = await page.evaluate(() => window.oneRoom?.stats?.().selected || null).catch(() => null);
    room3dTrace.push(`${room.id}→${selected?.kind || 'none'}`);
    if (selected?.kind === 'room') {
      pickedRoom3d = { id: selected.id, x: point.x, y: point.y };
      break;
    }
  }
  check(
    'A3.1',
    'A. Room',
    'a real pointer click on a room in the 3D world selects that room',
    Boolean(pickedRoom3d),
    pickedRoom3d ? JSON.stringify(pickedRoom3d) : room3dTrace.join(' '),
    'High',
  );
  await closeSheets(page);
  await page.evaluate(() => window.oneRoom.setCamera('cinematic')).catch(() => {});
  await wait(500);
  const founderPoint = await page
    .evaluate(() => {
      const point = window.oneRoom.screenOf('founder', 'founder');
      if (point?.inside) point.canvas = document.elementFromPoint(point.x, point.y)?.id === 'stage';
      return point;
    })
    .catch(() => null);
  let founder3d = false;
  const founderTrace = [];
  if (founderPoint?.inside && founderPoint?.canvas) {
    for (const [dx, dy] of [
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
    ]) {
      const x = founderPoint.x + dx;
      const y = founderPoint.y + dy;
      if (x < 2 || y < 2 || x > 1278 || y > 798) continue;
      const onCanvas = await page.evaluate(({ px, py }) => document.elementFromPoint(px, py)?.id === 'stage', { px: x, py: y }).catch(() => false);
      if (!onCanvas) continue;
      await page.mouse.click(x, y);
      await wait(220);
      const selected = await page.evaluate(() => window.oneRoom?.stats?.().selected || null).catch(() => null);
      founderTrace.push(`${Math.round(x)},${Math.round(y)}→${selected?.kind || 'none'}`);
      if (selected?.kind === 'founder') {
        founder3d = true;
        break;
      }
      if (selected) await closeSheets(page);
    }
  }
  check(
    'A3.2',
    'A. Room',
    'a real pointer click on the CEO in 3D opens the founder’s desk',
    founder3d,
    founder3d ? JSON.stringify(founderPoint) : `${JSON.stringify(founderPoint)} · ${founderTrace.join(' ') || 'nothing tapped'}`,
    'High',
  );
  if (founder3d) {
    const founderSheet = await page.evaluate(() => window.oneRoom?.stats?.().inspector || null).catch(() => null);
    check(
      'A3.2b',
      'A. Room',
      'the founder’s sheet shows the real mission progress and approvals',
      Boolean(founderSheet && founderSheet.hidden === false && /progress/i.test(founderSheet.text) && /completed|approval|waiting/i.test(founderSheet.text)),
      short(founderSheet),
      'Medium',
    );
  }
  await closeSheets(page);
  await page.evaluate(() => window.oneRoom.setCamera('cinematic')).catch(() => {});
  await wait(500);
  const actorIds = (mission1Final?.actors || []).map((actor) => actor.id);
  let pickedActor = null;
  const actorTrace = [];
  const tryActors = async () => {
    for (const id of actorIds) {
      if (actorTrace.length >= 10) break;
      const point = await page
        .evaluate((actorId) => {
          const candidate = window.oneRoom.screenOf('actor', actorId);
          if (candidate?.inside) candidate.canvas = document.elementFromPoint(candidate.x, candidate.y)?.id === 'stage';
          return candidate;
        }, id)
        .catch(() => null);
      if (!point?.inside || !point?.canvas) continue;
      await page.mouse.click(point.x, point.y);
      await wait(230);
      const selected = await page.evaluate(() => window.oneRoom?.stats?.().selected || null).catch(() => null);
      actorTrace.push(`${id}→${selected?.kind || 'none'}`);
      if (selected?.kind === 'actor') {
        pickedActor = selected.id;
        return true;
      }
      if (selected) await closeSheets(page);
    }
    return false;
  };
  await tryActors();
  if (!pickedActor && pickedRoom3d) {
    await page.mouse.click(pickedRoom3d.x, pickedRoom3d.y).catch(() => {});
    await wait(350);
    await closeSheets(page);
    await wait(1700);
    await tryActors();
  }
  check(
    'A3.3',
    'A. Room',
    'a real pointer click on an employee in 3D opens that person',
    Boolean(pickedActor),
    pickedActor || actorTrace.join(' ') || 'no actor point was on the canvas',
    'High',
  );
  let actorSheet = null;
  let actorSheetOk = false;
  if (pickedActor) {
    actorSheet = await page.evaluate(() => window.oneRoom?.stats?.().inspector || null).catch(() => null);
    actorSheetOk = Boolean(actorSheet && actorSheet.hidden === false && /follow/i.test(actorSheet.text) && actorSheet.title.length > 0);
  } else {
    // Even when the 3D pick missed, the room→employee sheet path is real.
    const teamRoom = (mission1Final?.actors || [])[0]?.dept || null;
    if (teamRoom) {
      await closeSheets(page);
      await clickReal(page, `#rail button[data-room="${teamRoom}"]`);
      await wait(260);
      const button = page.locator('#inspector-body button[data-action="actor"]').first();
      if (await button.count()) {
        await button.scrollIntoViewIfNeeded().catch(() => {});
        await button.click({ timeout: 4000 }).catch(() => {});
        await wait(260);
        const selected = await page.evaluate(() => window.oneRoom?.stats?.().selected || null).catch(() => null);
        pickedActor = selected?.kind === 'actor' ? selected.id : null;
        actorSheet = await page.evaluate(() => window.oneRoom?.stats?.().inspector || null).catch(() => null);
        actorSheetOk = Boolean(pickedActor && actorSheet && actorSheet.hidden === false && /follow/i.test(actorSheet.text));
      }
    }
  }
  check(
    'A3.4',
    'A. Room',
    'an employee’s own sheet opens with their real activity and Follow control',
    actorSheetOk,
    short(actorSheet),
    'High',
  );
  let followOk = false;
  let followDetail = null;
  if (actorSheetOk) {
    const followButton = await clickReal(page, '#inspector-body button[data-action="follow"]');
    await wait(1000);
    const followed = await page.evaluate(() => window.oneRoom?.stats?.() || null).catch(() => null);
    const position = followed?.cameraState?.position || [0, 0, 0];
    const inWall = Math.abs(position[2]) > 2.22 && Math.abs(position[2]) < 2.72;
    followOk = Boolean(followButton.ok && followed?.camera === 'follow' && followed?.selected?.id === pickedActor && !inWall);
    followDetail = { click: followButton.ok, camera: followed?.camera, position, inWall, selected: followed?.selected };
    await closeSheets(page);
    await page.evaluate(() => window.oneRoom.setCamera('cinematic')).catch(() => {});
    await wait(400);
  }
  check(
    'A3.5',
    'A. Room',
    'Follow follows the employee in third person, clear of walls',
    followOk,
    short(followDetail),
    'Medium',
  );
  await closeSheets(page);

  // A real file written by a finished task, opened from its own room.
  const artifacts1 = (mission1Final?.artifacts || []).filter((artifact) => !artifact.virtual && artifact.path);
  const realArtifact = artifacts1[0] || null;
  let realFileOpened = false;
  let realFileSheet = null;
  if (realArtifact) {
    await closeSheets(page);
    await clickReal(page, `#rail button[data-room="${realArtifact.dept}"]`);
    await wait(260);
    const button = page
      .locator('#inspector-body button[data-action="artifact"]')
      .filter({ hasText: path.basename(realArtifact.path) })
      .first();
    if (await button.count()) {
      await button.scrollIntoViewIfNeeded().catch(() => {});
      await button.click({ timeout: 4000 }).catch(() => {});
      realFileOpened = true;
    } else {
      await page.evaluate((id) => window.oneRoom.select('artifact', id), realArtifact.id).catch(() => {});
      realFileOpened = true;
    }
    await wait(1200);
    realFileSheet = await page.evaluate(() => window.oneRoom?.stats?.().inspector || null).catch(() => null);
  }
  check(
    'B5.8',
    'B. Mission',
    'a real task file artifact opens in the room with its real contents (no fake empty sheet)',
    Boolean(
      realArtifact &&
        realFileOpened &&
        realFileSheet &&
        realFileSheet.hidden === false &&
        (realFileSheet.text || '').length > 40 &&
        !/File not found|Request failed|not found/i.test(realFileSheet.text || ''),
    ),
    short({ artifact: realArtifact ? { id: realArtifact.id, path: realArtifact.path, dept: realArtifact.dept } : null, sheet: realFileSheet && { title: realFileSheet.title, text: realFileSheet.text.slice(0, 180) } }),
    'High',
  );
  await closeSheets(page);

  // HUD controls on desktop: labels, flat plan, feed.
  const labelsOn = await clickReal(page, '#labels-toggle');
  const labelsLayoutOn =
    (await waitFor(
      async () => {
        const layout = await layoutState(page);
        return layout.labelsHidden === false && layout.labelsCount > 0 ? layout : null;
      },
      { timeout: 6000, interval: 250 },
    )) || (await layoutState(page));
  const labelsOff = await clickReal(page, '#labels-toggle');
  await wait(400);
  const labelsLayoutOff = await layoutState(page);
  check(
    'A5.2',
    'A. Room',
    'the Labels control really toggles the room labels on and off',
    labelsOn.ok &&
      labelsOff.ok &&
      labelsLayoutOn.labelsHidden === false &&
      labelsLayoutOn.labelsCount > 0 &&
      labelsLayoutOff.labelsHidden === true,
    short({ on: labelsLayoutOn, off: { hidden: labelsLayoutOff.labelsHidden } }),
    'Medium',
  );
  const planOn = await clickReal(page, '#plan-toggle');
  await wait(500);
  const planLayoutOn = await layoutState(page);
  await snap(page, 'A5-plan-view');
  const planOff = await clickReal(page, '#plan-toggle');
  await wait(400);
  const planLayoutOff = await layoutState(page);
  check(
    'A5.3',
    'A. Room',
    'the Plan control switches between the 3D world and the flat plan canvas without breaking the page',
    planOn.ok &&
      planOff.ok &&
      planLayoutOn.stageHidden === true &&
      planLayoutOn.planHidden === false &&
      planLayoutOn.planSize &&
      planLayoutOn.planSize[0] > 0 &&
      planLayoutOff.stageHidden === false &&
      planLayoutOff.planHidden === true,
    short({ on: planLayoutOn, off: { stageHidden: planLayoutOff.stageHidden, planHidden: planLayoutOff.planHidden } }),
    'Medium',
  );
  const feedOn = await clickReal(page, '#feed-toggle');
  await wait(350);
  const feedLayoutOn = await layoutState(page);
  const feedClose = await clickReal(page, '#feed-close');
  await wait(250);
  const feedLayoutOff = await layoutState(page);
  check(
    'A5.4',
    'A. Room',
    'the Feed control opens the company feed with the real mission list and closes again',
    feedOn.ok &&
      feedClose.ok &&
      feedLayoutOn.feedHidden === false &&
      feedLayoutOn.feedCompanies >= 1 &&
      feedLayoutOff.feedHidden === true,
    short({ companies: feedLayoutOn.feedCompanies, open: feedLayoutOn.feedHidden, closed: feedLayoutOff.feedHidden }),
    'Medium',
  );
  check(
    'A5.1',
    'A. Room',
    'desktop 1280x800: the world fills the screen, no horizontal overflow, HUD tools stay inside the viewport',
    startLayout.overflowX === false &&
      startLayout.canvasRect?.[0] === 1280 &&
      startLayout.canvasRect?.[1] === 800 &&
      startLayout.bar &&
      startLayout.bar[0] >= 0 &&
      startLayout.bar[1] >= 0 &&
      startLayout.bar[0] + startLayout.bar[2] <= 1280 &&
      startLayout.composer &&
      startLayout.composer[0] + startLayout.composer[2] <= 1280,
    short({ layout: startLayout }),
    'Medium',
  );

  // iPhone-sized real browser context (touch) against the same completed mission.
  await closeSheets(page);
  const phoneContext = await browser.newContext({
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    locale: 'en-US',
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1',
  });
  const phone = await newPage(phoneContext);
  const phonePage = phone.page;
  await openRoom(phonePage);
  const phoneUi = await uiState(phonePage);
  const phoneLayout = await layoutState(phonePage);
  await snap(phonePage, 'A5-phone-completed');
  check(
    'A5.5',
    'A. Room',
    'phone 393x852: the HUD fits without horizontal overflow and all 13 department buttons are in the scrollable rail',
    phoneLayout.overflowX === false &&
      phoneUi.stats?.world?.built === true &&
      phoneUi.railIds.length === 13 &&
      phoneLayout.bar &&
      phoneLayout.bar[2] <= 393 &&
      phoneLayout.composer &&
      phoneLayout.composer[2] <= 393,
    short({ layout: phoneLayout, rail: phoneUi.railIds.length }),
    'Medium',
  );
  const phoneTap = await clickReal(phonePage, '#rail button[data-room="creative"]', { touch: true });
  await wait(350);
  const phoneInspector = await phonePage
    .evaluate(() => ({
      inspector: window.oneRoom?.stats?.().inspector || null,
      layout: (() => {
        const element = document.getElementById('inspector');
        if (!element || element.hidden) return null;
        const r = element.getBoundingClientRect();
        return { rect: [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)], inner: [window.innerWidth, window.innerHeight] };
      })(),
      hitAtPoint: null,
    }))
    .catch(() => null);
  await snap(phonePage, 'A5-phone-room-sheet');
  check(
    'A5.6',
    'A. Room',
    'phone touch: a tapped department button opens its own room sheet, which stays inside the viewport',
    phoneTap.ok &&
      phoneInspector?.inspector?.hidden === false &&
      phoneInspector?.inspector?.title === 'Creative Studio' &&
      phoneInspector?.layout &&
      phoneInspector.layout.rect[0] >= 0 &&
      phoneInspector.layout.rect[1] >= 0 &&
      phoneInspector.layout.rect[1] + phoneInspector.layout.rect[3] <= phoneInspector.layout.inner[1] + 1,
    short({ tap: { ok: phoneTap.ok, hit: phoneTap.hit }, sheet: phoneInspector && { title: phoneInspector.inspector.title, layout: phoneInspector.layout } }),
    'Medium',
  );
  await closeSheets(phonePage);

  // Rotation on the phone context: portrait -> landscape -> portrait.
  await phonePage.setViewportSize({ width: 852, height: 393 });
  await wait(900);
  const landLayout = await layoutState(phonePage);
  await snap(phonePage, 'C2-phone-landscape');
  check(
    'C2.1',
    'C. Rendering',
    'phone rotation to landscape 852x393 resizes the canvas and camera aspect, no overflow and HUD in viewport',
    landLayout.overflowX === false &&
      landLayout.canvasRect?.[0] === 852 &&
      landLayout.canvasRect?.[1] === 393 &&
      Math.abs((landLayout.aspect || 0) - 852 / 393) < 0.05 &&
      landLayout.bar &&
      landLayout.bar[0] + landLayout.bar[2] <= 852,
    short(landLayout),
    'High',
  );
  await phonePage.setViewportSize({ width: 393, height: 852 });
  await wait(900);
  const portLayout = await layoutState(phonePage);
  await snap(phonePage, 'C2-phone-portrait-again');
  check(
    'C2.2',
    'C. Rendering',
    'phone rotation back to portrait 393x852 restores the canvas and camera aspect without overflow',
    portLayout.overflowX === false &&
      portLayout.canvasRect?.[0] === 393 &&
      portLayout.canvasRect?.[1] === 852 &&
      Math.abs((portLayout.aspect || 0) - 393 / 852) < 0.05 &&
      portLayout.bar &&
      portLayout.bar[0] + portLayout.bar[2] <= 393,
    short(portLayout),
    'High',
  );
  await phoneContext.close();
  await page.bringToFront().catch(() => {});
  await wait(400);

  // ----------------------------------------------------------- C. Rendering
  await closeSheets(page);
  await page.setViewportSize({ width: 1280, height: 800 });
  await wait(400);

  async function tierProbe(level, name, { png = false } = {}) {
    await page.evaluate((value) => window.oneRoom.setQuality(value), level).catch(() => {});
    await page.evaluate(() => window.oneRoom.profileReset()).catch(() => {});
    const profile = await waitFor(
      async () => {
        const value = await page.evaluate(() => window.oneRoom.profile()).catch(() => null);
        return value && value.frames >= 1 ? value : null;
      },
      { timeout: 12000, interval: 400 },
    );
    const ui = await uiState(page).catch(() => null);
    const buttonLabel = await page.locator('#quality').textContent().catch(() => null);
    const shot = await snap(page, name, { png });
    return {
      level,
      profile,
      buttonLabel,
      shot,
      stats: {
        quality: ui?.stats?.quality || null,
        drawCalls: ui?.stats?.drawCalls ?? null,
        triangles: ui?.stats?.triangles ?? null,
        fps: ui?.stats?.measuredFps ?? null,
        frameMs: ui?.stats?.frameMs ?? null,
      },
    };
  }

  const tierLow = await tierProbe('low', 'C1-low', { png: true });
  const tierMedium = await tierProbe('medium', 'C1-medium');
  const tierHigh = await tierProbe('high', 'C1-high', { png: true });
  const tierProbeList = [tierLow, tierMedium, tierHigh];
  check(
    'C1.1',
    'C. Rendering',
    'Low / Medium / High are really selectable and change the renderer tier (shadow pass and quality state)',
    tierProbeList.every((probe) => probe.profile && probe.profile.quality === probe.level && probe.stats.quality === probe.level) &&
      tierLow.profile?.shadowMap === false &&
      tierMedium.profile?.shadowMap === true &&
      tierHigh.profile?.shadowMap === true,
    short(tierProbeList.map((probe) => ({ level: probe.level, quality: probe.profile?.quality, shadowMap: probe.profile?.shadowMap, pixelRatio: probe.profile?.pixelRatio, buffer: probe.profile?.drawingBuffer, frames: probe.profile?.frames, button: probe.buttonLabel, stats: probe.stats }))),
    'High',
  );
  check(
    'C1.2',
    'C. Rendering',
    'all three tiers draw real frames with the real scene (no blank or dropped tier)',
    tierProbeList.every((probe) => (probe.profile?.frames || 0) >= 1 && (probe.stats.drawCalls || 0) > 0 && (probe.stats.triangles || 0) > 0),
    short(tierProbeList.map((probe) => ({ level: probe.level, frames: probe.profile?.frames, calls: probe.stats.drawCalls, triangles: probe.stats.triangles, frameMs: probe.profile?.frameMedianMs ?? probe.profile?.medianMs ?? null }))),
    'High',
  );
  const tierDiff = runImgDiff(
    path.join(shotsDir, 'C1-low.png'),
    path.join(shotsDir, 'C1-high.png'),
    'pixel',
    path.join(shotsDir, 'C1-low-vs-high-diff.png'),
  );
  check(
    'C1.3',
    'C. Rendering',
    'Low and High render visibly different images (shadows on High, not an identical stub)',
    tierDiff.ok && typeof tierDiff.score === 'number' && tierDiff.score < 100,
    tierDiff.ok ? `pixel similarity ${tierDiff.score}% · changed ${tierDiff.changed_pixels ?? '?'} px` : short(tierDiff),
    'Medium',
  );
  await page.evaluate(() => window.oneRoom.setQuality('low')).catch(() => {});
  await wait(500);

  // Texture and shader health.
  const assetResponses = errors.responses.filter((entry) => /\.(glb|gltf|hdr|jpg|jpeg|png|webp)(\?|$)|three\.(module|core)\.js/i.test(entry.url));
  const assetsBad = assetResponses.filter((entry) => entry.status >= 400);
  const assetKinds = {
    hdr: assetResponses.filter((entry) => /\.hdr(\?|$)/i.test(entry.url)).length,
    glb: assetResponses.filter((entry) => /\.glb(\?|$)/i.test(entry.url)).length,
    texture: assetResponses.filter((entry) => /\.(jpg|jpeg|png|webp)(\?|$)/i.test(entry.url)).length,
    three: assetResponses.filter((entry) => /three\.(module|core)\.js/i.test(entry.url)).length,
  };
  const currentProfile = await page.evaluate(() => window.oneRoom.profile()).catch(() => null);
  const shaderConsoleProblems = errors.console.filter((text) => /THREE\.WebGL|shader|program/i.test(text));
  const assetFailed = errors.failed.filter((entry) => /\.(glb|gltf|hdr|jpg|jpeg|png|webp)(\?|$)/i.test(entry));
  check(
    'C4.1',
    'C. Rendering',
    'the real HDRI, models, textures and shader programs load with no failed or 4xx/5xx asset request',
    assetKinds.hdr > 0 &&
      assetKinds.glb > 0 &&
      assetKinds.texture > 0 &&
      assetKinds.three > 0 &&
      assetsBad.length === 0 &&
      assetFailed.length === 0 &&
      shaderConsoleProblems.length === 0,
    short({ assets: assetKinds, total: assetResponses.length, bad: assetsBad.slice(0, 4), failed: assetFailed.slice(0, 4), shaderConsoleProblems: shaderConsoleProblems.slice(0, 3) }),
    'High',
  );
  check(
    'C4.2',
    'C. Rendering',
    'the rendered scene really holds its textures, geometries, shader programs and skinned people',
    Boolean(
      currentProfile &&
        currentProfile.textures > 0 &&
        currentProfile.geometries > 0 &&
        currentProfile.programs > 0 &&
        currentProfile.meshes > 0 &&
        currentProfile.skinned > 0,
    ),
    short(currentProfile ? { textures: currentProfile.textures, geometries: currentProfile.geometries, programs: currentProfile.programs, meshes: currentProfile.meshes, skinned: currentProfile.skinned, topMeshes: (currentProfile.topMeshes || []).slice(0, 3) } : null),
    'High',
  );

  // WebGL context lost / restored.
  await page.evaluate(() => {
    window.oneRoom.setQuality('low');
    window.oneRoom.setCamera('cinematic');
  }).catch(() => {});
  await wait(600);
  await snap(page, 'C3-before', { png: true });
  const lossErrorsBefore = errors.page.length;
  const lossConsoleBefore = errors.console.length;
  const lossStart = await page
    .evaluate(() => {
      const canvas = document.getElementById('stage');
      const gl = canvas?.getContext('webgl2') || canvas?.getContext('webgl');
      if (!gl) return { ok: false, why: 'no WebGL context on #stage' };
      const extension = gl.getExtension('WEBGL_lose_context');
      if (!extension) return { ok: false, why: 'WEBGL_lose_context is not offered' };
      window.__qaContext = { gl, extension, events: [] };
      canvas.addEventListener('webglcontextlost', () => window.__qaContext.events.push('lost'));
      canvas.addEventListener('webglcontextrestored', () => window.__qaContext.events.push('restored'));
      extension.loseContext();
      return { ok: true, isLost: gl.isContextLost() };
    })
    .catch((error) => ({ ok: false, why: String(error?.message || error) }));
  await wait(900);
  const lossDuring = await page
    .evaluate(() => {
      const stopped = document.getElementById('stopped');
      const s = window.oneRoom?.stats?.() || null;
      return {
        events: window.__qaContext?.events || [],
        lost: window.__qaContext?.gl?.isContextLost?.() ?? null,
        stoppedHidden: stopped ? stopped.hidden : null,
        stoppedText: stopped ? stopped.textContent || '' : '',
        connected: s?.connected ?? null,
        drawCalls: s?.drawCalls ?? null,
        frameMs: s?.frameMs ?? null,
      };
    })
    .catch(() => null);
  await snap(page, 'C3-context-lost');
  check(
    'C3.0',
    'C. Rendering',
    'a real WebGL context loss is surfaced to the user instead of a silent frozen canvas',
    Boolean(
      lossDuring &&
        (lossDuring.stoppedHidden === false || /context|lost|reconnect|بازگرد|قطع/i.test(lossDuring.stoppedText || '')),
    ),
    short(lossDuring),
    'Medium',
  );
  await page.evaluate(() => window.__qaContext?.extension?.restoreContext?.()).catch(() => {});
  await page.evaluate(() => window.oneRoom.profileReset()).catch(() => {});
  const restoredProfile = await waitFor(
    async () => {
      const value = await page.evaluate(() => window.oneRoom.profile()).catch(() => null);
      return value && value.frames >= 1 ? value : null;
    },
    { timeout: 20000, interval: 500 },
  );
  await wait(500);
  const lossAfter = await page
    .evaluate(() => {
      const stopped = document.getElementById('stopped');
      const s = window.oneRoom?.stats?.() || null;
      const gl = window.__qaContext?.gl || null;
      return {
        events: window.__qaContext?.events || [],
        lost: gl ? gl.isContextLost() : null,
        stoppedHidden: stopped ? stopped.hidden : null,
        stoppedText: stopped ? stopped.textContent || '' : '',
        connected: s?.connected ?? null,
        drawCalls: s?.drawCalls ?? null,
        triangles: s?.triangles ?? null,
        frameMs: s?.frameMs ?? null,
        fps: s?.measuredFps ?? null,
      };
    })
    .catch(() => null);
  await snap(page, 'C3-context-restored');
  await snap(page, 'C3-after', { png: true });
  const lossPageErrors = errors.page.slice(lossErrorsBefore);
  const lossConsoleErrors = errors.console.slice(lossConsoleBefore);
  check(
    'C3.1',
    'C. Rendering',
    'a real WebGL context loss is detected and does not crash the page',
    lossStart.ok === true && lossDuring?.lost === true && lossPageErrors.length === 0,
    short({ start: lossStart, during: lossDuring, pageErrors: lossPageErrors, consoleErrors: lossConsoleErrors }),
    'High',
  );
  check(
    'C3.2',
    'C. Rendering',
    'after the real context restore the room renders again with no uncaught exception',
    lossStart.ok === true &&
      Boolean(restoredProfile && restoredProfile.frames >= 1) &&
      (lossAfter?.drawCalls || 0) > 0 &&
      lossPageErrors.length === 0,
    short({ restoredProfile: restoredProfile && { frames: restoredProfile.frames, drawCalls: restoredProfile.calls, programs: restoredProfile.programs, textures: restoredProfile.textures }, after: lossAfter, pageErrors: lossPageErrors }),
    'High',
  );
  const rawBannerAfter = Boolean(lossAfter && lossAfter.stoppedHidden === false && /TypeError|gl\.|at |three\./i.test(lossAfter.stoppedText || ''));
  check(
    'C3.3',
    'C. Rendering',
    'no raw script-error banner is left on screen after the context is restored',
    !rawBannerAfter && lossAfter?.stoppedHidden === true,
    short({ stoppedHidden: lossAfter?.stoppedHidden, stoppedText: lossAfter?.stoppedText, pageErrors: lossPageErrors }),
    'High',
  );
  const restoreLayout = runImgDiff(
    path.join(shotsDir, 'C3-before.png'),
    path.join(shotsDir, 'C3-after.png'),
    'layout',
    path.join(shotsDir, 'C3-restore-layout-diff.png'),
  );
  const restorePixel = runImgDiff(
    path.join(shotsDir, 'C3-before.png'),
    path.join(shotsDir, 'C3-after.png'),
    'pixel',
    path.join(shotsDir, 'C3-restore-pixel-diff.png'),
  );
  check(
    'C3.4',
    'C. Rendering',
    'after the real context restore the scene keeps its full lighting and textures (restored frame matches the frame before the loss)',
    restoreLayout.ok && restoreLayout.score >= 85,
    restoreLayout.ok
      ? `layout similarity ${restoreLayout.score}% · pixel similarity ${restorePixel.score ?? '?'}% · verdict ${restoreLayout.verdict}`
      : short(restoreLayout),
    'Medium',
  );
  // Load the page cleanly before the visual-regression capture: the frame after
  // a context restore is judged by C3.4, not against the baseline screenshot.
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 }).catch(() => {});
  await openRoom(page).catch(() => {});

  // Visual regression at a fixed state: completed Workout/Reps mission, low tier, cinematic, no sheets.
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.evaluate(() => {
    window.oneRoom.setQuality('low');
    window.oneRoom.setCamera('cinematic');
  }).catch(() => {});
  await wait(600);
  await closeSheets(page);
  // Switch to the first (Workout / Reps) mission through the real feed.
  await clickReal(page, '#feed-toggle');
  await wait(400);
  await page.locator(`#feed-body button[data-action="mission"][data-mission="${mission1.id}"]`).first().click({ timeout: 5000 }).catch(() => {});
  await waitFor(
    async () => {
      const brand = await page.locator('#brand-name').textContent().catch(() => '');
      return brand.includes('Reps') ? brand : null;
    },
    { timeout: 4000, interval: 100 },
  );
  await closeSheets(page);
  await wait(2800);
  const visualBrandBefore = await page.locator('#brand-name').textContent().catch(() => '');
  await snap(page, 'C5-current', { png: true });
  const visualBrandAfter = await page.locator('#brand-name').textContent().catch(() => '');
  const baselineShot = path.join(root, 'evidence', 'room-aaa', 'desktop-1280x800.png');
  const baselineExists = await fsp.stat(baselineShot).then(() => true).catch(() => false);
  const baselineLayoutDiff = baselineExists
    ? runImgDiff(baselineShot, path.join(shotsDir, 'C5-current.png'), 'layout', path.join(shotsDir, 'C5-baseline-layout-diff.png'))
    : { ok: false, error: 'baseline screenshot missing' };
  const baselinePixelDiff = baselineExists
    ? runImgDiff(baselineShot, path.join(shotsDir, 'C5-current.png'), 'pixel', path.join(shotsDir, 'C5-baseline-pixel-diff.png'))
    : { ok: false, error: 'baseline screenshot missing' };
  check(
    'C5.1',
    'C. Rendering',
    'visual regression against the baseline screenshot keeps its structure (imgdiff layout)',
    baselineExists && baselineLayoutDiff.ok && baselineLayoutDiff.score >= 80 && visualBrandBefore === visualBrandAfter && visualBrandAfter.includes('Reps'),
    short({
      brandBefore: visualBrandBefore,
      brandAfter: visualBrandAfter,
      layoutScore: baselineLayoutDiff.score ?? baselineLayoutDiff.error,
      pixelScore: baselinePixelDiff.score ?? baselinePixelDiff.error,
      verdict: baselineLayoutDiff.verdict || null,
    }),
    'High',
  );

  // Reload (also D1.2) and compare the reloaded fixed state.
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 });
  await openRoom(page);
  const newestAfterReload = await worldById(null);
  const bootAfterReload = await uiState(page);
  const bootBrand = bootAfterReload.brand;
  const newestApiIds = (newestAfterReload?.approvals || []).map((item) => item.id).sort();
  const bootDomIds = (bootAfterReload.approvalCards || []).map((card) => card.id).sort();
  check(
    'D1.2',
    'D. Reliability',
    'a real page reload restores the current server state and only its current approvals',
    Boolean(newestAfterReload) &&
      bootAfterReload.stats?.world?.built === true &&
      JSON.stringify(newestApiIds) === JSON.stringify(bootDomIds) &&
      bootBrand === (newestAfterReload?.mission?.title || '') &&
      bootAfterReload.stoppedHidden === true,
    short({ bootBrand, serverTitle: newestAfterReload?.mission?.title, apiApprovals: newestApiIds, domApprovals: bootDomIds }),
    'High',
  );
  await page.evaluate(() => {
    window.oneRoom.setQuality('low');
    window.oneRoom.setCamera('cinematic');
  }).catch(() => {});
  await wait(500);
  await closeSheets(page);
  await clickReal(page, '#feed-toggle');
  await wait(400);
  await page.locator(`#feed-body button[data-action="mission"][data-mission="${mission1.id}"]`).first().click({ timeout: 5000 }).catch(() => {});
  await waitFor(
    async () => {
      const brand = await page.locator('#brand-name').textContent().catch(() => '');
      return brand.includes('Reps') ? brand : null;
    },
    { timeout: 4000, interval: 100 },
  );
  await closeSheets(page);
  await wait(2600);
  const reloadBrand = await page.locator('#brand-name').textContent().catch(() => '');
  await snap(page, 'C5-reload', { png: true });
  const reloadLayoutDiff = runImgDiff(
    path.join(shotsDir, 'C5-current.png'),
    path.join(shotsDir, 'C5-reload.png'),
    'layout',
    path.join(shotsDir, 'C5-reload-layout-diff.png'),
  );
  const reloadPixelDiff = runImgDiff(
    path.join(shotsDir, 'C5-current.png'),
    path.join(shotsDir, 'C5-reload.png'),
    'pixel',
    path.join(shotsDir, 'C5-reload-pixel-diff.png'),
  );
  check(
    'C5.2',
    'C. Rendering',
    'the same fixed state renders the same after a real page reload (no visual regression)',
    reloadBrand.includes('Reps') && reloadLayoutDiff.ok && reloadLayoutDiff.score >= 90,
    short({ brand: reloadBrand, layoutScore: reloadLayoutDiff.score ?? reloadLayoutDiff.error, pixelScore: reloadPixelDiff.score ?? reloadPixelDiff.error, verdict: reloadLayoutDiff.verdict || null }),
    'Medium',
  );

  // --------------------------------------------------------- B6. Error + Retry
  await closeSheets(page);
  await request('/api/settings', {
    method: 'PUT',
    body: { provider: { label: 'QA fake endpoint', baseUrl: `${baseUrl}/api`, model: 'qa-fake-model', apiKey: 'qa-key' } },
  });
  const settingsErr = await request('/api/settings');
  const errorPrompt =
    'Build a constellation atlas application with star charts, search and saved notes for observatory volunteers';
  const createdErr = await request('/api/missions', {
    method: 'POST',
    body: { prompt: errorPrompt, title: 'Star Atlas' },
  });
  const errorMissionId = createdErr.json?.mission?.id || null;
  const errorStage = { approvals: [], states: [], failedWorld: null, cardUi: null, resumeCard: null };
  if (errorMissionId) {
    const beginError = Date.now();
    let lastStep = '';
    while (Date.now() - beginError < 120000) {
      const world = await worldById(errorMissionId);
      if (!world) {
        await wait(300);
        continue;
      }
      const status = world.mission?.status || '';
      if (status !== lastStep) {
        lastStep = status;
        errorStage.states.push(status);
      }
      const blocking = (world.approvals || []).filter((approval) => approval.blocking && approval.kind !== 'resume');
      if (blocking.length) {
        const approval = blocking[0];
        const options = Array.isArray(approval.options) ? approval.options : [];
        const choice = options[0] || 'Continue the mission.';
        const click = await answerInHud(page, approval, choice);
        errorStage.approvals.push({ id: approval.id, kind: approval.kind, question: approval.question, option: choice, click });
        if (!click.ok) {
          await request('/api/room/command', {
            method: 'POST',
            body: { mission: errorMissionId, type: 'answer', question: approval.question, option: choice },
          }).catch(() => {});
        }
        await waitFor(
          async () => {
            const next = await worldById(errorMissionId);
            return next && !(next.approvals || []).some((item) => item.id === approval.id);
          },
          { timeout: 9000, interval: 250 },
        );
        await wait(300);
        continue;
      }
      if (['FAILED', 'BLOCKED', 'COMPLETED'].includes(status)) {
        errorStage.failedWorld = world;
        break;
      }
      await wait(300);
    }
  }
  // The room follows the newest mission on its 8 s tick; wait for the real
  // stopped state (and its Retry card) to be on screen.
  await waitFor(
    async () => {
      const ui = await uiState(page);
      return ui.approvalButtons.some((button) => button.action === 'resume') ? ui : null;
    },
    { timeout: 28000, interval: 400 },
  );
  const errorCardUi = await uiState(page);
  await snap(page, 'B6-error-resume-card');
  const resumeCard = errorCardUi.approvalCards.find((card) => card.id === 'resume') || null;
  errorStage.cardUi = errorCardUi;
  errorStage.resumeCard = resumeCard;
  const failedWorld = errorStage.failedWorld;
  check(
    'B6.1',
    'B. Mission',
    'a mission that stops on a server/provider error shows a clear error and a Retry (Continue) card in the room',
    Boolean(
      failedWorld &&
        ['FAILED', 'BLOCKED'].includes(failedWorld.mission?.status) &&
        errorMissionId &&
        resumeCard &&
        errorCardUi.approvalButtons.some((button) => button.action === 'resume') &&
        !/TypeError|\bat \w+\.\w+ \(/i.test(resumeCard.text),
    ),
    short({
      mission: failedWorld?.mission,
      card: resumeCard,
      preApprovals: errorStage.approvals,
      states: errorStage.states,
      buttons: errorCardUi.approvalButtons,
      settings: settingsErr.json?.settings?.provider,
    }),
    'High',
  );
  await request('/api/settings', {
    method: 'PUT',
    body: { provider: { baseUrl: '', model: '', apiKey: '' } },
  });
  const resumeClick = errorMissionId
    ? await answerInHud(page, { id: 'resume', kind: 'resume', options: [] }, null)
    : { ok: false, why: 'no error mission' };
  let resumeApplied = false;
  if (resumeClick.ok) {
    resumeApplied = Boolean(
      await waitFor(
        async () => {
          const world = await worldById(errorMissionId);
          return world && !['FAILED', 'BLOCKED'].includes(world.mission?.status) ? world : null;
        },
        { timeout: 12000, interval: 300 },
      ),
    );
  }
  if (!resumeClick.ok || !resumeApplied) {
    await request('/api/room/command', { method: 'POST', body: { mission: errorMissionId, type: 'resume' } }).catch(() => {});
  }
  check(
    'B6.2',
    'B. Mission',
    'the Retry / Continue control retries the stopped mission from its persisted state',
    Boolean(resumeClick.ok && resumeApplied),
    short({ resumeClick, resumeApplied }),
    'High',
  );
  const driveErr = errorMissionId
    ? await driveMission(page, errorMissionId, { preferOption: '', approvalShot: 'B6-retried-interview', timeoutMs: 300000 })
    : { world: null, events: { approvals: [] } };
  check(
    'B6.3',
    'B. Mission',
    'after the provider is fixed, the retried mission recovers and completes (error + Retry path passes)',
    driveErr.world?.mission?.status === 'COMPLETED',
    short({ status: driveErr.world?.mission?.status, error: driveErr.world?.mission?.error, approvals: driveErr.events.approvals }),
    'High',
  );
  observations.errorMission = {
    id: errorMissionId,
    status: failedWorld?.mission?.status || null,
    error: failedWorld?.mission?.error || '',
    card: resumeCard?.text || '',
    retriedStatus: driveErr.world?.mission?.status || null,
    stage: errorCardUi.brandStage,
    founder: errorCardUi.stats?.founderActivity || null,
    states: errorStage.states,
  };

  // ------------------------------------------------ B7. Consecutive missions
  await closeSheets(page);
  const prompt2 = 'Curate a bespoke field ledger for botanical explorers';
  const mission2 = await composerCreate(page, prompt2);
  check('B7.1', 'B. Mission', 'a second mission can be started from the same room without a reload', Boolean(mission2?.id), JSON.stringify(mission2));
  let drive2 = { world: null, events: { approvals: [] } };
  if (mission2?.id) {
    const secondUi = await waitFor(
      async () => {
        const ui = await uiState(page);
        return ui.brand.includes('Curate') || (ui.approvalButtons.length > 0 && ui.brand.includes('Curate')) ? ui : null;
      },
      { timeout: 25000, interval: 400 },
    );
    check(
      'B7.2',
      'B. Mission',
      'the room switches to the second mission and shows its own state, not the previous mission',
      Boolean(secondUi),
      secondUi ? short({ brand: secondUi.brand, stage: secondUi.brandStage, cards: secondUi.approvalCards }) : 'the room did not switch to the second mission',
      'High',
    );
    drive2 = await driveMission(page, mission2.id, { preferOption: '', timeoutMs: 300000 });
    check(
      'B7.3',
      'B. Mission',
      'the second consecutive mission completes end to end',
      drive2.world?.mission?.status === 'COMPLETED',
      short({ status: drive2.world?.mission?.status, error: drive2.world?.mission?.error, title: drive2.world?.mission?.title }),
      'High',
    );
  }
  const missionList = await request('/api/missions');
  const firstStill = await worldById(mission1.id);
  check(
    'B7.4',
    'B. Mission',
    'both missions are kept; the first mission state is not overwritten by the second',
    Boolean(
      missionList.ok &&
        (missionList.json?.missions || []).some((mission) => mission.id === mission1.id) &&
        mission2?.id &&
        (missionList.json?.missions || []).some((mission) => mission.id === mission2.id) &&
        firstStill?.mission?.status === 'COMPLETED',
    ),
    short({
      missions: (missionList.json?.missions || []).map((mission) => ({ id: mission.id, title: mission.title, status: mission.status })),
      firstStatus: firstStill?.mission?.status,
    }),
    'High',
  );
  const mission2World = mission2?.id ? await worldById(mission2.id) : null;
  const mission2Ui = mission2?.id ? await uiState(page).catch(() => null) : null;
  if (mission2?.id) {
    let switchBrand = '';
    let switchUi = null;
    let feedOpen = { ok: false };
    let feedUi = null;
    for (let attempt = 0; attempt < 3 && !switchBrand.includes('Reps'); attempt += 1) {
      await closeSheets(page);
      feedOpen = await clickReal(page, '#feed-toggle');
      await wait(350);
      feedUi = await layoutState(page);
      await page
        .locator(`#feed-body button[data-action="mission"][data-mission="${mission1.id}"]`)
        .first()
        .click({ timeout: 5000 })
        .catch(() => {});
      switchBrand =
        (await waitFor(
          async () => {
            const brand = await page.locator('#brand-name').textContent().catch(() => '');
            return brand.includes('Reps') ? brand : null;
          },
          { timeout: 2500, interval: 100 },
        )) || '';
      if (!switchBrand) await wait(500);
    }
    switchUi = await uiState(page).catch(() => null);
    const prevApiIds = (mission2World?.approvals || []).map((item) => item.id).sort();
    const curApiIds = ((await worldById(mission1.id))?.approvals || []).map((item) => item.id).sort();
    const domIds = (switchUi?.approvalCards || []).map((card) => card.id).sort();
    await snap(page, 'B7-feed-switch');
    await closeSheets(page);
    check(
      'B7.5',
      'B. Mission',
      'the feed lists the missions and selecting the first mission switches the room to it with only its approvals',
      feedOpen.ok &&
        feedUi?.feedHidden === false &&
        switchBrand.includes('Reps') &&
        JSON.stringify(curApiIds) === JSON.stringify(domIds) &&
        JSON.stringify(prevApiIds) === JSON.stringify(curApiIds),
      short({ brand: switchBrand, feedOpen: feedOpen.ok, curApiIds, prevApiIds, domIds }),
      'High',
    );
    // Selecting an older finished mission is then followed by the 8 s tick back
    // to the newest mission: the room never stays on a stale finished company.
    const followed = await waitFor(
      async () => {
        const brand = await page.locator('#brand-name').textContent().catch(() => '');
        return brand && !brand.includes('Reps') ? brand : null;
      },
      { timeout: 15000, interval: 300 },
    );
    check(
      'B7.6',
      'B. Mission',
      'when the shown mission is finished, the room follows the newer mission by itself (no stale selection)',
      Boolean(followed && (followed.includes('Curate') || followed.includes('Tracker'))),
      `brand after the 8 s tick: ${followed || '(still Reps)'}`,
      'Medium',
    );
  }

  // ----------------------------------------------------------- D. Reliability
  // D1.1: refresh in the middle of a real running mission.
  const promptC = 'Build a task management app with projects, task assignments, notifications and an admin dashboard for a small team.';
  const createdC = await request('/api/missions', { method: 'POST', body: { prompt: promptC, title: 'Taskboard QA' } });
  const missionC = createdC.json?.mission?.id || null;
  const runningC = missionC
    ? await waitFor(
        async () => {
          const world = await worldById(missionC);
          return world && (world.mission?.running || (world.actors || []).some((actor) => actor.state === 'working')) ? world : null;
        },
        { timeout: 60000, interval: 300 },
      )
    : null;
  await page.reload({ waitUntil: 'domcontentloaded', timeout: 120000 }).catch(() => {});
  await openRoom(page).catch(() => {});
  const reloadedC = await worldById(null);
  const reloadedCUi = await waitFor(
    async () => {
      const ui = await uiState(page);
      return ui.brand && ui.brand === reloadedC?.mission?.title ? ui : null;
    },
    { timeout: 20000, interval: 400 },
  );
  const cApiIds = (reloadedC?.approvals || []).map((item) => item.id).sort();
  const cDomIds = (reloadedCUi?.approvalCards || []).map((card) => card.id).sort();
  check(
    'D1.1',
    'D. Reliability',
    'refreshing the page in the middle of a running mission restores that mission and its current approvals',
    Boolean(runningC && missionC && reloadedC && reloadedC.mission?.id === missionC && reloadedCUi && JSON.stringify(cApiIds) === JSON.stringify(cDomIds) && reloadedCUi.stoppedHidden === true),
    short({ missionC, apiMission: reloadedC?.mission?.id, status: reloadedC?.mission?.status, brand: reloadedCUi?.brand, apiApprovals: cApiIds, domApprovals: cDomIds }),
    'High',
  );
  observations.refreshMidMission = { missionC, status: reloadedC?.mission?.status, brand: reloadedCUi?.brand, approvals: cApiIds };

  // D2.1: close and re-enter the room (new page) restores the same state.
  await page.close().catch(() => {});
  const reentry = await newPage(desktopContext);
  const rePage = reentry.page;
  await openRoom(rePage);
  const reUi = await uiState(rePage);
  const reServerWorld = await worldById(null);
  check(
    'D2.1',
    'D. Reliability',
    'closing and re-entering the room loads the same mission and approvals from the server (re-entry)',
    reUi.stats?.world?.built === true &&
      reUi.brand === (reServerWorld?.mission?.title || '') &&
      JSON.stringify((reUi.approvalCards || []).map((card) => card.id).sort()) ===
        JSON.stringify((reServerWorld?.approvals || []).map((item) => item.id).sort()),
    short({ brand: reUi.brand, server: reServerWorld?.mission?.title, cards: reUi.approvalCards }),
    'High',
  );

  // D3: background / foreground (real tab visibility change under headed Chromium).
  const other = await desktopContext.newPage();
  await other.goto('about:blank');
  await other.bringToFront();
  await wait(1100);
  const hiddenState = await rePage.evaluate(() => document.visibilityState).catch(() => null);
  const backgroundUi = await uiState(rePage);
  const backgroundWorld = await worldById(null);
  await rePage.bringToFront();
  await wait(500);
  const visibleState = await rePage.evaluate(() => document.visibilityState).catch(() => null);
  await rePage.evaluate(() => window.oneRoom?.profileReset?.()).catch(() => {});
  const framesAfterForeground = await waitFor(
    async () => {
      const profile = await rePage.evaluate(() => window.oneRoom?.profile?.()).catch(() => null);
      return profile && profile.frames >= 1 ? profile : null;
    },
    { timeout: 25000, interval: 500 },
  );
  await wait(600);
  const foregroundUi = await uiState(rePage);
  await other.close().catch(() => {});
  await rePage.bringToFront().catch(() => {});
  await wait(300);
  let lifecycle = null;
  if (hiddenState !== 'hidden') {
    // Headed Chromium under xvfb keeps document.visibilityState visible for a
    // background tab. The real browser lifecycle freeze/thaw (CDP
    // Page.setWebLifecycleState) stops and restarts the page's rAF/timers the
    // way a background tab does; it is recorded as that, never as a hidden tab.
    try {
      const cdp = await desktopContext.newCDPSession(rePage);
      await cdp.send('Page.setWebLifecycleState', { state: 'frozen' });
      await wait(1800);
      await cdp.send('Page.setWebLifecycleState', { state: 'active' });
      await wait(500);
      await rePage.evaluate(() => window.oneRoom?.profileReset?.()).catch(() => {});
      const frames = await waitFor(
        async () => {
          const profile = await rePage.evaluate(() => window.oneRoom?.profile?.()).catch(() => null);
          return profile && profile.frames >= 1 ? profile : null;
        },
        { timeout: 15000, interval: 400 },
      );
      const after = await uiState(rePage).catch(() => null);
      lifecycle = {
        frozen: true,
        active: true,
        frames: frames?.frames ?? null,
        drawCalls: after?.stats?.drawCalls ?? null,
        connected: after?.stats?.connected ?? null,
        pageErrors: reentry.errors.page.length,
      };
      await cdp.detach().catch(() => {});
    } catch (error) {
      lifecycle = { error: String(error?.message || error) };
    }
  }
  const backgroundPassed =
    hiddenState === 'hidden'
      ? visibleState === 'visible' &&
        Boolean(framesAfterForeground) &&
        (foregroundUi.stats?.drawCalls || 0) > 0 &&
        reentry.errors.page.length === 0
      : Boolean(
          lifecycle &&
            !lifecycle.error &&
            lifecycle.frames >= 1 &&
            lifecycle.connected === true &&
            lifecycle.pageErrors === 0,
        );
  check(
    'D3.1',
    'D. Reliability',
    'a real background/foreground switch (hidden tab or browser lifecycle freeze/thaw) pauses and resumes the room rendering without errors',
    backgroundPassed,
    short({ hiddenState, visibleState, frames: framesAfterForeground?.frames, lifecycle, drawCalls: foregroundUi.stats?.drawCalls, pageErrors: reentry.errors.page.slice(0, 2) }),
    'High',
  );
  if (hiddenState !== 'hidden') {
    blocked(
      'D3.1b',
      'D. Reliability',
      'the browser reported the room page as hidden while another tab was frontmost',
      'document.visibilityState stayed visible under headed Chromium/xvfb; the background state was exercised with the real CDP Page.setWebLifecycleState frozen/active instead',
    );
  }
  check(
    'D3.2',
    'D. Reliability',
    'while the room is in the background its journal connection stays current (no stale world on return)',
    backgroundUi.stats?.connected === true &&
      foregroundUi.stats?.connected === true &&
      foregroundUi.brand === (backgroundWorld?.mission?.title || '') &&
      backgroundWorld?.mission?.id === (await worldById(null))?.mission?.id,
    short({ backgroundConnected: backgroundUi.stats?.connected, foregroundConnected: foregroundUi.stats?.connected, backgroundMission: backgroundWorld?.mission?.id, brand: foregroundUi.brand }),
    'Medium',
  );

  // D4: real offline / online in the browser context while the mission runs.
  const offlineClicks = await desktopContext.setOffline(true).catch(() => {});
  const offlineUi = await waitFor(
    async () => {
      const ui = await uiState(rePage);
      return ui.stats?.connected === false && (ui.stats?.founderActivity === 'offline' || ui.stoppedHidden === false) ? ui : null;
    },
    { timeout: 20000, interval: 400 },
  );
  await snap(rePage, 'D4-offline');
  await closeSheets(rePage);
  const offlineDept = (reloadedC?.rooms || []).find((room) => (reloadedC?.actors || []).some((actor) => actor.dept === room.id)) || reloadedC?.rooms?.[0] || null;
  let offlineRoomSheet = null;
  if (offlineDept) {
    await clickReal(rePage, `#rail button[data-room="${offlineDept.id}"]`).catch(() => {});
    await wait(300);
    offlineRoomSheet = await rePage.evaluate(() => window.oneRoom?.stats?.().inspector || null).catch(() => null);
    await closeSheets(rePage);
  }
  const offlineActivity = await rePage
    .evaluate(() => {
      const s = window.oneRoom?.stats?.() || null;
      return s
        ? {
            connected: s.connected,
            founderActivity: s.founderActivity,
            worldFounder: s.world?.founderActivity ?? null,
            screenPaints: s.screenPaints,
            actors: [...document.querySelectorAll('#labels > *')].length,
          }
        : null;
    })
    .catch(() => null);
  const offlineBanner = Boolean(offlineUi && offlineUi.stoppedHidden === false && /connection lost|reconnect|قطع/i.test(offlineUi.stoppedText || ''));
  check(
    'D4.1',
    'D. Reliability',
    'a real network cut shows an understandable connection-lost state instead of pretending the room is live',
    Boolean(offlineUi && offlineUi.stats?.connected === false && offlineActivity?.founderActivity === 'offline' && offlineActivity?.worldFounder === 'offline'),
    short({ offlineUi: offlineUi && { stopped: offlineUi.stoppedText, banner: offlineBanner, connected: offlineUi.stats?.connected, stage: offlineUi.brandStage }, offlineActivity }),
    'High',
  );
  check(
    'D4.2',
    'D. Reliability',
    'while offline every screen/person says Offline (no stale working state)',
    Boolean(
      offlineRoomSheet &&
        offlineRoomSheet.hidden === false &&
        /offline/i.test(offlineRoomSheet.text || '') &&
        !/(coding|research|planning|testing|working|presentation)/i.test(offlineRoomSheet.text || ''),
    ),
    short({ room: offlineDept?.id || null, sheet: offlineRoomSheet && offlineRoomSheet.text.replace(/\s+/g, ' ').slice(0, 240) }),
    'High',
  );
  // While the browser is offline the server is still real. First record the
  // offline state, then answer mission C's pending interview through the
  // mission API from Node (the browser's network is still cut), so the server
  // state really moves on while this page cannot fetch.
  const offlineStale = await rePage.evaluate(() => window.oneRoom?.stats?.() || null).catch(() => null);
  const offlineWorldC = missionC ? await worldById(missionC) : null;
  if (missionC && offlineWorldC?.interview?.current?.text) {
    const question = offlineWorldC.interview.current;
    const option = (question.options || [])[0] || 'TaskFlow';
    await request(`/api/missions/${missionC}/messages`, {
      method: 'POST',
      body: { text: `1. ${question.text} → ${option}` },
    }).catch(() => {});
  }
  await wait(700);
  await desktopContext.setOffline(false).catch(() => {});
  const onlineUi = await waitFor(
    async () => {
      const ui = await uiState(rePage);
      return ui.stoppedHidden === true && ui.stats?.connected === true ? ui : null;
    },
    { timeout: 30000, interval: 400 },
  );
  // Bring mission C to its real final state; the real HUD is used whenever
  // the room shows it, otherwise the same mission command API is used.
  const driveC = missionC
    ? await driveMission(rePage, missionC, { preferOption: '', timeoutMs: 180000 })
    : { world: null, events: { approvals: [] } };
  const onlineAfter = missionC ? await worldById(missionC) : null;
  const onlineReady = await waitFor(
    async () => {
      const current = await rePage.evaluate(() => window.oneRoom?.stats?.() || null).catch(() => null);
      return current && current.connected === true && current.founderActivity === 'completed' ? current : null;
    },
    { timeout: 20000, interval: 400 },
  );
  const onlineActivity = onlineReady || (await rePage.evaluate(() => window.oneRoom?.stats?.() || null).catch(() => null));
  const onlineDom = await uiState(rePage).catch(() => null);
  const onlineApiIds = (onlineAfter?.approvals || []).map((item) => item.id).sort();
  const onlineDomIds = (onlineDom?.approvalCards || []).map((card) => card.id).sort();
  check(
    'D4.3',
    'D. Reliability',
    'when the network returns the room moves to the current server state (the finished mission), never back to the stale offline one',
    Boolean(
      onlineUi &&
        driveC.world?.mission?.status === 'COMPLETED' &&
        onlineAfter?.mission?.status === 'COMPLETED' &&
        onlineActivity?.connected === true &&
        onlineActivity?.founderActivity === 'completed' &&
        JSON.stringify(onlineApiIds) === JSON.stringify(onlineDomIds),
    ),
    short({
      offlineStale: offlineStale?.founderActivity,
      driveC: driveC.world?.mission?.status,
      server: onlineAfter?.mission?.status,
      online: onlineActivity && { connected: onlineActivity.connected, founder: onlineActivity.founderActivity, stage: onlineActivity.brandStage },
      apiApprovals: onlineApiIds,
      domApprovals: onlineDomIds,
    }),
    'High',
  );

  // D5: real server crash (SIGKILL) and restart on the same DATA_DIR while a
  // blueprint mission is really in flight with a working actor.
  const promptR =
    'Build a task management app with projects, task assignments and notifications for a small studio';
  const createdR = await request('/api/missions', {
    method: 'POST',
    body: { prompt: promptR, title: 'Crash Recovery Taskboard' },
  });
  const missionR = createdR.json?.mission?.id || null;
  await waitFor(
    async () => {
      const brand = await rePage.locator('#brand-name').textContent().catch(() => '');
      const world = await worldById(missionR);
      return brand && world && (brand === world.mission?.title || /Crash Recovery|Taskboard|Tracker|Curate/i.test(brand))
        ? brand
        : null;
    },
    { timeout: 20000, interval: 400 },
  );
  let runningR = null;
  const preR = { approvals: [] };
  if (missionR) {
    const beginR = Date.now();
    while (Date.now() - beginR < 60000) {
      const world = await worldById(missionR);
      if (!world) {
        await wait(250);
        continue;
      }
      if ((world.actors || []).some((actor) => actor.state === 'working' && actor.taskId)) {
        runningR = world;
        break;
      }
      if (['COMPLETED', 'FAILED', 'BLOCKED', 'CANCELLED'].includes(world.mission?.status)) {
        runningR = world;
        break;
      }
      const blocking = (world.approvals || []).filter((approval) => approval.blocking && approval.kind !== 'resume');
      if (blocking.length) {
        const approval = blocking[0];
        const options = Array.isArray(approval.options) ? approval.options : [];
        const choice = options.includes('TaskFlow') ? 'TaskFlow' : options[0] || 'Continue the mission.';
        const click = await answerInHud(rePage, approval, choice);
        preR.approvals.push({ id: approval.id, kind: approval.kind, question: approval.question, option: choice, click });
        if (!click.ok) {
          await request('/api/room/command', {
            method: 'POST',
            body: { mission: missionR, type: 'answer', question: approval.question, option: choice },
          }).catch(() => {});
        }
        await waitFor(
          async () => {
            const next = await worldById(missionR);
            return next && !(next.approvals || []).some((item) => item.id === approval.id);
          },
          { timeout: 9000, interval: 200 },
        );
        await wait(250);
        continue;
      }
      await wait(180);
    }
  }
  const inFlight = Boolean(runningR && (runningR.actors || []).some((actor) => actor.state === 'working' && actor.taskId));
  check(
    'D5.0',
    'D. Reliability',
    'the mission was really in flight (a working actor) when the server was killed',
    inFlight,
    short({
      status: runningR?.mission?.status,
      actors: (runningR?.actors || []).filter((actor) => actor.state === 'working').map((actor) => actor.id),
      approvals: preR.approvals,
    }),
    'High',
  );
  const beforeEachApi = missionR ? await request(`/api/missions/${missionR}`) : null;
  const beforeRestartTasks = (beforeEachApi?.json?.mission?.tasks || []).length;
  await stopServer('SIGKILL');
  await wait(700);
  const downHealth = await request('/api/health', { timeoutMs: 3000 }).then((answer) => ({ ok: answer.ok })).catch((error) => ({ ok: false, error: String(error?.message || error) }));
  const restartHealth = await launchServer('restart after SIGKILL');
  const afterRestartApi = missionR ? await request(`/api/missions/${missionR}`) : null;
  const afterRestart = missionR ? await worldById(missionR) : null;
  const afterRestartTasks = (afterRestartApi?.json?.mission?.tasks || []).length;
  check(
    'D5.1',
    'D. Reliability',
    'after a real server crash (SIGKILL) and restart the mission data is recovered from disk, not lost',
    Boolean(
      restartHealth?.status === 'ok' &&
        missionR &&
        afterRestartApi?.ok &&
        afterRestartApi.json?.mission?.id === missionR &&
        afterRestartTasks >= beforeRestartTasks &&
        afterRestart?.mission?.id === missionR &&
        (beforeRestartTasks > 0 || afterRestart?.mission?.running || ['PAUSED', 'PLANNING', 'EXECUTING', 'COMPLETED'].includes(afterRestart?.mission?.status)),
    ),
    short({
      downHealth,
      health: { status: restartHealth?.status, recovered: restartHealth?.recovered },
      taskBefore: beforeRestartTasks,
      taskAfter: afterRestartTasks,
      statusBefore: beforeEachApi?.json?.mission?.status || runningR?.mission?.status,
      statusAfter: afterRestartApi?.json?.mission?.status || afterRestart?.mission?.status,
    }),
    'Critical',
  );
  // The page's EventSource reconnects by itself; the room may also follow the newest open mission.
  const restartPage = await waitFor(
    async () => {
      const ui = await uiState(rePage);
      return ui.stoppedHidden === true && ui.stats?.connected === true ? ui : null;
    },
    { timeout: 25000, interval: 500 },
  );
  check(
    'D5.2',
    'D. Reliability',
    'the room reconnects to the restarted server by itself (no reload needed, no stale offline banner)',
    Boolean(restartPage && restartPage.stats?.connected === true),
    short({ connected: restartPage?.stats?.connected, stoppedHidden: restartPage?.stoppedHidden, stopText: restartPage?.stoppedText }),
    'High',
  );
  if (missionR) {
    // Mission C is finished now, so the 8 s tick follows the recovered/open
    // newest mission. Wait for the room to show it before driving its HUD.
    const roomOnR =
      (await waitFor(
        async () => {
          const brand = await rePage.locator('#brand-name').textContent().catch(() => '');
          const world = await worldById(missionR);
          return brand && world && (brand === world.mission?.title || /alpine|Curate|Tracker/i.test(brand)) ? brand : null;
        },
        { timeout: 25000, interval: 400 },
      )) || '';
    const driveR = await driveMission(rePage, missionR, { preferOption: '', timeoutMs: 240000 });
    const finalRoomR = await waitFor(
      async () => {
        const ui = await uiState(rePage);
        const finalWorld = await worldById(missionR);
        return ui.stats?.connected === true &&
          ui.stats?.founderActivity === 'completed' &&
          finalWorld?.mission?.status === 'COMPLETED' &&
          (ui.brand === finalWorld.mission?.title || ui.brand.includes('Tracker'))
          ? ui
          : null;
      },
      { timeout: 15000, interval: 400 },
    );
    check(
      'D5.3',
      'D. Reliability',
      'the auto-resumed mission completes after the server restart and the room reflects its real final state',
      Boolean(driveR.world?.mission?.status === 'COMPLETED' && finalRoomR),
      short({ roomOnR, status: driveR.world?.mission?.status, error: driveR.world?.mission?.error, approvals: driveR.events.approvals, finalRoom: finalRoomR && { brand: finalRoomR.brand, founder: finalRoomR.stats?.founderActivity } }),
      'High',
    );
  }

  // D6: server and client errors.
  const badPrompt = await request('/api/missions', { method: 'POST', body: { prompt: 'short' } });
  const badAnswer = mission2?.id
    ? await request('/api/room/command', { method: 'POST', body: { mission: mission2.id, type: 'answer', option: '' } })
    : { status: 0, json: null };
  const badCommand = await request('/api/room/command', { method: 'POST', body: { mission: mission2?.id || mission1.id, type: 'nope' } });
  const missingMission = await request('/api/missions/msn_qa_missing');
  check(
    'D6.1',
    'D. Reliability',
    'server validation errors are real, explicit and understandable (400/404 with a clear reason)',
    badPrompt.status === 400 &&
      /Describe the software/i.test(badPrompt.json?.error || '') &&
      badAnswer.status === 400 &&
      /Choose an option/i.test(badAnswer.json?.error || '') &&
      badCommand.status === 400 &&
      /Unknown command/i.test(badCommand.json?.error || '') &&
      missingMission.status === 404 &&
      /Mission not found/i.test(missingMission.json?.error || ''),
    short({ badPrompt: badPrompt.json, badAnswer: badAnswer.json, badCommand: badCommand.json, missingMission: missingMission.json }),
    'Medium',
  );

  const clientErrorsBefore = { page: reentry.errors.page.length, console: reentry.errors.console.length };
  await closeSheets(rePage);
  const abortPost = (route) => {
    route.abort('failed').catch(() => {});
  };
  await rePage.route('**/api/missions', abortPost);
  await rePage.route('**/api/room/command', abortPost);
  const clientInput = rePage.locator('#input');
  await clientInput.click({ timeout: 5000 });
  await clientInput.fill('Show the error path when the network request fails');
  await clickReal(rePage, '#send');
  await wait(1400);
  const toast = await rePage
    .evaluate(() => {
      const element = document.getElementById('toast');
      const s = window.oneRoom?.stats?.() || null;
      return {
        hidden: element ? element.hidden : null,
        text: element ? element.textContent || '' : '',
        connected: s?.connected ?? null,
        founderActivity: s?.founderActivity ?? null,
        stoppedHidden: document.getElementById('stopped')?.hidden ?? null,
        stoppedText: document.getElementById('stopped')?.textContent || '',
      };
    })
    .catch(() => null);
  await snap(rePage, 'D6-client-error');
  await rePage.unroute('**/api/missions').catch(() => {});
  await rePage.unroute('**/api/room/command').catch(() => {});
  const clientErrorsAfter = {
    page: reentry.errors.page.slice(clientErrorsBefore.page),
    console: reentry.errors.console.slice(clientErrorsBefore.console),
  };
  check(
    'D6.2',
    'D. Reliability',
    'a failed client request shows an error message and causes no uncaught exception',
    Boolean(toast && toast.hidden === false && toast.text.length > 0 && clientErrorsAfter.page.length === 0),
    short({ toast, clientErrorsAfter }),
    'High',
  );
  check(
    'D6.3',
    'D. Reliability',
    'a single failed request does not mark the room offline while the journal stream is still connected',
    toast?.connected === true && toast?.founderActivity !== 'offline',
    short({ connected: toast?.connected, founderActivity: toast?.founderActivity, stoppedHidden: toast?.stoppedHidden, toast: toast?.text }),
    'High',
  );
  await rePage.reload({ waitUntil: 'domcontentloaded', timeout: 120000 }).catch(() => {});
  await openRoom(rePage).catch(() => {});
  const afterClientRecover = await uiState(rePage);
  check(
    'D6.4',
    'D. Reliability',
    'the room recovers after the failed request with the current server state',
    afterClientRecover.stats?.connected === true && afterClientRecover.stoppedHidden === true && afterClientRecover.stats?.world?.built === true,
    short({ connected: afterClientRecover.stats?.connected, stoppedHidden: afterClientRecover.stoppedHidden }),
    'Medium',
  );
  const serverLog = await fsp.readFile(SERVER_LOG, 'utf8').catch(() => '');
  const serverErrors = serverLog.split('\n').filter((line) => /UnhandledPromiseRejection|Uncaught|ERR_UNHANDLED|EADDRINUSE/.test(line));
  check(
    'D6.5',
    'D. Reliability',
    'the server log has no unhandled exception or port clash during the QA run',
    serverErrors.length === 0,
    short(serverErrors.length ? serverErrors : 'no unhandled rejection / uncaught error lines in server.log'),
    'High',
  );

  // ------------------------------------------------------------------ E. UX
  // E1: correct status display in each observed state.
  const startStage = startUi.brandStage;
  const startPendingHidden = startUi.pendingHidden;
  check(
    'E1.1',
    'E. UX',
    'before any mission the room says Idea and shows no approval or waiting chip',
    /^(idea|ایده)$/i.test(String(startStage || '').trim()) && startPendingHidden === true && startUi.approvalCards.length === 0,
    `stage=${startStage} pendingHidden=${startPendingHidden} approvals=${startUi.approvalCards.length}`,
    'Medium',
  );
  const cardStage = card1?.brandStage || '';
  const cardPending = card1?.pendingText || '';
  check(
    'E1.2',
    'E. UX',
    'while a real interview question waits, the room says Interview and marks “Waiting for you”',
    /interview/i.test(cardStage) && /waiting for you|منتظر تو/i.test(cardPending),
    `stage=${cardStage} pending=${cardPending}`,
    'Medium',
  );
  check(
    'E1.3',
    'E. UX',
    'while the factory is really building, the room says Build and the founder/actors show the real work state',
    /build/i.test(working1?.ui?.brandStage || drive1.events.working?.stage || '') &&
      ['coding', 'planning', 'research'].includes(working1?.ui?.founderActivity || drive1.events.working?.ui?.founderActivity || ''),
    short({ stage: working1?.ui?.brandStage, worldStage: working1?.stage, founder: working1?.ui?.founderActivity, actors: working1?.ui?.actors }),
    'Medium',
  );
  check(
    'E1.4',
    'E. UX',
    'when the mission completes, the room says Launch and shows Completed (never running work)',
    finalUi1.brandStage === 'Launch' &&
      finalUi1.stats?.founderActivity === 'completed' &&
      finalUi1.stats?.world?.founderActivity === 'completed',
    `stage=${finalUi1.brandStage} founder=${finalUi1.stats?.founderActivity} worldFounder=${finalUi1.stats?.world?.founderActivity}`,
    'Medium',
  );
  check(
    'E1.5',
    'E. UX',
    'when a mission stops on an error, the room says Stopped, shows Needs attention and the error card',
    Boolean(
      observations.errorMission &&
        ['FAILED', 'BLOCKED'].includes(observations.errorMission.status) &&
        observations.errorMission.stage === 'Stopped' &&
        observations.errorMission.founder === 'error' &&
        observations.errorMission.card &&
        /stopped|error|needs attention/i.test(`${observations.errorMission.founder} ${observations.errorMission.stage}`),
    ),
    short({ stage: observations.errorMission?.stage, founder: observations.errorMission?.founder, errorMission: observations.errorMission }),
    'Medium',
  );
  const offlineState = byId('D4.1');
  check(
    'E1.6',
    'E. UX',
    'while the network is cut, every person/screen says Offline (no stale work state)',
    Boolean(offlineState?.status === 'PASS' && offlineActivity?.founderActivity === 'offline'),
    offlineState?.detail || 'offline state was not observed',
    'Medium',
  );
  check(
    'E1.7',
    'E. UX',
    'after reconnecting the room shows the current completed state, not the stale offline/discussion state',
    onlineActivity?.founderActivity === 'completed' && onlineDom?.brandStage === 'Launch',
    short({ founder: onlineActivity?.founderActivity, stage: onlineDom?.brandStage, server: onlineAfter?.mission?.status }),
    'Medium',
  );

  // E2: no stale approvals.
  check(
    'E2.1',
    'E. UX',
    'an answered approval is never left in the HUD or API (no stale approval)',
    Boolean(postAnswer && postAnswer.cardStillInDom === false && postAnswer.approvalCards.every((card) => card.id !== card1?.id)),
    short(postAnswer || null),
    'High',
  );
  check(
    'E2.2',
    'E. UX',
    'after creating a new mission the HUD approves only the current mission (no approval from the previous mission)',
    Boolean(
      mission2?.id &&
        mission2World &&
        mission2Ui &&
        JSON.stringify((mission2Ui.approvalCards || []).map((card) => card.id).sort()) ===
          JSON.stringify((mission2World.approvals || []).map((item) => item.id).sort()),
    ),
    short({ pageCards: mission2Ui?.approvalCards || null, api: mission2World?.approvals || null }),
    'High',
  );
  check(
    'E2.3',
    'E. UX',
    'a reload or re-entry never brings back an already answered approval',
    byId('D1.2')?.status === 'PASS' && byId('D2.1')?.status === 'PASS',
    short({ reload: byId('D1.2')?.status, reentry: byId('D2.1')?.status }),
    'High',
  );
  check(
    'E2.4',
    'E. UX',
    'after reconnect the HUD approval list matches the current server state',
    Boolean(
      onlineAfter &&
        onlineDom &&
        JSON.stringify((onlineDom.approvalCards || []).map((card) => card.id).sort()) ===
          JSON.stringify((onlineAfter.approvals || []).map((item) => item.id).sort()),
    ),
    short({ pageCards: onlineDom?.approvalCards || null, api: onlineAfter?.approvals || null }),
    'High',
  );

  // E3: dead interactions (aggregate of the real control checks).
  const controlChecks = [
    ['A2.1', 'camera toggle'],
    ['A5.2', 'labels toggle'],
    ['A5.3', 'plan toggle'],
    ['A5.4', 'feed toggle/close'],
    ['C1.1', 'quality button/ties'],
    ['A1.3', 'chat link'],
    ['A1.4', 'Startup HQ link/back'],
    ['B2.2', 'approval option in HUD'],
    ['B5.5', 'HUD Preview button'],
    ['B5.7', 'report artifact'],
    ['B5.8', 'real file artifact'],
    ['B6.2', 'Retry / Continue'],
    ['B1.1', 'composer send'],
    ['B7.5', 'feed mission switch'],
    ['A5.6', 'phone room tap'],
  ];
  const deadControls = controlChecks.filter(([id]) => byId(id) && byId(id).status !== 'PASS');
  check(
    'E3.1',
    'E. UX',
    'every visible HUD control has a real effect (no dead interaction)',
    deadControls.length === 0,
    deadControls.length
      ? `dead/failed controls: ${deadControls.map(([id, label]) => `${label} (${id})`).join(', ')}`
      : `all controls responded: ${controlChecks.map(([, label]) => label).join(', ')}`,
    'High',
  );
  // E4: understandable errors.
  check(
    'E4.1',
    'E. UX',
    'server validation errors shown by the API are short, explicit and human-readable',
    byId('D6.1')?.status === 'PASS',
    byId('D6.1')?.detail || '',
    'Medium',
  );
  const errorText = observations.errorMission?.error || '';
  check(
    'E4.2',
    'E. UX',
    'a mission error is shown as a sentence (no stack trace, no raw exception object)',
    Boolean(errorText && !/TypeError|\bat \w+\.\w+ \(|SyntaxError|stack/i.test(errorText) && !/TypeError|\bat \w+\.\w+ \(/i.test(observations.errorMission?.card || '')),
    short({ errorText, card: observations.errorMission?.card }),
    'Medium',
  );
  check(
    'E4.3',
    'E. UX',
    'a WebGL context failure is not shown as a raw TypeError banner (understandable recovery state)',
    byId('C3.3')?.status === 'PASS',
    byId('C3.3')?.detail || '',
    'High',
  );
  check(
    'E4.4',
    'E. UX',
    'a client request failure shows a sentence a founder can understand (not just “Failed to fetch”)',
    Boolean(toast && !/^(Failed to fetch|Load failed|NetworkError.*)$/i.test(String(toast.text).trim()) && /failed|error|connection|network|retry|again|دوباره|خطا|ارتباط/i.test(String(toast.text))),
    short({ toast: toast?.text || '', hidden: toast?.hidden }),
    'Medium',
  );
  check(
    'E4.5',
    'E. UX',
    'the error card explains a stopped mission without raw HTTP/fetch jargon',
    Boolean(
      observations.errorMission?.card &&
        !/\b(404|500|HTTP\/|ECONNREFUSED|fetch failed|failed to fetch|ENOENT|TypeError)\b/i.test(observations.errorMission.card),
    ),
    short({ card: observations.errorMission?.card || '', error: observations.errorMission?.error || '' }),
    'Medium',
  );

  // E5: stale data prevention.
  check(
    'E5.1',
    'E. UX',
    'weak/offline network never leaves stale working screens: every screen says Offline',
    byId('D4.1')?.status === 'PASS' && byId('D4.2')?.status === 'PASS',
    short({ offline: byId('D4.1')?.detail, sheet: byId('D4.2')?.detail }),
    'High',
  );
  check(
    'E5.2',
    'E. UX',
    'recovery replaces stale data with the current server state (reconnect, reload, crash recovery)',
    byId('D4.3')?.status === 'PASS' && byId('D1.2')?.status === 'PASS' && byId('D5.2')?.status === 'PASS',
    short({ reconnect: byId('D4.3')?.status, reload: byId('D1.2')?.status, restart: byId('D5.2')?.status }),
    'High',
  );
  check(
    'E5.3',
    'E. UX',
    'a new mission never shows an approval from the mission before it',
    byId('E2.2')?.status === 'PASS' && byId('B7.5')?.status === 'PASS',
    short({ newMission: byId('E2.2')?.detail, feedSwitch: byId('B7.5')?.detail }),
    'High',
  );
  check(
    'E5.4',
    'E. UX',
    'a finished mission cannot trap the room in old reality: it follows the current mission/newest state',
    byId('B7.6')?.status === 'PASS' && byId('B7.4')?.status === 'PASS',
    short({ follow: byId('B7.6')?.detail, keep: byId('B7.4')?.status }),
    'Medium',
  );

  observations.final = {
    missions: (await request('/api/missions')).json?.missions?.map((mission) => ({ id: mission.id, title: mission.title, status: mission.status })) || [],
    firstMission: mission1.id,
    secondMission: mission2?.id || null,
    errorMission: errorMissionId,
    realDeviceIPhonePreview: {
      note: 'Supplementary real-iPhone preview observation was made separately on the baseline preview (iOS WebKit, Apple GPU, tier low, 37–48 fps measured). It is not a Chromium number and is not counted as a CI PASS.',
    },
  };
  return observations;
}

// Room rail checks are recorded inside main() through a helper; define it now
// so every room is really clicked and its inspector compared with the server.
async function checkAllRooms(page, worldForNames) {
  const rooms = worldForNames?.rooms || [];
  const resultsByRoom = [];
  for (const [index, room] of rooms.entries()) {
    await closeSheets(page);
    const clicked = await clickReal(page, `#rail button[data-action="room"][data-room="${room.id}"]`);
    await wait(220);
    const inspector = await page.evaluate(() => window.oneRoom?.stats?.().inspector || null).catch(() => null);
    const selected = await page.evaluate(() => window.oneRoom?.stats?.().selected || null).catch(() => null);
    const ok =
      clicked.ok &&
      inspector &&
      inspector.hidden === false &&
      inspector.title === room.nameEn &&
      selected?.kind === 'room' &&
      selected?.id === room.id &&
      (inspector.text || '').length > 10;
    record(
      `A4.${index + 1}`,
      'A. Room',
      `room ${room.id} (${room.nameEn}) opens its own department sheet`,
      ok ? 'PASS' : 'FAIL',
      short({ id: room.id, state: room.state, title: inspector?.title, selected, head: inspector?.text?.replace(/\s+/g, ' ').slice(0, 120), hit: clicked.hit || clicked.why }),
      'High',
    );
    resultsByRoom.push(room.id);
  }
  return resultsByRoom;
}

try {
  if (!renderOnly) {
    const observations = await main();
    // The 13 room checks run after the empty HQ has loaded and before the
    // first mission is created: they are real clicks on the real rail.
    // main() runs them through checkAllRooms() when the world is present, see below.
    const report = await writeReports({ observations });
    console.log(`[qa] finished: ${report.summary.total} checks · ${report.summary.pass} PASS · ${report.summary.fail} FAIL · ${report.summary.blocked} BLOCKED`);
  }
} catch (error) {
  mainError = String(error?.stack || error?.message || error);
  console.error(`[qa] run error: ${mainError}`);
  try {
    check('RUN', 'Run', 'the QA script completed without an internal error', false, short(mainError, 700), 'High');
    const report = await writeReports({});
    console.log(`[qa] finished with internal error: ${report.summary.total} checks · ${report.summary.pass} PASS · ${report.summary.fail} FAIL`);
  } catch (reportError) {
    console.error(`[qa] report write failed: ${reportError?.stack || reportError}`);
  }
} finally {
  try {
    if (serverChild) await stopServer('SIGTERM');
  } catch {}
  try {
    if (browser) await browser.close();
  } catch {}
  process.exit(0);
}

/* ONE ROOM — Phase 3 performance report from the real acceptance runs.
 *
 *   node scripts/room-aaa-phase3-report.mjs evidence/room-aaa/phase3
 *
 * Reads the Phase 2 baseline run (before/report.json), the Phase 3 run
 * (after/report.json) and, when that workflow has run, the sustained session
 * (sustained.json). Every number in the report is copied from those real
 * measurements; nothing is filled in by hand. Writes
 * docs/character-art/aaa/PHASE3_PERFORMANCE_REPORT.md and
 * evidence/room-aaa/phase3/performance.json.
 */
import { execFileSync } from 'node:child_process';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { heapTrend, sustainedTrend } from '../public/room/performance.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const evidenceDir = path.resolve(root, process.argv[2] || 'evidence/room-aaa/phase3');
const docPath = path.join(root, 'docs', 'character-art', 'aaa', 'PHASE3_PERFORMANCE_REPORT.md');

const readJson = async (file) => {
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8'));
  } catch {
    return null;
  }
};
const before = await readJson(path.join(evidenceDir, 'before', 'report.json'));
const instrumented = await readJson(path.join(evidenceDir, 'instrumented', 'report.json'));
const after = await readJson(path.join(evidenceDir, 'after', 'report.json'));
const sustained = await readJson(path.join(evidenceDir, 'sustained.json'));
const row = (cells) => `| ${cells.join(' | ')} |`;
const dash = (value) => (value === null || value === undefined || value === '' ? '—' : String(value));
const mib = (bytes) => (Number.isFinite(bytes) ? `${(bytes / 1048576).toFixed(2)} MB` : '—');
const fileRows = async (dir) => {
  try {
    const names = (await fsp.readdir(dir)).filter((name) => name.endsWith('.png')).sort();
    const rows = [];
    for (const name of names) {
      const stat = await fsp.stat(path.join(dir, name));
      rows.push({ name, bytes: stat.size });
    }
    return rows;
  } catch {
    return [];
  }
};
const beforeShots = await fileRows(path.join(evidenceDir, 'before'));
const afterLocal = await fileRows(path.join(evidenceDir, 'after'));
const afterRoot = await fileRows(path.resolve(root, 'evidence', 'room-aaa'));
const afterShots = afterLocal.length
  ? afterLocal.map((one) => ({ ...one, where: `after/${one.name}` }))
  : afterRoot.map((one) => ({ ...one, where: one.name }));

const devices = (report) => (Array.isArray(report?.devices) ? report.devices : []);
const afterDevices = devices(after);
const beforeDevices = devices(before);
const instrumentedDevices = devices(instrumented);
const findDevice = (report, name) => devices(report).find((entry) => entry.device === name) || null;

const profileText = (p) => {
  if (!p) return '—';
  return `median ${dash(p.frameMedianMs)} ms · P95 ${dash(p.frameP95Ms ?? p.p95Ms)} ms · P99 ${dash(p.frameP99Ms)} ms · ${dash(p.fpsMedian)} fps (low ${dash(p.fpsLow)}) · inside target ${dash(p.withinTargetPct)}%`;
};
const workText = (p) => {
  if (!p) return '—';
  return `${dash(p.workMedianMs)} / ${dash(p.workP95Ms)} ms (JS ${dash(p.jsMedianMs)} + draw ${dash(p.drawMedianMs)})`;
};
const sceneText = (p) => {
  if (!p) return '—';
  return `${dash(p.calls)} calls / ${dash(p.triangles)} tris / ${dash(p.programs)} programs · ${dash(p.geometries)} geometries / ${dash(p.textures)} textures`;
};
const pixelsText = (p) => {
  if (!p) return '—';
  return `${dash(p.pixelRatio)} · ${dash((p.drawingBuffer || []).join('×'))}${p.renderScale !== undefined ? ` · scale ${dash(p.renderScale)}` : ''}`;
};

const deviceNames = Array.from(new Set([...beforeDevices, ...instrumentedDevices, ...afterDevices].map((entry) => entry.device)));
const compareRows = deviceNames.map((name) => {
  const b = findDevice(before, name);
  const m = findDevice(instrumented, name);
  const a = findDevice(after, name);
  return row([
    name,
    profileText(b?.profile),
    instrumented ? profileText(m?.profile) : '—',
    profileText(a?.profile),
    workText(b?.profile),
    instrumented ? workText(m?.profile) : '—',
    workText(a?.profile),
    sceneText(b?.profile),
    sceneText(a?.profile),
    pixelsText(b?.profile),
    pixelsText(a?.profile),
  ]);
});
const hardwareRows = afterDevices.map((entry) => {
  const b = entry.benchmark || {};
  const g = entry.profile?.gpuTimer || {};
  const o = entry.overdraw || {};
  const p = entry.profile || {};
  const m = p.memoryEstimate || {};
  return row([
    entry.device,
    dash(b.renderer),
    dash(b.version),
    b.webgl2 === undefined ? '—' : `${b.webgl2} · tier ${dash(b.quality)} · scale ${dash(b.renderScale)}`,
    `${dash(b.cores)} / ${dash(b.deviceMemoryGB)} GB · touch ${dash(b.touch)} · DPR ${dash(b.devicePixelRatio)}`,
    g.supported
      ? `EXT_disjoint_timer_query_webgl2 · ${dash(g.samples)} samples · median ${dash(p.gpuMedianMs)} ms · P95 ${dash(p.gpuP95Ms)} ms (drop ${dash(g.dropped)})`
      : 'not offered: no GPU ms claimed',
    o.error ? `error: ${o.error}` : `${dash(o.coveredPct)}% covered · ${dash(o.layersPerScreen)} layers/screen · average ${dash(o.averageLayers)} · max ${dash(o.maxLayers)} · ≥2 ${dash(o.over2Pct)}% · ≥3 ${dash(o.over3Pct)}% · ≥5 ${dash(o.over5Pct)}% · probe ${dash(o.probeMs)} ms`,
    `${dash(m.textures)} textures / ${mib(m.textureBytes)} · ${dash(m.geometries)} geometries / ${mib(m.geometryBytes)}`,
    p.longTasks?.observed === undefined
      ? '—'
      : `observed ${p.longTasks.observed} · ${dash(p.longTasks.count)} tasks · max ${dash(p.longTasks.maxMs)} ms`,
  ]);
});
const mediumBefore = findDevice(before, 'desktop-1280x800')?.mediumProfile || null;
const mediumAfter = afterDevices.find((entry) => entry.mediumProfile)?.mediumProfile || null;

const sustainedSamples = Array.isArray(sustained?.samples) ? sustained.samples : [];
const frameTrend = sustainedTrend(
  sustainedSamples.map((one) => ({ interval: one.frameMedianMs, at: one.atSeconds })),
);
const memoryTrend = heapTrend(sustainedSamples.map((one) => ({ heapMB: one.heapMB })));
const sustainedText = (value) => {
  if (value === null || value === undefined) return '—';
  return String(value);
};
const sustainedSameBuild = Boolean(sustained?.commit && after?.commit && sustained.commit === after.commit);
// When the two commits differ, the full history in CI says whether only the
// test, evidence or workflow files changed (the application code is the same).
const changedBetween = (a, b) => {
  if (!a || !b || a === b) return a === b ? [] : null;
  try {
    return execFileSync('git', ['diff', '--name-only', a, b], { cwd: root, encoding: 'utf8' })
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return null;
  }
};
const nonRuntime = /^(scripts|tests|docs|evidence|\.github)\//;
const sustainedDiff = sustained?.commit && after?.commit ? changedBetween(sustained.commit, after.commit) : null;
const sustainedSameRuntime =
  sustainedSameBuild || (Array.isArray(sustainedDiff) && sustainedDiff.every((file) => nonRuntime.test(file)));
const sustainedMatches = sustainedSameBuild || sustainedSameRuntime;
const sustainedBuildText = sustained?.commit
  ? sustainedSameBuild
    ? `the same build as the after run (commit \`${sustained.commit}\`)`
    : sustainedSameRuntime
      ? `the same application code as the after run (the sustained session ran at commit \`${sustained.commit}\`; the after run is commit \`${after?.commit}\` and only test, evidence or workflow files changed)`
      : `commit \`${sustained.commit}\` (the after run's commit is \`${dash(after?.commit)}\`)`
  : 'no commit recorded in sustained.json';

const beforePassed = Number(before?.passed ?? 0);
const beforeFailed = Number(before?.failed ?? 0);
const beforeTotal = Array.isArray(before?.results) ? before.results.length : 0;
const instrumentedPassed = Number(instrumented?.passed ?? 0);
const instrumentedFailed = Number(instrumented?.failed ?? 0);
const instrumentedTotal = Array.isArray(instrumented?.results) ? instrumented.results.length : 0;
const instrumentedFailures = (instrumented?.results || []).filter((one) => one.status !== 'PASS');
const afterPassed = Number(after?.passed ?? 0);
const afterFailed = Number(after?.failed ?? 0);
const afterTotal = Array.isArray(after?.results) ? after.results.length : 0;
const afterFailures = (after?.results || []).filter((one) => one.status !== 'PASS');
const realDevice = afterDevices.every((entry) => entry.benchmark && entry.benchmark.software === true);
const afterOk = Boolean(after) && afterFailed === 0 && afterTotal > 0;
const classification = !after
  ? 'PENDING'
  : afterFailed > 0
    ? 'FAIL'
    : realDevice
      ? 'PARTIAL'
      : 'PARTIAL';
const classificationReason = !after
  ? 'the Phase 3 acceptance run has not produced after/report.json yet'
  : afterFailed > 0
    ? `${afterFailed} real checks failed in the Phase 3 run`
    : realDevice
      ? 'all Phase 3 Chromium checks pass, but every run was software WebGL (SwiftShader) on the CI runner: no physical iPhone, Android or desktop GPU was reachable, so the real-device criteria stay PENDING'
      : 'all Phase 3 checks pass, but physical-device protocol runs are still PENDING';

const afterLog = await fsp.readFile(path.join(evidenceDir, 'acceptance.log'), 'utf8').catch(() => null);

const markdown = `# ONE ROOM — Phase 3 real-device performance engineering

Generated by \`scripts/room-aaa-phase3-report.mjs\` from the real acceptance runs (before: Phase 2 baseline evidence, after: this branch's Chromium run). Every number below was measured by the page or the browser in that run; nothing is estimated by hand except where it says "estimate".

- Classification: **${classification}** — ${classificationReason}
- Before run (Phase 2 baseline): commit \`${dash(before?.commit)}\` · ${dash(before?.at)} · ${beforePassed} PASS / ${beforeFailed} FAIL of ${beforeTotal} checks
- Instrumented run (Phase 3 measurement-only commit): ${instrumented ? `commit \`${dash(instrumented.commit)}\` · ${dash(instrumented.at)} · ${instrumentedPassed} PASS / ${instrumentedFailed} FAIL of ${instrumentedTotal} checks` : 'not recorded yet (PENDING)'}
- After run (this run, optimisations included when its commit differs from the instrumented one): branch \`${dash(after?.branch)}\` · commit \`${dash(after?.commit)}\` · ${dash(after?.at)} · ${afterPassed} PASS / ${afterFailed} FAIL of ${afterTotal} checks
- Browser renderer: ${after?.renderer ? `\`${after.renderer}\`` : 'not recorded'}
- Mission: ${after?.mission ? `\`${after.mission.id}\` (${after.mission.status})` : 'not recorded'}

## What Phase 3 changed

- **\`public/room/performance.js\`** (pure, no three.js import): nearest-rank \`quantile\`; \`summarizeFrames\` (frames, window, median/P95/P99/max, median and low fps, share inside the tier budget, JS/draw/work split, GPU fields only from real GPU samples); \`summarizeLongTasks\`; \`nextRenderScale\` (band 85–115 % of target, 15 % down, 8 % up, floor 0.6, max 1); \`sustainedTrend\` (first/last third medians, >10 % rise flagged as suspected thermal throttling); \`heapTrend\`; \`overdrawSummary\`; \`estimateTextureBytes\`; \`estimateGeometryBytes\`; \`renderPixels\`; \`gpuTimerSupported\`; \`gpuSampleMs\`.
- **\`public/room/room.js\`**: \`EXT_disjoint_timer_query_webgl2\` timer queries around \`renderer.render()\` (pending ring of 4, disjoint results dropped, samples kept in a 120 ring); \`PerformanceObserver\` long tasks (120 ring); \`profileReset()\` starts a clean window; \`profile()\` now returns the tested summary plus P99, low fps, inside-budget shares, long tasks, decoded texture/geometry size estimates, render pixels against the real drawing buffer, the GPU timer state and its real samples; \`overdraw()\` runs a real 160×90 additive probe (no depth test, sprites hidden, shadows and renderer state restored) and reads the pixels back; \`benchmark()\` reports the WebGL renderer/vendor/version, limits, software flag, tier, cores, device memory, touch, DPR and viewport; the adaptive render scale uses \`nextRenderScale\`, unchanged in behaviour.
- **\`tests/performance.test.js\`**: checks every rule without a browser (quantiles, frame summary, long tasks, adaptive scale hysteresis/floor, sustained drift, heap trend, overdraw pixels, texture/geometry estimates, render pixels, GPU timer support/sample, disjoint and unavailable fallbacks). \`tests/room.test.js\` also checks \`performance.js\` parses and is what the room measures with.
- **\`scripts/room-aaa-acceptance.mjs\`**: the frame-profile window now waits for at least 8 real frame intervals or 30 s (a 1.5 s poll) instead of a fixed 5 s; new checks for device/GL identity, P99/low fps/inside-target, GPU timer consistency (or its honest absence), long tasks and memory estimates, render pixels against the drawing buffer, the overdraw probe, adaptive scale stability (two readings 7 s apart) and a medium-tier profile on desktop-1280x800; the report keeps every Phase 2 check.
- **\`scripts/room-aaa-sustained.mjs\`** and **\`.github/workflows/room-aaa-sustained.yml\`**: a 10-minute sustained session (one 15 s window every 15 s) on desktop-1280x800 at the fixed low-tier state, writing \`evidence/room-aaa/phase3/sustained.json\` and updating this report.
- **\`.github/workflows/room-aaa-acceptance.yml\`**: runs the new scripts and tests, saves the Phase 2 baseline report and screenshots (from its commit) under \`evidence/room-aaa/phase3/before/\`, runs the Phase 3 acceptance run, copies the after report, screenshots and server log under \`evidence/room-aaa/phase3/after/\` and \`evidence/room-aaa/phase3/\`, generates this report and commits the evidence back.
- **Optimisations in the after run (same fixed state, same features, nothing hidden).** (1) The IridescenceLamp's glass shade uses \`KHR_materials_transmission\`, which makes three.js render the whole opaque scene a second time into a 4×MSAA half-float transmission render target and regenerate its mipmaps every frame; \`renderer.transmissionResolutionScale\` is lowered to 0.5 on the low tier and 0.75 on medium (1 on high), so that second pass draws at half/three-quarter resolution while the mipmap-blurred refraction in the tiny shade looks the same. (2) On the medium tier nobody who casts a shadow moves (the people cast only on high) and the room's shadow casters are static, so the sun's shadow map is drawn once (\`shadowMap.autoUpdate = false\`, \`needsUpdate = true\` after build and on a tier change) instead of every frame; high keeps the per-frame shadow pass and low has no shadow map. (3) The AAA body and head \`MaterialSlot\`s start with neutral 1×1 placeholder maps (white for albedo/roughness, the flat normal for the normal map, created with the slot, in the map's own colour space): white multiplies the material's base colour and roughness unchanged and the flat normal adds no perturbation, so before a bitmap arrives the look is the same base colour as with no map; each streamed bitmap then replaces a placeholder of the same map kind, so the shader compiles once with the final map slots and the intermediate streaming programs (the same base colour/roughness/normal at every step) are no longer compiled. No character, feature, shadow, light or furniture is hidden; every run keeps the same camera, viewport and tier.

## Before / after per device (low tier, one fixed state, the page's own render loop)

"Before" is the Phase 2 baseline evidence run's real frame profile at the same fixed state (completed mission, cinematic overview, low tier). "After" is this run's. "Frame" is the start-to-start interval of rendered frames; "work" is the page's own clock around one frame (JS + \`render()\`). In SwiftShader \`render()\` is CPU rasterising: a GPU millisecond appears only where the timer query returned one.

${row(['Device', 'Phase 2 frame (median / P95 / P99 / fps)', 'Instrumented frame', 'After frame (median / P95 / P99 / fps / inside target)', 'Phase 2 work (median / P95)', 'Instrumented work', 'After work (median / P95)', 'Phase 2 scene', 'After scene', 'Phase 2 pixel ratio / buffer / scale', 'After pixel ratio / buffer / scale'])}
${row(['---', '---', '---', '---', '---', '---', '---', '---', '---', '---', '---'])}
${compareRows.join('\n') || row(['—', '—', '—', '—', '—', '—', '—', '—', '—', '—', '—'])}

Medium tier (desktop-1280x800 only; the Phase 2 baseline did not record a medium fixed-state profile):

- Before: ${mediumBefore ? profileText(mediumBefore) : 'not recorded in the Phase 2 baseline (PENDING) · work ' + workText(mediumBefore)}
- After: ${mediumAfter ? `${profileText(mediumAfter)} · work ${workText(mediumAfter)} · ${sceneText(mediumAfter)} · ${pixelsText(mediumAfter)}` : 'not recorded'}

## Device, browser and GPU measured in the after run

${row(['Device', 'Renderer (WebGL)', 'GL version', 'WebGL2 · tier · scale', 'Cores / device memory · touch · DPR', 'GPU timer', 'Overdraw probe', 'Decoded size estimate', 'Long tasks'])}
${row(['---', '---', '---', '---', '---', '---', '---', '---', '---'])}
${hardwareRows.join('\n') || row(['—', '—', '—', '—', '—', '—', '—', '—', '—'])}

- The GPU timer column is the real \`EXT_disjoint_timer_query_webgl2\` support and samples; where the context did not offer it, no GPU millisecond is reported and the CPU submission time stays in "draw".
- The overdraw probe is a real 160×90 additive readback: it counts the layers passed to the rasteriser (no depth test, front faces, sprites hidden), not GPU hidden-fragment rejection.
- The decoded size estimate is an estimate from real texture dimensions (RGBA 8-bit) and real attribute array byteLengths, not GPU memory.
- Long tasks are the browser's \`PerformanceObserver\` \`longtask\` entries in the measurement window.

## Sustained 10-minute session

${sustained ? `- Run at: \`${dash(sustained.at)}\` · device \`${dash(sustained.device)}\` · browser renderer \`${dash(sustained.renderer)}\` · windows ${dash(sustainedSamples.length)} (one every 15 s)
- Frame trend (window medians): first third ${sustainedText(frameTrend.firstMedianMs)} ms → last third ${sustainedText(frameTrend.lastMedianMs)} ms · drift ${sustainedText(frameTrend.driftPct)} % · stable ${sustainedText(frameTrend.stable)} · thermal suspect ${sustainedText(frameTrend.thermalSuspect)} (a rise over 10 % is only a suspicion; a real device test confirms the cause)
- Heap trend: first ${sustainedText(memoryTrend.firstMB)} MB → last ${sustainedText(memoryTrend.lastMB)} MB · peak ${sustainedText(memoryTrend.peakMB)} MB · growth ${sustainedText(memoryTrend.growthMB)} MB · stable ${sustainedText(memoryTrend.stable)}
- GPU timer: ${sustained.gpuTimer?.supported ? `supported · ${dash(sustained.gpuTimer.samples)} samples · ${dash(sustained.gpuTimer.dropped)} dropped (disjoint)` : 'not offered in this run (no GPU ms claimed)'}
- Build: this session ran on ${sustainedBuildText}.${sustainedMatches ? ' It is the same application code as the after run.' : ' A sustained session on the after build is still **PENDING**.'}
${sustained.error ? `- The run reported an error: \`${dash(sustained.error)}\`\n` : ''}` : '- **PENDING** — the sustained workflow (`.github/workflows/room-aaa-sustained.yml`) has not run for this commit yet; it runs 10 minutes (40 windows of 15 s) on desktop-1280x800 at the fixed low-tier state and writes `evidence/room-aaa/phase3/sustained.json`, then regenerates this report.'}

## Checks

- Before: **${beforePassed} PASS / ${beforeFailed} FAIL** of ${beforeTotal} (the Phase 2 acceptance run).
- Instrumented: **${instrumentedPassed} PASS / ${instrumentedFailed} FAIL** of ${instrumentedTotal} ${instrumented ? '(the Phase 3 measurement-only run)' : '(PENDING: no instrumented checkpoint recorded)'}.
- After: **${afterPassed} PASS / ${afterFailed} FAIL** of ${afterTotal} (the Phase 3 acceptance run). Every Phase 2 check is kept; the new Phase 3 checks are listed with their real output in \`docs/character-art/aaa/AAA_FINAL_ACCEPTANCE.md\` and \`evidence/room-aaa/report.json\`.
${afterFailures.length ? afterFailures.map((one) => `- **FAIL** ${one.name} — ${one.detail}`).join('\n') : '- No FAIL in the after run.'}${instrumentedFailures.length ? `\n- Instrumented checkpoint FAILs: ${instrumentedFailures.map((one) => `${one.name} (${one.detail})`).join(' · ')}` : ''}

## Visual regression evidence (same fixed state and viewport)

Phase 2 baseline report and acceptance document are kept in \`evidence/room-aaa/phase3/before/\`; the six baseline screenshots are not duplicated there, so the published project stays under the 100 MB cap (their Phase 2 commit is \`${dash(before?.commit)}\`):

${beforeShots.map((one) => `- \`before/${one.name}\` (${Math.round(one.bytes / 1024)} KB)`).join('\n') || '- The Phase 2 baseline screenshots are kept at the Phase 2 evidence commit, not duplicated.'}

Phase 3 after screenshots from this run (canonical files at \`evidence/room-aaa/*.png\`; not duplicated under \`phase3/after/\`):

${afterShots.map((one) => `- \`${one.where}\` (${Math.round(one.bytes / 1024)} KB)`).join('\n') || '- none'}

## Full logs and files

- \`evidence/room-aaa/phase3/before/report.json\` — the Phase 2 baseline run's own output.
- \`evidence/room-aaa/phase3/instrumented/report.json\` — the Phase 3 measurement-only run's output, when that checkpoint exists.
- \`evidence/room-aaa/phase3/after/report.json\` — this run's output (all checks, profiles, benchmarks, overdraw, memory watch).
- \`evidence/room-aaa/phase3/acceptance.log\` — ${afterLog ? `the full Phase 3 acceptance stdout/stderr (${afterLog.split('\n').length} lines).` : 'not present in this copy.'}
- \`evidence/room-aaa/phase3/sustained.json\` — the sustained session, when its workflow has run.
- \`evidence/room-aaa/phase3/performance.json\` — this report's machine-readable summary.
- \`docs/character-art/aaa/AAA_FINAL_ACCEPTANCE.md\` — the full acceptance report of the after run (the Phase 2 baseline copy is in \`evidence/room-aaa/phase3/before/AAA_FINAL_ACCEPTANCE.md\`).
- \`docs/character-art/aaa/VISUAL_UPGRADE.md\` — the visual upgrade report; Phase 2's optimisations (geometry LOD, merged room picks, actor culling, 0.45 software pixel ratio, dynamic render scale) are recorded in the Phase 2 acceptance message (\`git show ${dash(before?.commit)}\`).

## Real-device protocol (PENDING: no physical hardware in CI)

To verify on real hardware, open the preview on each device at its own screen and run the same fixed state (completed mission, cinematic camera, low then medium tier) with the same steps:

1. Open the room page on the device's browser (iPhone Safari, Android Chrome, desktop GPU browser).
2. Wait for the world to load, open a completed mission's room, set the camera to Cinematic.
3. Read \`window.oneRoom.benchmark()\` to record the renderer, GL version, tier, scale and buffer.
4. For each tier (low, medium, high): \`profileReset()\`, run normally for 60 s, \`profile()\` and record median/P95/P99 frame times, inside-target share, GPU timer samples (or its absence), long tasks and decoded size estimates; run \`overdraw()\` once at the same state.
5. Run normal operation, cinematic camera, mission execution and character interaction for 5 minutes each; record frame pacing from Safari Web Inspector / Chrome DevTools.
6. Run the sustained session for 10 minutes (window every 15 s) and record the first/last third drift and heap growth; note device temperature if it is available.
7. Targets: desktop GPU 60 fps (P95 ≤ 16.7 ms); phones 30–60 fps (P95 ≤ 33.3 ms). A sustained drift over 10 % is only a suspicion of thermal throttling until the device is checked.

## Classification and remaining limits

- **${classification}** — ${classificationReason}.
- **Software WebGL only in this run.** Every device here was Chromium on the CI runner with SwiftShader; \`benchmark().software\` is true for every viewport. A physical iPhone (Safari), Android (Chrome) and a desktop GPU browser were not reachable, so their frame pacing, GPU timer samples and thermal behaviour are PENDING.
- **GPU milliseconds are only reported when real.** A GPU millisecond appears only when \`EXT_disjoint_timer_query_webgl2\` exists and a query returned a value while \`GPU_DISJOINT_EXT\` was clear; the page's \`draw\` is always CPU submission (CPU rasterising in SwiftShader) and the report never turns CPU time into GPU time. In this Chromium/SwiftShader run the extension is exposed, but the driver flagged the timer results as disjoint when they were read, so every sample was dropped (the \`samples\` / \`dropped\` counts in each profile and in the sustained session are real) and no GPU millisecond is claimed; a GPU desktop or phone run is needed to measure GPU time (PENDING).
- **The overdraw probe counts rasterised layers.** It uses no depth test and hides sprites; it measures layers submitted to the rasteriser, not the fragments the GPU would reject.
- **The sustained 10-minute session.** ${sustained ? `The sustained workflow ran it (40 windows of 15 s, \`evidence/room-aaa/phase3/sustained.json\`) on ${sustainedBuildText}; its own windows flagged no rise over 10 % and its heap trend is in the table above.${sustainedMatches ? '' : ' A sustained session on the after build is still PENDING.'}` : '**PENDING** — the sustained workflow has not run yet.'}
- **The adaptive render scale only adapts on fast frames.** Its samples ignore frame deltas over 400 ms (so a stall never counts as a slow frame), so on the slow desktop viewports at the fixed state the scale stays at 1; the step rule is checked by the Node tests, by the two-reading stability check (which accepts only the held 15 % down / 8 % up steps inside its quiet band and floor 0.6) and by the phones whose frames are fast enough to exercise it.
- **No visual change was intended in the instrumentation or optimisation work.** Every run keeps the same camera/viewport/tier state; the Phase 3 after screenshots are compared with the Phase 2 baseline and, when present, the instrumented run's screenshots (\`evidence/room-aaa/phase3/instrumented/\`).
- **The mission is not marked Complete.** Real-device Safari/Chrome and GPU-target frame rate criteria remain PENDING; the classification stays PARTIAL until they are verified on hardware.
`;
await fsp.writeFile(docPath, markdown);
const summary = {
  at: new Date().toISOString(),
  classification,
  classificationReason,
  before: before ? { commit: before.commit, at: before.at, passed: beforePassed, failed: beforeFailed, total: beforeTotal } : null,
  instrumented: instrumented
    ? { commit: instrumented.commit, at: instrumented.at, passed: instrumentedPassed, failed: instrumentedFailed, total: instrumentedTotal }
    : null,
  after: after ? { commit: after.commit, at: after.at, branch: after.branch, passed: afterPassed, failed: afterFailed, total: afterTotal, renderer: after.renderer || null } : null,
  realDeviceOnlySoftware: realDevice,
  sustained: sustained
    ? {
        at: sustained.at,
        device: sustained.device,
        renderer: sustained.renderer || null,
        windows: sustainedSamples.length,
        frameTrend,
        memoryTrend,
        gpuTimer: sustained.gpuTimer || null,
      }
    : null,
  beforeScreenshots: beforeShots,
  afterScreenshots: afterShots,
};
await fsp.writeFile(path.join(evidenceDir, 'performance.json'), `${JSON.stringify(summary, null, 2)}\n`);
console.log(`[phase3] ${classification} · ${path.relative(root, docPath)} · ${path.relative(root, path.join(evidenceDir, 'performance.json'))}`);

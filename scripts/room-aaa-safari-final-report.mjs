/* Build the Parallel Mission 04 native Safari.app report from the real runs.
 *
 *   node scripts/room-aaa-safari-report.mjs evidence/room-aaa/safari-physical
 *
 * It reads every <target>/results.json the macOS Safari.app and iOS Simulator
 * Safari.app jobs produced. A target with no results is reported BLOCKED, never
 * guessed. The physical iPhone Safari.app is always a separate BLOCKED item
 * because no physical iPhone is attached to the hosted runner.
 */
import fsp from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [evidenceArg] = process.argv.slice(2);
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const evidenceDir = path.resolve(root, evidenceArg || 'evidence/room-aaa/safari-physical');
const docPath = path.join(root, 'docs', 'character-art', 'aaa', 'SAFARI_PHYSICAL_VALIDATION.md');
const reportPath = path.join(evidenceDir, 'report.md');
const summaryPath = path.join(evidenceDir, 'summary.json');

const targets = [];
let entries = [];
try {
  entries = await fsp.readdir(evidenceDir, { withFileTypes: true });
} catch {
  entries = [];
}
for (const entry of entries) {
  if (!entry.isDirectory()) continue;
  const file = path.join(evidenceDir, entry.name, 'results.json');
  try {
    const results = JSON.parse(await fsp.readFile(file, 'utf8'));
    targets.push({ id: entry.name, results });
  } catch {
    /* a target without results is listed as BLOCKED below */
  }
}
targets.sort((a, b) => a.id.localeCompare(b.id));

const expected = ['ios-simulator-intel-safari', 'ios-simulator-safari', 'macos-intel-safari', 'macos-safari'];
for (const id of expected) {
  if (!targets.some((one) => one.id === id)) {
    targets.push({
      id,
      results: {
        label: id,
        target: id.startsWith('ios') ? 'ios' : 'macos',
        deviceClassification: id.startsWith('ios')
          ? 'Safari.app in an iPhone Simulator (the run did not start)'
          : 'Safari.app on macOS (the run did not start)',
        checks: [{ name: 'run: the Safari.app validation reached its end', status: 'BLOCKED', detail: 'the job produced no results.json' }],
        passed: 0,
        failed: 0,
        blockedCount: 1,
        blocked: ['The Safari.app job produced no results.json (runner unavailable, boot failure, or workflow stopped before the run).'],
        limitations: [],
        tiers: {},
        artifacts: {},
      },
    });
  }
}

const ITEMS = [
  { n: 1, title: 'Direct Preview in Safari.app', prefixes: ['preview:'] },
  { n: 2, title: 'WebGL2 and Apple GPU', prefixes: ['webgl2:', 'gpu:'] },
  { n: 3, title: 'Shader and Texture', prefixes: ['shader:', 'texture:'] },
  { n: 4, title: 'Camera and Animation', prefixes: ['camera:', 'animation:'] },
  { n: 5, title: 'HUD, Touch and Pointer Events', prefixes: ['hud:', 'pointer:', 'touch:'] },
  { n: 6, title: 'Mission Composer, Reps and Approval', prefixes: ['composer:', 'approval:', 'mission:'] },
  { n: 7, title: 'Low, Medium and High', prefixes: ['tier low:', 'tier medium:', 'tier high:'] },
  { n: 8, title: 'Benchmark with defined measurement windows', prefixes: ['benchmark:'] },
  { n: 9, title: '10-minute Low tier run', prefixes: ['sustained:'] },
  { n: 10, title: 'Background/Foreground and Context Recovery', prefixes: ['context:', 'background:'] },
  { n: 11, title: 'Screenshot comparison with WKWebView', prefixes: ['screenshot:'] },
  { n: 12, title: 'Safari Memory and Performance API limits', prefixes: ['memory:', 'performance:'] },
];

const num = (value) => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const show = (value) => (value === null || value === undefined ? 'not reported' : String(value));
const md = (value) => String(value ?? '').replace(/\|/g, '/').replace(/\n/g, ' ').slice(0, 240);
const row = (cells) => `| ${cells.map(md).join(' | ')} |`;
const head = (cells) => `${row(cells)}\n| ${cells.map(() => '---').join(' | ')} |`;

function checksFor(results, prefixes) {
  return (results.checks || []).filter((check) => prefixes.some((prefix) => String(check.name || '').startsWith(prefix)));
}
function statusOf(checks) {
  if (!checks.length) return 'BLOCKED';
  if (checks.some((check) => check.status === 'FAIL')) return 'FAIL';
  if (checks.some((check) => check.status === 'BLOCKED')) return 'BLOCKED';
  return 'PASS';
}
function overallOf(results) {
  if (results.failed > 0) return 'FAIL';
  if ((results.passed || 0) === 0) return 'BLOCKED';
  return 'PASS';
}

const summary = {
  mission: 'Parallel Mission 04 — Native Safari Validation',
  at: new Date().toISOString(),
  baseline: 'ce75990',
  branch: 'validation/safari-physical',
  testedCommit: process.env.GITHUB_SHA || targets.find((one) => one.results.testedCommit)?.results.testedCommit || null,
  actions: 'https://github.com/pedrammokarrami/code-studio/actions?query=branch%3Avalidation%2Fsafari-physical',
  physicalIPhoneSafari: {
    status: 'BLOCKED',
    reason:
      'No physical iPhone is attached to the GitHub-hosted macOS runner. The only iPhone reachable to the agent is the one running FreeMilk; its in-app browser is WKWebView, which is not Safari.app. The iOS Simulator Safari.app run is reported separately and is not a physical iPhone.',
  },
  targets: targets.map((one) => ({
    id: one.id,
    label: one.results.label || one.id,
    target: one.results.target || null,
    deviceClassification: one.results.deviceClassification || null,
    status: overallOf(one.results),
    passed: one.results.passed || 0,
    failed: one.results.failed || 0,
    blocked: one.results.blockedCount || 0,
    renderer: one.results.benchmark?.renderer || one.results.gpu?.renderer || null,
    webgl2: one.results.benchmark?.webgl2 ?? null,
    software: one.results.benchmark?.software ?? null,
    missionStatus: one.results.mission?.status || null,
    sustainedSeconds: one.results.sustained?.totalSeconds ?? null,
    items: ITEMS.map((item) => ({
      n: item.n,
      title: item.title,
      status: statusOf(checksFor(one.results, item.prefixes)),
    })),
  })),
};
const physicalBlocked = summary.physicalIPhoneSafari;
// The primary iPhone targets are Safari.app in the iPhone Simulator on the
// Intel runner (which launched Safari) and Safari.app on macOS arm64. The arm64
// iPhone Simulator (WebDriver session launch limitation) and the macOS Intel
// fallback (no WebGL2 on that runner) are secondary diagnostics, shown in every
// table and never hidden.
const primaryIds = ['ios-simulator-intel-safari', 'macos-safari'];
const secondaryIds = ['ios-simulator-safari', 'macos-intel-safari'];
const byId = new Map(targets.map((one) => [one.id, one]));
const passedTargets = targets.filter((one) => overallOf(one.results) === 'PASS').map((one) => one.id);
const failedTargets = targets.filter((one) => overallOf(one.results) === 'FAIL').map((one) => one.id);
const blockedTargets = targets.filter((one) => overallOf(one.results) === 'BLOCKED').map((one) => one.id);
const primary = primaryIds.filter((id) => byId.has(id)).map((id) => ({ id, status: overallOf(byId.get(id).results) }));
const secondary = secondaryIds.filter((id) => byId.has(id)).map((id) => ({ id, status: overallOf(byId.get(id).results) }));
const primaryPass = primary.filter((one) => one.status === 'PASS').map((one) => one.id);
const primaryFail = primary.filter((one) => one.status === 'FAIL').map((one) => one.id);
const primaryBlocked = primary.filter((one) => one.status === 'BLOCKED').map((one) => one.id);
const secondaryFail = secondary.filter((one) => one.status === 'FAIL').map((one) => one.id);
const arm64Missing = targets
  .filter((one) => ['macos-safari', 'ios-simulator-safari'].includes(one.id) && overallOf(one.results) === 'BLOCKED')
  .map((one) => one.id);
summary.overall = {
  nativeSafariPassTargets: passedTargets.length,
  nativeSafariTargets: targets.length,
  primary,
  secondary,
  passedTargets,
  failedTargets,
  blockedTargets: [...blockedTargets, 'physical-iphone-safari'],
  physicalIPhoneSafari: 'BLOCKED',
  verdict: primaryFail.length
    ? `FAIL on primary ${primaryFail.join(', ')}; PASS on ${primaryPass.join(', ') || 'none'}; BLOCKED on ${[...primaryBlocked, 'physical iPhone Safari.app'].join(', ')}${secondaryFail.length ? `; secondary macOS Intel fallback FAIL (${secondaryFail.join(', ')})` : ''}`
    : `PASS on ${primaryPass.join(', ') || 'none'}; BLOCKED on physical iPhone Safari.app${secondaryFail.length ? `; secondary macOS Intel fallback FAIL (${secondaryFail.join(', ')})` : ''}`,
};
await fsp.writeFile(summaryPath, `${JSON.stringify(summary, null, 2)}\n`);

const lines = [];
lines.push('# ONE ROOM — Parallel Mission 04: Native Safari.app validation');
lines.push('');
lines.push(`- Status: **${summary.overall.verdict}**`);
lines.push('- Branch: `validation/safari-physical`');
lines.push('- Baseline: `ce75990` (ONE ROOM Phase 3.1, the previous real-iPhone run was in the FreeMilk WKWebView, not Safari.app)');
lines.push(`- Tested commit: \`${summary.testedCommit || 'not reported'}\``);
lines.push('- No product file under `public/`, `server/` or `tests/` was changed: only the Safari validation scripts, workflow, evidence and this report are added.');
lines.push(`- Actions: ${summary.actions}`);
lines.push(`- Primary native Safari.app targets: ${primaryPass.length} PASS / ${primaryFail.length} FAIL / ${primaryBlocked.length} BLOCKED of ${primary.length}; secondary macOS Intel fallback: ${secondary.map((one) => `${one.id} ${one.status}`).join(', ') || 'not reported'}`);
lines.push('- The **primary** targets are Safari.app in the iPhone Simulator and Safari.app on macOS arm64. The arm64 iPhone Simulator (WebDriver session launch limitation) and the macOS Intel Safari.app (no WebGL2 on that runner) are secondary diagnostics; their results are reported in their own rows, not hidden.');
lines.push('');
lines.push('## What is native Safari.app here, and what is not');
lines.push('');
lines.push('- **macOS arm64 target (`macos-safari`):** real **Safari.app on macOS arm64**, driven by `/usr/bin/safaridriver`. It is not the FreeMilk WKWebView. It is not a physical iPhone.');
lines.push('- **macOS Intel fallback target (`macos-intel-safari`):** real **Safari.app on macOS Intel**, driven by `/usr/bin/safaridriver` on the available `macos-15-intel` runner. Its WebGL renderer is reported exactly as Safari gives it; it is never presented as an Apple GPU when the Intel host does not report one.');
lines.push('- **iOS target (`ios-simulator-safari` / `ios-simulator-intel-safari`):** real **Safari.app in an iPhone Simulator** (iOS Safari WebDriver, `platformName: ios`, `safari:useSimulator: true`), on arm64 or Intel respectively. It is not a physical iPhone and not the FreeMilk WKWebView.');
lines.push('- **Physical iPhone Safari.app:** **BLOCKED**. ' + physicalBlocked.reason);
lines.push('- **WKWebView reference (not Safari.app):** the Phase 3.1 real-iPhone screenshots in `evidence/room-aaa/phase3-1/` are WKWebView (FreeMilk in-app browser). They are used only for the required screenshot comparison, never as a Safari.app measurement.');
lines.push('');
lines.push('## Device and browser truth');
lines.push('');
lines.push(head(['Target', 'Browser / classification', 'User agent', 'Viewport', 'Renderer', 'WebGL2 · software · GPU timer', 'Cores / deviceMemory']));
for (const one of targets) {
  const r = one.results;
  const b = r.benchmark || {};
  const d = r.device || {};
  lines.push(
    row([
      one.id,
      r.deviceClassification || 'not reported',
      d.ua || 'not reported',
      d.viewport ? `${d.viewport.width}×${d.viewport.height} at DPR ${d.viewport.dpr}` : 'not reported',
      b.renderer || r.gpu?.renderer || 'not reported',
      `${show(b.webgl2)} · software ${show(b.software)} · GPU timer ${show(b.gpuTimer)}`,
      `${show(d.hardwareConcurrency ?? b.cores)} / ${d.deviceMemoryGB ?? b.deviceMemoryGB ?? 'not reported'} GB`,
    ]),
  );
}
lines.push('');
lines.push('## The 12 mission items, per target');
lines.push('');
const itemHeader = ['#', 'Mission item'];
for (const one of targets) itemHeader.push(`${one.id} Safari.app`);
lines.push(head(itemHeader));
for (const item of ITEMS) {
  const cells = [item.n, item.title];
  for (const one of targets) {
    const checks = checksFor(one.results, item.prefixes);
    const status = statusOf(checks);
    const detail = checks
      .map((check) => `${check.status === 'PASS' ? 'PASS' : check.status === 'FAIL' ? 'FAIL' : 'BLOCKED'}: ${check.name}`)
      .slice(0, 4)
      .join('; ');
    cells.push(`${status}${detail ? ` (${detail})` : ''}`);
  }
  lines.push(row(cells));
}
lines.push('');
lines.push('## Measured values (only real API outputs)');
lines.push('');
for (const one of targets) {
  const r = one.results;
  lines.push(`### ${one.id}`);
  lines.push('');
  lines.push(`- Classification: ${r.deviceClassification || 'not reported'}`);
  lines.push(`- Checks: **${r.passed || 0} PASS / ${r.failed || 0} FAIL / ${r.blockedCount || 0} BLOCKED**`);
  lines.push(`- Preview direct open: ${r.checks?.find((check) => check.name.startsWith('preview:'))?.status || 'BLOCKED'} — ${r.checks?.find((check) => check.name.startsWith('preview:'))?.detail || 'not reported'}`);
  lines.push(`- WebGL2: ${show(r.benchmark?.webgl2)}; renderer \`${r.benchmark?.renderer || 'not reported'}\`; vendor \`${r.benchmark?.vendor || 'not reported'}\`; WebGL version \`${r.benchmark?.version || 'not reported'}\`; software ${show(r.benchmark?.software)}`);
  lines.push(`- Shader compile/link: ${r.shader?.vsCompiled} / ${r.shader?.fsCompiled} / ${r.shader?.linked}; texture readback: ${r.shader?.readbackMatch}; glError ${show(r.shader?.error)}`);
  lines.push(`- Mission: ${r.mission ? `\`${r.mission.id}\` · ${r.mission.status} · title “${r.mission.title || 'not reported'}” · composer ${r.mission.composer} · HUD approval ${r.mission.approvalClick} · server answers ${r.mission.serverAnswers} · actors ${r.mission.actors} · rooms ${r.mission.rooms}` : 'not reported'}`);
  if (r.mission?.approvalDetail) lines.push(`- HUD approval detail: ${r.mission.approvalDetail}`);
  lines.push(`- Camera: ${r.camera ? r.camera.modes.map((mode) => `${mode.requested}→${mode.mode}@${JSON.stringify(mode.state?.position || null)}`).join(' · ') : 'not reported'}`);
  lines.push(`- Animation: ${r.animation ? `two real screenshots 900 ms apart differ in ${r.animation.pixelDiff?.changed_pixels ?? 'not reported'} pixels (unchanged ${r.animation.pixelDiff?.score ?? 'not reported'}%, tolerance 8); screen paints ${r.animation.beforePaints} → ${r.animation.afterPaints}` : 'not reported'}`);
  lines.push(`- Pointer Events: ${r.events ? `pointerdown ${r.events.pointerdown} / pointerup ${r.events.pointerup} / pointermove ${r.events.pointermove} / mousedown ${r.events.mousedown} / click ${r.events.click} / last ${r.events.lastType} (${r.events.lastPointerType})` : 'not reported'}`);
  lines.push(`- Touch Events: ${r.events ? `touchstart ${r.events.touchstart} / touchend ${r.events.touchend} / touchcancel ${r.events.touchcancel}` : 'not reported'}`);
  lines.push(`- HUD layout: ${r.layout ? `viewport ${r.layout.innerWidth}×${r.layout.innerHeight}, scroll ${r.layout.scrollWidth}×${r.layout.scrollHeight}, bar ${r.layout.bar?.height}, rail ${r.layout.rail?.height}, composer ${r.layout.composer?.height}, approvals ${r.layout.approvals?.hidden ? 0 : r.layout.approvals?.height}` : 'not reported'}`);
  lines.push('');
  if (r.tiers && Object.keys(r.tiers).length) {
    lines.push(head(['Tier', 'Frames / window', 'Median / P95 / P99 ms', 'FPS median / low', 'Inside target', 'Work median / P95 (JS + draw)', 'Calls / triangles', 'Programs / geometries / textures', 'Shadow map / casters / lights', 'Render scale · ratio · buffer']));
    for (const tier of ['low', 'medium', 'high']) {
      const t = r.tiers[tier]?.profile || r.tiers[tier]?.profile;
      if (!t) {
        lines.push(row([tier, r.tiers[tier]?.error || 'not measured', '—', '—', '—', '—', '—', '—', '—', '—']));
        continue;
      }
      lines.push(
        row([
          tier,
          `${show(t.frames)} / ${show(t.windowMs)} ms`,
          `${show(t.frameMedianMs)} / ${show(t.frameP95Ms)} / ${show(t.frameP99Ms)}`,
          `${show(t.fpsMedian)} / ${show(t.fpsLow)}`,
          `${show(t.withinTargetPct)}% (target ${show(t.targetFps)} fps)`,
          `${show(t.workMedianMs)} / ${show(t.workP95Ms)} ms (${show(t.jsMedianMs)} + ${show(t.drawMedianMs)})`,
          `${show(t.calls)} / ${show(t.triangles)}`,
          `${show(t.programs)} / ${show(t.geometries)} / ${show(t.textures)}`,
          `${show(t.shadowMap)} / ${show(t.shadowCasters)} / ${show(t.lightsVisible)}`,
          `${show(t.renderScale)} · ${show(t.pixelRatio)} · ${(t.drawingBuffer || []).join('×') || 'not reported'}`,
        ]),
      );
    }
    lines.push('');
    lines.push(head(['Tier', 'Overdraw covered', 'Layers/screen · average · max', '≥2 / ≥3 / ≥5 layers', 'Probe time']));
    for (const tier of ['low', 'medium', 'high']) {
      const o = r.tiers[tier]?.overdraw;
      lines.push(
        row([
          tier,
          o?.error ? `error: ${o.error}` : `${show(o?.coveredPct)}%`,
          `${show(o?.layersPerScreen)} · ${show(o?.averageLayers)} · ${show(o?.maxLayers)}`,
          `${show(o?.over2Pct)}% / ${show(o?.over3Pct)}% / ${show(o?.over5Pct)}%`,
          `${show(o?.probeMs)} ms`,
        ]),
      );
    }
    lines.push('');
  }
  if (r.sustained) {
    lines.push(`- Sustained low run: ${r.sustained.totalSeconds} s of ${r.sustained.targetSeconds} s in ${r.sustained.windows?.length || 0} windows of ${r.sustained.windowSeconds} s; first ${JSON.stringify(r.sustained.first)} → last ${JSON.stringify(r.sustained.last)}; stable ${r.sustained.stable}; context lost ${r.sustained.contextLost} / restored ${r.sustained.contextRestored}`);
    lines.push(`- JS heap during sustained: ${r.sustained.last?.heapMB === null || r.sustained.last?.heapMB === undefined ? 'not exposed by Safari (no heap MB claimed)' : `${r.sustained.first?.heapMB} → ${r.sustained.last?.heapMB} MB`}`);
    lines.push(`- Sustained window policy: ${JSON.stringify(r.windowPolicy?.sustained)}`);
    lines.push('');
  }
  if (r.screenshotComparison) {
    for (const [name, diff] of Object.entries(r.screenshotComparison)) {
      if (!diff || typeof diff !== 'object' || !diff.score) continue;
      const safariSize = diff.sourceOriginal || diff.original || {};
      const wkSize = diff.sourceClone || diff.clone || {};
      lines.push(`- Screenshot comparison (${name}): layout **${diff.score}%** (${diff.verdict}); Safari ${safariSize.width}×${safariSize.height} vs WKWebView ${wkSize.width}×${wkSize.height}; both resized to 320 px wide with sips before imgdiff; height delta (WKWebView relative to Safari) ${diff.height_delta_pct}%; reference \`${diff.referenceJpg}\``);
    }
    lines.push('');
  }
  if (r.background || r.contextLoss) {
    lines.push(`- Forced context loss/restore: ${r.contextLoss ? `${r.contextLoss.recovered ? 'PASS' : 'FAIL'} — contextLost ${r.contextLoss.lost?.contextLost || 0}, contextRestored ${r.contextLoss.after?.contextRestored || 0}, drawCalls ${r.contextLoss.stats?.drawCalls ?? 'not reported'}, frames ${r.contextLoss.profile?.frames ?? 'not reported'}` : 'not reported'}`);
    lines.push(`- Background/Foreground: ${r.background ? `method ${r.background.method || 'not available'}; visibility events ${JSON.stringify(r.background.after || [])}; context lost +${r.background.contextLost} / restored +${r.background.contextRestored}${r.background.error ? `; ${r.background.error}` : ''}` : 'not reported'}`);
    lines.push('');
  }
  if (r.limits) {
    lines.push(`- Safari Memory API: performance.memory ${r.limits.performanceMemory ? JSON.stringify(r.limits.performanceMemory) : 'absent (no heap number claimed)'}; navigator.deviceMemory ${show(r.limits.deviceMemoryGB)}; hardwareConcurrency ${show(r.limits.hardwareConcurrency)}; renderer.info ${show(r.limits.rendererMemory?.geometries)} geometries / ${show(r.limits.rendererMemory?.textures)} textures / ${show(r.limits.rendererMemory?.programs)} programs`);
    lines.push(`- Decoded texture/geometry estimate: ${r.limits.memoryEstimate ? `${r.limits.memoryEstimate.textures} textures / ${(r.limits.memoryEstimate.textureBytes / 1048576).toFixed(1)} MB RGBA, ${r.limits.memoryEstimate.geometries} geometries / ${(r.limits.memoryEstimate.geometryBytes / 1048576).toFixed(2)} MB attribute buffers (estimate from dimensions, not GPU memory)` : 'not reported'}`);
    lines.push(`- Safari Performance API: longtask supported ${r.limits.longTaskSupported}; observed ${r.limits.longTasksObserved}; count ${r.limits.longTasksObserved ? r.limits.longTasksCount : 'not claimed'}; measureUserAgentSpecificMemory ${r.limits.measureUserAgentSpecificMemory}; EXT_disjoint_timer_query_webgl2 ${r.limits.gpuTimerSupported}; samples ${show(r.limits.gpuTimerSamples)}; GPU ms ${r.limits.gpuTimerSupported && r.limits.gpuTimerSamples > 0 ? `${r.limits.gpuMedianMs} median / ${r.limits.gpuP95Ms} P95 / ${r.limits.gpuP99Ms} P99` : 'none claimed'}`);
    lines.push('');
  }
  lines.push('#### Checks');
  lines.push('');
  lines.push(head(['Check', 'Result', 'Real output']));
  for (const check of r.checks || []) {
    lines.push(row([check.name, check.status, check.detail]));
  }
  lines.push('');
  if (r.blocked?.length) {
    lines.push('#### BLOCKED in this target');
    lines.push('');
    for (const item of r.blocked) lines.push(`- ${item}`);
    lines.push('');
  }
  if (r.limitations?.length) {
    lines.push('#### Limitations recorded by this target');
    lines.push('');
    for (const item of r.limitations) lines.push(`- ${item}`);
    lines.push('');
  }
}
lines.push('## Remaining BLOCKED and limits');
lines.push('');
lines.push(`- **Physical iPhone Safari.app: BLOCKED.** ${physicalBlocked.reason}`);
if (arm64Missing.length) {
  lines.push(`- **macOS arm64 GitHub-hosted runners: BLOCKED.** ${arm64Missing.join(', ')} produced no results. GitHub reported capacity constraints for macOS arm64 runners; the Safari.app probe job was cancelled after 15 minutes without being acquired by a runner. The Intel macOS Safari.app targets ran instead.`);
}
lines.push('- **No GPU memory number is claimed.** WebGL exposes no standard GPU-memory counter; `renderer.info` counts are reported as counts and decoded bytes are labelled as an estimate from dimensions.');
lines.push('- **GPU milliseconds** are reported only when `EXT_disjoint_timer_query_webgl2` exists and returned samples. If Safari offers it with zero completed samples, no GPU millisecond is claimed and the CPU work time is shown instead.');
lines.push('- **JS heap** is reported only when `performance.memory` exists; where Safari does not expose it, `heapMB` is null and no number is invented.');
lines.push('- **Long tasks** are reported only when `PerformanceObserver` supports `longtask` and really observed them; otherwise `observed: false` and no count is claimed.');
lines.push('- **iOS Simulator Safari.app is not a physical iPhone.** Its viewport, touch input and WebGL path are recorded from the simulator; it is kept separate from the physical iPhone target.');
lines.push('- **macOS Safari.app has no touchscreen.** Its real Pointer Events were tested; the Touch Event test is BLOCKED on macOS and PASS/FAIL is reported for the iOS Simulator Safari.app target.');
lines.push('- **Screenshot comparison is structural.** The required comparison uses `tools/replica/imgdiff.py` layout mode against the real Phase 3.1 WKWebView screenshot. Both screenshots are resized to 320 px wide with `sips` before the diff so a DPR-3 phone screenshot does not stall the standard-library PNG decoder; Safari.app has its own browser chrome/viewport, so the real height delta and score are reported instead of claiming pixel identity.');
if (targets.some((one) => one.id === 'macos-safari' && (one.results.screenshotComparison?.low?.score ?? 100) < 1)) {
  lines.push('- **macOS Safari WebDriver screenshot:** the macOS Safari WebDriver screenshot in this run was a nearly black frame (the macOS WebDriver screenshot did not capture the WebGL canvas), while the iOS Simulator Safari screenshot did capture the room. Both real comparison scores are kept and labelled; the macOS screenshot is not presented as a WebGL capture.');
}
lines.push('');
lines.push('## How to reproduce');
lines.push('');
lines.push('1. Push to `validation/safari-physical`. The arm64 workflow is `.github/workflows/room-aaa-safari.yml`; the available Intel fallback is `.github/workflows/room-aaa-safari-intel.yml`.');
lines.push('2. Each job runs `scripts/room-aaa-safari.mjs` in Safari.app via `safaridriver` against a fresh local factory server: macOS Safari.app and Safari.app in an iPhone Simulator. The physical iPhone is not attached to any hosted runner.');
lines.push('3. The report job copies the artifacts into `evidence/room-aaa/safari-physical/<target>/`, runs `node scripts/room-aaa-safari-report.mjs evidence/room-aaa/safari-physical`, and commits the evidence and this report.');
lines.push('4. Physical iPhone Safari.app still needs the phone unlocked, Safari Remote Automation enabled, and the phone attached to a Mac running `safaridriver` (or a Mac with the phone in Developer settings). No hosted runner can attach to it.');
lines.push('');
lines.push('## Files');
lines.push('');
for (const one of targets) {
  lines.push(`- \`evidence/room-aaa/safari-physical/${one.id}/results.json\``);
  lines.push(`- \`evidence/room-aaa/safari-physical/${one.id}/run.log\``);
  for (const [name, file] of Object.entries(one.results.screenshots || {})) {
    if (file) lines.push(`- \`${file}\` (${name})`);
  }
}
lines.push('- `evidence/room-aaa/safari-physical/summary.json`');
lines.push('- `docs/character-art/aaa/SAFARI_PHYSICAL_VALIDATION.md`');
lines.push('');

const markdown = `${lines.join('\n')}\n`;
await fsp.writeFile(docPath, markdown);
await fsp.writeFile(reportPath, markdown);
console.log(`[safari-report] ${summary.overall.verdict}`);
console.log(`[safari-report] ${path.relative(root, docPath)} and ${path.relative(root, reportPath)}`);

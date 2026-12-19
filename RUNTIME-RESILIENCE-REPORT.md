# AIGAMERIA — Universal Console Stores Runtime Resilience Report

Date: 2026-12-18 (reconciled 2026-12-19)
Repository: `pedrammokarrami/code-studio`
Branch: `feat/console-stores-only` (PR source) → `main` at `18d604c4eebb50cd50ff964b5d0d251cc5a93799` (PR target)
Tested code/config commit: `d0ee1683bd9affe9ddbef82b45874e20f56283f7` — `test: prove the console deploy gate fails without the HTTP header`
Product code is unchanged since `d646167e5ae74f88a438b2227eefa47f1693d9d9` — `ci: run the console gate on the shared test fixes`
Reports-only HEAD: the current reports commit (docs-only; no product code, test or workflow change)
CI run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623> (job `155716365076`, success)
Browser: Playwright `1.66.0`, Chromium `160.0.8195.19`, Ubuntu runner, live Battle City and Hextris sites.

**Verdict: PASS.** All runtime states were exercised and recorded; no false-positive running state was found. The runtime never reports success solely because an iframe fired `load`. The gate passed 34/34 on tested code/config `d0ee168`; the runtime code is unchanged since `d646167`.

## 0. Baseline provenance

- Initial failing tree `b34b8e4` (docs commit adding the implementation report; product code `b35390e`…`6fa535c`); acceptance probe run `50318228490`, job `155213866896` — 12 surface-visible, 3 no-surface, 1 frame-blocked (Hextris TLS blank stage).
- Acceptance fix `cb340c8`; probe run `50321550050`, job `155225443768` — 16 surface-visible.
- Acceptance-tested baseline `28df5e2`, run `50326636872`, job `155243165222` — 48/48 acceptance, 12/12 existing browser, 10/10 unit; `fb327a7` is a docs-only report commit after it, not a product-code test baseline.
- Original branch final product code `0a61a62`; run `50357127567` succeeded. Its final head `fb610f3` is docs-only, with no separate CI run observed.
- Isolated branch: tested product code `d646167` passed 162/162 in run `50400281461` (job `155500674018`); `c524d1c` was an earlier docs-only head (run `50401580491`, job `155505158661`). Tested code/config `d0ee168` adds only the deploy-gate tests and workflow wiring; product code is unchanged. Final reports commit is docs-only; docs-only commits were not product-code changes.

## 1. State model in `site/console/runtime-player.js`

| State | How it is reached | Exit / recovery |
| --- | --- | --- |
| Loading | Player opens and `load()` sets the frame `src`; the slow timer is armed at 14s | `probe` + frame `load` + surface validation, or an error/timeout |
| Ready | Preflight is done (`probe` is `ok` or `timeout`), the frame has loaded, `acceptLoad` is still true, and a fallback frame has posted a validated surface message | Observation window (1.2s) then Running |
| Running (`loaded`) | Frame and probe are complete; `loaded` is emitted with `via: direct` or `via: mirror` and `probe` | Close / reload / interruption |
| Slow (`timeout` phase) | The launch check or frame takes longer than the 14s slow timer, or the preflight returns `timeout` before the frame arrives | The frame arrival loads the game; state stays distinct from an error |
| Recoverable error / Unavailable | DNS, TLS, HTTP 4xx/5xx, blocked framing, empty page, or preflight unavailable | The error panel shows the reason, an **Open source page** link and **Try again**; Retry re-runs `load()` |
| Blocked | The server check reports the site refuses framing (`X-Frame-Options`/CSP `frame-ancestors`) | Honest framing message and Retry; never treated as loaded |
| Interrupted / Reconnected | Window `offline` / `online` events during gameplay | `interrupted` and `reconnected` are logged; the frame stays open and its canvas remains visible |

Success is gated on `probeDone && frameLoaded && acceptLoad`; for the fallback it additionally requires a validated surface message from the actual frame. An iframe `load` alone is not enough.

## 2. Results from the production browser gate (34/34 passed)

| Scenario | Result | Evidence from the final run |
| --- | --- | --- |
| Normal launch | **PASS** | Battle City reached running in **1,406ms**; canvas 1; probe `ok` |
| Slow network (4s frame delay) | **PASS** | Loading visible at 1s; game loaded in **13,376ms**; canvas 1 |
| Offline launch | **PASS** | Honest `Failed to fetch` error; after reconnection Retry loaded the real game; canvas 1 |
| Network interruption during gameplay | **PASS** | Canvas 1 before, during and after; `interrupted=true`; `reconnected=true` |
| DNS failure | **PASS** | `ENOTFOUND` error shown; Retry recovered the real canvas in **1,442ms**; event reason `dns` |
| TLS failure | **PASS** | `ERR_CERT_AUTHORITY_INVALID` error shown; Retry recovered in **1,451ms**; event reason `tls` |
| HTTP 404 | **PASS** | `HTTP 404` message; Retry recovered in **1,433ms**; event reason `http` |
| HTTP 500 | **PASS** | `HTTP 500` message; Retry recovered in **1,434ms**; event reason `http` |
| Blocked framing | **PASS** | "This game site refuses to be framed…" message; Retry recovered in **1,506ms**; event reason `blocked` |
| Empty launch page | **PASS** | "The launch page answered with an empty page…" message; Retry recovered in **1,465ms**; event reason `empty` |
| Timeout state | **PASS** | Timeout event recorded separately from error; when the frame document arrived, the game loaded with canvas 1 |
| Six repeated launches | **PASS** | Heap 2.71MB → 2.87MB (+0.16MB); CPU 9.2% (task 0.92s, script 0.32s); wall 10,048ms; runtime log 35/35; 0 player DOM nodes |
| Acceptable launch latency | **PASS** | 16 desktop launches: median **1,549ms**, max **3,858ms** (from the acceptance `launch-logs.json`) |
| Acceptance runtime-error test | **PASS** | Aborting the real launch domain showed the honest error panel with Retry that recovered; events `error/probe/opened` |

All 6 failure modes used the real `https://battle-city.berrry.app/` launch URL and a route-injected failure; Retry removed the failure route before reloading, so the recovered canvas was the real game.

## 3. Hextris mirror resilience

- Normal fallback: the direct `https://hextris.io/` preflight failed with TLS; the runtime logged `fallback`, fetched the official `Hextris/hextris@gh-pages` HTML, injected it as `srcdoc` with a base pointing at `raw.githack.com`, posted a validated surface message, emitted `ready` and `loaded` with `via: mirror`; canvas 1.
- The mirror rendered inside an opaque sandbox (`allow-scripts allow-forms allow-popups allow-modals allow-pointer-lock`); **56 mirror requests, 0 failures** in the final run.
- The Hextris **Start** control moved `gameState 0 → 1` (canvas was visible; blocks 0 → 0 at measurement time).
- Surface message validation: same-origin fallback-origin message accepted, `1 → 2`; evil origin/wrong source/wrong game rejected, `2 → 2`; valid opaque-origin message accepted, `2 → 3`.
- Mirror failure state: route returned HTTP 500 for the mirror HTML/assets; the player showed **"The official Hextris mirror is unavailable. The direct site has a certificate error; try again or open its source page."** with source and Retry; events `error/fallback/probe/opened`; after unroute and Retry the real canvas recovered.
- `hextris.io` TLS failure is upstream and recorded in the data gate; if it is fixed upstream, direct launch will be used and the mirror-specific assertions must be revisited.

## 4. Observations and limitations

1. **Simulation, not physical outages.** DNS/TLS/HTTP 404/500/blocked/empty/offline/slow-network cases use Playwright route/context emulation. The real launch URL and real game pages are used when the route is removed; this is not a real ISP outage test.
2. **Chromium headless only for the full matrix.** No real iOS Safari failure-mode matrix and no long soak (hours) were run. The real iPhone/WebKit preview check verified the Hextris fallback and opaque sandbox at one viewport.
3. **Preflight adds a request.** Every direct launch first asks `/api/console-launch-check`; a server that blocks the probe falls back to a browser `no-cors` probe. A game site that sends a restrictive `Cross-Origin-Resource-Policy` could be reported unavailable even if framing would work; retest when the archive adds new playable hosts.
4. **Memory/CPU are single-context Chrome metrics.** Heap growth (+0.16MB) and CPU (9.2%) were measured over six Battle City launches after one warm-up; they are not a long-duration leak proof. Repeated launches logged 35/35 bounded entries and left 0 player DOM nodes.
5. **Fallback storage is in-memory.** The opaque sandbox shim keeps Hextris save/high-score data for the open fallback only; closing/reloading resets it. Gameplay and Start work.
6. **Mirror HTML byte difference.** Raw HTML is 11,710 bytes and mirror HTML 11,706 bytes; the runtime uses raw HTML and raw.githack assets. All 36 direct assets matched byte for byte; 56 mirror requests succeeded.

## 5. Evidence

- Browser gate summary: `evidence/production-readiness-gate/browser-gate-summary.md` (34 passed, 0 failed, final run `50466059623`, tested code/config `d0ee168`) in artifact `17301650538`.
- Page logs, launch logs, resource metrics: `evidence/production-readiness-gate/page-logs.json`, `launch-logs.json`, `runtime-resource.json`, `mobile.json` in the same artifact.
- Acceptance runtime and launch evidence: `evidence/console-store-acceptance/summary.md`, `launch-logs.json` in artifact `17300734624` (run `50466059623`).
- CI run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623>.

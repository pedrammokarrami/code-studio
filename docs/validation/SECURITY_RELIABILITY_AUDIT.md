# SECURITY_RELIABILITY_AUDIT — code studio and what it builds

Date: 2026-12-15 · Branch: `feature/venture-os` · Deployed build: fixes F1–F6, F9, F10
Statuses: **PASS**, **FAIL**, **BLOCKED**, **NOT TESTED**.

## Security

| # | Check | Evidence | Status |
| --- | --- | --- | --- |
| S1 | Authentication/authorization on the factory HTTP API | `server/index.js` has no auth guard on its own API (missions, settings, self-test, tools). Access relies on the private preview link. Anyone holding the link can create missions and change settings | FAIL |
| S2 | Path traversal on the mission file API | `GET /api/missions/msn_26e98482ca72/file?path=../../../../etc/passwd` → HTTP 404 `{"error":"File not found"}` | PASS |
| S3 | Tool arguments confined to the project | `POST /api/tools/run {id:"sweep",args:["../../etc/passwd"]}` → 400 “An argument cannot climb out of the project”; `args:["/etc/passwd"]` → 400 “Use a path inside the project, not the absolute path” | PASS |
| S4 | Self-test input validation | `{files:["tests/does-not-exist.test.js"]}` → 400 `No test file matched`; only exact names from `tests/` are accepted | PASS |
| S5 | Secrets in the repository | No API key or token in the project files; provider settings live in the deployment data directory; reads expose only `hasApiKey` | PASS |
| S6 | Provider key handling | `PUT /api/settings` with `apiKey: ""` clears the stored key, but `hasApiKey` stayed `true` because the deployment environment supplies a key (`providerInForce` falls back to `config.provider`). The key is never shown; mission provider is inactive while `baseUrl`/`model` are empty | PASS (with note in KNOWN_LIMITATIONS.md) |
| S7 | No paid API used without authorization | Deployed provider reset to `{baseUrl:"", model:""}`; Mission C ran against a dead local endpoint and every model-dependent step fell back to the deterministic factory; `tests/firecrawl.test.js` 5/5 PASS with no key | PASS |
| S8 | Security of a generated product — dependency and licence audit | Mission C verification: deliverable declares no third-party dependencies, `npm audit` exit 0 (`auditNote: "The project declares no third-party dependencies, so there is nothing to audit."`); licence buckets permissive 20 / copyleft 5 / unknown 14 / review 1 recorded | PASS |
| S9 | Security of a generated product — auth choices | Mission C research reused “PBKDF2 password hashing (OWASP recommendation)” and “HTTP-only, SameSite session cookies”; audit `criteria.security: 90`; verification `verified: true`; 34/34 tests | PASS |
| S10 | Generated-product deploy assertions (`tests/site-auth.test.js`) | 3 of 26 tests fail: the deploy workflow no longer matches what these tests assert (“the hub is re-pointed at it”) | FAIL (pre-existing, F7) |
| S11 | Preview target guard (SSRF surface) | `server/index.js` rejects forbidden preview targets (`throw new Error('forbidden')`); `tests/preview.test.js` PASS | PASS (unit) |
| S12 | Hostile-URL / SSRF probe against a running preview | No live hostile-URL probe was run | NOT TESTED |
| S13 | Prompt injection via research content | Not probed live | NOT TESTED |

Note on S1: this is a real gap against a production security bar, not a regression of this
mission. It is the first release condition in RELEASE_READINESS.md.

## Reliability

| # | Check | Evidence | Status |
| --- | --- | --- | --- |
| R1 | Full pipeline completes in normal factory mode (no model) | Mission B2: 5/5 tasks, 18/18 tests, audit passed, memory 9. Mission C: 8/8 tasks, 34/34 tests, audit passed, preview live 200; `tests/mission.test.js` 2/2 PASS in 24493 ms | PASS |
| R2 | Dead model provider does not break the mission | Mission C with `baseUrl http://127.0.0.1:9/v1`, `model dead-model`, `apiKey broken-key` finished COMPLETED (8/8) and recorded `source: factory`, `judge.source: factory`, `providerUsed: false` | PASS |
| R3 | Probe cannot stall the mission (F9) | Timeouts cut to 30 s install / 15 s load / 25 s audit; a failure says why (“did not install (timed out after 30 s)”; Mission B2 recorded “installed but did not load (exit 1)”) | PASS |
| R4 | Long-running test suite read through a 55 s request cut | `POST /api/system/self-test {files:[…]}` runs the suite in parts; final core batch 58/58 in 4679 ms; whole suite in one request NOT tested (proxy cut) | PASS (as designed) / single-shot NOT TESTED |
| R5 | Preview of the built product | Mission C: preview `state: live`, `kind: server`, `:57148 answered 200`, startup output captured; Mission B2: served during the run, record shows `closed` at completion | PASS (with lifecycle note) |
| R6 | Container CPU when nobody is watching | The container is throttled without an open event stream; tests and missions only progressed while the chat page held a mission SSE stream. This is how the evidence was gathered | PASS (documented workaround) |
| R7 | Intermittent publish failures | `publish_preview` returned once “Could not connect to the server” and once “The build stopped when the server restarted”; a second call succeeded each time | PASS (transient, retried) |
| R8 | Restart recovery live | Not exercised (deploys wipe the data directory); unit level `tests/store.test.js` PASS | NOT TESTED (live) |
| R9 | Deployment data permanence | The deployment data directory is ephemeral: every publish wipes missions and settings, as observed | PASS (known design) — limitation recorded |
| R10 | `tests/arena-adapter.test.js` | Never completes in the container; two attempts cut at ~55 s (HTTP 504) | FAIL (pre-existing, F8) |
| R11 | Transient read during a mission write | Polling a mission exactly while it wrote its store returned `Mission not found` once; the next read returned the full mission; no server error was logged and no data was lost | PASS (observed; noted) |
| R12 | Model cost/usage accounting | The mission record carries no model cost figures; no paid provider was used in this validation | NOT TESTED |

## Summary

- Security: two FAIL — S1 (no auth on the factory API, design gap) and S10 (pre-existing
  deploy-workflow test failure, F7). Hardening that does exist (path containment, self-test
  input validation, secret handling, generated-product audit) was verified live or by unit tests.
- Reliability: one FAIL — R10 (pre-existing `arena-adapter` hang, F8). Everything on the Venture
  OS path (normal factory mode, dead provider fallback, probe timeouts, preview, memory) passed,
  with honest gaps recorded as NOT TESTED (live restart, SSRF/prompt-injection probes, cost).

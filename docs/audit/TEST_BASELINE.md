# Test baseline — what exists and what has been proven

## How the suite runs

```bash
npm test                  # node --test tests/*.test.js  (25 files)
npm run check:auth        # Playwright check of the arcade auth screen (needs a browser)
```

No runtime dependencies; Node ≥ 20.11 (`node:test`, `node:assert`, `fetch`).

## Test files present (25)

| File | What it holds |
| --- | --- |
| `tests/mission.test.js` | Full mission: clarify stop → answer → plan, build, merge, verify, report (taskflow, real commands) |
| `tests/planner.test.js` | Blueprint selection, plan graph, site vs blueprint precedence, website/sports/site missions |
| `tests/clarify.test.js` | Questions step: model-written questions (stub endpoint), factory's own questions with no endpoint / failed endpoint, brief, cleanup rules |
| `tests/agents.test.js` | Builtin agent materialisation, unknown task refusal, SSH config guard, test-count parsing |
| `tests/graph.test.js` | Dependency graph, readiness, cycles, blocking |
| `tests/store.test.js` | Durable store, restart, re-queue of in-flight tasks, event replay |
| `tests/preview.test.js` | Preview detection, static serving, link rewriting, live-site proxy and its failure |
| `tests/research.test.js` | Query building and registry discovery shapes |
| `tests/report.test.js` | Report markdown and numbers |
| `tests/learning.test.js` | Learned site specs re-planned |
| `tests/remote.test.js`, `tests/repair.test.js`, `tests/loop.test.js` | SSH session rules, remote patching, repair loop |
| `tests/chat.test.js` | Chat router intents |
| `tests/tools.test.js`, `tests/skills.test.js`, `tests/audit.test.js` | Replica tools, pinned skill packs, assembly audit |
| `tests/assembly.test.js`, `tests/architecture-mission.test.js` | Assembly engine, architecture mission |
| `tests/firecrawl.test.js`, `tests/refurbish.test.js`, `tests/wallet-service.test.js`, `tests/arena-adapter.test.js`, `tests/site-auth.test.js`, `tests/telegram.test.js` | Carried side capabilities |

## Baseline result in this environment

| Check | Status | Evidence |
| --- | --- | --- |
| `npm test` (whole suite) | **NOT TESTED** | This development device has no shell; the suite cannot be executed here. Must be run on a machine that can (`npm test`). |
| Docker build + server start | PASS | `publish_preview` built the image and started the server on the preview link repeatedly this session (last publish after the website/clarify changes). |
| Live site build (movie site) | PASS | Mission `msn_e9ee7e39b022`: Website blueprint, 3/3 tasks completed, the server reported 11 tests passed, preview state `live`, the site was opened in the in-app browser in dark and light themes and the cart panel worked. |
| Live clarify flows | PASS | One-question flow (kind named in the request) and two-question flow (kind open) observed on the deployed preview; answers recorded as messages. |
| Unit tests of the new engines (venture, interview loop, competition, spec, memory, routing, quality, auditor) | NOT TESTED | Do not exist yet — they are the deliverables of the coming phases. |

Rule from here on: a phase is not PASS without a real check. Where this device cannot run the
check, the phase is marked NOT TESTED or blocked on the runner, never green.

## Known test-suite risks observed

- The website blueprint's server tests previously took ~100 s in the deployed container because
  keep-alive sockets kept the `node --test` process alive (the container's CPU is throttled between
  requests). Fixed by closing connections in the test teardown (`closeAllConnections()`); the
  remaining time variance comes from the container's throttling, not the tests.
- Registry-dependent tests (research) must run with `FACTORY_RESEARCH_OFFLINE=1` or expect network
  variance; a live run this session recorded 5 unavailable registry calls and still completed.

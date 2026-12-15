# CORE_SYSTEM_VERIFICATION — the Venture OS, system by system

Date: 2026-12-15 · Branch: `feature/venture-os` · Baseline: `e9f99b5` + checkpoint `9da827a`
Method: the device has no shell. Every result below is real output of `node --test` executed
inside the deployed container through `POST /api/system/self-test` (see TEST_EVIDENCE.md), or a
field read back from a live mission created on the deployed preview build.

Statuses used in this document: **PASS**, **FAIL**, **BLOCKED**, **NOT TESTED** (nothing else).

## Phase overview

| Phase | What was verified | Status | Evidence |
| --- | --- | --- | --- |
| 0 | Repository state, branch, baseline and checkpoint recorded before any change | PASS | BASELINE_AUDIT.md; `9da827a` checkpoint; `main` untouched |
| 1 | Core systems unit/integration suite (10 files) | PASS | first run 56 / 52 pass / 4 fail (F1–F4); after fixes 58 / 58 pass |
| 2 | The rest of the suite (23 files) | FAIL | 21 files PASS (62/62, 23/23, 5/5, assembly, mission 2/2); `tests/site-auth.test.js` 3 FAIL (F7, pre-existing); `tests/arena-adapter.test.js` did not complete (F8, pre-existing) |
| 3 | Defects triaged and fixed with regression evidence (F1–F6, F9, F10) | PASS | BASELINE_AUDIT.md fix table; TEST_EVIDENCE.md |
| 4 | Core pipeline verified live end to end on the deployed build | PASS | Mission C `msn_26e98482ca72` (below) |
| 5 | Adversarial scenarios | FAIL | ADVERSARIAL_TEST_REPORT.md: 15 PASS (hostile-path inputs rejected, dead provider falls back, weak idea gates, broken input handled); 4 NOT TESTED; 1 FAIL — no authentication on the factory HTTP API (design gap S1, not a Venture OS regression) |
| 6 | Three end-to-end missions (A simple commercial, B innovative, C complex + security/architecture) | PASS | END_TO_END_ACCEPTANCE.md — A PASS, B found F10 → fixed → fresh B2 PASS, C PASS |
| 7 | Regression re-run after every fix and a final batched re-run | PASS | 58/58 core batch 4679 ms; 62/62; 23/23; 5/5; mission 10/10 |
| 8 | Deliverables, security/reliability review, release readiness | PASS | nine documents under `docs/validation/`; SECURITY_RELIABILITY_AUDIT.md; RELEASE_READINESS.md |

Phase 2 is **FAIL** only because of the two pre-existing items (F7, F8) that were recorded, not
weakened, and deliberately left unfixed in this mission. Every file that touches the Venture OS
is PASS.

## System-by-system verification

| System | Module | Unit/integration evidence | Live evidence on the deployed build | Status |
| --- | --- | --- | --- | --- |
| Venture brain (idea + market judgement) | `server/venture.js` | `tests/venture.test.js` 8/8 PASS (incl. new regression “an application is not generic…” and Persian «بله») | Mission C: `source: factory`, `verdict: promising`, overall 57 with real counts (GitHub, npm, Hacker News, Wikipedia). Mission B2: overall 55, differentiation 12 → pushback + approval gate, decision `keep` recorded | PASS |
| Founder interview | `server/interview.js` + `server/clarify.js` | `tests/interview.test.js`, `tests/clarify.test.js` PASS | Mission B2 (fa): one question at a time with options `Tracker / برنامهٔ من / نمیدانم، پیشنهاد بده`; founder answer stored, source `founder`. Mission C (en): `What should the app be called?` options TaskFlow/Task Management/Task Manager/dontKnow; answer `TaskFlow`. Mission B: `dontKnow` → suggested `Tracker`, source `suggested` | PASS |
| Three pathways + independent judge | `server/pathways.js` | `tests/pathways.test.js` PASS (F1 fixed: the judge's winner wins) | Mission C: `ran: true`, `judge.source: factory`, judge winner `alpha` (82 / 80 / 77) with reasons and weaknesses per pathway. Mission B2: `ran: true`, `source: factory`. Mission A (small request): `ran: false` (heavy stages skipped) | PASS |
| Specification | `server/spec.js` | `tests/spec.test.js` PASS (F3 fixed, all sections still required) | Mission B2: `spec.lang: fa`, vision, persona, features written from the request and founder answers | PASS |
| Technical proof (probes) | `server/probe.js` | `tests/probe.test.js` PASS; timeouts reduced (F9) | Mission C: `probes.ran: true`, candidate `@descope/node-sdk` accepted with reason (installs and loads; MIT; last release 2026-12-06; 0 advisories in audit); rejected []. Mission B2: candidate `tracker` rejected (“installed but did not load (exit 1)”) and recorded | PASS |
| Planner / blueprint selection | `server/planner.js` | `tests/planner.test.js` PASS (F2, F10 regressions) | Mission C: blueprint `taskflow`, `providerUsed: false`, selection hits from the request only (`task management`, `project management`, `assignments`, `notifications`, `administrative dashboard`, `user authentication`); 8 tasks. Mission B2: blueprint `general-app`, `APP_NAME: Tracker`, hits [] | PASS |
| Workforce (roles) | `server/workforce.js` | `tests/workforce.test.js` PASS | Mission C: `used: [backend, security, devops]`; T-foundation assigned to Security Engineer because “the task owns authentication or permissions”; 8 role assignments each with reason. Mission B2: `[backend, database, frontend, devops]` | PASS |
| Research | `server/research.js` | `tests/research.test.js` PASS | Mission C: 40 candidates evaluated, 3 components reused, 4 registry calls unavailable recorded in the report | PASS |
| Build → integrate → verify | `server/scheduler.js`, `server/verify.js` | `tests/mission.test.js` (2 tests) PASS — 24493 ms full mission | Mission C: 8/8 tasks COMPLETED (T-foundation, T-accounts, T-projects, T-tasks, T-notifications, T-administration, T-interface, T-delivery), verification `verified: true`, 34/34 tests. Mission B2: 5/5, 18/18 tests | PASS |
| Independent audit | `server/audit.js` | `tests/audit.test.js`, `tests/assembly.test.js` PASS | Mission C: `verdict: passed`, engineering 95, product 72, criteria correctness 100 / security 90 / performance 100 / tests 100 / accessibility 86 / value 43 / usability 86 / differentiation 58 / completeness 100 / viability 70, reasons list what is still below the bar. Mission B2: passed 95/72. Mission A: passed 99/79 | PASS |
| Memory and learning | `server/memory.js`, `server/learning.js` | `tests/memory.test.js`, `tests/learning.test.js` PASS | Mission C: `memory.remembered: 7`; Mission B2: 9; Mission B: 9 | PASS |
| Report | `server/report.js` | `tests/report.test.js` PASS | Mission C numbers: tasks 8, completed 8, failed 0, blocked 0, retries 0, agents 1, agentRuns 8, filesWritten 27, taskTests 8 files / 34 tests / 34 passed, projectTests 34/34, reusedComponents 3, candidatesEvaluated 40, commits 17, checks 5, failingChecks 0 | PASS |
| Preview of the built product | `server/preview.js` | `tests/preview.test.js` PASS | Mission C: `preview.state: live`, `kind: server`, `npm start (node src/server.js) · :57148 answered 200`, output captured. Mission B2: preview listed and served during the run (closed at completion) | PASS |
| Store, recovery after restart | `server/store.js` | `tests/store.test.js` PASS | Live container restart not exercised in this mission (deploy wipes the data directory) — see KNOWN_LIMITATIONS.md | NOT TESTED (live) |

## Pipeline stage verification — Mission C (`msn_26e98482ca72`) walk-through

1. **Venture** — `source: factory`, `verdict: promising`, overall 57; evidence from four sources
   with real totals; approval `required: false` (strong enough).
2. **Interview** — one dynamic question (the app name) generated for this project, multiple
   choice; founder answered `TaskFlow`; `done: true`, one turn.
3. **Pathways** — `ran: true`; three pathways scored by the independent factory judge
   (alpha 82 · beta 80 · gamma 77) with reasons per pathway.
4. **Spec** — written in the request language from the founder's request and answers.
5. **Probes** — `ran: true`; npm candidate installed, loaded, audited and accepted
   (`@descope/node-sdk`, MIT); all decisions recorded with reasons.
6. **Plan** — blueprint `taskflow` chosen from the founder's request text only
   (`providerUsed: false`); 8 concrete tasks with roles.
7. **Research** — 40 candidates, 3 reused components, unavailable registries recorded.
8. **Build** — 8/8 tasks COMPLETED, 27 files written, 17 commits, 8 agent runs.
9. **Verify** — `verified: true`, 34/34 project tests passed; dependency audit exit 0.
10. **Audit** — `passed` with engineering 95 and product 72 (bar 75 / 55), criteria and reasons
    recorded, including what is below the bar.
11. **Report** — numbers and status written; preview live and answering 200.
12. **Remember** — 7 entries remembered.

Every stage wrote its record on the mission (the same fields the unit tests assert). This is the
core-system PASS evidence.

## Conclusion

All five Venture OS systems (venture, interview, pathways + spec, probes/planner/workforce, and
audit/memory) pass their own suites and were observed working in order on two fresh live
missions on the deployed build. Two pre-existing failures (F7 deploy-workflow assertions, F8
arena-adapter hang) sit outside the five systems and remain recorded as FAIL / not completed.

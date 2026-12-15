# END_TO_END_ACCEPTANCE — three real missions, A / B / C

Date: 2026-12-15 · Branch: `feature/venture-os` · Deployed build: `https://code-studio-yuvo--preview.freemilk.app`
Method: each mission was created with `POST /api/missions { prompt }` on the deployed preview,
answered through `POST /api/missions/<id>/messages` exactly as the founder would in the chat, and
its record was read back from `GET /api/missions/<id>`. No field in this document is invented:
every number is a value returned by the live server.

Builds used, in order:
- **B1** — deployed build with fixes F1–F6 (before F9 and F10). Mission A ran here and exposed F9.
- **B2** — deployed build with F9 fix. Mission B (first run) ran here and exposed F10.
- **B3** — deployed build with F10 fix (the final build of this validation). Fresh Mission B2 and
  Mission C ran here; the 58/58 core test batch was also run on this build.

## Mission A — simple commercial site

- Prompt (fa): «یک سایت کافه با اسم کافه رز بساز» · id `msn_0c2f069d217a` · build B1.
- Venture: judged and market checked; no approval gate needed.
- Interview: `turns: []` — the small request was understood from the prompt (kind + name read
  from the prompt: `siteName: کافه رز`), no questionnaire forced on the founder.
- Pathways: `ran: false` — heavy stages correctly skipped for a small request.
- Plan: blueprint `website`; tasks 3/3 COMPLETED.
- Workforce: `architect`, `frontend`, `devops`.
- Audit: `verdict: passed`, engineering 99, product 79.
- Memory: remembered.
- Defect found here (F9): the probe phase took ~90 s because `npm install` had a 90 s timeout and
  the website candidate was rejected with an opaque `did not install (exit null)`. Fixed in
  `server/probe.js` (timeouts 30 s / 15 s / 25 s, clear timeout reason). Not re-run as a separate
  full Mission A after the fix; the fixed probe path was exercised by Mission C on B3.
- **Status: PASS** (with F9 found, fixed, regression in TEST_EVIDENCE.md).

## Mission B — innovative application idea (first run, found F10)

- Prompt (fa): «یک برنامه برای پیگیری کارهای روزانهٔ تیم کوچک با ورود بدون رمز و نمای امروز بساز»
  · id `msn_376db771bf4e` · build B2.
- Venture: judged; approval gate shown, founder answered keep → `decision: keep`.
- Interview: name answered `dontKnow` → suggested `Tracker`, `source: suggested`.
- Pathways: `ran: true`; winner `beta` with scores alpha 105 · beta 107 · gamma 93; the spec
  vision was taken from the beta concept.
- Probe: ran (after the F9 timeout fix).
- Build: completed 3/3; audit passed 99/74; memory remembered 9.
- **Defect F10:** the plan was `website` with `variables.APP_NAME: Site` and
  `planning.selection.hits: ["سایت"]` — the generated spec persona text («کاربر بازدیدکنندهٔ سایت»)
  contained «سایت» and the planner chose the blueprint from the enriched prompt instead of the
  founder's request. The mission “completed” but built the wrong blueprint: recorded here as
  **FAIL** for this run.
- Fix F10: `planMission` now takes `context.request` from the scheduler and uses only the
  founder's request for `selectBlueprint`, architecture/site mode, blueprint variables and
  `appNameFrom`; the enriched brief still goes to the model planner. Regression test added in
  `tests/planner.test.js`.
- **Status of the first run on B2: FAIL (product blueprint wrong) → fixed → re-run below.**

## Mission B2 — the same founder idea, fresh run on the final build

- Same prompt (fa) · id `msn_9b88f791617d` · build B3.
- Venture: `source: factory`, `verdict: promising`, overall 55; differentiation 12, value 74,
  market 100, competition 0; pushback with two reasons; **approval gate** with labels «مسیر متمایز
  را بساز» / «همین ایدهٔ خودم را بساز».
- Founder answer: «همین ایدهٔ خودم را بساز» → `approval.decision: keep`, answer stored.
- Interview (fa): `اسم برنامه چه باشد؟` with options `Tracker / برنامهٔ من / نمیدانم، پیشنهاد بده`;
  founder typed `Tracker` → turn `{id: name, source: founder}`, `done: true`.
- Pathways: `ran: true`, `source: factory`.
- Plan: **blueprint `general-app`**, `providerUsed: false`, hits `[]`; `variables.APP_NAME: Tracker`,
  `APP_SLUG: tracker`; 5 tasks. (F10 is gone: the persona still says «کاربر بازدیدکنندهٔ سایت» and no
  longer drags the blueprint.)
- Workforce: `backend`, `database`, `frontend`, `devops`, each assignment with its reason.
- Probes: `ran: true`; candidate `tracker` rejected with a specific reason — “installed but did not
  load (exit 1)” — instead of an opaque failure.
- Build/verify: 5/5 tasks COMPLETED; 18/18 tests passed; `verified: true`; 19 files, 11 commits,
  5 checks, 0 failing checks.
- Audit: `verdict: passed`, engineering 95, product 72, 5/5 promised parts delivered; criteria
  include accessibility 86 (one page scanned, “3 input(s) without a label”), differentiation 12,
  viability 85.
- Memory: `remembered: 9`.
- Preview: served during the run; at completion the record shows `state: closed`.
- **Status: PASS.**

## Mission C — complex application with security and architecture (dead model provider)

- Prompt (en): “Build a complete responsive task-management application with user authentication,
  project management, task assignments, notifications, database and administrative dashboard.”
  · id `msn_26e98482ca72` · build B3.
- Adversarial setup: settings were set to a dead provider (`baseUrl http://127.0.0.1:9/v1`,
  `model dead-model`, `apiKey broken-key`) before the mission, to prove the factory keeps working
  with no model at all. Provider was reset to `{ baseUrl: "", model: "" }` right after.
- Venture: `source: factory`, `verdict: promising`, overall 57 (value 43, market 25, competition
  96, differentiation 58, feasibility 88, cost 64, time 56); approval `required: false`.
- Interview (en): dynamic questions with options (observed `What should the app be called?` →
  TaskFlow / Task Management / Task Manager / I don't know — suggest one); founder sent
  `1. What should the app be called? → TaskFlow`; stored answer `TaskFlow`; `done: true`.
- Pathways: `ran: true`, `source: factory`, judge `source: factory`, winner `alpha` with scores
  alpha 82 · beta 80 · gamma 77, reasons and weaknesses per pathway.
- Spec: written in English from request + answers.
- Probes: `ran: true`; 40 candidates evaluated; `@descope/node-sdk` accepted (installs and loads;
  MIT; last release 2026-12-06; 0 advisories), rejected `[]`; 3 components reused; 4 unavailable
  registry calls recorded in the report.
- Plan: blueprint `taskflow`, `providerUsed: false`, selection hits all from the request
  (`task management`, `project management`, `assignments`, `notifications`,
  `administrative dashboard`, `user authentication`, `authentication`).
- Workforce: 8 tasks assigned to `backend`, `security`, `devops` — T-foundation to Security
  Engineer because “the task owns authentication or permissions”.
- Build: 8/8 COMPLETED — T-foundation, T-accounts, T-projects, T-tasks, T-notifications,
  T-administration, T-interface, T-delivery; 27 files written; 17 commits; 8 agent runs; 0 retries.
- Verify: `verified: true`; 34/34 project tests; dependency audit exit 0 (“declares no third-party
  dependencies”).
- Audit: `verdict: passed`; engineering 95, product 72; criteria correctness 100, security 90,
  performance 100, tests 100, accessibility 86, value 43, usability 86, differentiation 58,
  completeness 100, viability 70; 8/8 promised parts delivered; reasons recorded, including
  “public/index.html: no <h1>”.
- Memory: `remembered: 7`.
- Preview: `state: live`, `kind: server`, `npm start (node src/server.js) · :57148 answered 200`,
  startup output captured; the chat showed the live frame.
- **Status: PASS.**

## Acceptance checklist across the three profiles

| Capability | A (site) | B2 (general app) | C (complex app) |
| --- | --- | --- | --- |
| Idea judged with real market evidence | PASS | PASS | PASS |
| Founder approval respected | n/a (no gate) | PASS (keep recorded) | n/a (no gate) |
| Questions generated for this project only | PASS (none needed) | PASS (fa name) | PASS (en name) |
| Multiple-choice options present | n/a | PASS | PASS |
| Pathways + judge with reasons | PASS (skipped as small) | PASS | PASS |
| Spec written | PASS | PASS | PASS |
| Probes with reasons | fixed (F9) | PASS | PASS |
| Blueprint chosen from the founder's request | PASS | PASS (after F10 fix) | PASS |
| Workforce roles with reasons | PASS | PASS | PASS |
| All tasks completed | PASS 3/3 | PASS 5/5 | PASS 8/8 |
| Verification tests green | PASS | PASS (18/18) | PASS (34/34) |
| Independent audit verdict | PASS (99/79) | PASS (95/72) | PASS (95/72) |
| Memory remembered | PASS | PASS (9) | PASS (7) |
| Preview live | PASS | preview closed at completion | PASS (live, 200) |
| Works with model provider down | not tested on A | not tested on B2 | PASS |

## Conclusion

Three real profiles — simple commercial site, innovative small application, complex
authentication-and-architecture application — each completed on the deployed build with its own
venture judgement, dynamic multiple-choice interview, pathways, spec, probes, plan, workforce,
verification, independent audit, memory and (where applicable) live preview. Two product defects
surfaced on the way (F9 probe timeout, F10 planning input) and both were fixed with regression
evidence; the fresh B2 and C runs on the final build confirm the fixes live.

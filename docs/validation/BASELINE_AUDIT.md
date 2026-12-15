# BASELINE_AUDIT — independent validation of the Venture OS

Date: 2026-12-15 · Branch: `feature/venture-os` · Baseline commit: `e9f99b5`
Checkpoint commit made before any change: `9da827a` (carried the uncommitted website-blueprint
files of the previous session). No change was made on `main`; nothing was pushed.

## Repository at baseline

- `package.json`: `start`, `dev`, `test` (`node --test tests/*.test.js`), `check:auth`
  (Playwright 1.66.0 as the only devDependency). No runtime dependencies.
- 33 test files in `tests/`.
- The five systems of `e9f99b5` attach to the existing spine in `server/scheduler.js`:
  `venture → interview → pathways → spec → probes → plan → research → build → integrate → verify
  → audit → report → remember`. Every stage writes its own record on `mission` (`venture`,
  `interview`, `pathways`, `spec`, `probes`, `workforce`, `audit`, `memory`).

## How the suite was really run

This device has no shell. The suite ran **inside the deployed container** (same image as
production, `node:22-alpine`) through the app's own endpoint:

```
POST /api/system/self-test            → runs `node --test` over tests/
POST /api/system/self-test {files:[…]} → runs only those files
```

The `files` filter was added in this validation (default unchanged: the whole suite) because the
preview proxy cuts a single request at ~55 s and the whole suite runs longer than that. Each run
below is a real `node --test` process; the output and exit code are the ones returned by
`runCommand`.

## First baseline run and defects found (before any fix)

| # | Where | Result | Root cause | Class |
| --- | --- | --- | --- | --- |
| F1 | `tests/pathways.test.js` “a model writes the pathways and a separate call judges them” | FAIL: winner `alpha` ≠ `gamma` | `server/pathways.js` kept the deterministic winner when the independent model judge returned its own pick | product bug (routing/decision) |
| F2 | `tests/planner.test.js` “an application carries the name the user picked for it” | FAIL: `TaskFlow` ≠ `Workboard` | `appNameFrom` required the word “name” at the start of a line; interview answers read “1. What should its name be? → …”. Same class of gap in the website blueprint for the English phrasing “What should the site be called?” | product bug (interview answer → plan) |
| F3 | `tests/spec.test.js` “the specification carries every section…” | FAIL: “persona is missing” | test treated the persona object like a string (checked `.length`) | test bug |
| F4 | `tests/venture.test.js` “the founder's reply is read conservatively” | FAIL: `'keep' !== 'accept'` for «بله» | `\b` never matches after Persian letters (not `\w` in JS) | product bug (founder approval) |
| F5 | `tests/mission.test.js` full mission | FAIL: stopped at `VENTURING` | `scoreOpportunity` called any non-website blueprint `generic` (it used the website `domainOf` which defaults to `generic`), so the acceptance task-tracker prompt scored “weak” and the approval gate stopped it | product bug (venture scoring) |
| F6 | `tests/wallet-service.test.js` (6 tests) | FAIL: 401 instead of 201/422/503 | the test helper never sent the session token on POST/DELETE (the service reads it from the body or query) | pre-existing broken test helper (carried feature) |
| F7 | `tests/site-auth.test.js` (3 tests) | FAIL: deploy-workflow assertions | the deploy workflow was rewritten by an earlier session; these tests target an older shape | pre-existing, outside the five systems |
| F8 | `tests/arena-adapter.test.js` | did not complete | the file hangs past 55 s in the container (504 twice); its tests did not run to completion | pre-existing, outside the five systems |
| F9 | Live Mission A (website) | probe phase stalled ~90 s | `npm install` had a 90 s timeout and the candidate timed out with an opaque `exit null` | reliability defect |
| F10 | Live Mission B (`msn_376db771bf4e`) | a Persian task-tracker prompt planned as blueprint `website` with `APP_NAME: Site` | `planMission` chose the blueprint, variables and name from the **enriched** prompt (the generated persona said «کاربر بازدیدکنندهٔ سایت» → hit «سایت») instead of the founder's request | product bug (planning input) |

## Fixes made and regression evidence

| # | Fix | Regression |
| --- | --- | --- |
| F1 | `server/pathways.js`: the independent judge's winner now overrides the deterministic pre-score | `tests/pathways.test.js` green |
| F2 | `server/planner.js` + `server/blueprints/website/index.js`: the name is read from any answer line (`name|called|نام|اسم` before `→` or `:`); a regression assertion for the English site answer was added | `tests/planner.test.js` green |
| F3 | `tests/spec.test.js`: object-shaped sections checked as objects (assertions not weakened; all 12 sections still required) | `tests/spec.test.js` green |
| F4 | `server/venture.js`: the acceptance regex no longer uses `\b` after Persian words | `tests/venture.test.js` green |
| F5 | `server/venture.js`: `generic` now only applies to website/general-app prompts (and to explicit generic words); a regression test asserts the acceptance task-tracker prompt is not weak | `tests/venture.test.js` + `tests/mission.test.js` green |
| F6 | `tests/wallet-service.test.js`: the helper sends the token in the body for writes (the service's own contract; no assertion changed) | 6/6 wallet tests green |
| F9 | `server/probe.js`: install timeout 90 s → 30 s, load 15 s, audit 25 s; a timeout is said as “did not install (timed out after 30 s)” | live re-run; unit tests unchanged |
| F10 | `server/planner.js` + `server/scheduler.js`: `planMission({ context: { request } })` chooses the blueprint, architecture/site mode, variables and app name from the founder's request; the enriched brief goes only to `planWithProvider`; a regression test proves a generated brief mentioning «سایت» cannot flip the request's blueprint | `tests/planner.test.js` 58/58 core batch green; fresh live Mission B2 (`msn_9b88f791617d`) plans `general-app` with `Tracker` |

F7 and F8 were **not** fixed in this mission (outside the five systems; recorded under KNOWN_LIMITATIONS).

## Final state of this validation

All fixes F1–F6, F9 and F10 and the nine validation documents under `docs/validation/` are
committed together on `feature/venture-os` at the end of the mission. `main` was never touched
and nothing was pushed.


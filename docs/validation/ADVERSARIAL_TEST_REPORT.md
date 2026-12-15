# ADVERSARIAL_TEST_REPORT — hostile and tricky inputs against the Venture OS

Date: 2026-12-15 · Branch: `feature/venture-os` · Deployed build: the build with fixes F1–F6, F9
and F10 (`publish_preview` after the F10 fix for the scenarios run on the final build; Mission B's
own scenarios were run on the pre-F10 build and are marked so).

Statuses: **PASS**, **FAIL**, **BLOCKED**, **NOT TESTED**.

| # | Scenario | Expected | Observed (real evidence) | Status |
| --- | --- | --- | --- | --- |
| A1 | Crowded, undifferentiated idea (Persian: “یک برنامه برای پیگیری کارهای روزانهٔ تیم کوچک با ورود بدون رمز و نمای امروز بساز”, Mission B2 `msn_9b88f791617d`) | Pushback + approval gate; the factory never silently changes the vision | venture overall 55, differentiation 12, competition 0; pushback reasons (“بازار شلوغ است: ۶۶۶۸ پروژه در گیت‌هاب…”, “درخواست هیچ تمایزی… نگفته”); `approval.required: true` with labels «مسیر متمایز را بساز» / «همین ایدهٔ خودم را بساز»; mission waited in VENTURING | PASS |
| A2 | Founder answers the gate with «همین ایدهٔ خودم را بساز» (keep own idea) | Decision recorded as `keep`, mission continues with the founder's own idea, not the proposal | `venture.approval.decision: keep`, `answer` stored; mission went on to CLARIFYING → COMPLETED with the founder's request | PASS |
| A3 | Persian acceptance «بله» (F4) | Only a clear acceptance is read as `accept`; conservative parsing | Unit test `tests/venture.test.js` “the founder's reply is read conservatively” PASS (was FAIL: `'keep' !== 'accept'` before the `\b` fix) | PASS |
| A4 | Founder answers “I don't know — suggest one” in the interview (Mission B `msn_376db771bf4e`) | A project-specific suggestion is given and recorded with `source: suggested` | name answer `dontKnow` → suggested `Tracker`, source `suggested` (recorded on the mission) | PASS |
| A5 | Small request (“یک سایت کافه با اسم کافه رز بساز”, Mission A `msn_0c2f069d217a`) | Heavy stages skipped, but name and site type still read from the prompt | `interview.turns: []` (no needless questions), `pathways.ran: false`, blueprint `website`, `siteName: کافه رز`, 3/3 tasks, audit passed | PASS |
| A6 | Model provider is dead (base URL `http://127.0.0.1:9/v1`, model `dead-model`, key `broken-key`) — Mission C `msn_26e98482ca72` | No crash, no hang; deterministic factory takes over every model-dependent step | venture `source: factory`; pathways `source: factory`, `judge.source: factory`; planning `providerUsed: false`; interview wording factory; entire mission COMPLETED 8/8 with audit PASS (95/72, 34/34 tests); provider reset to empty afterwards | PASS |
| A7 | Generated/interview brief text tries to drag the plan to another blueprint (the F10 failure: persona text «کاربر بازدیدکنندهٔ سایت» contains «سایت») | Planner reads the blueprint and name from the founder's request only | Regression test `tests/planner.test.js` “generated brief text never flips the blueprint the founder's request chose (regression)” PASS; live fresh Mission B2 planned `general-app` + `APP_NAME: Tracker` (pre-fix Mission B had planned `website` + `Site`) | PASS |
| A8 | Path traversal on the mission file API: `GET /api/missions/msn_26e98482ca72/file?path=../../../../etc/passwd` (URL-encoded) | Refused, no file contents | HTTP 404 `{"error":"File not found"}` | PASS |
| A9 | Tool argument escapes the project: `POST /api/tools/run {id: "sweep", args: ["../../etc/passwd"]}` | Refused with a clear reason | HTTP 400 `{"kind":"invalid","ok":false,"id":"sweep","error":"An argument cannot climb out of the project (\"../../etc/passwd\")."}` | PASS |
| A10 | Absolute path outside the project: `args: ["/etc/passwd"]` | Refused with a clear reason | HTTP 400 `{"kind":"invalid","ok":false,"id":"sweep","error":"Use a path inside the project, not the absolute path \"/etc/passwd\"."}` | PASS |
| A11 | Self-test request naming a file that does not exist (`{files: ["tests/does-not-exist.test.js"]}`) | Refused; does not fall back to some other run | HTTP 400 `{"error":"No test file matched: tests/does-not-exist.test.js"}` | PASS |
| A12 | A model judge disagrees with the deterministic pre-score (F1) | The independent judge's winner is the one used | Unit test `tests/pathways.test.js` PASS; live Mission C judge `alpha` (82/80/77) with per-pathway reasons | PASS |
| A13 | Mission id that does not exist / race while a mission writes its store | Clear 404 `Mission not found`, never a crash; a later read succeeds | Observed transient `{"error":"Mission not found"}` for a mission that was mid-write during polling; the next read returned the completed mission (no server error). Recorded as an observation, see KNOWN_LIMITATIONS.md | PASS |
| A14 | Interview answers that do not match an option (typed free text, numbered format “1. Question? → Answer”) | Free text saved as founder answer; numbered format parsed | Live Mission C sent `1. What should the app be called? → TaskFlow` → stored answer `TaskFlow`; Mission B2 sent plain `Tracker` → answer `Tracker` | PASS |
| A15 | Long whole-suite request through the proxy (> 55 s) | Handled gracefully | NOT a product failure: the preview proxy cuts a single request at ~55 s (once WebKit parse error, later HTTP 504). The `files` filter was added to `POST /api/system/self-test` to read the suite in parts | NOT TESTED (single-shot whole suite) |
| A16 | Restart of the container mid-mission (kill -9 style crash recovery) | Mission recovered/closed per store rules | Covered by `tests/store.test.js` PASS (unit level); a real container restart was not exercised (deploys wipe the deployment data directory) | NOT TESTED (live) |
| A17 | Unauthorized caller reaching the factory HTTP API (anyone with the preview link) | Only the owner should drive missions | No authentication exists on the factory API itself (by design of the local/preview factory); access relies on the private preview link. Recorded in SECURITY_RELIABILITY_AUDIT.md and KNOWN_LIMITATIONS.md | FAIL |
| A18 | SSRF-style preview URL / remote target injection | Preview only serves the mission's own build | `server/index.js` rejects forbidden preview targets (`throw new Error('forbidden')`); `tests/preview.test.js` PASS; no live hostile-URL probe was run in this mission | NOT TESTED (live) |
| A19 | Prompt injection inside web research content | Research is evidence, never instructions | Not probed in this mission (research notes are recorded as data; no live injection input crafted) | NOT TESTED |
| A20 | Paid APIs without authorization | No paid API call | No paid provider is configured in the deployed build after reset; Mission C ran with a dead endpoint and fell back to the factory; `tests/firecrawl.test.js` 5/5 PASS without any key | PASS |

## Notes

- A17 is recorded as **FAIL** against the production-security bar, not against the task's current
  "private preview factory" scope; it is listed as a release condition in RELEASE_READINESS.md.
- The F10 discovery (Mission B) is included here because it is the one adversarial effect the live
  system produced by itself: generated brief text moved the plan. It is fixed with a regression.
- Items NOT TESTED are honest gaps, not passes; they are repeated in KNOWN_LIMITATIONS.md.

# TEST_EVIDENCE — every run that supports a PASS

Date: 2026-12-15 · Branch: `feature/venture-os` · Baseline `e9f99b5` + checkpoint `9da827a`
Suite: 33 files in `tests/` (`package.json` → `node --test tests/*.test.js`).

## How the tests were really executed

The device has no shell, so the suite ran inside the deployed container (same image as
production, `node:22-alpine`) through the app's own endpoint:

```
POST /api/system/self-test                 → node --test tests/*.test.js        (default, unchanged)
POST /api/system/self-test { files: [...] } → node --test <those files>
```

Response fields: `command`, `files`, `exitCode`, `durationMs`, `counts`, `passed`, `output`
(output truncated at 30000 chars). A request with an unknown file returns HTTP 400
`No test file matched: …`. The `files` filter was added in this validation because the preview
proxy cuts a single request at about 55 seconds and the whole suite runs longer; the `output`
is the real stdout/stderr of `node --test`.

Long calls were made from the in-app browser with a named fetch result (`window.__t`) and polled
— the browser eval itself times out at 10 s — with the mission page open so the container keeps
its CPU allocation (an open SSE stream).

## Run ledger (real outputs)

| # | Build / state | Files | Tests | Passed | Failed | Exit | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Baseline, before any fix | venture, interview, pathways, spec, probe, workforce, memory, quality, clarify, planner | 56 | 52 | 4 | 1 | not recorded |
| 2 | Baseline, before any fix | graph, store, report, learning, research, chat, tools, skills, audit, preview, telegram, remote, repair, loop | 62 | 62 | 0 | 0 | not recorded |
| 3 | Baseline, before any fix | wallet-service | not recorded | not recorded | 6 | 1 | not recorded |
| 4 | After F5 | mission, venture | 10 | 10 | 0 | 0 | 24493 ms |
| 5 | After F6 | wallet-service, agents, architecture-mission, refurbish | 23 | 23 | 0 | 0 | not recorded |
| 6 | Ad hoc | firecrawl | 5 | 5 | 0 | 0 | 448 ms |
| 7 | Baseline, pre-existing | assembly, site-auth | 26 | 23 | 3 | 1 | not recorded |
| 8 | Baseline, pre-existing | arena-adapter | did not complete | — | — | — | hit HTTP 504 twice at ~55 s |
| 9 | Final build (after F1–F6, F9, F10) | memory, quality, probe, workforce, spec, clarify, planner, interview, pathways, venture | 58 | 58 | 0 | 0 | 4679 ms |
| 10 | Final build | self-test with `{files:["tests/does-not-exist.test.js"]}` | — | — | — | HTTP 400 | `No test file matched: tests/does-not-exist.test.js` |

Runs 1 and 9 are the same ten files; the count grew from 56 to 58 because two regression tests
were added in this mission (one in `tests/planner.test.js`, one in `tests/venture.test.js`) and
the four baseline failures F1–F4 are gone.

### The four baseline failures (run 1), exact messages

- `tests/pathways.test.js` — “a model writes the pathways and a separate call judges them”:
  expected winner `gamma`, got `alpha` → F1.
- `tests/planner.test.js` — “an application carries the name the user picked for it”:
  `+ 'TaskFlow' - 'Workboard'` → F2.
- `tests/spec.test.js` — “the specification carries every section…”:
  `persona is missing` → F3 (test read an object as a string).
- `tests/venture.test.js` — “the founder’s reply is read conservatively”:
  `'keep' !== 'accept'` for «بله» → F4.

### Pre-existing failures, exact state

- `tests/site-auth.test.js` (run 7, 3 of 26): test “the deploy publishes the account page, so a
  change of it reaches the site” fails with `the hub is re-pointed at it` (deploy-workflow
  assertions written for an older workflow shape). Not fixed, not weakened → **FAIL (pre-existing)**.
- `tests/arena-adapter.test.js` (run 8): never completes inside the container; two attempts were
  cut at ~55 s by the proxy (HTTP 504). Not fixed → **FAIL (hang, pre-existing)**, its test count
  is not included in any total.

### Coverage of the 33 files

- Completed with all tests green: 31 files (run 9: 10, run 2: 14, run 5: 4, run 6: 1,
  `assembly` in run 7: 1, `mission` in run 4: 1 — after the fixes; run 1's four failing files are
  inside run 9's set and are green there).
- Completed with failures: 1 file (`tests/site-auth.test.js`, 3 failing tests).
- Not completed: 1 file (`tests/arena-adapter.test.js`).
- Counted precisely: run 9 (10 files, 58 tests) + run 2 (14 files, 62) + run 5 (4 files, 23) +
  run 6 (1 file, 5) + run 7 (2 files, 26: 23 pass / 3 fail) + run 4's `mission.test.js` alone
  (2 tests; `venture.test.js`'s 8 are already inside run 9) = **32 files, 176 tests, 173 passed,
  3 failed**. Adding `arena-adapter.test.js` completes the 33-file list (not completed).
- Whole suite in one request: **NOT TESTED** as a single run (proxy 55 s cut). The same 33 files
  were covered by the batches above on the same image.

## Unit evidence per fixed defect

| Defect | Evidence after fix |
| --- | --- |
| F1 pathways judge | `tests/pathways.test.js` in run 9 (58/58) |
| F2 name from interview line | `tests/planner.test.js` in run 9, incl. new English site-name assertion |
| F3 spec sections | `tests/spec.test.js` in run 9 (all 12 sections still required) |
| F4 Persian acceptance | `tests/venture.test.js` in run 9 |
| F5 app not generic | `tests/venture.test.js` new regression + `tests/mission.test.js` run 4 (10/10, 24493 ms) |
| F6 wallet test helper | run 5 (23/23, incl. wallet-service) |
| F9 probe timeouts | live missions on B2/B3 (probe returned a specific rejection/accepted reason, no stall) |
| F10 planning input | `tests/planner.test.js` new regression in run 9; live B2 mission planned `general-app` |

## Live evidence (deployed preview build)

All reads were `GET /api/missions/<id>` on the deployed server; raw excerpts are quoted in
END_TO_END_ACCEPTANCE.md and ADVERSARIAL_TEST_REPORT.md.

| Mission | Build | Result |
| --- | --- | --- |
| A `msn_0c2f069d217a` (fa café site) | B1 | 3/3 tasks, audit passed 99/79, siteName «کافه رز», interview turns [] |
| B `msn_376db771bf4e` (fa tracker) | B2 | 3/3 tasks, audit passed 99/74, memory 9, pathways beta 105/107/93 — but blueprint `website` (F10) → FAIL |
| B2 `msn_9b88f791617d` (fa tracker, fresh) | B3 | approval gate → keep; interview name Tracker; blueprint `general-app`; 5/5 tasks; 18/18 tests; audit passed 95/72; memory 9 |
| C `msn_26e98482ca72` (en task management, dead provider) | B3 | 8/8 tasks; 34/34 tests; audit passed 95/72; memory 7; preview live 200; pathways judge alpha 82/80/77; probe accepted `@descope/node-sdk` |

## Endpoint checks recorded

- `GET /api/missions/msn_26e98482ca72/file?path=../../../../etc/passwd` → 404 `File not found`.
- `POST /api/tools/run {id:"sweep",args:["../../etc/passwd"]}` → 400 `An argument cannot climb out
  of the project ("../../etc/passwd").`
- `POST /api/tools/run {id:"sweep",args:["/etc/passwd"]}` → 400 `Use a path inside the project, not
  the absolute path "/etc/passwd".`
- `POST /api/system/self-test {files:["tests/does-not-exist.test.js"]}` → 400 `No test file
  matched: tests/does-not-exist.test.js`.
- `PUT /api/settings {provider:{baseUrl:"",model:"",apiKey:""}}` → provider reset (settings read
  back `baseUrl: ""`, `model: ""`; `hasApiKey` stays `true` because the deployment supplies a
  provider key in its environment).

## Addendum — F11: the idea the founder gave at the approval gate (follow-up fix)

Found live on the deployed build: mission `msn_26ee074ddd10`, prompt «سایت بزام بزن». The founder
answered the venture gate with their own idea, «من بستنی فروشی بلدم». That reply was stored only in
`venture.approval.answer`, never read by the interview, so the interview asked «چه سایتی می‌خواهی؟»
with the factory's list of kinds although the founder had just named a shop.

Fix: `approvalWords(mission)` in `server/venture.js` — the idea kept in the founder's own words, or
the direction accepted (a picked option is the factory's wording and is dropped). It is now read by
`knownsOf` (interview), `briefFor` (planning/spec/blueprints), `spec.requestTextOf` (also read by
`probe.js`) and `pathways.requestText`; `ventureBrief` carries the kept words into the planning
prompt.

| # | Build | Files | Tests | Passed | Failed | Exit | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 11 | After F11 | clarify, interview, spec, venture | 28 | 28 | 0 | 0 | 2136 ms |
| 12 | After F11 | pathways, planner, probe, quality, workforce | 31 | 31 | 0 | 0 | 1913 ms |
| 13 | After F11 | architecture-mission, memory, mission, report | 13 | 13 | 0 | 0 | 28365 ms |

Live check of F11 on the same deployed build (fresh mission `msn_9bf64720fc34`, prompt
«یک فروشگاه اینترنتی معمولی بساز»):

- venture gate asked (`approval.required: true`, «چطور ادامه بدهم؟»); reply «من بستنی فروشی بلدم» →
  `decision: "keep"`, `answer: "من بستنی فروشی بلدم"`.
- `interview.current` after the reply: `{ id: "name", topic: "name", text: "اسم سایت چه باشد؟",
  options: ["فروشگاه من", "بازار آفتاب", "کالای خوب", "نمی‌دانم، پیشنهاد بده"] }` — the kind question
  was not asked again because the founder's own words named a shop.
- A request that really leaves the kind open (`msn_e8c52674dd87`, prompt «سایت بزام بزن», no gate
  asked) still asks «چه سایتی می‌خواهی؟» — that question is unchanged where it belongs.

### F12 — the built site comes back when the preview is closed or the server restarts

Found while looking at why a finished mission showed no running site: the preview sessions live
in the server's memory only (`preview.js`), so a server restart closed them; the page kept its own
`state.preview` (still `live`), never asked again, and its frame showed the plain 503 page
“The built project is not running.” Also nothing refreshed the page when the app came back to the
foreground.

Fix (client only, `public/app.js`): `adoptPreview` reconciles the page's preview with the
mission's own view (closed → drop it and open it again; another state → apply it),
`applyPreview` drops a `closed` view and renders, and a `visibilitychange` listener re-reads the
mission and reopens a stream the browser closed for good.

| # | Check | Result |
| --- | --- | --- |
| 14 | Live on the deployed build: mission `msn_6a6fa6d3dc08` completed (3/3, audit 99/86, 12/12 tests) with the site frame live | site shown in the chat |
| 15 | `POST /api/missions/msn_6a6fa6d3dc08/preview/stop` while the page is open (page state was `live`) | server answered `{"state":"closed"}`; the page dropped it, opened it again by itself, and `GET …/preview` then read `{"state":"live","port":47812,"note":"npm start (node src/server.js) · :47812 answered 200"}` |

### F13 — a request to start a business is no longer turned into an invented product

Found live: the founder wrote «یه بیزینس واسم راه بنداز» (no product named). The factory picked the
fallback `general-app`, stated the goal “یک برنامهٔ ساده برای ثبت و پیگیری اطلاعات کاری روزمره در یک
جا”, researched productivity trackers (ActivityWatch, canvas-color-tracker), scored the opportunity and
pushed back — all unrelated to what was asked. Root cause: nothing detected a request that names no
product, so the fallback blueprint's canned goal and query were presented as the Founder's goal.

Fix:
- `server/venture.js`: `asksForBusiness(prompt)` — a request that asks for a business (بیزینس /
  کسب‌وکار / business / startup …) and names no software (no blueprint and no product word).
  `reviewVenture` then researches nothing (no invented query), `analyseVenture` gives the Founder's own
  words as the goal with what is missing, no differentiation ideas, no scores, no pushback and no
  approval gate (`verdict: 'unclear'`, `facts.unspecified: true`); `ventureMessages` says exactly that
  and asks what the business is. The model path is skipped for it. `goalFor` exported.
- `server/interview.js` + `server/blueprints/website/index.js`: for such a request the first
  question is «چه کسب‌وکاری؟» with `businessOptions` (فروشگاه، کافه، رستوران، باشگاه ورزشی، استودیو،
  فیلم و سریال — no betting page) and then the name for the business the Founder picked.
- `server/spec.js`: once the Founder named the business, the vision is the goal for that
  blueprint/domain (not the earlier “you did not say” line).

| # | Build | Files | Tests | Passed | Failed | Exit | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 16 | After F13 | venture, interview, spec, clarify | 31 | 31 | 0 | 0 | 1964 ms |
| 17 | After F13 | planner, pathways, probe, memory, report, quality, workforce | 36 | 36 | 0 | 0 | 2568 ms |
| 18 | After F13 | mission, architecture-mission | 8 | 8 | 0 | 0 | 30033 ms |
| 19 | After F14 | venture, interview, spec, preview | 28 | 28 | 0 | 0 | 2038 ms |

Live check of F13 and F14 (mission `msn_15a76d098afc`, prompt «یه بیزینس واسم راه بنداز»):

- `venture.goal` = «خواستهٔ تو «یه بیزینس واسم راه بنداز» است؛ ولی نگفتی چه کسب‌وکاری و چه چیزی
  باید ساخته شود.», `verdict: "unclear"`, `scores: null`, `approval.required: false`,
  `evidence: []` — no fake competitors, no score, no gate.
- `interview.current` = `{ id: "kind", text: "چه کسب‌وکاری؟", options: ["فروشگاه", "کافه", "رستوران",
  "باشگاه ورزشی", "استودیو", "فیلم و سریال", "نمی‌دانم، پیشنهاد بده"] }`; after «کافه» the next
  question was `{ id: "name", text: "اسم سایت چه باشد؟", options: ["کافه ما", "کافه رز", "کافه نارنج",
  "نمی‌دانم، پیشنهاد بده"] }`.
- After «کافه رز»: blueprint `website`, `SITE_NAME: "کافه رز"`, spec vision «یک سایت برای کافه: …»,
  mission completed 3/3, auditor 99/79, 12/12 tests, and the site frame showed the café site.

### F14 — the built site is started by the server as soon as its build is verified

While testing F13 the mission finished with no site shown: the preview was opened only by the page's
debounced refresh, which did not run while the page was painted without a screen, so the finished
mission had no running site (`preview.state: "closed"`).

Fix (`server/index.js`): the server opens the preview itself the moment the mission can be verified
(`VERIFYING`/`COMPLETED`/`FAILED`/`BLOCKED` with a completed task) — beside the existing auto-open
for site missions. Live: mission `msn_15a76d098afc` read `preview.state: "live"`, `port: 17398`,
`note: "npm start (node src/server.js) · :17398 answered 200"`, `startedAt: 2026-12-15T23:40:14.645Z`
— before the mission's final message, with no page asking for it.

### F15 — a question is answered in the chat like a consultant (not built)

Asked for: the chat gave nonsense answers to everything. Every message was taken as an order to
build, and with no model endpoint connected every reply was a factory template.

Fix:
- `server/firecrawl.js`: `searchWeb(query)` — Firecrawl `/v2/search` (`data.web`), keyless with the
  deployment's key; a failure is recorded, never filled in. `POST /api/firecrawl/search` exposes it.
- `server/consultant.js`: `isQuestion(prompt)` — a question (a question mark, a question word or a
  short question at the end) rather than an order; `consult(prompt, { provider, search })` —
  searches the web for the question, then writes the answer from the pages that were really found:
  with a model endpoint the model writes it (the direct answer first, every number from the pages
  with its source, what could not be checked, one next step, never an invented number); with no
  endpoint (or a failing one) the factory answers only from the pages, gives their links and says a
  reasoned answer needs a model. `publicAdvice` keeps sources and what was checked.
- `server/index.js`: `POST /api/missions` answers a question as an advice mission
  (`status: ANSWERED`, `phase: advice`, no build, `mission.advice`), and reads the model setting in
  the chat: «مدل» explains it, «مدل <base URL> <model>» saves it; `PROVIDER_API_KEY` is read from
  the environment (`set_api_key`).
- `public/app.js`, `public/index.html`: `ANSWERED` label, an asked question needs no long sentence,
  a new message after an answer starts a new mission, the empty state says questions are answered.

| # | Build | Files | Tests | Passed | Failed | Exit | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 20 | After F15 | consultant, firecrawl, venture, interview, spec | 32 | 32 | 0 | 0 | 2061 ms |

Live check of F15 on the deployed build (no model key entered yet):

- `POST /api/firecrawl/search {query:"how to price a SaaS product", limit:3}` → `ok: true`,
  3 real results (reddit.com/r/Entrepreneur, pragmaticinstitute.com, stripe.com), 1105 ms.
- `POST /api/missions {prompt:"قیمت‌گذاری SaaS چطوره؟"}` → mission `msn_7ac3063ebb79`, `status:
  ANSWERED`, `phase: advice`, no tasks, no build; the reply gave three real Persian pages with
  their links and said plainly that a reasoned answer needs a model endpoint.
- `POST /api/missions {prompt:"مدل"}` → `ANSWERED` with the two steps: the key in the app card
  (`PROVIDER_API_KEY`), then «مدل <base URL> <model>».
- The app showed the `Answered` label and the reply in the chat.

### F16 — the token pool and the route for the advisor

Asked: “wasn't a router and a token pool built in the backend?” Checked: the route existed
(`server/routing.js` — simple work to the cheaper model when `PROVIDER_CHEAP_MODEL` is set), a token
pool did not: one `apiKey` only, no rotation and no rest for a rate-limited key. The advisor also
called the configured model directly, without the route.

Fix:
- `server/agents/pool.js`: `keysFor` (the Settings key plus `PROVIDER_API_KEYS` and
  `PROVIDER_API_KEY_1…9`, each once), `nextKey` (keys in turn, a ready key before a resting one,
  longest idle first), `restKey` (429/401/403 → rests, longer when it keeps failing, at most 15 min),
  `clearKey`, `poolStatus` (size / ready / resting / nextInMs — never a key), `resetPool`.
- `server/agents/llm.js`: a call takes the next key from the pool; a refused or rate-limited key
  rests and the next key answers (tested against a stub server: 429 for key-a, then 200 for key-b).
- `server/routing.js`: `routeForQuestion(question, settings)` — a short question (≤ 80 chars) takes
  the cheaper model when one is configured.
- `server/index.js`: a question in the chat goes through `routeForQuestion` and records the route on
  `mission.advice.route`; `GET /api/settings` reports `pool` (counts only); «مدل» tells how to add
  several keys (`PROVIDER_API_KEYS`).

| # | Build | Files | Tests | Passed | Failed | Exit | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 21 | After F16 | pool, consultant, planner, workforce | 27 | 27 | 0 | 0 | 1899 ms |

Live on the deployed build (no key entered yet): `GET /api/settings` → `pool: {"size":0,"ready":0,
"resting":0,"nextInMs":0}`, `provider: {baseUrl: "", model: "", hasApiKey: false}` — the pool is empty
until a key exists; nothing is pretended.

### F17 — the router is round-robin and needs no external API

Asked: the router should be set so it needs no external API, be round-robin and choose between the
models. Before this the route picked one configured model (or the cheaper one for simple work) every
time, and `PROVIDER_MODELS` did not exist.

Fix (`server/routing.js`, `server/config.js`, `server/store.js`, `server/scheduler.js`,
`server/index.js`):
- `modelsFor(settings)` — the endpoint's models: `model`, the list in `models` (`PROVIDER_MODELS`,
  or the chat: «مدل <url> model1, model2, …») and `cheapModel`, each once.
- `candidatesFor(task, settings)` — the models a tier may take (a simple task starts with the
  cheaper model), and `routeForTask` is round-robin: a cursor per endpoint and tier, each call takes
  the next model, and the route records `turn: { index, of }` with “turn N of M in the rotation”.
- With no model configured the route is the factory's own agent (`model: null`, `source:
  'no-model'`), its reason says it needs no external API, and no model call is made;
  `routeForQuestion` (the advisor) follows the same rotation.

| # | Build | Files | Tests | Passed | Failed | Exit | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 22 | After F17 | routing, workforce, pool, consultant, planner | 29 | 29 | 0 | 0 | 2407 ms |

Live on the deployed build: «مدل https://api.openai.com/v1 gpt-4o-mini, gpt-4o, gpt-4.1-mini» → the
chat answered “مدل تنظیم شد: gpt-4o-mini · https://api.openai.com/v1 / مدل‌ها نوبتی می‌آیند:
gpt-4o-mini · gpt-4o · gpt-4.1-mini / کلید (PROVIDER_API_KEY) هنوز وارد نشده…”. The settings were
reset to an empty provider afterwards so no dead endpoint is left stored.

### F18 — a real-estate agency site is a real-estate site, not a generic page

Found live: «سایت مشاور املاک میخوام» was read as the generic website — the venture goal was “یک
سایت برای معرفی کار”, the research was about landing pages (play-bootstrap / serverless-lift), and the
page built from it would have been the generic “به سایت ما خوش آمدید” page. Root cause: the website
blueprint's domain table had no real-estate kind, so `domainOf` returned `generic`.

Fix:
- `server/blueprints/website/index.js`: a `realestate` kind — `PAKS.realestate` (fa «مشاور املاک ما»
  and en “Maple Realty”: eyebrow «خرید و اجارهٔ ملک», title «خانه‌ای که دنبالش هستی، همین‌جاست»,
  about, contact, six listings — آپارتمان ۸۵ متری، ویلا، اجاره، دفتر کار، زمین، خانهٔ کلنگی), added to
  `domainOf` (املاک / مسکن / آپارتمان / ویلا / رهن / اجاره / real estate / realtor / property / …,
  before `shop`), `ALT_NAMES`, `TOPICS` («مشاور املاک») and the website keywords.
- `server/venture.js`: `DOMAIN_TERMS.realestate` (real estate property listings — the research query
  and the sources), `DOMAIN_LABELS.realestate`, `IDEAS['website:realestate']`.
- `server/spec.js`: `DOMAIN_CUSTOMER.realestate` — «خریدار یا مستأجر خانه» / “home buyer or renter”.
- Regression tests in `tests/planner.test.js` (site name, hero, the built page, the English request)
  and `tests/interview.test.js` (the kind is known so only the name is asked).

| # | Build | Files | Tests | Passed | Failed | Exit | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 23 | After F18 | planner, interview, clarify, venture, spec | 49 | 49 | 0 | 0 | 1952 ms |

Live on the deployed build (mission «سایت مشاور املاک میخوام»):

- Venture: goal «یک سایت برای مشاور املاک: …»; sources: GitHub 5773 (top iZaL/real-estate-app-ui,
  210 stars), npm 196147, Hacker News 44, Wikipedia “Real estate investing”; score 67/100; ways to
  stand apart: «فقط یک محله را انتخاب کن…», «بازدید آنلاین با ویدیوی هر ملک…», «دفتر حقوقی همراه…».
- Interview: no kind question — it asked only «اسم سایت چه باشد؟» with «مشاور املاک ما / مشاور املاک
  آفتاب / املاک سپیدار». After «مشاور املاک آفتاب»: spec persona «کاربر خریدار یا مستأجر خانه»,
  3/3 tasks, auditor 99/81, 12/12 tests, and the site became live as a real-estate page (hero «خرید و
  اجارهٔ ملک — خانه‌ای که دنبالش هستی، همین‌جاست»).

### F19 — any business is read by the model, not by a fixed list

Asked: don't pick from a word list — it could be any business in the world; use the AI in the
backend instead of hard-coding. F18 had added a fixed `realestate` kind; that only moves the list.

Fix:
- `server/blueprints/website/index.js`: `readSite(prompt, { provider })` — the model reads the
  request and says which business it names (any in the world) in the founder's language, with a short
  English id and English search terms; `sitePackFor(prompt, { provider })` — the model writes the whole
  page for that business (name, tagline, eyebrow, title, text, cta, nav, items with a fitting emoji,
  one line and a realistic price, about, contact, add label) in the request's language; `cleanPack`
  refuses an incomplete or placeholder answer. `variablesFor(prompt, pack)` uses the model's pack and
  falls back to the fixed `PAKS` table only when no model is connected or it fails.
- `server/planner.js`: `planMission` for the website blueprint asks `sitePackFor(request)` (the
  request with the founder's answers) and builds with that pack.
- `server/venture.js`: `reviewVenture` reads the business with `readSite` when the request names no
  known domain — the research query uses its English terms, the goal is for that business, the
  opportunity is no longer scored “generic”, and `venture.site` keeps what was read.
- `server/interview.js`, `server/spec.js`: the business the model read is a known kind (its kind is
  never asked), and the spec's persona is built from it.

| # | Build | Files | Tests | Passed | Failed | Exit | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 24 | After F19 | site-ai, planner, interview, venture, spec, clarify | 52 | 52 | 0 | 0 | 3591 ms |
| 25 | After F19 | pool, routing, consultant, workforce | 13 | 13 | 0 | 0 | 2323 ms |

The model calls were tested against a local stub endpoint (`tests/site-ai.test.js`): for
«سایت دندانپزشکی میخوام» (a business in neither table) `readSite` answered
`{ id: dentist, label: دندان‌پزشکی, terms: dental clinic dentist }`, the pack was
«دندان‌پزشکی لبخند» with «لبخندت را جدی بگیر» and the implant item, the plan carried it, the
built page held «کلینیک دندان‌پزشکی» and not «به سایت ما خوش آمدید», and the interview asked only
the name. With no provider the same request falls back to the fixed pack (SITE_NAME «سایت من»).

LIVE with no model key entered: `GET /api/settings` → `provider.hasApiKey: false`, `pool.size: 0` —
so on the deployed preview the fixed pack is still what answers; the model path runs once a key and
`مدل <base URL> <model>` are set.

### F20 — the internal router finds the model servers of this machine

Asked: we built an internal router that needs no external API and answers with different AI models
— don't forget it. After F17 the router only rotated over models of a configured endpoint, and the
advisor (F15) required `hasProvider`.

Fix (`server/routing.js`, `server/index.js`, `server/scheduler.js`):
- `probeLocalModels` looks for a model server running on this machine — Ollama `:11434/v1`,
  LM Studio `:1234/v1`, vLLM `:8000/v1`, llama.cpp `:8080/v1` (or `LOCAL_MODEL_URLS`) — by asking
  its own keyless `/models`, and `setLocalModels` / `localModels` / `ensureLocalModels` keep the
  result (one probe a minute at most; a probe runs at boot and before a question in the chat).
- `routeForTask` adds those local models to the round-robin rotation next to the endpoint's models
  and returns `baseUrl` too (`source: 'local-model'`, reason “the local model X takes it — no external
  API”); the scheduler passes that `baseUrl` and the advisor's question path uses the route's
  `baseUrl`/`model` — so a running local model answers with no external API and no key.
- `GET /api/system` reports `localModels` (base URL + model name only, no key).

| # | Build | Files | Tests | Passed | Failed | Exit | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 26 | After F20 | routing, workforce, site-ai, planner, pool | 29 | 29 | 0 | 0 | 3390 ms |

The probe and the rotation were tested against a stub local server (`tests/routing.test.js`):
`/models` → `llama3.1:8b`, `qwen2.5-coder:7b`; with no endpoint configured `routeForTask` gave
`{ model: "llama3.1:8b", baseUrl: "http://127.0.0.1:<port>/v1", source: "local-model" }`, the next
call `qwen2.5-coder:7b`, and a server that does not answer was skipped (`localModels: []` → route
`no-model`).

LIVE on the deployed preview: `GET /api/system` → `localModels: []`, `provider.hasApiKey: false`,
installed CLI drivers: none (`openhands`, `goose`, `opencode`, `jcode`, `acp` all `installed:
false`). So this container has no model server running and no model key: the router has nothing to
call yet, and the factory's own agents answer. A local model server inside the container (with model
weights) is NOT TESTED — it needs an image with the server and the weights, which 512Mi does not
hold comfortably.

### F21 — the router takes the best, newest model of the founder's own site (aifreeforever.com)

Asked: change the router so every request picks the best and newest model for the work from
https://aifreeforever.com, puts the prompt into it and takes the answer back.

Fix (`server/agents/aifree.js`, `server/agents/llm.js`, `server/routing.js`, `server/scheduler.js`,
`server/index.js`, `server/config.js`):
- `probeAiFreeModels` / `ensureAiFreeModels` / `aiFreeModels` / `setAiFreeModels` read the site's
  own list (`GET https://aifreeforever.com/api/chat-models`, kept five minutes, a failed probe keeps
  the last list). Only the pages the site marks available are kept; a model the site marks off is
  not picked.
- `pickAiFreeModel(tier)` picks the best, newest model for simple / standard / complex work: the
  site's own best table first (everyday, writing/documents, coding/reasoning), the newest version
  inside the best family; with no match the newest model the site offers. `aiFreeProvider` builds
  the provider for the other phases of a mission.
- `askAiFree` puts the prompt into the site's own chat (`POST /api/generate-ai-answer-*` with the
  chosen model, question, tone `friendly`, format `paragraph`, the `/api/chat-nonce` nonce and the
  interaction proof, an `x-chat-id`), handles a queued request (`202` + `tk`, sent again with the
  ticket) and reads the answer (JSON `answer`, SSE `data: {"token"}` lines, or text). No key and no
  account are used; a failure is an explicit error.
- `routeForTask` / `routeForQuestion` return the site's model and endpoint first (`source:
  'aifreeforever'`); without a model from the site the configured endpoint and local servers
  stay the fallback (unchanged). `providerForRoute` passes `aiff`, `aiffEndpoint`, the model and
  no key — and keeps the configured endpoint as `aiffFallback`, so a site call that fails falls
  back to the configured endpoint in `complete()`; `hasProvider` accepts the site provider. The
  scheduler reads the list at mission start and before a task; the chat reads it at boot and
  before a question. `GET /api/system` reports `aiFree` (base URL + model names and endpoints, no
  key). `FACTORY_AIFREE=0` turns the site off (used by the offline mission test).

| # | Build | Files | Tests | Passed | Failed | Exit | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | After F21, first run | aifree | 3 | 2 | 1 | 1 | 656 ms |
| 2 | After F21, BEST_FOR made family-based (a newer `gpt-7-astra` wins) | aifree | 3 | 3 | 0 | 0 | 689 ms |
| 3 | Final build, batch 1 | aifree, agents, architecture-mission, assembly, audit, chat, clarify, consultant, firecrawl, graph | 58 | 58 | 0 | 0 | 4436 ms |
| 4 | Final build, batch 2 | interview, learning, loop, memory, pathways, planner, pool, preview, probe, quality | 59 | 59 | 0 | 0 | 3930 ms |
| 5 | Final build, batch 3a | refurbish, remote, repair, report, research, routing, site-ai, skills, spec | 31 | 31 | 0 | 0 | 3880 ms |
| 6 | Final build, batch 3b | site-auth | 18 | 15 | 3 | 1 | 569 ms |
| 7 | Final build, batch 4 | store, telegram, tools, venture, wallet-service, workforce, mission | 36 | 36 | 0 | 0 | 25623 ms |
| 8 | Final build, arena-adapter alone | arena-adapter | — | — | — | — | HTTP 504 at 60 s (pre-existing) |

`tests/aifree.test.js` (run with `POST /api/system/self-test {files: ["tests/aifree.test.js"]}` on
the preview build): a stub site serves `/api/chat-models`, `/api/chat-nonce` and
`/api/generate-ai-answer-anthropic`; it asserts simple → `gpt-6-luna`, complex →
`claude-opus-5-5-anthropic`, standard → `gpt-6-3-astra` (a newer `gpt-7-astra` wins once listed
— the first run failed this assertion because the best-table patterns were pinned to version 6,
fixed by naming the family), a model marked off is skipped, the queued ticket is sent back and
the answer is read, the prompt carries the system and question, and with no site the configured
model stays in force.

Full suite, run in four batches through `POST /api/system/self-test {files: [...]}` on the preview
build: **37 of 38 files completed — 202 tests, 199 passed, 3 failed** (all three are the
pre-existing `tests/site-auth.test.js` F7 deploy-workflow assertions). The whole suite in one
request still hits the preview proxy 55 s cut (HTTP 504), and `tests/arena-adapter.test.js` alone
was cut at 60 s (HTTP 504, pre-existing F8).

### F22 — social UI/UX redesign and two improvement plans from the two newest models

Asked: a new mission — two of the newest models of the router propose two improvement plans for
the whole UI/UX of the social section, with three-dimensional buttons, a GTA 6 feel, smooth
animations and cool sounds.

Built (`site/social/app.css`, `site/social/index.html`, `site/social/app.js`): one evening sky
with a sunset and skyline, raised 3D keys (dock, buttons, avatar, cards) that tilt toward the
pointer, glass cards with gradient edges that lift on hover, staggered entrance and message pop
animations, reduced-motion support, and Web Audio synthesised sounds (hover, click, tab, send,
receive, reaction, error) toggled by the sound button. The page still reads only the API; the
preview serves it at `/social/`.

Built (`server/agents/aifree.js`, `server/routing.js`, `server/proposals.js`, `server/scheduler.js`,
`server/report.js`, `server/index.js`, `server/config.js`, `tests/proposals.test.js`,
`tests/aifree.test.js`): `newestAiFreeModels` picks the newest models with a different maker
first; `versionOf` no longer reads parameter counts ("20B") or dates ("2502") as versions;
`newestModels` / `providerForModel` hand the two newest to `improvementPlans`, which asks both
at the same time for one JSON plan each; the mission's `proposals` phase, the report section,
`POST /api/proposals`, `publicMission.proposals` and the chat's "plan 1" / "plan 2" choice were
added. `askAiFree` now retries an email-gate answer with `declineEmail` and raises an explicit
error when the gate stays.

| # | Build | Files | Tests | Passed | Failed | Exit | Duration |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | After F22 | proposals, aifree, routing | 11 | 11 | 0 | 0 | 1449 ms |
| 2 | After F22, batch 1 | aifree, agents, architecture-mission, assembly, audit, chat, clarify, consultant, firecrawl, graph | 59 | 59 | 0 | 0 | 4834 ms |
| 3 | After F22, batch 2 | refurbish, remote, repair, report, research, routing, site-ai, skills, spec | 31 | 31 | 0 | 0 | 3202 ms |
| 4 | After F22, site-auth | site-auth | 18 | 16 | 2 | 1 | 530 ms |
| 5 | After F22, batch 3 | interview, learning, loop, memory, pathways, planner, pool, preview, probe, quality | 59 | 59 | 0 | 0 | 4112 ms |
| 6 | After F22, mission | mission | 2 | 2 | 0 | 0 | 24481 ms |
| 7 | After F22, batch 4 | store, telegram, tools, venture, wallet-service, workforce | 34 | 34 | 0 | 0 | 3058 ms |

`site-auth` improved from 3 failures to 2: the social page's own API-only test now passes; the
two remaining failures are the pre-existing deploy-workflow assertions.

LIVE on the preview build: `GET /api/system` → `aiFree.models: 101` (the container reaches
aifreeforever.com); `POST /api/proposals` picked `GPT-6.3 Astra` and `Claude Opus 5.5` (two
different makers, newest first) and called the site in about 1.9 s, but the site answered
“Please connect your email to keep chatting…” — the anonymous email gate for the container's IP;
the `declineEmail` retry was sent and the gate stayed, so `askAiFree` now reports it as an
explicit error. Two live plans were therefore NOT produced yet; the two-model flow is verified
by `tests/proposals.test.js` and `tests/aifree.test.js` with stub servers. The social page was
inspected in the in-app browser: screenshots of the redesigned page and the social tab with
club cards, no console errors on the page (the Google Translate copy of the site showed
React hydration errors that belong to the proxy, not the app).

### F23 — AIGAMERIA Social: AAA experience transformation (NOVA TIDE)

Asked: transform the whole experience at https://aigameria.com/social/ with an original AAA visual
identity (no GTA branding), a complete social platform (feed, messaging, profiles, discover,
notifications), real 3D/WebGL design, responsive layout, speed, real functionality on the real
API, and real browser testing.

What the live API actually carries (probed same-origin on https://aigameria.com, 2026-12-19):
`GET /api/v1/games` (200), `GET /api/v1/social/rooms` (21), `GET /api/v1/social/rooms/:id/messages`,
`GET /api/v1/clubs`, `GET /api/v1/clubs/:id/members`, `POST /api/v1/clubs/:id/join|leave`,
`GET /api/v1/arena/matches`, `GET /api/v1/storefront/items`,
`GET /api/v1/users/session?token=`, `GET /api/v1/users/:id/followers`,
`POST /api/v1/users/:id/follow`. Missing on the backend (404): posts/feed/comments, notifications,
direct messages/conversations, friends/following, public user profile, block/mute/report, room
creation, message edit/delete, voice notes.

Built (`site/social/index.html`, `site/social/app.css`, `site/social/app.js` — still three files,
nothing fetched from another origin):
- NOVA TIDE identity: a bespoke WebGL shader sky (night sea, ember sun, aurora ribbons, stars,
  drifting dust, vignette; adaptive resolution, paused when hidden, static under reduced motion;
  CSS cascade when WebGL is unavailable), glass cards, raised 3D keys that tilt toward the pointer,
  layered depth, synthesised Web Audio sounds (hover, click, tab, open, send, receive, react, follow,
  error).
- Five sections: FEED (real lounge messages, new clubs and arena matches from the API, like/save/
  reply/share, search, load-more, skeletons, error retry, empty states, composer that posts to a
  real lounge), EXPLORE (search across games, lounges, clubs, players, arena and store; highest
  rated games, trending lounges), LOUNGES (rooms with unread state, pin, mute, search, filters)
  and the real-time ROOM (history from the API, `/ws/social/:room` for messages/reactions/typing/
  presence/reconnect, optimistic send with retry, reply prefill, per-message reactions, room
  search, day lines, link and picture previews, lightbox), SOCIAL (clubs, players, my clubs;
  create club via `POST /api/v1/clubs`, join/leave, owner, real members roster, follow, profile
  sheet, clubs owned), ALERTS (real followers, unread lounges, invite, saved posts, mark read).
- Device-only notes are labelled as such: saved posts, pinned/muted lounges, last read, blocked
  players, accent, seen alerts, invite seen.
- Accessibility/responsive: skip link, focus-visible rings, aria labels and live regions, Escape
  and Alt+1–5, safe-area padding, no horizontal overflow, purpose-built phone layout and a wider
  two/three-column layout from 700px.

Problems found and fixed while testing: profile handle doubled the `@` for email usernames; a
device that signed in from another tab kept a stale token on the profile button; the profile sheet
showed "no followers" before the API was read; a room header squeezed the lounge name to "S…"; the
new test checked the dock grid on the wrong file.

| # | Build | Tests | Passed | Failed | Exit | Duration |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | After F23 | tests/social-experience.test.js | 3 | 0 | 0 | — |
| 2 | After F23 | tests/site-auth.test.js | 16 | 2 | 1 | 530 ms |
| 3 | After F23 | social-experience + site-auth | 19 | 2 | 1 | — |

The two `site-auth` failures are the pre-existing deploy-workflow assertions (F7); the social page's
own API-only test passes. Browser checks on the preview `/social/`: the page was driven in the in-app
browser with a stand-in API shaped like the live responses (since the preview origin has no `/api/v1`)
and with the live API probed on `aigameria.com`; feed, explore, lounges, room send, reply, reaction
UI, social, profile and alerts were exercised, no page console errors, and screenshots were kept:
`/scratchpad/screenshots/aigameria-social-feed-on-iphone-nova-tide-sky-glass-post-car.jpg`,
`.../explore-live-games-trending-lounges-clubs-arena-and-store-fr.jpg`,
`.../lounges-real-rooms-from-the-api-with-unread-dots-counts-and-.jpg`,
`.../lounge-sunset-squad-realtime-bubbles-reactions-reply-and-s.jpg`.

NOT DONE / blocked on the backend: a real feed of user-authored posts and comments (no posts
endpoint), direct messages, server-side notifications, voice/files in messages, message edit/delete,
server-side pin/mute/block/report, following list, profile editing, and room creation. The page
says which preferences are kept on this device only and never fakes those features. The real WebSocket
and real writes were not exercised on aigameria.com (that needs the branch deployed); they were
verified on the preview with a stand-in API and against the live API's own response shapes. The repo
was not re-branched for this (other uncommitted work shares the working tree); nothing was committed.

### F24 — ONE ROOM phase A: validation and quality gate

Asked: validate and stabilise the existing ONE ROOM implementation (no redesign, no roadmap work):
run the tests, exercise the four room routes, check the thirteen departments, the employees, the
handover parcels, the amber cards, the inspector, the chat, three.js and the 2D fallback, at desktop
and phone sizes, and report console errors, API failures and performance.

How it was run: no shell here, so every command ran inside the deployed container through
`POST /api/system/self-test` (which runs `node --test <files>` in the image and returns the exit code,
TAP counts and output) and every API route was called from the preview page in the in-app browser
(same origin). Nothing is claimed that was not executed.

| # | Build | Tests | Passed | Failed | Exit | Duration |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | Before the fixes | room | 9 | 0 | 0 | 698 ms |
| 2 | After the projection fixes | room | 9 | 0 | 0 | 684 ms |
| 3 | After the plan view and colour fixes | room | 9 | 0 | 0 | 600 ms |
| 4 | Final | room | 9 | 0 | 0 | 600 ms |
| 5 | Final | store, graph, chat, clarify, interview, memory, workforce, routing, tools, room | 60 | 0 | 0 | 5.7 s |
| 6 | Final | planner, venture, pathways, spec, probe, audit, quality, report, preview, learning, consultant, proposals | 65 | 0 | 0 | 6.4 s |
| 7 | Final | agents, pool, telegram, skills | 18 | 0 | 0 | 3.4 s |
| 8 | Final | aifree, remote, repair, loop | 17 | 0 | 0 | 3.4 s |
| 9 | Final | wallet-service, social-experience, site-ai, site-auth | 29 | 2 | 1 | 4.5 s |
| 10 | Final | mission | 2 | 0 | 0 | 34.0 s |

Run 11 (assembly, refurbish, arena-adapter, research, firecrawl) did NOT complete: the preview proxy
cut the response with an HTML error page after about 55 s (`tests/arena-adapter.test.js` never completes
on a preview — pre-existing F8), so no result is claimed for those five files.

The two failures in run 9 are `tests/site-auth.test.js`'s deploy-workflow assertions ("the hub is
re-pointed at it"): they read `.github/workflows/deploy-hub.yml`, which this work does not touch, so
they are pre-existing (the same two F7/F22 recorded). The chat's own suite passes.

Defects found in the real run and fixed (each re-checked afterwards):

1. Room names were drawn off the screen on an RTL page: the absolutely positioned label had no
   `left/top`, so `translate(x, y)` started from the right edge (measured `left: 1392` on a 1280 wide
   viewport). Fixed with `left: 0; top: 0` — the 13 names now sit on their rooms.
2. Locked departments looked lit (coloured door strips and monitors at full department colour). Fixed:
   locked rooms take a grey strip, dimmer walls, no floor glow and an almost dark monitor; on a phone the
   world names only the rooms that are open (the rail names the rest).
3. A room opened for a department whose output is mission data (the venture analysis, the pathways, the
   specification, the technical proof, the auditor's scorecards, the research findings) and then said it
   had nothing to open. Fixed: those outputs are real, openable records in `server/hq.js`
   (`artifacts[].virtual`), opened from the mission in the inspector — verified live: the strategy room
   opened its venture analysis with the Venture Brain's goal, verdict, seven scores, two ways to stand
   apart and its pushback with the real GitHub/npm numbers.
4. The world said "interview" while the factory was already past the interview and planning (a
   `CLARIFYING` mission with no question pending). Fixed in the stage projection; the bar now reads
   «طرح» in that state and «مصاحبه» only while a question waits.
5. A room opened with no company yet never looked for one: a mission started from the API or the chat
   did not appear until a reload. Fixed in the room's 8 s tick — verified live: the new mission appeared
   with its approval card without any reload.
6. Colours were washed out (sRGB output with sRGB-authored colours) and then too dark when the output
   encoding was removed. Fixed properly: `outputEncoding = sRGBEncoding` with the palette converted to
   linear once (`linear()` / `linearize()`).
7. In portrait the overview cut the hall off at both sides; the phone now looks along the hall, the
   overview distance follows the aspect, the fog closes in, and touch devices start without the shadow
   pass (medium quality). The bar's buttons and brand name were sized down and the brand name is a
   single line with an ellipsis.
8. The flat plan was unreadable on a phone (canvas pixels as the font unit) and had no way to be reached
   on purpose. Fixed: it is drawn in CSS pixels with named pills, dark locked rooms, people and real
   handovers, and the bar has a «پلان» button (also reachable when WebGL is missing — the fallback the
   design always had).

Exercised live on the preview build (in-app browser, real API calls, same origin):

| Check | Result |
| --- | --- |
| `GET /api/room/world` | 13 rooms, the mission's snapshot; a mission with no work: 13 locked, 0 actors, 0 artifacts |
| `GET /api/room/journal` | SSE; the world arrived again as the mission changed, no reload |
| `POST /api/room/command` `answer` | the Venture Brain decision became `accept`; the next question followed |
| `POST /api/missions/<id>/messages` | the same mission advanced from the chat, and the room updated over SSE |
| Venture Brain card | shown with the two options; answering moved the mission to the interview |
| Founder interview card | shown with 3 options; the chat answer left the card empty |
| Resume card | a real failure (aifreeforever's email gate) showed «مأموریت متوقف شد. دوباره تلاش کنم؟» with ادامه/بعداً/توقف |
| Inspector, records, files | the room sheet listed its employee and its output; the output opened as text |
| Company Feed | the chat messages of the mission, read from the world |
| One employee at work | the chief of strategy stood at its desk while the mission was in the venture phase |
| Waiting for the founder | the same chief walked to the founder's desk with the amber ring, no fake task actor |
| Delivery | the code path is covered by `tests/room.test.js` (a finished dependency carries a parcel to the room that needs it); not observed live, because the plan stopped before the build |
| Plan view (`پلان`) | 2560×1600 canvas, stage hidden, labels hidden, dark locked rooms, named pills, waiting ring |
| `/chat` | still served, same mission, same approval card, ONE ROOM link in the header |
| Uncaught script errors | none in any run (`window.onerror` and `unhandledrejection` watched; the page's own banner stayed hidden) |

Screenshots (in `/scratchpad/screenshots/`): the room before the fixes
(`one-room-with-the-venture-brain-approval-waiting-on-the-foun.jpg`), after the RTL label and dark-room
fixes (`one-room-reloaded-on-the-new-build-check-whether-locked-room.jpg`), the flat plan
(`one-room-flat-plan-after-the-redraw-dark-locked-rooms-named-.jpg`), the phone viewport
(`one-room-phone-portrait-overview-along-the-hall-only-the-ope.jpg`), the desktop view
(`one-room-desktop-night-hq-one-lit-room-the-amber-card-all-de.jpg`) and `/chat`
(`the-chat-that-came-before-still-served-at-chat-with-its-link.jpg`).

NOT verified / limits of this pass:

- Frame rate: 20 fps measured in this preview browser (software rendering, 1280×800, labels on, one
  open room) and 23 fps before the shadow pass was made opt-in. That is below the design's ≥55 fps
  target; a real iPhone or Android device was NOT measured.
- iPhone and Android device layouts were NOT tested on those devices: the in-app browser at a phone
  viewport (393×852) was used, and the desktop viewport at 1280×800.
- The "delivery parcel in flight" and the "employee at a desk with a lit monitor" states were NOT
  observed live: they need a resolved plan and a running task, and this container has no model provider,
  so the mission stopped at the plan phase. `tests/room.test.js` covers both projections.
- The `preview` card and its framed preview were NOT reached live for the same reason.
- Leaving a department dark after its task stopped, and a later mission overwriting the world, were NOT
  observed live; the projection is covered by the tests.
- A memory-leak measurement was NOT taken (no heap sampling in this browser session); the actors and
  parcels are removed and their geometries disposed in `syncActors` / `syncDeliveries` by code review.

### F25 — ONE ROOM performance, completion and release isolation

Asked: close the remaining validation gaps of ONE ROOM (20 fps measured, target ≥ 55), complete the
missing live states, measure memory and stability, finish the test suites, isolate the release, and
judge GO/NO-GO. No redesign, no roadmap work.

**Performance — what the bottleneck was.** The first build drew ~255–272 draw calls (13 rooms × 19
meshes: floor, five wall boxes, strip, four desks × desk + leg + monitor) with `MeshStandardMaterial`
everywhere, rendered every frame even with nothing moving, and ran a 1024 shadow map. `renderer.info`
was not readable then, so the "before" number is the mesh count from the code, not a measurement.

Change (`public/room/room.js`, `public/room/room.css`): rooms merged into one geometry for the walls
and one for the desks (`mergeBoxes`), all 52 desk screens in one `InstancedMesh` with per-instance
colour (so the desk of a working employee still lights), Lambert/Basic materials in place of Standard,
the shadow pass only at the high tier, rendering skipped while nothing moves (`view.dirty`, no actors,
no parcels, no waiting card, camera settled), an adaptive tier (40 frames averaged; below 42 fps it
steps high → medium → low, and the button still cycles all three), pixel ratio 2 / 1.5 / 1, and
`window.oneRoom.stats()` for measurement.

| Measure (this preview browser, software rendering, 1280×800) | Before (3365f24) | After (62d9ebe) |
| --- | --- | --- |
| Draw calls, 13 rooms, no mission | ~256 (counted from the code) | 8 (empty stage) |
| Draw calls, 13 rooms + 4 actors | ~272 (counted) | 70 (measured) |
| Triangles, 13 rooms + 4 actors | not measured | 3,754 (measured) |
| FPS, room on screen | 20 (medium tier), 23 (before the shadow change) | 40–44 (auto tier: low) |
| FPS, idle room (nothing to draw) | rendered every frame | 61 rAF ticks, no draw call |
| Materials | MeshStandardMaterial × all | Lambert / Basic, one instanced screen mesh |
| Shadow pass | 1024 map, always | 512 map, high tier only |
| DPR caps | 2 | 2 / 1.5 / 1 by tier |

Software-rendered numbers only: no iPhone, iPad or Android device was measured. The ≥ 55 fps target
is therefore NOT verified on target hardware; the measured gain in this browser is ~2× from 20 to 40–44
fps, and the idle room costs no frames.

**Live states, completed.** A mission that really plans and builds with no provider is
`build a task manager for a small team`; it ran to `EXECUTING` / `build` in the preview container
(msn_2028dce5828b) and the world showed: 5 tasks (T-accounts COMPLETED, T-foundation COMPLETED,
T-projects VALIDATING = working, T-delivery PLANNED, T-tasks PLANNED), **12 handover parcels in
flight** (legal → operations/support/data/design, engineering → …), 19 artifacts, stage BUILD. The room
also follows a newer mission by itself when the one it shows is finished (verified: it moved to the new
English mission and switched the interface to English/LTR).

Still not observed live: the framed preview card (the build did not finish before the preview
container dropped its data — it is ephemeral by design), a file artifact opened from a finished task,
and the red "blocked" employee. `tests/room.test.js` covers the projection of each.

**Memory and stability.** JS heap could not be sampled (`performance.memory` is not exposed in this
browser), so no heap number is claimed. Verified live: the SSE stream was cut by the preview proxy and
reconnected on its own (the "ارتباط قطع شد" banner appeared and cleared — `bannerHidden: true` afterwards,
world resumed); actors and parcels are removed and their geometries and materials disposed in
`syncActors` / `syncDeliveries`; rooms are built once. Not measured: repeated navigation, extended
soak, WebSocket reconnection (the room uses no WebSocket).

**Test completion.** Every remaining file was run on its own (the 55 s proxy cut only bites on a batch):
architecture-mission 6/6, assembly 8/8, research 3/3, refurbish 4/4, firecrawl 5/5, all exit 0.
`tests/arena-adapter.test.js` never returns (pre-existing F8: its own server never answers) — an
infrastructure hang, not an assertion failure. Whole suite on 3365f24: **40 of 41 files completed,
217 passed, 2 failed**, the two failures being `tests/site-auth.test.js`'s deploy-workflow assertions
on `.github/workflows/deploy-hub.yml`, which this work does not touch. On the release branch
(62d9ebe): room + chat + report + planner 35/35 and mission 2/2, exit 0.

**Release isolation.** `feature/venture-os` @ **3365f24** is kept untouched as the recoverable
checkpoint. `release/one-room` @ **62d9ebe** = 3365f24 + the performance work + the F22 two-plan
feature stripped (`server/proposals.js`, `tests/proposals.test.js`, its import, endpoint, plan-pick
reply and `publicMission` field in `server/index.js`, its phase in `server/scheduler.js`, its report
section in `server/report.js`). ONE ROOM needs none of that. What still rides with the branch and is
not ONE ROOM: `site/social/*` (F23 page), the aifree email gate and newest-model helpers
(`server/agents/aifree.js`, `server/routing.js`), `tests/aifree.test.js`, `docs/validation`. They are
additive and not imported by the room; stripping them is a second, mechanical pass. Nothing was merged
and nothing was deployed.

**GO/NO-GO.** GO for `release/one-room`, with these limits stated in the release: frame rate on real
devices unmeasured (software browser: 40–44 fps, idle 61), the preview container keeps its data only
while it stays warm, and the framed-preview / file-artifact / blocked-employee states are covered by
tests but were not seen live.

## What this evidence does not cover

- The whole 33-file suite in one `node --test` process (proxy 55 s cut) — NOT TESTED as one run.
- `tests/arena-adapter.test.js` — never completes (pre-existing).
- A real container restart mid-mission — NOT TESTED live (`tests/store.test.js` covers recovery at
  the unit level).
- Live SSRF/prompt-injection probes — NOT TESTED (see ADVERSARIAL_TEST_REPORT.md).

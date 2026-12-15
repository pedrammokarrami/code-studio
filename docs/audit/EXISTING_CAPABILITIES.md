# Existing capabilities — audit of what is already here

Status against the repository as inspected for PHASE 0. "Evidence" is what can be pointed at
today; anything that needs a run this environment cannot do is marked NOT TESTED.

| Capability | Where | State | Quality | Reuse for the mission |
| --- | --- | --- | --- | --- |
| Chat-first UI (thread, composer, option card, live site in the thread) | `public/index.html`, `public/app.js`, `public/app.css` | Working; run live in the preview this session | Good — small, no build step, RTL-safe | Base for every new chat message the new engines will speak through |
| Mission store + SSE + event log | `server/store.js` | Working | Good — atomic snapshots, crash-safe log | Direct: every new decision (venture, spec, memory) is an event and a snapshot |
| Scheduler (parallel tasks, retries, cancel/resume, recovery) | `server/scheduler.js` | Working | Good | Direct: the new phases plug in before `plan` |
| Clarify step (model-written questions; factory's own with no model) | `server/clarify.js`, `server/scheduler.js` | Working (live-verified this session: one-question site flow, two-question generic flow) | Good | Becomes the seed of the Founder Interview Engine |
| Blueprint planner + 5 blueprints + remote `aigameria-site` plan | `server/planner.js`, `server/blueprints/*` | Working (missions complete 3/3 with real tests) | Good; Website blueprint was upgraded to a professional one-page site this session | Direct: Product Architect output will feed this planner |
| Research engine (GitHub, npm, PyPI, crates.io, MCP + curated catalogue, licence risk) | `server/research.js` | Working; registry availability varies by network (5 calls unavailable during a live run this session — recorded, not hidden) | Fair — queries are task-shaped, licence risk basic | Extend into Market / Competitor / Technical research; do not duplicate |
| Builtin blueprint agent | `server/agents/builtin.js` | Working | Good — deterministic, token-rendered | Unchanged |
| Provider agent + CLI drivers | `server/agents/llm.js`, `server/agents/cli.js`, `server/agents/index.js` | Provider path needs an endpoint; CLI drivers detected only | Fair — no routing, no cost tracking, single model | Seed of Model Routing (PHASE 8) |
| Workspaces (worktrees per task, merges) | `server/workspaces.js` | Working | Good | Unchanged |
| QA (task tests, syntax, boot smoke, audit, licences) | `server/qa.js` | Working | Good — real commands and exit codes | Add product/quality scores next to engineering checks (PHASE 10) |
| Mission report | `server/report.js` | Working | Good | Add venture/product sections to the report |
| Preview (built project or live site through `/preview/<mission>/`) | `server/preview.js` | Working; site preview live-verified | Good | Unchanged |
| Learning store | `server/learning.js` | Working (site tasks) | Fair — kind-scoped | Becomes part of Learning Memory (PHASE 9) |
| Chat router (intents) | `server/chat/router.js` | Working | Fair | Extend for founder interview answers and venture commands |
| Remote/SSH, repair loop, assembly, tools, skills, firecrawl, refurbish, wallets, telegram | `server/remote/*`, `server/assembly/*`, `server/tools.js`, `server/skills.js`, `server/firecrawl.js`, `server/refurbish.js`, `server/wallets.js`, `server/telegram.js` | Present; parts exercise only when configured | Mixed — outside the current mission's core path | Keep intact; do not rewrite |

## What the system does **not** have yet (the mission's target)

1. No Venture Brain: nothing analyses whether an idea is worth building, who the customer is, what
   competitors do, or what the business model is.
2. No founder interview: clarify asks one or two questions at fixed points, it does not adapt to
   answers, does not research when the founder does not know, and keeps no interview memory.
3. No product competition (ALPHA / BETA / GAMMA pathways with an independent judge).
4. No Product Architect / specification engine (vision, personas, journeys, acceptance criteria).
5. No dynamic workforce: tasks are executed by one builtin agent or a configured model; there are
   no roles with inputs, outputs, permissions, quality bars and accountability.
6. No model routing, cost estimation, fallback or performance tracking.
7. No company memory across missions (only the site learning store).
8. No product-quality evaluation separate from engineering checks; no independent auditor.
9. No product evolution / business operations loop (analytics, feedback, competitor watch, roadmap).
10. No end-to-end acceptance suite for those behaviours; tests exist for the current engines only.

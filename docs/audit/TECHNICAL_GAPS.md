# Technical gaps — target system against today's repository

Each gap names what exists, what is missing, and where the new capability can attach without a
second parallel system. Severity: **P1** blocks the venture mission, **P2** needed for a working
v1, **P3** hardening.

## G1 — No idea analysis, market or competitor intelligence (P1)

Today: the mission takes the prompt literally; `research.js` searches registries for *code* to
reuse, keyed by module names. Nothing asks whether the product is worth building, who buys it, or
who already sells it.

Missing: idea understanding, opportunity scoring with evidence, market research (real sources),
competitor feature/UX/pricing analysis, differentiation options, business model and cost view,
strategic pushback with reasons.

Attach: new `server/venture/` module, called from the scheduler before `clarify`/`plan`, writing
its findings into the mission snapshot (`mission.venture`) and the chat. Reuse the research
engine's HTTP/search plumbing and the provider client; do not add a second fetch layer.

## G2 — Founder interview is fixed, not adaptive (P1)

Today: `clarify.js` asks up to three questions once, chosen from the request and the blueprint;
answers are appended to the brief. It does not read answers to pick the next question, does not
research when the founder says "I don't know", and ends after one round.

Missing: the interview loop described in PHASE 3 — extract knowns, pick the most decision-relevant
unknown, ask one question with options, record the answer in memory, choose the next, stop when
enough, offer research-backed suggestions when the founder does not know.

Attach: extend `clarify.js` and the `CLARIFYING` state in `scheduler.js`; keep the option card UI
and the existing `/messages` path (an answer is still a message).

## G3 — No product pathways or competition (P2)

Missing: ALPHA/BETA/GAMMA proposals with the required fields, an independent judge, a recorded
decision with reasons and the weaknesses of the alternatives, and proportionality (small requests
skip the expensive process).

Attach: inside `server/venture/` after the interview; output goes into `mission.venture.decision`
and the brief the planner receives.

## G4 — No Product Architect / specification engine (P2)

Today: `planner.js` turns a blueprint into tasks with acceptance criteria. There is no PRD, no
personas/journeys, no data model or API contract step driven by the venture decision.

Missing: a specification artefact per mission (vision, persona, journeys, features, non-functional
requirements, UX, architecture, data model, API contracts, security, acceptance criteria, release
strategy) that the planner actually consumes.

Attach: new `server/spec.js`; `planPhase` reads `mission.spec` when present. Blueprints stay the
implementation templates.

## G5 — No dynamic workforce (P2)

Today: one task → one agent (builtin blueprint agent, provider agent, or CLI driver). No roles,
no structured hand-offs, no QA/reviewer roles, no parallel review.

Missing: role definitions with responsibility, inputs, structured outputs, allowed tools,
authority level, quality bar, links to other roles, accountability; task→role assignment; parallel
independent work where safe; fallback when a role's agent fails.

Attach: `server/workforce/` with a role registry and an assigner called from `buildPhase`; never
run several agents on one trivial task.

## G6 — No model routing or cost control (P2)

Today: `agents/llm.js` talks to one configured model; there is no complexity classifier, no model
choice by task type, no cost estimate/actual, no fallback/retry strategy, no multi-model review.

Missing: router + classifier + estimator + fallback + performance tracking + multi-model review
for critical decisions; no paid call without the user's configured endpoint.

Attach: wrap `completeJson`/provider calls in `server/routing/`; record `model`, estimated and
actual cost on each agent run.

## G7 — No company memory (P1)

Today: `data/learning/aigameria-site.json` only (completed site task specs). No founder,
venture, product or engineering memory across missions; no provenance/confidence; no per-project
isolation beyond the workspace.

Missing: durable memory of six kinds, with history per decision, provenance and confidence,
retrieval of past decisions, and compact summaries injected into model prompts (not raw history).

Attach: `server/memory/` on the existing `data/` directory; the store already separates missions.

## G8 — No product-quality evaluation or independent auditor (P2)

Today: `qa.js` checks engineering facts (tests, syntax, boot, audit, licences). Product value,
usability, differentiation, completeness and business viability are not measured at all.

Missing: two independent scorecards (engineering and product) with measurable criteria; an auditor
that does not share the executor's work, can reject other agents' output and send it back.

Attach: extend `qa.js` + `report.js`; the auditor runs at the end of the mission on the artefacts.

## G9 — No product evolution / business operations (P3)

Missing: analytics integration, feedback analysis, competitor monitoring, feature opportunity
discovery, bug prioritisation, roadmap evolution, marketing and go-to-market planning, release
management. All external actions (publishing, sending messages, spending) need founder approval.

Attach: `server/evolution/` as chat-invoked analyses over memory + live checks; never publish or
spend without explicit approval.

## G10 — Evidence discipline is per-mission, not yet a system rule (P2)

Today: task evidence is real commands with exit codes; the report states what is verified. But
nothing prevents a future engine from writing "done" text without a check.

Missing: one evidence ledger for every phase claim (`PASS / FAIL / BLOCKED / NOT TESTED`), and a
rule that a phase cannot be PASS without evidence.

Attach: `docs/MASTER_EXECUTION_TRACKER.md` for this project; `mission.evidence[]` for missions.

## G11 — Environment limits that shape execution (P1 for delivery, not for design)

- This development phone has no shell: `npm test` and `node` commands cannot be run from here. The
  only live proof available is `publish_preview` (Docker build + server start on the preview link)
  and the app's own API in the in-app browser. All test statuses in this audit are therefore
  **NOT TESTED** until the suite runs on a machine that can execute it.
- The deployed container's `data/` is ephemeral (a publish resets missions); settings that must
  survive live in environment variables.
- The app's HTTP API has no authentication; the preview link is private but anyone with it can
  call it.

## G12 — Persian robustness (P1)

Today: the clarify step, website blueprint and site preview handle Persian (RTL, Vazirmatn,
Persian digits). Research queries are English-shaped; the provider prompt sends the raw prompt.
Missing: a single normalisation layer that keeps Persian text intact through research, memory,
queries and reports, and an explicit language rule for every model prompt.

Attach: `server/text.js` (script detection, digit conversion, safe normalisation) used by every
new engine; tests for Persian round-trips in the acceptance suite.

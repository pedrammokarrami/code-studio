# Target architecture — Code Studio as a venture and engineering company

This is the architecture the mission builds toward. It keeps the existing single Node process
(`server/index.js` + store, scheduler, planner, research, agents, workspaces, qa, report, preview)
and adds two brains and their support around it. Nothing here is a second parallel system: every
new engine is a module called from the scheduler's existing phases and persists into the mission
snapshot.

## Two brains, one mission

```
founder message (chat)
        │
        ▼
┌───────────────────────── VENTURE BRAIN (server/venture.js → server/venture/) ─────────────────────────┐
│ idea understanding · opportunity research · market & competitor intelligence · business model          │
│ differentiation · strategic challenge · opportunity scoring · Founder Interview · product pathways     │
└────────────────────────────────────────────────────────────────────────────────────────────────────────┘
        │ mission.venture · mission.spec · founder approvals
        ▼
┌───────────────────────── ENGINEERING BRAIN (existing scheduler) ───────────────────────────────────────┐
│ clarify (existing) → plan (planner + blueprints) → research → build (agents, workspaces) → integrate    │
│ → verify (qa) → quality & audit → report (report.js) → preview (preview.js)                             │
└────────────────────────────────────────────────────────────────────────────────────────────────────────┘
        │
        ▼
   chat (public/) — the only interface: messages, option cards, the built site live in the thread
```

## The Venture Brain — implemented first (this mission)

`server/venture.js`, called by `Factory.venturePhase` before clarify and before anything is planned:

1. **Reads the request** — language (Persian/English), the blueprint that will build it, and the
   domain when it is a site request.
2. **Researches real sources** — GitHub repository search, npm registry search, Hacker News
   (Algolia) demand signals, Wikipedia category context. Every source that fails is recorded as
   failed; nothing is filled in.
3. **Scores the opportunity** — customer value, market, competitive room, differentiation,
   feasibility, cost, time, overall — each a deterministic function of the evidence facts, so the
   chat can show the basis next to every number.
4. **Names the goal** in one paragraph and **two or three ways to differentiate**.
5. **Pushes back** with reasons when the idea is weak, proposes one differentiated direction and
   **waits for the founder**: a clear acceptance changes the direction, anything else keeps the
   founder's own idea exactly as asked. Nothing changes the vision without approval.
6. **Records every decision** in `mission.venture` (goal, scores, facts, evidence with links,
   differentiation, pushback, approval question/answer/decision) and appends a Venture section with
   sources to the mission report.

With a model endpoint connected the narrative (goal, ideas, reasons, proposal) is written by the
model from the same evidence; with none, the factory writes it from its own vocabulary. The scores
are always computed from the evidence.

## Planned engines and where they attach

| Engine | Module | Attach point | Snapshot field |
| --- | --- | --- | --- |
| Founder Interview Engine | `server/clarify.js` (evolve) | between Venture and plan, replaces the one-shot clarify | `mission.clarify` + `mission.interview` |
| Product pathways (ALPHA/BETA/GAMMA) + judge | `server/venture/pathways.js` | after the interview, before the spec | `mission.venture.decision` |
| Product Architect / Specification | `server/spec.js` | output read by `planPhase` | `mission.spec` |
| Technical research & reuse | `server/research.js` (extend) | `researchPhase` | `mission.research` |
| Dynamic Workforce | `server/workforce/` | `buildPhase` task dispatch | `mission.workforce`, `mission.agentRuns` |
| Model Routing | `server/routing/` | inside every provider call | `mission.agentRuns[*].model/cost` |
| Company Memory | `server/memory/` | start and end of every phase | `data/memory/*.json` |
| Product Quality System | `server/quality/` | after `verifyPhase` | `mission.quality` |
| Independent Auditor | `server/auditor.js` | after quality, before report | `mission.audit` |
| Product Evolution | `server/evolution/` | chat-invoked analyses | `mission.evolution` |

## Non-negotiables kept from the audit

- One process, no runtime dependencies, Node standard library only.
- Chat-first: no new dashboard, no agent console; everything speaks in the thread.
- Every claim in the report comes from a command or an HTTP response that really happened.
- The site mission path (`aigameria-site`, remote SSH) is untouched and skips the Venture Brain.
- Secrets stay server-side; the generated projects stay inside their workspaces.

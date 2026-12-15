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

## Founder Interview — implemented (roadmap v1 of the interview engine)

`server/interview.js`, called by `Factory.interviewPhase` right after the Venture Brain:

1. **Extracts what the request already says** — the kind of site (from the request and the
   venture brief) and a name given inside the sentence (“به اسم کافه رز”, “named Workboard”) are
   known facts and are never asked about.
2. **Asks one decision-relevant unknown at a time** — the site kind when the request leaves it
   open, then the name; an application is asked only its name. Every question carries options and
   a “I don't know — suggest one” option.
3. **Records each answer in mission memory** (`mission.interview`: turns, asked ids, the current
   question, done flag) — the answer stops a topic from ever being asked again.
4. **Chooses the next question from the previous answer** — the kind of site picked decides which
   names are offered next.
5. **Researches and suggests when the founder does not know** — the suggestion comes from the check
   already done for the request (the venture analysis / the domain's own names) and is said in the
   chat, then becomes the answer.
6. **Ends once enough is known** — no question when nothing is open; a capacity of three questions
   at most; one closing line, then planning.
7. **With a model endpoint** the question wording and options are model-written on the topic the
   interview chose (never a repeat); a failing endpoint leaves the factory's own wording.

## Product pathways — implemented (roadmap v1 of the competition engine)

`server/pathways.js`, called by `Factory.pathwaysPhase` after the interview and before planning:

1. **Importance gate** — an application of four or more blueprint parts is important; a one-page
   site (fewer than four) skips the competition, recorded as `{ ran: false, reason }`.
2. **Three pathways** — ALPHA proven innovation, BETA radical innovation, GAMMA commercial
   optimisation, each with concept, customer, value, advantage, feasibility, business potential,
   risks and complexity (factory-written from the blueprint and the venture check, or model-written
   when an endpoint exists).
3. **An independent judge** — with a model endpoint a separate model call that receives only the
   pathways and the language (no venture notes, no writer reasoning); otherwise a deterministic
   score over the same fields weighted by the venture check. It picks the winner with written
   reasons and the weaknesses of the others.
4. **Recorded and used** — `mission.pathways` in the snapshot, a `## Product pathways` section in
   the report, the winner's concept in the planning brief, and one chat message with the three
   pathways, the pick and the weaknesses, in the founder's language.

## Planned engines and where they attach

## Implemented in the company phases

- **Specification** — `server/spec.js` builds the specification from the decision (vision,
  persona, journeys, features with acceptance, non-functional, UX, architecture, data model, API
  contracts, security, acceptance criteria) into `mission.spec`; the planner reads `specBrief`.
- **Technical proof** — `server/probe.js` installs one candidate in a sandbox inside the mission
  workspace, loads it, reads the licence from the installed manifest and the freshness from the
  registry, runs a real `npm audit`, keeps the reason for every rejection (`mission.probes`), and
  the planner reads `probeBrief`.
- **Workforce and routing** — `server/workforce.js` gives every task a role (responsibility,
  inputs, outputs, tools, authority, quality bar, links, accountability) in `mission.workforce`;
  `server/routing.js` classifies each task, routes simple work to `PROVIDER_CHEAP_MODEL` when one
  is configured, and records model, tier, tokens, cost and latency on every agent run; the agent
  layer falls back to the built-in blueprint agent and records the fallback.
- **Company memory** — `server/memory.js` writes six kinds into `data/memory/*.json` with
  provenance, confidence and history, isolated per project; a compact digest (never the raw
  history) reaches the planner prompt.
- **Quality and independent auditor** — `server/quality.js` scans the workspace itself and scores
  engineering and product quality on two scorecards with a basis per criterion; the auditor runs
  after verification, can reject the product (it then does not end COMPLETED and is returned to
  the owning phase), and its scores and reasons go into the report.

| Engine | Module | Attach point | Snapshot field |
| --- | --- | --- | --- |
| Product Evolution | `server/evolution/` | chat-invoked analyses | `mission.evolution` |

## Non-negotiables kept from the audit

- One process, no runtime dependencies, Node standard library only.
- Chat-first: no new dashboard, no agent console; everything speaks in the thread.
- Every claim in the report comes from a command or an HTTP response that really happened.
- The site mission path (`aigameria-site`, remote SSH) is untouched and skips the Venture Brain.
- Secrets stay server-side; the generated projects stay inside their workspaces.

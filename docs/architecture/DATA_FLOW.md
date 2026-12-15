# Data flow — from a founder message to a judged idea, a plan and a product

```
chat (public/app.js)
   │ POST /api/missions { prompt }               (new mission)
   │ POST /api/missions/:id/messages { text }    (reply, picks, approval)
   ▼
server/index.js ── store.createMission ── factory.start(mission)
                                            │
                     ┌──────────────────────┴────────────────────────┐
                     ▼                                               │
        VENTURE PHASE (server/venture.js)                            │
         1. read the request: language, blueprint, site domain       │
         2. searchTerms → GitHub · npm · Hacker News · Wikipedia     │
         3. scoreOpportunity(evidence) → 7 scores + overall + verdict│
         4. goal paragraph + 2–3 ways to differentiate               │
            (model-written when a provider is configured,            │
             factory-written otherwise)                              │
         5. weak idea → pushback + approval question, WAIT ──────────┤ (founder reply)
         6. mission.venture = { … } → snapshot + event              │
                     │                                               │
                     ▼                                               │
        FOUNDER INTERVIEW (server/interview.js)                       │
         one question at a time: the next unknown with options         │
         WAIT for the answer ───────────────────────────────────────────┤
         record it in mission.interview → next question from the answer│
         done once enough is known (or after three questions)         │
                     │                                               │
                     ▼                                               │
        PRODUCT PATHWAYS (server/pathways.js) — important requests only │
         ALPHA / BETA / GAMMA with all fields → independent judge      │
         picks the winner with reasons and weaknesses → mission.pathways│
                     │                                               │
                     ▼                                               │
        PLAN (server/planner.js + blueprints)                        │
         brief = prompt + interview answers + approved venture        │
                 direction + the winning pathway                      │
                     ▼                                               │
        RESEARCH → BUILD (worktrees) → INTEGRATE → VERIFY → REPORT   │
                     │                                               │
                     ▼                                               │
        PREVIEW (server/preview.js) → live site card inside the chat ┘
```

## What is written where (mission snapshot)

| Step | Field | Written by |
| --- | --- | --- |
| Venture analysis | `mission.venture` | `venturePhase` |
| Approval answer/decision | `mission.venture.approval` | `/api/missions/:id/messages` |
| Clarify questions + answers | `mission.clarify` | `clarifyPhase` + messages handler |
| Plan | `mission.blueprint`, `modules`, `tasks`, `variables`, `planning` | `planPhase` |
| Research | `mission.research` | `researchPhase` |
| Build | `mission.tasks[*]`, `agentRuns`, `integrations` | `buildPhase` / `integratePhase` |
| Verification | `mission.checks`, `verification` | `verifyPhase` |
| Report | `mission.report` (incl. `## Venture analysis`) | `reportPhase` |
| Preview | runtime session (not persisted) | `preview.js` |

## Events (SSE `GET /api/missions/:id/events`)

- `snapshot` on connect, `mission` on every save, `chat` for each message, `preview` for preview
  state, `phase` for phase changes (`venture`, `clarify`, `plan`, …), `venture` after the Venture
  Brain saves (verdict, overall, approval flag).
- The chat page re-renders from snapshots/refresh; the option card reads its questions from
  `mission.venture.approval` (approval) or `mission.clarify.questions` (clarify).

## Source evidence flow

1. `gatherEvidence` asks four public endpoints in parallel, each with a 6.5 s timeout.
2. Successful sources contribute facts: totals, top items, links, demand signals.
3. Failed sources are recorded with their error and shown in the report as unreachable.
4. `scoreOpportunity` turns facts into the seven scores + overall + verdict; the facts stay in
   `mission.venture.facts` so any number can be traced back.
5. When a model endpoint is configured, `reviewVenture` sends it the request, the scores and the
   top items from each source, and accepts only text (goal, ideas, reasons, proposal) — never new
   numbers. A failing endpoint leaves the factory's own text in place and records the error.

## Language flow

- `persian(text)` (Persian script detection) picks `fa` or `en` for every Venture message, option
  label and approval question.
- Persian prompts never reach the English-only search APIs raw: `searchTerms` builds English terms
  from the site domain or blueprint vocabulary, so Persian requests still get real evidence.
- Persian numerals appear in Persian messages through `faDigits`, while the snapshot keeps plain
  numbers.

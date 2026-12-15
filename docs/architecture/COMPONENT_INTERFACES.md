# Component interfaces

The contracts between the existing factory and the new engines. Every module is plain ESM, Node's
standard library only, and returns plain JSON that goes into the mission snapshot.

## Venture Brain — `server/venture.js` (implemented)

```js
// Terms the public sources are asked for, in English, from any language of request.
searchTerms(prompt, blueprint) -> "movie streaming films"

// Real sources; a source that fails is kept as { ok: false, error }.
gatherEvidence(query, { githubToken, offline, timeoutMs })
  -> { query, offline, sources: [
        { id: 'github'|'npm'|'hackernews'|'wikipedia', label, ok, total, items: [{ name|title, url, … }] }
     ] }

// Deterministic scores from the evidence facts (no invented numbers).
scoreOpportunity({ prompt, blueprint, evidence })
  -> { domain, scores: { value, market, competition, differentiation,
                         feasibility, cost, time, overall }, verdict, facts }

// The whole analysis: evidence + scores + goal + ideas + pushback + approval gate.
reviewVenture(prompt, { provider, githubToken, offline }) -> mission.venture

// The chat messages, in the founder's language.
ventureMessages(venture) -> string[]   // [analysis] or [analysis, pushback + question]

// What the API shows of it.
publicVenture(venture) -> null | { lang, goal, verdict, source, model, overall, scores,
                                   differentiation, pushback,
                                   approval: { required, question, acceptLabel, keepLabel,
                                               proposal, decision, answer, decidedAt },
                                   evidence: [{ id, label, ok, total, error }] }

// The founder's reply to the approval question: only a clear acceptance changes direction.
readApprovalDecision(text, approval) -> 'accept' | 'keep'

// What the founder said themselves at the gate: the idea they kept in their own
// words, or the direction they accepted (a picked option is never their idea).
// Part of the founder's request wherever the request is read.
approvalWords(mission) -> string

// The approved (or kept) direction, appended to the planning brief.
ventureBrief(mission) -> string
```

Caller: `Factory.execute()` → `venturePhase(mission, settings)` before `clarifyPhase` and
`planPhase`; `POST /api/missions/:id/messages` records the approval decision while
`mission.venture.approval.decision == null`; `planPhase` uses
`briefFor(mission) + ventureBrief(mission)`.

## Founder Interview — `server/interview.js` (implemented)

```js
initInterview(mission)            // creates mission.interview = { lang, introPosted, asked: [],
                                  //   turns: [], current: null, done: false, acknowledged: false }
knownsOf(mission)                 // { text, blueprint, lang, domain, known: { kind?, name? } }
nextQuestion(mission)             // sync: the next { id, topic, text, options } or null (marks done)
nextQuestionFor(mission, { provider })  // async: same topic, model-worded when an endpoint exists
receiveAnswer(mission, text)      // records the answer to state.current:
                                  //   { turn: { id, topic, question, answer, source, at }, message }
interviewIntro(lang)              // the one opening line, in the founder's language
WORDS                             // the interview's own plain words per language (incl. dontKnow)
```

Caller: `Factory.interviewPhase` (after `venturePhase`, before `planPhase`); messages handler in
`server/index.js` routes a reply to `receiveAnswer` while `mission.interview.current` exists;
`briefFor(mission)` appends the founder's words from the approval gate, then the turns as
`N. question → answer`; the chat option card renders `mission.interview.current` (exposed in
`publicMission.interview`). `knownsOf` reads `approvalWords(mission)` first, so the idea the
founder answered the gate with is known and never asked again.

## Product pathways — `server/pathways.js` (implemented)

```js
isImportantRequest(mission) -> boolean   // an application of four or more blueprint parts
runPathways(mission, { provider }) -> mission.pathways
  // { at, lang, ran, reason?, blueprint, source: 'factory'|'model',
  //   pathways: [{ id: 'alpha'|'beta'|'gamma', name, concept, customer, value,
  //                advantage, feasibility, businessPotential, risks, complexity }],
  //   judge: { winner, scores, reasons: [], weaknesses: { alpha, beta, gamma }, source } }
judgePathways(pathways, { venture }) -> { winner, scores, crowded, weights }  // deterministic scoring
pathwayMessages(outcome) -> string[]    // one chat message: the three, the pick, the weaknesses
pathwayBrief(mission) -> string         // the winning pathway's concept, customer, value, advantage
publicPathways(outcome) -> null | { ran, reason, lang, source, pathways, judge }
```

Caller: `Factory.pathwaysPhase` (after the interview, before `planPhase`); `planPhase` appends
`pathwayBrief(mission)` to the brief; `publicMission.pathways` shows the record.

## Scheduler phases (the spine)

```
execute(mission, run)
  ├─ venturePhase       status VENTURING → mission.venture → chat → wait if approval required
  ├─ interviewPhase     status CLARIFYING → one question → wait → next question → done
  ├─ pathwaysPhase      mission.pathways → three pathways + independent judge (skipped if small)
  ├─ planPhase          mission.blueprint/modules/tasks/variables/planning
  ├─ researchPhase      mission.research
  ├─ buildPhase         mission.tasks[*] + agentRuns
  ├─ integratePhase     mission.integrations
  ├─ verifyPhase        mission.checks + mission.verification
  └─ reportPhase        mission.report
```

Each phase is re-entrant: a paused or recovered mission re-enters `execute()` and skips what is
already persisted (`mission.venture`, `mission.clarify.answers`, `mission.blueprint`, …).

## Store — `server/store.js`

- `get(id)`, `save(mission)` (atomic snapshot + `type:'mission'` event), `emit(id, event)`,
  `subscribe(id, listener)`, `onEvent(listener)`, `recoverInFlight()`.
- `recoverInFlight` pauses missions found in `PLANNING`, `RESEARCHING`, `EXECUTING`,
  `INTEGRATING`, `VERIFYING`, `VENTURING`.

## HTTP API (server/index.js) — additions from the Venture Brain

- `GET /api/missions/:id` → `mission.venture` (publicVenture shape), `mission.clarify`, …
- `POST /api/missions/:id/messages` → when `mission.venture.approval.required` and no decision yet,
  the text is recorded as `approval.answer` + `approval.decision` and the factory continues.
- No new routes were added; the chat stays the only interface.

## Preview, QA, report (unchanged contracts, extended data)

- `qa.verifyTask` / `qa.runChecks` — real commands, exit codes, test counts.
- `report.buildReport({ mission, verification, gitLog, stats })` — now also renders
  `## Venture analysis` (goal, scores, sources table with links, differentiation, pushback,
  founder decision) and returns `venture` in the JSON.

## Agent layer (planned hooks)

- `agents.executeTask({ mission, task, settings, provider, workspaceDir })` is the single seam the
  Dynamic Workforce and the Model Router plug into; both keep the existing return shape
  (`{ agent, summary, files, commands, usage }`).

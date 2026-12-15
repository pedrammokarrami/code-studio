# Execution flow — the real path from a chat message to a verified product

Traced from the current source (`server/index.js`, `server/store.js`, `server/scheduler.js`,
`server/clarify.js`, `server/planner.js`, `server/workspaces.js`, `server/qa.js`,
`server/report.js`, `server/preview.js`, `public/app.js`).

## 1. A message becomes a mission

1. The user types in the chat (`public/app.js` → `send()`).
2. If there is no mission, or the open mission is finished (`COMPLETED`, `FAILED`, `BLOCKED`,
   `CANCELLED`), the page posts `POST /api/missions { prompt }`.
3. `server/index.js` requires `prompt.length >= 12`, reads settings, calls
   `store.createMission({ prompt, title, settings })`, adds the user message, saves and calls
   `factory.start(mission)`.
4. Otherwise the message goes to `POST /api/missions/:id/messages { text }`: the message is
   recorded; if the mission is `CLARIFYING`, the text is stored in `mission.clarify.answers` and
   the factory starts; if the mission is paused, the factory resumes; if it is closed, the chat is
   told to start a new mission.

## 2. The supervisor (`Factory.execute`)

```
settingsFor(mission)
  └─ if no blueprint/tasks:
       ├─ asksQuestions(mission) && no answers yet
       │     └─ clarifyFor(prompt, { provider })
       │           ├─ model endpoint configured → model writes 1–3 questions with options
       │           ├─ no endpoint or failure → factory works its own out (topic/name gaps)
       │           └─ clarifyPhase(mission, asked):
       │                 status=CLARIFYING, phase=clarify, mission.clarify = { … }
       │                 chat message = intro; event phase=clarify; RETURN (waits for the user)
       ├─ answers present → briefMessage (thanks), mark acknowledged
       └─ planPhase(mission, settings):
             planMission({ prompt: briefFor(mission), provider, lessons })
               ├─ isSiteMission(prompt) → buildSitePlan (remote aigameria tasks)
               ├─ selectBlueprint(prompt) → buildBlueprintPlan (taskflow/fitness/website/
               │     site-audit/general) with blueprint variables (site name, app name)
               ├─ configured provider → planWithProvider (JSON plan)
               └─ otherwise → general web application (fallback), flagged in the report
             module/task validation (validateGraph), status=PLANNING → chat plan message
  └─ researchPhase (unless research.status === 'done')
       discover({ prompt, modules, settings, emit }) → GitHub, npm, PyPI, crates.io, MCP registry,
       curated catalogue; licence risk per candidate; chat message with counts and reuse
  └─ buildPhase
       dependency-aware loop: readyTasks(mission) up to concurrency → runTask()
  └─ integratePhase (pending merges in dependency order)
  └─ verifyPhase (qa.runChecks)
  └─ reportPhase (report.buildReport)
```

`run.cancelled` and `mission.cancelRequested` are checked between phases and finish the mission as
`CANCELLED`.

## 3. One task, end to end (`Factory.runTask`)

1. `workspaces.createTaskWorkspace(mission, task)` — `git worktree add -f <dir> -b task/<id> mission`.
   Because the mission branch already contains merged dependency work, the task sees its inputs.
2. `agents.executeTask({ mission, task, settings, provider, workspaceDir })`:
   - a site task (`generator === 'site'` with `remoteSpec`) runs remote patches and commands over
     SSH, then measures the public URLs over https;
   - otherwise the configured driver decides: builtin blueprint agent (materialises the capability
     with the mission's variables), provider agent, or an external CLI driver if installed.
3. `workspaces.commitTask({ task })` — commit in the task worktree; an agent that changed nothing
   fails the task.
4. `qa.verifyTask({ dir, task })` — each declared test file runs `node --test <file>` with real
   exit codes and counts; tasks with no tests are syntax-checked only and never called verified.
5. `Factory.mergeTask` — serialized per mission, `git merge --no-ff` into `mission`; a conflict
   aborts the merge and returns the task to `RETRYING` (bounded by `maxRetries`).
6. Task evidence (agent, files, commit, commands, tests, verified) is saved on the snapshot and
   emitted as events.

## 4. Project-level verification (`qa.runChecks`)

For a built project (`dir` = mission repo):

- full test suite (`node --test` over collected test files),
- syntax check of every JavaScript file (`node --check`),
- production boot (`node src/server.js` on an ephemeral port, `GET /api/health`),
- dependency audit (`npm audit` when there is a lockfile),
- licence validation over the research selection.

A site mission (`blueprint.id === 'aigameria-site'`) instead checks `site-reports/*.md` for FAIL
or unreachable lines. `verified = every check exit code 0`.

## 5. The report

`report.buildReport` writes `mission.report` (markdown + numbers): request, architecture,
decomposition, reuse, new code, tests, checks, security, commits, limitations. The chat gets the
summary message; the report stays on the snapshot.

## 6. The built thing is shown (`server/preview.js`)

- On a terminal status with at least one completed task (or, for a site mission, as soon as the
  plan names the site — the `store.onEvent` listener in `server/index.js`), the preview manager
  starts a session.
- `detectPreview(repo)`: `package.json` `scripts.start` → server; known entry files → server; an
  `index.html` in the repo root/public/site/dist/build/out → static.
- A site mission has no local files: `liveSiteOf(mission)` reads the origin from the task's own
  checks and the preview proxies that origin through `/preview/<mission>/` (links, redirects and
  root-path script calls pointed back inside).
- State is announced on the mission's event stream (`type: 'preview'`), and the chat shows the
  site card with the iframe; the frame follows site-task completions.

## 7. Recovery

`store.recoverInFlight()` runs at boot: tasks holding a lease from a dead process are re-queued
and missions that were running are paused (auto-resumed when `FACTORY_AUTO_RESUME` is on).

## 8. Where the new mission's phases attach

| New phase | Attachment point |
| --- | --- |
| Venture intelligence (2), interview (3), competition (4) | between the user message and `planPhase` — a new pre-plan step that writes `mission.venture` / `mission.spec` and talks in the chat |
| Product specification (5) | output consumed by `planPhase`; blueprints remain the code templates |
| Technical research & reuse (6) | extend `research.js` inputs with spec modules and budget |
| Workforce (7), routing (8) | `agents.executeTask` dispatch and model calls |
| Company memory (9) | `store` data dir, injected into prompts through a summary |
| Quality constitution (10), auditor (13) | after `verifyPhase`, before `reportPhase`; scores in the report |
| Evolution (12) | chat-invoked analyses over memory and live checks; no external action without approval |

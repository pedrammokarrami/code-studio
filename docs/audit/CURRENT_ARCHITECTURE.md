# Current architecture — Code Studio as it stands

Baseline audit for PHASE 0. Nothing in this file is aspirational: every path is a file in this
repository as of commit `18d604c` (plus the uncommitted working tree of the previous session).

## One process, four moving parts

```
public/ (chat UI, ESM, no build step)
        │  fetch /api/*  +  EventSource /api/missions/:id/events
        ▼
server/index.js  ──►  store.js (JSON snapshots + events.jsonl)
        │                    │
        │                    ├─ settings.json (provider, remote, concurrency…)
        │                    └─ missions/<id>/mission.json
        ▼
scheduler.js (Factory)  ──►  planner.js ─► blueprints/*  (deterministic task trees)
        │                ──►  research.js (GitHub, npm, PyPI, crates.io, MCP + curated)
        │                ──►  agents/ (builtin blueprint agent, provider agent, CLI drivers)
        │                ──►  workspaces.js (one git repo per mission, one worktree per task)
        │                ──►  integrator.js (merges task branches into `mission`, one at a time)
        │                ──►  qa.js (real `node --test`, syntax, boot smoke test, audits)
        │                ──►  report.js (unified markdown report)
        ▼
preview.js (serves the built project at /preview/<mission>/, or a live site through the same URL)
```

- `server/index.js` — HTTP API, SSE stream, static app, self-test endpoint, the `clarify` listener
  that opens a site mission's live preview as soon as its plan names the site.
- `server/store.js` — durable mission store (atomic snapshots, append-only event log,
  subscriptions, `onEvent` for server-side listeners such as Telegram and the preview).
- `server/scheduler.js` — the supervisor: `clarify → plan → research → build → integrate → verify
  → report`, parallel dispatch up to the concurrency limit, bounded retries, cancel/resume, crash
  recovery through leases.
- `server/clarify.js` — the questions step: a configured model writes the questions per request;
  with no model (or when it fails) the factory works its own questions out from the request and
  the blueprint it is about to build.
- `server/planner.js` + `server/blueprints/` — deterministic plans with no API key: `taskflow`,
  `fitness`, `website`, `site-audit`, `general-app` (fallback) and the remote `aigameria-site` plan.
- `server/agents/` — `builtin.js` (materialises a blueprint capability), `llm.js`
  (OpenAI-compatible client, `completeJson`, `hasProvider`), `cli.js` (external coding agents
  detected, never pretended), `index.js` (task execution: builtin, provider, remote site tasks).
- `server/workspaces.js` — `git init -b mission`, `git worktree add` per task, commit per task,
  `merge --no-ff` into `mission`, conflict reporting and abort.
- `server/research.js`, `server/learning.js` — registry discovery with licence risk, curated
  catalogue, and the learning store (`data/learning/aigameria-site.json`).
- `server/preview.js` — starts a built project as it declares itself (`npm start`, entry point, or
  static page), or proxies the live site of a site mission, and rewrites links so both stay inside
  `/preview/<mission>/`.
- `server/qa.js` — real evidence: task test suites (`node --test <file>`), syntax check of every
  JavaScript file, production boot + `/api/health`, dependency audit, licence validation.
- `server/report.js` — the unified mission report (request, architecture, decomposition, reuse,
  tests, checks, security, commits, limitations).
- `server/chat/router.js` — chat intents (message → mission, status, remote commands…).
- `server/remote/` — SSH session, remote patches, repair loop (used by site missions and /api/remote/*).
- Additional carried capabilities: `server/assembly/` (assembly engine), `server/tools.js`
  (Replica tool pack), `server/skills.js` (six pinned skill packs), `server/firecrawl.js`,
  `server/refurbish.js`, `server/wallets.js`, `server/telegram.js`, `server/arena-adapter.js`.
- `public/` — the chat-only UI: one thread, the composer, the option card for the clarify step,
  and the built site shown live inside the thread. No menus, no sheets, no dashboard.

## Data on disk

```
data/
  settings.json                    provider, remote session, concurrency, maxRetries, driver…
  missions/<id>/mission.json       the whole mission snapshot (atomic write)
  missions/<id>/events.jsonl       every emitted event, append-only
  workspaces/<id>/repo             the mission's git repo (branch `mission`)
  workspaces/<id>/tasks/<task>     one worktree per task (branch `task/<id>`)
  learning/aigameria-site.json     specs that completed, re-planned as tasks next time
```

The container's `data/` is ephemeral: a publish starts with an empty directory (documented in the
README). Settings that must survive a publish live in the environment (provider keys, SSH target,
Telegram token).

## Runtime configuration

`PORT` (8080), `DATA_DIR` (./data), `FACTORY_CONCURRENCY` (3), `FACTORY_MAX_RETRIES` (2),
`FACTORY_AGENT_DRIVER` (auto), `PROVIDER_BASE_URL` / `PROVIDER_MODEL` / `PROVIDER_API_KEY`,
`GITHUB_TOKEN`, `REMOTE_HOST` / `REMOTE_PORT` / `REMOTE_USER` / `REMOTE_PASSWORD` /
`REMOTE_KEY_PATH`, `TELEGRAM_BOT_TOKEN` / `TELEGRAM_CHAT_ID`, `FACTORY_RESEARCH_OFFLINE`,
`FACTORY_AUTO_RESUME`. Keys can also be stored server-side through `/api/settings` (write-only).

## Dependencies

`package.json` declares no runtime dependencies; Node ≥ 20.11 standard library only (the container
image is `node:22-alpine` plus git, ssh, python3). Playwright is a devDependency for the browser
checks (`scripts/auth-check.js`, `scripts/browser-check.js`), not needed by the server.

# Autonomous Software Factory

Chat a large software task once. The factory plans it, researches existing implementations, builds it
with parallel agents in isolated git worktrees, merges the result into one project, runs its tests,
starts it, and returns a report with the evidence for every claim.

```bash
npm start     # http://localhost:8080
npm test      # the factory's own suite (node:test)
```

The container image needs nothing but Node and git; the app has **no npm dependencies at runtime**.

## What the user sees

- A chat. One sentence is enough — no prompts to write, no agents to configure, no terminals.
- A mission bar with live status, progress and a progress ring.
- A mission sheet: task tree per module, every task's status, attempt count, commands, exit codes,
  test counts, files produced and commit.
- A report sheet: the unified mission report (request, architecture, decomposition, reuse, new code,
  tests, checks, security, commits, limitations).
- A files sheet: the integrated project as it exists on the mission branch.
- Settings: parallel agents, retry budget, coding-agent driver, model provider, research mode, and a
  "Run factory self-test" button that executes the factory's own suite in the running container and
  shows the real output.

## How a mission runs

| Phase | What happens | Persisted |
| --- | --- | --- |
| intake | the message becomes a mission | mission snapshot + event log |
| plan | blueprint lookup, otherwise the provider plans an architecture; a task tree with dependencies, file contracts, acceptance criteria and test files | `tasks`, `modules`, `blueprint` |
| research | GitHub, npm, PyPI, crates.io and the MCP registry, plus the curated catalogue; licence risk per candidate | `research.findings`, `research.selected`, `research.errors` |
| build | dependency-aware scheduler dispatches ready tasks up to the concurrency limit; each task gets its own worktree, branch, agent and commit | `tasks[*].status`, history, leases |
| validate | the task's own tests must pass (`node --test <file>`, real exit codes) before it is merged | `tasks[*].evidence` |
| integrate | task branches merge into the mission branch in dependency order; a conflict returns the task to `RETRYING` | `integrations` |
| verify | full suite, syntax check of every file, production boot + `/api/health`, dependency audit, licence validation | `checks`, `verification` |
| report | the unified report is written and the mission closes | `report` |

State lives in `data/missions/<id>/mission.json` (atomic snapshot) and `events.jsonl` (append-only log).
Workspaces live in `data/workspaces/<id>/`. A browser refresh only re-opens the stream. A server restart
re-queues tasks that were in flight and auto-resumes the mission from its snapshot.

## Layout

```
server/
  index.js        HTTP API, SSE stream, static app, self-test endpoint
  store.js        durable mission store (atomic snapshots, event log, subscriptions)
  graph.js        dependency graph, readiness, cycle detection, blocking
  planner.js      mission → modules → tasks → acceptance subtasks
  blueprints/     verified reference implementations the factory reuses
  research.js     registry discovery + curated catalogue
  workspaces.js   one git repo per mission, one worktree/branch per task
  agents/         builtin blueprint agent, provider agent, CLI adapters
  scheduler.js    supervisor: parallel dispatch, retries, phases, recovery
  integrator.js   merges with dependency order and conflict reporting
  qa.js           real command evidence, boot smoke test, audits
  report.js       the unified mission report
public/           the chat interface
tests/            node:test suites, including a full end-to-end mission
ARCHITECTURE.md   the open-source discovery report and design decisions
docs/             the Code Studio business and technical blueprint and its requirement register
```

The Code Studio blueprint, with the status of every requirement, is in
[docs/CODE_STUDIO_BUSINESS_TECHNICAL_BLUEPRINT.md](docs/CODE_STUDIO_BUSINESS_TECHNICAL_BLUEPRINT.md).

## Learning, publishing and tools

- The factory learns: every task that completed keeps its spec (its live check, its server command, its
  patch) in `data/learning/aigameria-site.json`, and the next site mission plans those specs again as its
  own tasks. A mission that did not complete teaches nothing, and one spec is kept once.
- A site mission publishes the site itself: `T-site-deploy` runs `nginx -t`, reloads nginx and verifies the
  live pages, so a completed mission is live, not just written.
- The hub's sign in and register are the arcade screen in `site/account/account.js`, after the reference the
  user sent: one account button only, the hub's own avatar at the top right (the card binds it instead of drawing
  a second control over it), and the whole screen a playable `World 1-1` level under a CRT layer of scan lines
  and vignette, with one number at the top, the player's own record in metres (`RECORD 012 m`, kept on the
  device under `aigameria.record` and raised as the hero gets further), the pixel `PRESS START 2P` type, the
  yellow `PLAYER AUTHENTICATION` title, the `COINS` and `SCORE` line, the `LOGIN` and `REGISTER` tabs with the
  star, a brick panel with `PLAYER NAME`, `EMAIL`, `PASSWORD`, the red `START GAME (LOGIN)` (or `CREATE PLAYER`)
  button and the pulsing yellow `?` help, `OR`, `CONTINUE WITH GOOGLE`, `CONTINUE AS GUEST`, and the
  `PRESS START TO CONNECT` / `© 1985-2026 RETRO AUTH INC.` footer, on the same
  `POST /api/v1/users/register-or-session`, `GET /api/v1/users/session?token=`, `aigameria.token` in
  localStorage and guest lock on social and arena.
  The level is the page behind the card: the plumber, drawn as fourteen by sixteen pixels (red cap and shirt,
  blue overalls, boots) and built into the same pixels for the tab's icon, on orange brick ground with green
  hills, green pipes, coins to collect and gaps to fall into, moved by the arrow keys, a tap on the background,
  or the three buttons (`◀`, `▶`, `JUMP ▲`), with coins, score, lives and the record in the HUD.
  The sounds are the arcade ones, made from square waves here and never loaded as files: a rise for the jump,
  the two notes of a coin, a fall when the hero dies, the four notes of a one-up, and the start jingle.
  `scripts/auth-check.js` plays it in Chromium (it runs right and jumps) and CI runs it.
- A signed-in player gets the account's settings page, modern and in two parts only, with every extra box of
  the old shell gone. At the top the account the email signs in: its picture (the button opens the device's
  file picker, and the chosen picture is drawn square at 160 px and kept under `aigameria.avatar.<email>`),
  its player name and its email address, and `Sign out`; and the game accounts linked to it, one row per game
  (Call of Duty: Warzone, EA SPORTS FC, Counter-Strike 2, Dota 2, NBA 2K) whose panel takes the player tag and
  links or unlinks it, kept under `aigameria.links.<email>`. At the bottom its security — `Change password`
  with its three fields, sent to `POST /api/v1/users/password`, and `Two-step verification` with the six-digit
  code, sent to `POST /api/v1/users/verification`; a server that has neither route says so in the page instead
  of the page pretending the change was made — and the settings every app has (`Appearance`, `Sound`,
  `Reduce motion`), kept under `aigameria.settings`. `Back to the game` closes it, and so does Escape. The
  level is not on that page.
- A game card in the hub opens the game's room: the hub leaves its own cards unclickable, so
  `site/account/account.js` catches the click and shows what the game is, from `/api/v1/games` — its name and
  `game_id`, its `SKILL CEILING` rating with a ten-step bar, and its genre, realm and platforms as chips — in a
  glass sheet that rises from the bottom on a phone and becomes a centred dialog from 720 px, closed by its X, its
  `Done`, Escape or the backdrop.
  `T-site-auth` fetches that file from this repository's own branch, keeps a copy of the old one in
  `/root/code-studio-backups`, checks the served script (it must carry the game) and points the hub at
  `js/account.js?v=<the file's md5>`, so a changed file is never served from a cache;
  `scripts/auth-check.js` clicks it through in Chromium and CI runs it.
- The hub's own first page plays a film behind itself while a search is under way: `sport-bg.mp4` and
  `story-bg.mp4` (`site/hub/media/`) take turns at half light — `opacity: 0.5` — under a fog that drifts,
  and both leave with the sheet. Nothing is downloaded until a search starts, and `deploy-hub.yml` copies
  the two files to `/var/www/aigameria-hub/media/`.
- Coding is done by the best tool available in the image: the CLI driver in Settings (OpenHands, Goose,
  OpenCode, JCode, ACP), otherwise the provider agent, otherwise the built-in blueprint agent. The factory
  never pretends a missing tool ran.
- The factory carries the Replica skill pack's own checkers in `tools/replica/` (standard-library Python,
  copied with the pack's licence) and runs them itself: `contrast.py` (WCAG contrast), `imgdiff.py`
  (screenshot diff), `parity.py` (feature parity), `sweep.py` (rebrand sweep), `reviews.py` (feedback
  ranking) and `listing.py` (store listing lint). `GET /api/tools` lists them with what runs here, and
  `POST /api/tools/run {id, args}` runs one; only these six can run, an argument cannot be an absolute
  path or climb out of the project, and the tool's own exit code and output come back as the evidence.

## API

| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/api/health` | Liveness, mission count, recovered tasks |
| POST | `/api/missions` | Submit a mission (`prompt`, optional `title`, `concurrency`, `maxRetries`) |
| GET | `/api/missions` | Mission summaries |
| GET | `/api/missions/:id` | Full mission (tasks, evidence, research, checks, chat) |
| GET | `/api/missions/:id/events` | SSE stream: snapshot plus every transition |
| POST | `/api/missions/:id/messages` | Chat into a mission (resumes a paused one) |
| POST | `/api/missions/:id/cancel` · `/resume` | Stop after the running tasks / continue |
| GET | `/api/missions/:id/report` | Structured report with Markdown |
| GET | `/api/missions/:id/files` · `/file?path=` | The integrated project on the mission branch |
| GET/PUT | `/api/settings` | Pipeline, provider, research mode (the API key is write-only) |
| GET | `/api/system` | Runtime, git/npm/python, agent drivers, blueprints, carried tools |
| GET | `/api/tools` | The Replica tools the image carries, and whether each can run |
| POST | `/api/tools/run` | Run one of them (`id`, `args`): its own output and exit code |
| GET | `/api/firecrawl` | Where Firecrawl calls go, whether the key is set, and which skills it carries |
| POST | `/api/firecrawl/scrape` | One page as Markdown (`url`, optional `maxAge`): its title, the page it came from and the cache state |
| GET | `/api/refurbish` | The GPU server, the model and the configuration Heretic would use, and that the repository is archived |
| POST | `/api/refurbish/plan` | The exact command for a run (`model`, optional `config`, `mode`, `manifest`), without running it |
| POST | `/api/refurbish/run` | Run it on the Linux server (`model`, `config`, `mode`, `timeoutMs`): its real output and exit code |
| POST | `/api/system/self-test` | Runs `node --test tests/` and returns the real output |

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8080` | Listen port (the container uses `$PORT`) |
| `DATA_DIR` | `./data` | Missions, workspaces, settings |
| `FACTORY_CONCURRENCY` | `3` | Parallel agents, 1–8 |
| `FACTORY_MAX_RETRIES` | `2` | Retries per failing task |
| `FACTORY_AGENT_DRIVER` | `auto` | `builtin`, `openhands`, `goose`, `opencode`, `jcode`, `acp` |
| `PROVIDER_BASE_URL`, `PROVIDER_MODEL`, `PROVIDER_API_KEY` | empty | Any OpenAI-compatible endpoint |
| `GITHUB_TOKEN` | empty | Raises the GitHub search rate limit |
| `REMOTE_HOST`, `REMOTE_PORT`, `REMOTE_USER`, `REMOTE_PASSWORD`, `REMOTE_KEY_PATH` | empty | The Linux server a site task runs its commands on. Kept in the environment, because a published container starts with an empty data directory |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | empty | The bot that reports every task as it finishes and turns a message into a mission |
| `FACTORY_RESEARCH_OFFLINE` | `0` | `1` = curated catalogue only |
| `FIRECRAWL_API_KEY` | empty | A Firecrawl Cloud key. Empty = keyless calls, at a limited rate |
| `FIRECRAWL_API_URL` | empty | A self-hosted Firecrawl base URL, instead of `https://api.firecrawl.dev` |
| `HERETIC_MODEL` | empty | The model `POST /api/refurbish/plan` names when the request names none |
| `HERETIC_CONFIG` | empty | The Heretic configuration used when the request names none |
| `FACTORY_AUTO_RESUME` | `1` | `0` = resume missions by hand after a restart |

Keys can also be entered in Settings; they are stored server-side and never returned to the browser.

## What is verified, and what is not

Verified inside this repository's suite: the dependency graph and scheduler rules, plan shape and file
ownership, the durable store and crash recovery, the blueprint agent's output, and a full mission from
prompt to report (plan, parallel build, merge, project test suite, syntax check, boot smoke test, report).
The Firecrawl capability is verified up to its request: the page check, the `/scrape` body, the response
mapping and the optional key are in `tests/firecrawl.test.js`. A live scrape is not run in that suite: it
needs the network, and it is made once by the operator with `POST /api/firecrawl/scrape`.
The Heretic capability is verified up to its command (`tests/refurbish.test.js`): the model and
configuration checks, the exact command of all three modes, and the status are covered. Nothing here runs
Heretic, because it needs a GPU: a run is made on the server with `POST /api/refurbish/run`.
One prompt, end to end: `scripts/mission-timing.js` posts a task-management mission over the API and prints
the seconds of every phase. On 2026-12-13 a prompt was accepted in 37 ms and the mission was completed and
verified in **7.2 s**: 8 tasks, 34 tests passed, 5 checks with 0 failing, 27 files and 17 commits, with the
factory itself booted and answering `/api/health` in under a second.

Publishing measures the same way: a publish of this repository to its preview link built the image, started it
and the first `/api/health` read answered `200` with `uptimeSeconds: 19`, so a publish is a live link in about
20 seconds; in that container `python3` is present and all six Replica tools report `available`.

The site publish landed: `T-site-auth` kept `account.js.20261213-001548` in `/root/code-studio-backups`,
served `site/account/account.js` as `/js/account.js?v=4`, and `https://aigameria.com/js/account.js` now answers
with the arcade card (its `code-studio: player authentication` marker); `T-site-deploy` reloaded nginx and the
live pages answered `200` about 20 seconds after that task started.

Not claimed: any external coding-agent CLI (OpenHands, Goose, OpenCode, JCode, ACP) is exercised only when
it is installed in the image; provider-backed planning needs a configured endpoint; longer browser E2E runs
belong to the generated project, not to this factory. See `ARCHITECTURE.md` for the full decision record.


## Skills this project carries

Four open-source skill packs are vendored as project skills, and one skill of this project's
own teaches an external tool:

| Pack | Skills | Source | Licence |
| --- | --- | --- | --- |
| Replica | `replica-recon`, `replica-architect`, `replica-design`, `replica-build`, `replica-backend`, `replica-test`, `replica-diff`, `replica-entrepreneur`, `replica-brand`, `replica-launch`, `replica-deploy` | https://github.com/Jakeschincariol/replica-skill | MIT |
| OpenSEO | `seo-audit`, `keyword-research`, `keyword-clustering`, `competitor-analysis`, `link-prospecting`, `local-seo`, `ai-visibility-audit`, `ai-prompt-research`, `design-pass`, `test-audit`, `merge-ready`, `review-brief`, `review-simplify`, `review-ui-states`, `simple-issue-description`, `takeover`, `deslop`, `papercuts`, `competitive-landscape`, `seo-coach`, `seo-report`, `seo-project-setup`, `setup-openseo`, `verify-local-mcp` | https://github.com/every-app/open-seo | see that repository's LICENSE |
| Spec Kit | `spec-kit` (one skill over its nine SDD steps: `constitution`, `specify`, `clarify`, `plan`, `tasks`, `implement`, `converge`, `analyze`, `checklist`, plus the `bug` (`assess`, `fix`, `test`) and `assess` (`intake`, `research`, `define`, `shape`, `decide`) extensions) | https://github.com/github/spec-kit | MIT |
| Firecrawl | `firecrawl-build`, `firecrawl-build-scrape`, `firecrawl-build-search`, `firecrawl-build-interact` (the build skills: which endpoint a feature needs, how to wire it into product code, what counts as verified) | https://github.com/firecrawl/firecrawl | AGPL-3.0 (server) · ISC (skills) |
| Heretic | `heretic` (this project's own skill for an external tool, written from its documentation: what it changes, the configurations, the scorers, reproducing a model) | https://github.com/p-e-w/heretic | AGPL-3.0 |

Replica runs in order (recon → architect → design → build → backend → test → diff →
entrepreneur → brand → launch → deploy); each reads what the last wrote, in `replica/` in the
project. Its tools are standard-library Python 3.8 or newer, and it rebuilds what an app does,
never what it owns: no source code, logos, copy or content of the original.

Spec Kit runs one step at a time, reviewing each result before the next: `specs/<NNN-name>/spec.md`
for what and why, then `plan.md` for the stack, then `tasks.md` for the numbered tasks
`implement` executes, and `converge` closes the gap between the spec and the code; its principles
live in `.specify/memory/constitution.md`, once per project. The `specify` CLI is not in the image,
so the skill says what replaces its scripts: the vendored templates and the repository's own files.

Replica and OpenSEO are vendored at their repositories' own commit, unmodified: `replica-skill/`
and `open-seo/` keep their README and LICENSE beside the copies in `.claude/skills/` and
`.agents/skills/`. Spec Kit is vendored the same way in this repository's own
`.agents/skills/spec-kit/`, so the image carries it, with its `README.md` and `LICENSE` beside it.

Firecrawl is vendored unmodified in this repository's `.agents/skills/firecrawl-build*/`, each skill
with the reference files it names: the build skills describe *when* a product needs `/scrape`,
`/search` or `/interact` and what counts as verified, and the canonical request schemas stay at
`docs.firecrawl.dev`. Its onboarding, research-paper and developer index skills live in
`firecrawl/cli` and are not copied here. The same capability runs in this container as
`server/firecrawl.js`: `POST /api/firecrawl/scrape` turns one page into Markdown with Node's own
`fetch`, keyless at a limited rate on Firecrawl Cloud or with `FIRECRAWL_API_KEY` set.

Heretic is not vendored: it is an external tool with its own release cycle, and its repository is
archived and read-only. `.agents/skills/heretic/` is this project's own skill on using it,
`server/refurbish.js` builds and runs the command, and `POST /api/refurbish/run` is the job. It needs
a GPU, Python 3.10+ and PyTorch 2.6+, so it runs on the Linux server and never in this container:
the exit code and output of the run are the evidence.

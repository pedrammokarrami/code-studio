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

- One thing: a chat, and the site it builds, live, in the conversation. There is no menu, no sheet
  and no toolbar button — the field at the bottom and what was said above it.
- The chat. One sentence is enough — no prompts to write, no agents to configure, no terminals. The
  line under the name carries the mission's own status and task count.
- The site, in the chat itself: once there is one, a card below the messages carries the site's name
  and state and loads the project exactly as it declares itself (its own `package.json` start
  script, or its server entry point, or the page it wrote), served at `/preview/<mission>/` the
  moment its build is done; a project that cannot start shows its own output in that card. A site
  mission publishes to the live server and builds nothing in the workspace, so its card is the
  published site itself — the origin its own checks name, read live through `/preview/<mission>/`
  with its links, redirects and root-path script calls kept inside it — opening as soon as the plan
  names the site, even while tasks run or when none completed, and reloading as each task finishes.
- Everything else the API carries (mission detail, report, files, settings) is still served at
  `/api/`, and the mission's own thread says what happened.

## How a mission runs

| Phase | What happens | Persisted |
| --- | --- | --- |
| intake | the message becomes a mission | mission snapshot + event log |
| clarify | nothing is pre-written: the configured model endpoint writes the questions at that moment for that exact request — one to three short questions, each with two to five options to tap, in the request's language, asking only what changes what gets built and that the request does not already answer; with no endpoint (or when it fails) nothing is asked and the mission starts from the request as it is; the mission waits for the picks (or a typed reply) and they travel with the prompt | `clarify.questions`, `clarify.answers`, `clarify.source` |
| plan | blueprint lookup, otherwise a configured provider plans an architecture, otherwise the general web application (`blueprints/general/`) is the plan; a task tree with dependencies, file contracts, acceptance criteria and test files | `tasks`, `modules`, `blueprint` |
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
- A signed-in player gets the profile page of `pedrammokarrami/Aigameria-crash-profile` at its latest commit
  (`3168851`), cloned: the `Crash Profile` wordmark, the player's own avatar and name in the header (the avatar
  button opens the device's file picker, and the chosen picture is drawn square at 160 px and kept under
  `aigameria.avatar.<email>` for the next visit), `Exit Account` in the orange crate button, the `Island Menu`
  (Character, Traits, Searches, Crates, Save Slot with their `SLOT` tags), the 1:1 centre slot with its crate
  braces and `Center Stage`, the Controls dock (Select, Next, Sound, the up/down steps and the active target
  readout), the island backdrop, Titan One, Fredoka and JetBrains Mono, and the repository's own crate blips;
  `Back to the game` sits under it in the same wood style. The repository's top tab bar is gone, and the level is
  not on that page.
- A game card in the hub opens the game's room: the hub leaves its own cards unclickable, so
  `site/account/account.js` catches the click and shows what the game is, from `/api/v1/games` — its name and
  `game_id`, its `SKILL CEILING` rating with a ten-step bar, and its genre, realm and platforms as chips — in a
  glass sheet that rises from the bottom on a phone and becomes a centred dialog from 720 px, closed by its X, its
  `Done`, Escape or the backdrop.
  `T-site-auth` fetches that file from this repository's own branch, keeps a copy of the old one in
  `/root/code-studio-backups`, checks the served script (it must carry the game) and points the hub at
  `js/account.js?v=<the file's md5>`, so a changed file is never served from a cache;
  `scripts/auth-check.js` clicks it through in Chromium and CI runs it.
- Coding is done by the best tool available in the image: the CLI driver in Settings (OpenHands, Goose,
  OpenCode, JCode, ACP), otherwise the provider agent, otherwise the built-in blueprint agent. The factory
  never pretends a missing tool ran.
- A mission is never BLOCKED because no architecture is known: four verified blueprints
  (`blueprints/taskflow/` for task management, `blueprints/fitness/` for a workout log — matched in
  Persian or English —, `blueprints/website/` for a site request: a shop, a cafe, a restaurant or a
  studio, laid out right to left when the request is Persian, and, for anything else,
  `blueprints/general/`) cover every request without an API key, and the report says when the general
  web application stood in for the requested domain.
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
| POST/GET | `/api/missions/:id/preview` | Start the project it built / read what that project is doing |
| POST | `/api/missions/:id/preview/stop` | Stop the project the preview started |
| GET | `/preview/:id/*` | The built project itself: its own server, or its own static page |
| GET/PUT | `/api/settings` | Pipeline, provider, research mode (the API key is write-only) |
| POST | `/api/provider/test` | Ask the configured model endpoint for one short JSON answer and show its real reply or the real error |
| GET | `/api/system` | Runtime, git/npm/python, agent drivers, blueprints, the model endpoint in force (never its key), carried tools and skill packs |
| GET | `/api/tools` | The Replica tools the image carries, and whether each can run |
| POST | `/api/tools/run` | Run one of them (`id`, `args`): its own output and exit code |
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
| `FACTORY_AUTO_RESUME` | `1` | `0` = resume missions by hand after a restart |

Keys can also be entered in Settings; they are stored server-side and never returned to the browser.

## What is verified, and what is not

Verified inside this repository's suite: the dependency graph and scheduler rules, plan shape and file
ownership, the durable store and crash recovery, the blueprint agent's output, and a full mission from
prompt to report (plan, parallel build, merge, project test suite, syntax check, boot smoke test, report).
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

Two open-source skill packs are vendored as project skills, so Code Studio reads them from
`.claude/skills/` and `.agents/skills/`:

| Pack | Skills | Source | Licence |
| --- | --- | --- | --- |
| Replica | `replica-recon`, `replica-architect`, `replica-design`, `replica-build`, `replica-backend`, `replica-test`, `replica-diff`, `replica-entrepreneur`, `replica-brand`, `replica-launch`, `replica-deploy` | https://github.com/Jakeschincariol/replica-skill | MIT |
| OpenSEO | `seo-audit`, `keyword-research`, `keyword-clustering`, `competitor-analysis`, `link-prospecting`, `local-seo`, `ai-visibility-audit`, `ai-prompt-research`, `design-pass`, `test-audit`, `merge-ready`, `review-brief`, `review-simplify`, `review-ui-states`, `simple-issue-description`, `takeover`, `deslop`, `papercuts`, `competitive-landscape`, `seo-coach`, `seo-report`, `seo-project-setup`, `setup-openseo`, `verify-local-mcp` | https://github.com/every-app/open-seo | see that repository's LICENSE |

Replica runs in order (recon → architect → design → build → backend → test → diff →
entrepreneur → brand → launch → deploy); each reads what the last wrote, in `replica/` in the
project. Its tools are standard-library Python 3.8 or newer, and it rebuilds what an app does,
never what it owns: no source code, logos, copy or content of the original.

Both packs are vendored at their repositories' own commit, unmodified: `replica-skill/` and
`open-seo/` keep their README and LICENSE beside the copies in `.claude/skills/` and `.agents/skills/`.

The pinned catalogue in `server/skills.js` also carries Microsoft's
[TokenEconomizer](https://github.com/microsoft/TokenEconomizer) (MIT, pinned at `7993da5`): the
`config`, `microskills`, `repos`, `status` and `toolprune` skills its plugin ships, which report on
its three mechanisms — micro-skills learned from a repository's earlier sessions, unused tools left
out of later sessions, and a loop guard that redirects a stuck turn. They are carried as
instructions and never executed, and `GET /api/system` lists the pack with the other carried packs.

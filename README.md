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

## ONE ROOM — the HQ at `/`

`/` is ONE ROOM: the same mission, drawn as a company HQ of thirteen departments.
The world is a projection, not a second store — `server/hq.js` derives every room,
employee, handover and file from the mission snapshot the factory already persists:

- A room opens only when its department really produced something: a task's evidence,
  the venture brain, the spec, the research, the audit or the report. Until then it is
  dark and empty, and nobody stands in it.
- An employee is a task: it sits at a desk of its own room while the task runs (its
  monitor is lit), stands idle when the task finished, and turns red when it stopped.
  The department head stands behind the desks, and leaves for the founder's desk when
  the mission is waiting on the founder.
- A finished dependency (`deps`) is a parcel carried down the hall to the room of the
  task that needs it. When the task is done, the parcel is gone.
- The founder's desk holds the approvals: the Venture Brain's question, the founder
  interview, the mission's questions, a paused mission, and the preview of what was
  built. Answering there is the same `POST /api/missions/<id>/messages` the chat uses.
- The ledger and the inspector open the real files (`/api/missions/<id>/file`), the
  mission report, and the built project (`/api/missions/<id>/preview`).

| Route | What it answers |
| --- | --- |
| `GET /` | the room (`public/room/`, three.js kept beside it, no build step) |
| `GET /chat` | the chat that came before, on the same mission API |
| `GET /api/room/world?mission=` | the whole world as JSON, derived from the mission |
| `GET /api/room/journal?mission=` | SSE: the world again whenever the mission changes |
| `POST /api/room/command` | `answer`, `reply`, `resume`, `stop`, `preview` |
| `GET /api/missions/<id>/file?path=` | a real file of the mission, opened in the room |

When the device has no WebGL, the room draws the same HQ as a flat plan on a canvas
with the same rail, cards and files. `tests/room.test.js` checks the projection: a
mission with no work has a dark HQ, a room opens only with real output, and the
client script parses (`node --check`).

## How a mission runs

| Phase | What happens | Persisted |
| --- | --- | --- |
| intake | the message becomes a mission | mission snapshot + event log |
| venture | the Venture Brain judges the idea before anything is planned: it states the real goal in one paragraph, researches the market and the competitors over real public sources (GitHub, npm, Hacker News, Wikipedia — every source kept with its links, a failed source recorded as failed), scores the opportunity with the basis of every score kept as evidence (customer value, market, competitive room, differentiation, feasibility, cost, time, overall), names two or three ways to differentiate, and pushes back with reasons when the idea is weak — proposing one differentiated direction and waiting for the founder, because the vision is never changed without approval; with a model endpoint the narrative is model-written from the same evidence and the scores are still computed from it; every decision stays in the snapshot and the report carries a Venture section with its sources | `venture` (`goal`, `scores`, `facts`, `evidence`, `differentiation`, `pushback`, `approval`) |
| interview | the Founder Interview asks one question at a time, chosen from what the request still leaves open: what the founder already said is extracted first and never asked again (a kind of site, a name “به اسم …” or “named …” inside the sentence), every answer is recorded in mission memory (`mission.interview`) and decides the next question (the kind of site decides which names are offered), a question is never repeated, and when the founder does not know (“نمی‌دانم، پیشنهاد بده”) the interview researches and suggests an answer from the check already done for this request; with a model endpoint the question is worded by the model on the topic the interview chose; the interview ends once enough is known (or after three questions) and says so once, then planning begins with the answers in the brief | `interview` (`turns`, `asked`, `current`, `done`) |
| pathways | for an important request — an application of four or more parts, not a one-page site — three independent product pathways sit next to each other: ALPHA (proven innovation), BETA (radical innovation) and GAMMA (commercial optimisation), each with concept, customer, value, advantage, feasibility, business potential, risks and complexity; a judge that did not write them (a separate model call when an endpoint exists, the factory’s own scoring otherwise) picks the winner with written reasons and the weaknesses of the other two, and the winning pathway goes into the planning brief; a small request skips the competition and says so in its record | `pathways` (`ran`, `pathways[*]`, `judge` (`winner`, `scores`, `reasons`, `weaknesses`)) |
| spec | the decision becomes the specification the build actually reads: product vision, requirements, a persona (name, goal, pain), user journeys, core features with their acceptance criteria, non-functional and UX requirements, technical architecture and data model from the chosen blueprint, API contracts, security requirements and testable acceptance criteria — written in the founder's language, added to the mission (`mission.spec`), summed up in the chat once, put into the planning brief and into the report; the same blueprint planner still builds the tasks (no parallel build path) | `spec` (`vision`, `persona`, `journeys`, `features`, `nonFunctional`, `ux`, `architecture`, `dataModel`, `apiContracts`, `security`, `acceptance`) |
| probes | technical proof for the research step: a candidate for the request is really installed in a sandbox inside the mission's workspace, loaded in this runtime, and its licence read from the installed manifest, its freshness from the registry's own release date and its vulnerabilities from a real `npm audit`; a candidate that cannot install/load, carries a non-permissive licence, is stale or has high/critical vulnerabilities is recorded as rejected with the reason; the proof is in `mission.probes`, in the plan context and in the report | `probes` (`query`, `candidates[*]`, `accepted`, `rejected`) |
| plan | blueprint lookup, otherwise a configured provider plans an architecture, otherwise the general web application (`blueprints/general/`) is the plan; a task tree with dependencies, file contracts, acceptance criteria and test files; the provider planner reads the memory digest, the technical proof and the specification | `tasks`, `modules`, `blueprint`, `workforce` |
| research | GitHub, npm, PyPI, crates.io and the MCP registry, plus the curated catalogue; licence risk per candidate | `research.findings`, `research.selected`, `research.errors` |
| build | dependency-aware scheduler dispatches ready tasks up to the concurrency limit; each task gets its own worktree, branch, agent and commit; every task is dispatched to a workforce role (architect, backend, database, frontend, security, devops, qa, reviewer) with a responsibility, a quality bar and who it answers to (`task.role`, `mission.workforce`); a simple task is routed to the cheaper model when `PROVIDER_CHEAP_MODEL` is set, and the model, tokens, cost and latency of every run are recorded (`agentRuns[*]`); a chosen agent that fails falls back to the built-in blueprint agent with the fallback recorded | `tasks[*].status`, history, leases, `workforce`, `agentRuns` |
| validate | the task's own tests must pass (`node --test <file>`, real exit codes) before it is merged | `tasks[*].evidence` |
| integrate | task branches merge into the mission branch in dependency order; a conflict returns the task to `RETRYING` | `integrations` |
| verify | full suite, syntax check of every file, production boot + `/api/health`, dependency audit, licence validation | `checks`, `verification` |
| audit | an independent auditor that built nothing scores two separate scorecards from the workspace and the evidence: engineering quality (correctness, security, performance, tests, accessibility) and product quality (value, usability, differentiation, completeness, business viability), with a written basis for every score; technical tests passing never means the product passed — a rejected product does not end COMPLETED and is returned to the owning phase; scores, criteria and reasons go into the report | `audit` (`verdict`, `scores`, `criteria`, `bases`, `reasons`, `returnTo`) |
| report | the unified report is written (including venture, pathways, specification, technical proof, workforce and audit sections) and the mission closes; what it taught goes into company memory — six kinds (`data/memory/*.json`: founder, venture, product, engineering, execution, learning) with provenance, confidence and history per fact, isolated per project, and only a compact digest (not the raw history) reaches model prompts | `report`, `data/memory/` |

State lives in `data/missions/<id>/mission.json` (atomic snapshot) and `events.jsonl` (append-only log).

### How a part of Aigameria is updated

Every part of the site is read by the server from its own GitHub repository
(listed in `.github/parts.txt`); a change in that repository deploys every
platform after one approval. The exact steps, for a person or an agent, are in
[docs/UPDATES.md](./docs/UPDATES.md): read it before a change that reaches
the server.

### Missions that need no model

Two missions are planned deterministically, task by task, and run over ssh on the server:

- **the site** (`سایت من را منتشر کن`): the live hub, the account page, the coach, the social
  page, the arena and the wallet service. Every task changes the server, verifies it with a
  command and measures the public route over https.
- **the architecture — Aigameria V5** (`ساختار aigameria v5 را روی گیت اجرا کن`,
  `aigameria v5 architecture`): `T-v5-tree` reads the layout on the server
  (`/opt/aigameria-v5`: `apps/web`, `apps/api`, `packages/contracts`) and keeps it
  in git at `main`, committing only when the tree really changed; `T-v5-syntax`
  reads every module of the page (`node --check`) and compiles the coach
  (`compileall`); `T-v5-live` reads the published coach back.
  `code-studio` is its own site and app: Aigameria V5 holds only the page and the
  coach, and the order is `.agents/skills/aigameria-architecture/SKILL.md`.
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
  wallets.js      one foreign wallet per account, read in dollars, live (its own service)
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
- The hub's sign in and register are the island screen in `site/account/account.js`, after the reference the
  user sent: one account button only, the hub's own avatar at the top right (the card binds it instead of drawing
  a second control over it), and the whole screen a playable jungle trail under a CRT layer of scan lines and
  vignette, with one number at the top, the player's own record in metres (`RECORD 012 m`, kept on the device
  under `aigameria.record` and raised as the hero gets further), the pixel `PRESS START 2P` type, the yellow
  `PLAYER AUTHENTICATION` title, the `FRUIT` and `SCORE` line, the `LOGIN` and `REGISTER` tabs with the star,
  a wooden panel with `PLAYER NAME`, `EMAIL`, `PASSWORD`, the red `START GAME (LOGIN)` (or `CREATE PLAYER`)
  button and the pulsing yellow `?` help, `OR`, `CONTINUE WITH GOOGLE`, `CONTINUE AS GUEST`, and the
  `PRESS START TO CONNECT` / `© 1985-2026 RETRO AUTH INC.` footer, on the same
  `POST /api/v1/users/register-or-session`, `GET /api/v1/users/session?token=`, `aigameria.token` in
  localStorage and guest lock on social and arena.
  The game behind the card (and behind the profile) is not drawn here: it is
  [Atiqur Rahman's **Claude Bandicoot 2.0**](https://github.com/atiqur-rahman-pro/claude-bandicoot),
  a free 3D browser platformer (Three.js, WebGL, touch controls, a Wumpa/Aku Aku HUD, crates and a
  Cortex boss) under the MIT licence. Its own page, its licence, its Three.js library and its art are
  kept as they are in `site/account/level/` and served by this site at `/level/`: the page loads
  `<iframe src="/level/index.html">` (the sign in screen as `ag-level`, the profile in its own 16:9
  frame), so the game plays on this site's own origin and the record it keeps on the device under
  `cb_scores` is the record the profile shows (`Record 1,450 pts`). The only change to its copy is
  that `index.html` loads `./three.min.js`, the file kept beside it, instead of a CDN. A browser
  with no network cannot load another page, so this repository's own pixel level (the
  islander drawn as fourteen by sixteen pixels and built into the tab's icon, red dirt under a purple jungle,
  crates, fruit and a spin, the record under `aigameria.record` and the crates under `aigameria.crates`)
  takes its place then, and only then.
  The sounds are the arcade ones, made from square waves here and never loaded as files: a rise for the jump,
  the crack of a crate, the whirl of the spin, the two notes of a fruit, a fall when the hero dies, the four
  notes of a one-up, and the start jingle.
  `scripts/auth-check.js` opens it in Chromium (the sign in, the ten avatars, the wallet and the game's
  frame) and CI runs it.
- A signed-in player gets the island profile, and the page holds three things and no more: the ten game
  avatars, the password, the way out — and the wallet. At the top the account the email signs in (its avatar,
  its player name and its address), then `Avatar` with ten characters (`islander`, `ranger`, `pilot`,
  `spartan`, `racer`, `ninja`, `wizard`, `knight`, `mechanic`, `coach`), each drawn in twelve pixels by
  `avatarSvg` — this page's own drawings, never an upload — and the chosen one kept under
  `aigameria.avatar.<email>`. Then `Wallet`: one of `BTC`, `ETH`, `SOL` or `TRX`, the address, and the
  dollars it holds read live; then `Password` (`Change password` with its three fields, sent to
  `POST /api/v1/users/password`; a server without the route says so in the page instead of pretending the
  change was made); then `Sign out`. The linked game accounts, the two-step form, the app settings and the
  level's own band are gone, and the old island menu, 1:1 centre slot and controls dock stay gone with them.
  `Back to the game` closes it, and so does Escape. The profile is one screen of its own, not two
  pages over each other: the account cards come first (the avatar, the ten avatars, the wallet and the
  password), the game comes under them in its own 16:9 frame (`Play`, loaded when it is in view, with
  its record from the game's own `cb_scores` above it and a `Full screen` button that takes the box
  full screen — natively where a browser allows it, over the viewport where it does not, as iPhone
  Safari does not), and `Sign out` is the last row. The sign in card still opens on the
  game behind it, full screen.
- Every account may add one foreign wallet (a crypto wallet), for the site to use and for what the site pays
  out; the page shows it the way a phone's wallet does, with the address and the dollars next to it, read
  live. `server/wallets.js` is that backend: `GET /api/v1/users/wallet?token=` (the wallet, or `null`),
  `POST /api/v1/users/wallet` (`{token, address, chain}`, 201), `DELETE /api/v1/users/wallet` (`{token}`)
  and `GET /health`; the session token is checked against `GET /api/v1/users/session?token=` first, so a
  wallet belongs to the account that signed in and to nobody else. The balance is read from the chain
  (mempool.space or blockstream.info for Bitcoin, `eth_getBalance` on a public Ethereum node, `getBalance` on
  a public Solana node, trongrid for Tron) and the dollar price from CoinGecko, then the exchange's ticker;
  the product is the figure. Nothing is signed, no key is held and no transaction is made: the wallet is
  watch only. A chain or a price that cannot be read answers `usd: null` with its reason instead of a number,
  the balance is cached for 45 s and the prices for 60 s (a 30 s page poll is never a rate limit), and the
  answer carries its own `elapsedMs`.
  There is one file per account, `<DATA_DIR>/wallets/<sha256(email)>.json`, written atomically and readable
  by its owner only (`0600`); it holds the address and never the token, so a copy of it opens nothing.
  `deploy-hub.yml` writes the service to `/opt/aigameria/wallet`, runs it as `aigameria-wallet` on port
  `8096` with `USERS_API=http://127.0.0.1:8090`, and serves it at `location = /api/v1/users/wallet`;
  `T-site-auth` writes the same service and checks the route answers `401` to a token that signed nothing
  in. `tests/wallet-service.test.js` runs the service on a real port with a stand-in users API and
  stand-in chains, and asserts the dollars, the per-account split, the restart, the absent figures, the
  cache and the removal.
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
- A mission is never BLOCKED because no architecture is known: five verified blueprints
  (`blueprints/taskflow/` for task management, `blueprints/fitness/` for a workout log — matched in
  Persian or English —, `blueprints/website/` for a site request, laid out right to left when the
  request is Persian: a semantic, accessible page with its own meta and structured data, a light and
  dark theme from one set of tokens, Vazirmatn or Inter from Google Fonts with the system stack as
  fallback, line icons drawn in place, a cart panel kept in the browser, a skip link and reduced
  motion honoured, `blueprints/site-audit/` for an audit of a live site, and, for anything else,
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
| `FACTORY_AIFREE` | `1` | `0` = the founder's own free site (aifreeforever.com) is not asked; configured/local models only |
| `AIFREE_BASE_URL` | `https://aifreeforever.com` | The free AI site the router reads its model list from and puts the prompt into |
| `FIRECRAWL_API_KEY` | empty | A Firecrawl Cloud key. Empty = keyless calls, at a limited rate |
| `FIRECRAWL_API_URL` | empty | A self-hosted Firecrawl base URL, instead of `https://api.firecrawl.dev` |
| `HERETIC_MODEL` | empty | The model `POST /api/refurbish/plan` names when the request names none |
| `HERETIC_CONFIG` | empty | The Heretic configuration used when the request names none |
| `FACTORY_AUTO_RESUME` | `1` | `0` = resume missions by hand after a restart |

Keys can also be entered in Settings; they are stored server-side and never returned to the browser.

### Which model each request goes to

The founder's own free AI site (**aifreeforever.com**) is asked first. `server/agents/aifree.js`
reads the site's own model list (`GET /api/chat-models`, five minutes at most per probe) and picks
the best, newest model it marks available for the kind of work — simple (everyday), standard
(writing/documents) or complex (coding/reasoning) — by the site's own best table, newest version
first, and with no match the newest model overall. The prompt goes into the site's own chat
(`POST /api/generate-ai-answer-*`, with its nonce, tone, format and a queued ticket handled) and the
answer (JSON or SSE) comes back; no key, no account and no subscription. With no model from the site
(it did not answer, or `FACTORY_AIFREE=0`), the router falls back to the configured endpoint's models
and the local model servers, round-robin in turn, and with no model at all the factory's own agent
does the work. Every route, model, token count and cost is recorded on the agent run.

### Two improvement plans from two different models

For a request that changes something that already exists (`server/proposals.js`, the mission's
`proposals` phase, `POST /api/proposals` and the chat's "plan 1" / "plan 2" reply), the router
picks the two newest models it can call — a different maker for each (on aifreeforever.com:
`GPT-6.3 Astra` and `Claude Opus 5.5` as the site's list stands) — and asks both, at the same
time, for one concrete improvement plan each (title, summary, changes, steps, files, risks,
effort). Both plans are kept in the mission snapshot, shown in the chat and in the report with
the model that wrote each; a model that fails is recorded with its reason and the other plan
still stands. The chat reply "plan 1" or "plan 2" records the founder's choice on the mission.
The site's answer is parsed strictly (JSON only); a version number is taken only from a real
version token, never from a parameter count ("20B") or a date ("2502").

The social page (`site/social/`) is served at `/social/` in the server preview too: one evening
sky with a sunset, raised three-dimensional keys, glass cards that lift under the pointer, and
synthesised Web Audio sounds for hover, press, tab, send, receive and reaction.

### AIGAMERIA Social — NOVA TIDE

`site/social/index.html`, `app.css` and `app.js` are three self-contained files (nothing loaded
from another origin). The identity is an original WebGL shader sky (night sea, ember sun, aurora
ribbons, stars, dust, vignette; adapts its resolution, pauses when hidden, draws one still frame
under reduced motion, and falls back to CSS gradients without WebGL) behind glass cards, raised
3D keys and synthesised sounds. The five sections are the live feed (lounge messages, new clubs
and arena matches from the API, with like/save/reply/share and a composer that posts to a lounge),
explore (games, lounges, clubs, players, arena, store), lounges and the real-time room
(`/ws/social/:room` for messages, reactions, typing, presence and reconnect), social (clubs,
players, create/join/leave, real member rosters, follow and profiles) and alerts (real
followers, unread lounges, invite and saved posts).
The backend endpoints are the ones the API actually has (`/games`, `/social/rooms`,
`/social/rooms/:id/messages`, `/clubs`, `/clubs/:id/members`, `/clubs/:id/join|leave`,
`/arena/matches`, `/storefront/items`, `/users/session`, `/users/:id/follow`,
`/users/:id/followers`). Saved posts, pinned and muted lounges, last read, blocked players,
the accent and seen alerts are kept on this device and the page says so. Posts/comments, DMs,
server notifications, message edit/delete, voice/files in messages and profile editing have no
backend endpoint yet, and the page does not pretend otherwise.

### AIGAMERIA Economy OS — `/economy/`

`site/economy/index.html`, `app.css` and `app.js` are three self-contained files (nothing loaded
from another origin), served at `/economy/` in the server preview and in the deploy. The page is one
Economy Command Center in one RDR2-inspired menu system, with the **Frontier** world (black, coal,
warm ivory, aged red for what is chosen or signed, brass for what is verified, square corners,
uppercase letter-spaced menus, no drawn scenery and no 3D) and the **Business** world (the same desk
at dusk: deeper black and oxblood). Every figure, balance, chart series, commission, sponsor state
and recommendation is computed by `server/economy/` from an append-only, hash-chained event log per
identity; the page never adds money up itself.

| Route | What it answers |
| --- | --- |
| `GET /economy/` | the page (`site/economy/`) |
| `GET /api/economy/session` | mode (account/guest), masked account, account key, referral code, commission config |
| `GET /api/economy/summary` · `series?range=&series=` | verified earnings, available, pending, performance, sources, crypto, referral, quests, recommendation, recent, audit mini, series points |
| `GET /api/economy/ledger` · `reports` · `audit` | the ledger entries and integrity, weekly/monthly/lifetime reports, the hash-chain audit trail |
| `POST /api/economy/ledger/reversals` | append a reversal event (the original entry stays) |
| `GET /api/economy/quests` · `POST …/quests/:id/accept\|complete` | the quest board and progress (XP and points only — completion creates no money) |
| `GET /api/economy/referrals` · `POST …/referrals/claim` | the network dashboard, tree and commissions; claim a sponsor code (accounts) |
| `GET /api/economy/commissions` · `POST …/commissions/:evt/approve\|pay` · `PUT …/commission/config` | commission list, owner approval, service payment, rates (rates live in `<DATA_DIR>/economy/commission.json`) |
| `POST /api/economy/events/earnings` · `…/events/earnings/:evt/approve\|reverse` | service-key routes: post a verified earning (duplicate refused), approve or reverse it |
| `GET /api/economy/advisor` · `POST …/advisor/ask` | the Frontier Guide — deterministic answers with event citations; a model rewrite is kept only with a citation and matching figures |
| `GET /api/economy/wallet` · `POST …/wallet/link\|estimate\|transfer` · `DELETE …/wallet/:id` | watch-only wallet, fee estimate, transfer request |
| `POST /api/economy/wallet/transfer/:id/signature\|txhash\|confirm` | device signature, broadcast hash, operator or on-chain confirmation (a payout only after confirmation) |
| `GET /api/economy/sponsors` and its POST routes | profiles, campaigns, matching, proposals, offers, contracts and milestones |
| `POST /api/economy/workspace/reset` | bring the sample workspace back (guest only) |

Environment: `ECONOMY_USERS_API` (the users API that verifies an account session,
`GET /api/v1/users/session?token=…`), `ECONOMY_SERVICE_KEY` (the service key for source routes),
`ECONOMY_WALLET_URL` (the watch-only wallet service), `ECONOMY_COMMISSION_DIRECT` /
`ECONOMY_COMMISSION_NETWORK` (initial commission rates). An account starts empty and real; a guest
workspace is the sample mode ("Sample workspace — demo data"). The wallet is live only when the
wallet service answers, otherwise an account shows "Wallet unavailable" (no sample figure) and a
guest shows a sample portfolio. An account transfer is a device-signed intent, recorded as a payout
only after confirmation; a guest transfer is recorded as a sample request and says it was not
broadcast. The design, the rules and the honesty record are in
[docs/economy/ECONOMY_OS.md](./docs/economy/ECONOMY_OS.md), the real Chromium acceptance is in
[docs/economy/ECONOMY_ACCEPTANCE.md](./docs/economy/ECONOMY_ACCEPTANCE.md), and the suites are
`tests/economy-api.test.js`, `tests/economy-experience.test.js`, `scripts/economy-users-stub.mjs`
and `scripts/economy-acceptance.mjs`.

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
with the island card (its `code-studio: player authentication` marker); `T-site-deploy` reloaded nginx and the
live pages answered `200` about 20 seconds after that task started.

## The page and its wallet, measured

The section keeps its own record of speed and accuracy, on both sides, so a claim about either is a number
that a command prints rather than an impression:

| What | Where it is measured | Budget |
| --- | --- | --- |
| The page compiles as a browser script | `node --test tests/site-auth.test.js` (`new Function`) | no syntax error |
| The page is clicked through in Chromium | `node scripts/auth-check.js evidence/auth` | every check `PASS` |
| The profile's own opening | the profile's footer, `Page <n> ms`, from `performance.now()` to the first paint | 120 ms or less |
| A wallet answer | `elapsedMs` in every answer of `server/wallets.js` | 60 ms or less when it is cached |
| A cached read | `tests/wallet-service.test.js` (`the second read is served from the cache`) | 60 ms or less |
| The dollars are right | the same suite: 2 BTC at a price of 60,000 is `120000` | exact |
| No figure is invented | the same suite, with the chain down and with the price down | `usd: null` and a reason |

The accuracy of the page is checked by the browser (`scripts/auth-check.js`: the ten avatars, the chosen one,
the wallet's dollars, the password, the sign out and the trail behind the page), and the accuracy of the
backend by the suite (`tests/wallet-service.test.js`: the dollars, the per-account split, a restart, an absent
figure, the cache and the removal). Nothing above is a claim about a measured run in this repository: the two
commands print the numbers, and the budgets are what a pass means.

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

The pinned catalogue in `server/skills.js` also carries Microsoft's
[TokenEconomizer](https://github.com/microsoft/TokenEconomizer) (MIT, pinned at `7993da5`): the
`config`, `microskills`, `repos`, `status` and `toolprune` skills its plugin ships, which report on
its three mechanisms — micro-skills learned from a repository's earlier sessions, unused tools left
out of later sessions, and a loop guard that redirects a stuck turn. They are carried as
instructions and never executed, and `GET /api/system` lists the pack with the other carried packs.

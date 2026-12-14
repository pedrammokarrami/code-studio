# Architecture decision record

Environment audit (phase 0): the repository held only a two-line README, so there was no existing
application to preserve, no production service to disturb and nothing to back up beyond git history.
Runtime available to the app: one container, Node and git, no external database, no paid services.

The guiding rule: **find first, reuse first, code last.** Every subsystem below was looked for in the
open-source ecosystem before anything was written, and the reason for the final choice is recorded with
its licence.

## Phase 1 — discovery and decisions

| Subsystem | Candidates evaluated | Decision | Why |
| --- | --- | --- | --- |
| Coding agents | OpenHands (MIT), Goose (Apache-2.0), OpenCode (MIT), JCode (MIT), ACP agents | **Adapters, not a rewrite.** `server/agents/cli.js` runs the agent's own CLI inside the task worktree; `auto` falls back to the built-in blueprint agent when no CLI is installed | Reimplementing an agent would duplicate years of work. The adapters stay thin: argv template plus exit-code handling, override with `FACTORY_<DRIVER>_ARGS` |
| Agent orchestration | LangGraph (MIT), Composio/large multi-agent frameworks, Temporal SDKs | **Own scheduler** (`server/scheduler.js`, ~500 lines) over the existing graph primitives | Every framework candidate brings a runtime (Python, a server, a cloud account) that a single container cannot host, and none provides git-worktree isolation. The scheduler is the smallest piece that could not be reused |
| Durable workflows | Temporal (MIT), BullMQ-style queues (Redis), SQLite | **Atomic JSON snapshot + append-only event log + persisted task leases** (`server/store.js`) | Temporal needs its own server and database; queues need Redis. The requirement is "survive a restart", which is met with `tmp`+`rename` snapshots, an event log for history and lease recovery on boot — no extra process |
| Persistence | Postgres, SQLite (`node:sqlite`), JSON store | **JSON document store with atomic writes** | Zero dependencies, works in a container whose filesystem is ephemeral, and the volume of mission state is small. The generated projects use the same pattern |
| Web UI | OpenHands Agent Canvas, general chat dashboards | **Purpose-built chat UI** (`public/`) in plain HTML/CSS/JS | The canvas is an IDE-shaped surface for a single agent; this product's surface is one chat plus a mission inspector. No build step, no framework, no supply chain |
| Code search / discovery | GitHub API, GitLab API, npm, PyPI, crates.io, MCP registry, Sourcegraph (Apache-2.0), Repomix (MIT) | **Live registry calls** to GitHub, npm, PyPI, crates.io and a configurable MCP registry, plus a curated catalogue | Repomix and Sourcegraph are useful but need a repository or a deployment before they answer anything; the registries answer "does this already exist?" directly. Repomix is documented as the context packer for provider-backed coding tasks |
| | Web data / documentation | Firecrawl (AGPL-3.0 server, ISC build skills), a bespoke scraper, a browser automation framework | **Firecrawl** in `server/firecrawl.js` with Node's own `fetch`, and its four build skills vendored in `.agents/skills/` | A plan that reuses a library needs that library's own documentation, and a page as Markdown is the one dependency-free way to read it. A browser automation framework would add a browser and a supply chain to the image; the Firecrawl CLI stays for one-off terminal work, not for the factory |
| | Model refurbishing | Heretic (AGPL-3.0), a hand-written abliteration pass, a fine-tune, a second model's weights | **Heretic** through `server/refurbish.js`, run on the Linux server over SSH | It is training-free and the repository is the reference implementation of Arbitrary-Rank Ablation, so nothing here is written by hand. It needs a GPU, Python 3.10+ and PyTorch 2.6+, which a 512Mi container cannot host: the command, its exit code and its output are the evidence, and the changed model is then served by the provider like any other |
| Testing | Playwright (Apache-2.0), Vitest (MIT), pytest (MIT), `node:test` | **`node:test` + real HTTP requests** in the factory and in generated projects | Built into the runtime, no install step, real exit codes and TAP counts. Playwright stays available for browser E2E in generated web apps but is not installed by default |
| Execution isolation | Docker-in-Docker, Firecracker, git worktrees | **git worktree + branch per task**, directory fallback when git is missing | Docker-in-Docker is not available inside the deployment container. Worktrees give every agent a private directory and make integration a merge instead of a copy. Untrusted repositories are *never* executed on the host: agents only write files, and the only thing executed is the generated project's own test suite |
| Model providers | freecode.sh, OpenAI-compatible endpoints, local inference, provider adapters | **One OpenAI-compatible adapter** (`server/agents/llm.js`) configured in Settings | freecode.sh has no interface this factory can verify, so nothing assumes one. Any documented endpoint can be plugged in; nothing bypasses quotas, keys or access controls |

Overlap removed: no second orchestration engine, no queue server, no database server, no Python runtime,
no frontend framework, no bundler and no CSS library. Total runtime dependencies: zero.

## Phase 2–8 — the system as built

Mission lifecycle: `PLANNING → RESEARCHING → EXECUTING → INTEGRATING → VERIFYING → COMPLETED`
(with `PAUSED`, `BLOCKED`, `FAILED`, `CANCELLED` as terminal or resumable states). Task lifecycle:
`PLANNED → QUEUED → RUNNING → VALIDATING → COMPLETED`, with `RETRYING`, `FAILED`, `BLOCKED`, `CANCELLED`.

Task decomposition is four levels: project, modules (from the blueprint's capability modules), tasks
(one independently buildable and testable unit each), and acceptance subtasks (one per acceptance
criterion, cleared by the task's real test run). Deliberately, the scheduler executes tasks, not
one-line subtasks: a unit of work is the smallest thing that can be verified on its own.

File ownership is the isolation contract. Every capability of a blueprint owns a disjoint set of files,
which is asserted by the test suite; that is what makes parallel worktrees mergeable and what prevents
two agents from silently overwriting each other.

Integration is a real merge. A completed task is committed on its own branch and merged into `mission`
immediately, so dependents branch from a mission branch that already contains their inputs. A conflict
aborts the merge, records the colliding files on the mission, and sends the task back to `RETRYING`.

Acceptance is evidence, not a message. A task only counts as complete when it produced file changes
(git status is checked; "the agent said it worked" is rejected), its declared tests exited 0, and its
branch merged. The mission only counts as verified when the project suite, the syntax check, the boot
smoke test (`node src/server.js` plus `GET /api/health`) and the audits all exited 0.

The supervisor bounds failure: `maxRetries` per task, immediate stop for unavailable agents or provider
errors, downstream tasks marked `BLOCKED` when a dependency can never complete, and everything written
to the snapshot before the next transition, so a crash resumes rather than restarts.

## Phase 9 — experience

One chat, one composer, one mission bar. Everything else is a sheet that can be dismissed: mission
inspector (task tree with evidence), report, files, settings. The visual language is a light/dark
glass surface over ambient gradients, system font stack, blue accent, spring transitions, reduced-motion
respected. No developer configuration is required to submit a mission; settings exist for operators.

## Phase 10 — acceptance test

The scenario in the specification is covered by `tests/mission.test.js`: the prompt from the acceptance
test is submitted to a real `Factory` with a temporary data directory, and the test asserts that the
mission reaches `COMPLETED`, all eight tasks are `COMPLETED` with verified evidence and non-zero test
counts, all eight branches merged, the project suite, syntax check and boot check exited 0, the report
exists with the expected sections, and the deliverable contains the built application.

That test runs with the built-in blueprint agent and offline research, so it is deterministic and needs
no provider, no network and no external CLI. The same run happens in the app when you tap
**Settings → Run factory self-test**, and its output is shown verbatim.

## Honest limits

- **One fully wired blueprint.** The task-management application (accounts, projects, tasks,
  notifications, administration, UI, delivery) is the reference implementation the factory can build with
  no model provider. A mission outside it is planned through a configured OpenAI-compatible endpoint, and
  without one the mission is `BLOCKED` with an explicit message rather than a fabricated plan.
- **No sandbox beyond the worktree.** Generated code is only executed as its own test suite and a boot
  check; there is no Docker-in-Docker or Firecracker layer in this deployment. Untrusted repositories
  from the research phase are inspected, never executed.
- **Deployment is a user action.** The factory never deploys, pushes to `main`, changes production
  databases or spends money; the integrated project is delivered as source on the mission branch.
- **Browser E2E.** The generated project ships HTTP integration tests; a Playwright run would need a
  browser in the image and is left as an explicit extension.
- **Web data.** Firecrawl's scrape is verified up to its request (`tests/firecrawl.test.js`): a live
  scrape needs the network, works keyless at a limited rate, and takes `FIRECRAWL_API_KEY` for volume.
- **Model refurbishing.** Heretic's command is verified (`tests/refurbish.test.js`), but nothing here
  runs it: it needs a GPU, Python 3.10+ and PyTorch 2.6+, so the job goes to the Linux server and
  its exit code and output are the only evidence. The repository is archived, so its version is pinned.

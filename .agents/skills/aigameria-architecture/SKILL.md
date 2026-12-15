---
name: aigameria-architecture
description: The law of Aigameria V5 - which app, which layer, which module - and the guard that checks it. Load before writing any code in this project, and whenever a change adds, moves, splits or deletes a file.
---

# The architecture order

The law is written twice: in words here, in code in
`packages/arch/rules.js`. The code wins; this document never disagrees with it.
When they disagree, the change that fixes them is the change that touches both.

## 1. Answer three questions before a line of code

- **Which app?** `apps/web` (the Aigameria page), `apps/studio` (the factory),
  `apps/api` (the gaming coach). A change belongs to one of them, or to
  `packages/contracts` when it is what two of them agree on, or to
  `packages/arch` when it is the guard itself.
- **Which layer?** `web`: the page, `src/chat` (the network), `src/ai` (the
  core), `src/ui` (the HUD). `studio`: `server` (one concern per file),
  `server/agents`, `server/assembly`, `server/blueprints`, `site`, `public`,
  `scripts`, `tests`. `api`: `app` (one concern per file), `app/pipeline.py`,
  `tests`, `scripts`, `deploy`.
- **Which module?** One file, named for the one thing it does. If the name
  needs an "and", it is two files.

If a change does not fit one of those, stop and make the file it does fit
first. Never put the change in a second place to avoid the first.

## 2. The map

```
apps/web/       index.html  src/main.js  src/chat/  src/ai/  src/ui/  src/styles.css
apps/studio/    server/index.js  server/*.js  server/agents/  server/assembly/
                server/blueprints/  public/  site/  scripts/  tests/
apps/api/       app/main.py  app/*.py  app/pipeline.py  tests/  scripts/  deploy/
packages/       contracts/  arch/
tests/          one test file per piece
```

`apps/studio/site/**` and `apps/studio/server/blueprints/**` are **deliverables**:
the site is installed on the server under `/js/` and `/css/`, a blueprint is
copied into a generated project. Nothing in the repository imports them, and the
guard does not ask for it.

## 3. The rules, and how the guard names them

| The rule | The guard says | Level |
|---|---|---|
| One app never imports another; they talk over HTTP | `layer-boundaries` | error |
| Imports are relative; no `/abs` and no `\` | `portable-paths` | error |
| Only `apps/web/src/chat` calls `fetch` | `network-in-chat` | error |
| Each app keeps its entry (`index.html`, `server/index.js`, `app/main.py`) and its `README.md` | `app-entry` | error |
| No `.env`, no private key, no token in the repository | `no-secrets` | error |
| `.gitignore` keeps dependencies, builds and secrets out | `gitignore` | error |
| Every skill keeps its frontmatter | `skill-frontmatter` | error |
| The copies of this skill are identical | `skill-mirrors` | error |
| A file stays inside its budget: 450 JS, 650 CSS, 550 Python, 350 HTML | `size-budget` | warn |
| An import never climbs above the repository | `no-escape` | error |
| JS is kebab-case, Python is snake_case | `naming` | warn |
| A module nothing imports is wired in or deleted | `reachability` | warn |

An **error** fails CI and is never merged. A **warn** is the burn-down list: a
change does not add one, and a change that touches a warned file lowers its
number.

## 4. The recipe for a new module

1. Name it for its one job, in the right layer: `apps/api/app/cache_tiers.py`,
   `apps/web/src/chat/voice.js`, `apps/studio/server/report.js`.
2. Write the module, with one export, and the comment that says what it does in
   the first three lines.
3. Import it where it belongs. No module exists before its caller.
4. Write `tests/<name>.test.js` (or `apps/api/tests/test_<name>.py`) in the
   same change: the one behaviour it promises, and the failure it must survive.
5. Run the guard and the tests before the commit:

```bash
npm run arch        # errors: fix them; warnings: do not add one
npm test            # node --test tests/*.test.js
cd apps/api && pytest -q tests/     # when the API changed
node --check apps/web/src/main.js   # when the page changed
```

A change that leaves `npm run arch` red is not a change; it is a draft.

## 5. A change, from the first line to the server

```bash
git switch -c feat/<what-it-does>        # one branch per change
# small commits, one thought each: feat(web): ..., fix(api): ...
git push -u origin feat/<what-it-does>   # CI runs: architecture, web, studio, api
```

- **CI green** is the first approval: nothing is reviewed before it.
- **Merge to `main`** is the only thing that publishes. The publish run waits
  for one approval (`environment: production`, one required reviewer), then puts
  the API and the studio on the VPS and copies the page to its root.
- **Nothing is done by hand on the server**: no `git pull`, no `docker compose up`
  typed on the VPS, no file edited there. The server only answers the deploy.
- A change that cannot be published (the secrets are not set) still merges: the
  publish run skips and says which secret is missing.

## 6. Never

- Never import one app from another, not even for a type.
- Never call `fetch` outside `apps/web/src/chat` in the page, and outside
  `apps/api/app/router.py` in the API.
- Never commit `.env`, a key, `node_modules`, `dist`, `build`, `coverage`.
- Never leave a file nothing imports: wire it in or delete it with its imports
  and its tests in the same change.
- Never grow a file over its budget; if a change would, split the file first,
  in a change of its own.
- Never edit the copies of this skill one by one: change `apps`' copy and copy it
  to the other four in the same commit (`.agents` and `.claude`, in the
  repository and in the project root).

## 7. The report of a change

End with four lines, in the chat: **what changed** (the files), **what the guard
says** (`npm run arch`: errors and the warnings that moved), **what the tests
say**, and **what is left** (the next warned file the change made smaller, or the
one it did not touch). No file list without the rule it serves.

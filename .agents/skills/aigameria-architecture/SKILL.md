---
name: aigameria-architecture
description: The order of Aigameria V5 - the page (apps/web) and the coach (apps/api) in one repository - and the mission of code-studio that runs it. Load before writing code for Aigameria V5.
---

# The order of Aigameria V5

Aigameria V5 is one repository with two apps: the page (`apps/web`) and the
coach (`apps/api`), and the contract they share (`packages/contracts`).
`code-studio` is a separate site and app: it is not one of them. It runs this
order as the mission `aigameria v5 architecture` (say: «ساختار aigameria v5 را روی
گیت اجرا کن»).

## 1. Three questions before a line of code

- **Which app?** `apps/web` (the page) or `apps/api` (the coach). What both
  agree on is `packages/contracts`; nothing else sits at the root.
- **Which layer?** `web`: the page (`index.html`, `src/main.js`), the network
  (`src/chat`), the 3D core (`src/ai`), the HUD (`src/ui`). `api`: `app/` (one
  file per concern), `app/pipeline.py` (the order), `tests/`, `scripts/`,
  `deploy/`.
- **Which module?** one file named for the one thing it does. A name that needs
  an "and" is two files.

## 2. The map

```
apps/web/       index.html  src/main.js  src/chat/  src/ai/  src/ui/  src/styles.css
apps/api/       app/main.py  app/*.py  app/pipeline.py  tests/  scripts/  deploy/
packages/       contracts/ (the ask route, request and answer as JSON Schema)
docs/           MIGRATION.md  REPOSITORY.md
```

## 3. The rules

| The rule | How it is kept |
|---|---|
| One module, one job | a file is named for what it does |
| No sideways imports | the page reaches the coach over HTTP (`POST /api/v1/ask`, `/api/v1/voice`); an import above the repository is wrong |
| The network lives in `apps/web/src/chat` | the rest of the page is a view |
| One route, one row in `packages/contracts` | the two sides change it in the same change |
| Names: kebab-case in JS/HTML/CSS, snake_case in Python | |
| No secret, no dependency, no build output | `.env`, a key, `node_modules`, `dist`, `coverage`, `__pycache__` are never committed |
| Small pieces | 450 lines of JS, 650 of CSS, 550 of Python; a file that grows past is split in a change of its own (see `docs/REPOSITORY.md`) |

## 4. The recipe for a new module

1. Name it for its one job in its layer: `apps/api/app/cache_tiers.py`,
   `apps/web/src/chat/voice.js`.
2. The first three lines say what it does; one export where it can.
3. Import it where it belongs; no module exists before its caller.
4. A test for the coach (`apps/api/tests/test_<name>.py`) in the same change.
5. Run the checks of the app that changed:

```bash
cd apps/api && pytest -q tests          # the coach
node --check apps/web/src/main.js       # the page, as it parses
```

## 5. A change

```bash
git switch -c feat/<what-it-does>       # one branch per change
# small commits: feat(web): …, fix(api): …
git push -u origin feat/<what-it-does>
```

Merge to `main` only after CI is green. Nothing is done by hand on the server:
code-studio's mission reads the layout and the syntax on the server at
`/opt/aigameria-v5`, keeps the tree in git at `main` (committing only when it
changed) and reads the published coach back.

A change to anything that runs on the server — in `code-studio` itself or in any
other part's repository — follows `code-studio/docs/UPDATES.md`: the server reads
each part from its own GitHub repository (`.github/parts.txt`), `deploy-watch.yml`
starts `deploy-hub.yml` when a repository moved, and every platform is rebuilt
after one approval in `production`.

## 6. Never

- Never import one app from the other, not even for a type.
- Never call `fetch` in the page outside `apps/web/src/chat`, and never reach a
  model in the coach outside `apps/api/app/router.py`.
- Never commit `.env`, a key, `node_modules`, `dist`, `build`, `coverage`.
- Never leave a file nothing imports: wire it in or delete it with its imports.
- Never put code-studio's files in this repository: it is its own site and app.

# How to update every part of Aigameria

Read this before changing anything that runs on the server. It is written for a
person and for an agent: the same steps, in the same order.

## 1. The one way code reaches the server

**The server reads each part's code from that part's own GitHub repository.**
Nothing is copied onto the server by hand, nothing is edited there, and no part
is deployed from a local folder or from another repository.

One repository per part is listed in [`.github/parts.txt`](../.github/parts.txt),
one line each:

```
id|https://github.com/<owner>/<repo>.git|<branch>
```

| id | GitHub repository | branch | what it is | what the deploy updates | live read-back |
|---|---|---|---|---|---|
| `ai-core` | `pedrammokarrami/aigameria-v5.01` | `main` | the front page, the AI core and the console wall | `/var/www/aigameria-hub` (the front page files), `/var/www/aigameria-hub/ai` | `https://aigameria.com/`, `/ai/` and `/ai/console.html` |
| `code-studio` | `pedrammokarrami/code-studio` | `feature/assembly-engine` | the account page, social page, arena adapter, wallet and the coach room build | `/var/www/aigameria-hub`, `/opt/aigameria/wallet`, `/opt/aigameria/arena-adapter` | `https://aigameria.com/` |
| `coach` | `pedrammokarrami/aigameria--backend-v2` | `main` | the FastAPI coach | `/opt/aigameria-adk-backend` (Compose project `aigameria-adk`) | `https://aigameria.com/aigameria-ai/health` |
| `arena` | `pedrammokarrami/Aigameria-matches-` | `main` | the arena player | `/var/www/aigameria-hub/arena` | `https://aigameria.com/arena/` |
| `coach-room` | `pedrammokarrami/aipetros-coach-room` | `main` | the coach room: the cinematic AI creation workspace | `/var/www/aigameria-hub/coach` | `https://aigameria.com/coach/` |
| `voice` | `pedrammokarrami/Aigameria-Voice` | `main` | the voice notes | tracked by the watch | — |
| `translator` | `elikhademi68-sketch/universal-game-translator` | `feat/universal-game-translator-ui` | the translator | tracked by the watch | — |
| `petrosub-web` | `pedrammokarrami/petrosub-web` | `main` | the petrosub site | tracked by the watch | — |
| `petros-connection` | `pedrammokarrami/Petros-connection` | `main` | Petros connection | tracked by the watch | — |
| `replica-skill` | `Jakeschincariol/replica-skill` | `main` | the Replica skill | tracked by the watch | — |
| `open-seo` | `every-app/open-seo` | `main` | the SEO tools | tracked by the watch | — |

`web` and `api` in `parts.txt` point at `aigameria-v5` and `aigameria--backend-v2`:
Aigameria V5 holds a copy of the page and the coach for reading and for the
factory's mission. **The server does not read from that copy**: it reads the page
(`apps/web`, with the console wall beside it) from `aigameria-v5.01`'s `main` and
the coach from `aigameria--backend-v2`.

`coach-room` is the public mirror of the coach room repository
(`elikhademi68-sketch/Aipetros-Game-Coaching-Room`), which the site's deploy
account cannot push to: the mirror carries the same `main`, and
`deploy-hub.yml` builds `/coach/` from it at its latest commit.

The front page (`index.html`, `/js/app.js`, `/js/rooms.js`, `/js/agc.js`,
`/css/hub.css`, `/css/rooms.css`, `/css/agc.css`, `/sw.js`) is read from
`aigameria-v5.01`'s `main` by `deploy-hub.yml` as well as by that repository's
own `publish.yml`: the older hub in this repository's `site/hub/` is no longer
deployed, so a deploy of this repository cannot replace the new front page.

## 2. What happens when the code changes (automatic)

```
change in a part's repository (push to its branch)
        │
        ▼
deploy-watch.yml  (every 15 minutes, or workflow_dispatch)
        │  git ls-remote <repo> <branch>  ≠  /opt/aigameria/parts/<id>/ACTIVE
        ▼
gh workflow run deploy-hub.yml
        │
        ▼
deploy-hub.yml
        │  environment: production  ──►  ONE approval
        ▼
every platform is built and updated, then every live address is read back
        │
        ▼
/opt/aigameria/parts/<id>/ACTIVE is written with the head that was read
```

- **One approval**: the `deploy` job of `deploy-hub.yml` sits in the
  `production` environment. To make it really ask, the repository's owner adds
  one required reviewer there once (Settings → Environments → `production`).
- **Every part is rebuilt** on a deploy, not only the part that changed, so the
  whole site always answers from one commit of each repository.
- **The watch looks** at the head of each repository every 15 minutes. To see
  whether the server is behind right now:

```bash
# what the head of every part is, and what the server last read
for line in $(grep -v '^#' .github/parts.txt | grep -v '^$'); do
  id=$(echo "$line" | cut -d'|' -f1); repo=$(echo "$line" | cut -d'|' -f2); branch=$(echo "$line" | cut -d'|' -f3)
  echo "$id: $(git ls-remote "$repo" "$branch" | cut -c1-7)"
done
```

## 3. How to update by hand

- **From the Actions tab**: Actions → *Deploy the hub* → *Run workflow* →
  branch `feature/assembly-engine` → Run. Then approve the `production` run.
- **From a command line**: `gh workflow run deploy-hub.yml --ref feature/assembly-engine`,
  then `gh run watch`.
- **The watch itself**: Actions → *watch every part* → *Run workflow*.
- **A fresh checkout of the coach on the server** (missing `.env` is the usual
  first failure): the deploy copies `.env.example` to `.env` when there is none;
  an existing `.env` is never overwritten. If the first build fails on
  something else, the old container keeps answering and the step exits `1` with
  what the server said.

## 4. A change in any part — what an agent does

1. Work in that part's own repository, on a branch of it:
   `git switch -c feat/<what-it-does>`.
2. Make the change small; run that part's own checks (`cd apps/api && pytest -q tests`,
   `node --test tests/*.test.js`, `node --check <every .js>`).
3. Commit (`feat: …`, `fix: …`) and push the branch.
4. Merge it into the branch `parts.txt` names for that part
   (`main`, `feature/ai-core-morphing`, `feature/assembly-engine`, …).
   That merge is the change the server will read.
5. Wait for *watch every part* to start *Deploy the hub* (at most 15 minutes),
   or start it by hand (section 3), and give the one approval.
6. Read the live address back (the last column of the table in section 1). If it
   does not answer as the new code, the deploy is red and its log says which
   step failed.

## 5. What is never done

- Never copy a file onto the server by hand, and never edit a file there.
- Never point a part at a repository other than its own in `parts.txt`.
- Never deploy a part from a local checkout or from Aigameria V5's copies.
- Never put a password, key or token in the repository, in a `.env` that is
  committed, or in a command line; the deploy reads `SSH_PASSWORD` from the
  repository's secrets.
- Never change `parts.txt` without changing `deploy-hub.yml`'s step for that part
  (and the live read-back) in the same change.

## 6. Adding a new part

1. Add one line to `.github/parts.txt`: `id|repo|branch`.
2. Add the part's deploy step to `deploy-hub.yml`: it copies or builds that
   part on the server and reads its live address back.
3. Merge, approve, and confirm the new `ACTIVE` file exists on the server
   (`/opt/aigameria/parts/<id>/ACTIVE`).

## 7. The voice of the coach

- `POST /api/v1/voice?lang=fa` — a recording in, the words out (faster-whisper,
  CPU, model `small` or `AIGAMERIA_STT_MODEL`).
- `POST /api/v1/speak` — the speech plan of an answer: its genre, its voice,
  its pace and its pitch (`app/speech.py`).
- `POST /api/v1/say` — the same, as `audio/mpeg` read by the keyless Edge
  voice (`edge-tts`), one voice per language and one pace per genre
  (`app/say.py`).
- The core plays that mp3 first (unlocked on the first tap) and falls back to
  the device's own `speechSynthesis` (`src/chat/speech.js`).
- A greeting ("سلام", "Salam", "hey") is the coach's own answer, in the
  language it was said in: it is never sent to the web (`app/smalltalk.py`).
- The microphone speaks Persian unless the page names another language: a
  language is never kept in the browser from an earlier mistake.

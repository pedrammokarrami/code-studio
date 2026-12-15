# Aigameria — master execution prompt

Paste this whole file into Code Studio as one message. It is the task, not notes.

## Mission

Finish the Aigameria web app and site so it can be published in English, mobile-first, with no
placeholder text, no mock pages and no dead buttons. Reuse the tools already in this repository
(`server/remote/`, `server/chat/`, `server/telegram.js`, `server/assembly/`); write new code only where
no existing tool does the job, and say why.

Work on the branch `feature/assembly-engine`. Never touch `main`. Never deploy without my approval.
Never use a paid service, buy credits or enable a paid API without my explicit approval. Never print or
commit a token, password or private key.

## The site as it must behave

1. **Guest (not signed in):** every section works except **SOCIAL** and **ARENA**, which are locked with a
   clear "Sign in to open" state and a visible **Sign in / Sign up** button in the header.
2. **Search:** typing **2 characters** shows the **first 10 suggestions** as a list — from the internal
   backend (`https://github.com/pedrammokarrami/aigameria--backend-v2`) — combining games, topics and site
   menu items, with a loading state, keyboard focus, and a distinct "no results" versus "backend error" state.
3. **Training cards:** if the result is a training card, its repository reference and API data are shown from
   `https://github.com/elahekhademi75/Aigameria.git`. No hardcoded copy.
4. **Signed in:** the island profile, and nothing else on that page: the avatar chosen from ten game avatars,
   the wallet (a foreign wallet the player adds, its dollars read live), the password change, and the sign out.
   The trail is playable behind it, styled as the island platformer the page's sign in already is.
5. **AIGAMERIA section:** shows exactly the front end of
   `https://github.com/elikhademi68-sketch/universal-game-translator`.
6. **All copy is English and complete.** No "Your tactical read is ready", no `جستجو کنید...`, no `design.html`,
   no `index-social-phone.html`. Every user-visible string comes from data or a single translation source.
7. **Layout:** one header row at 360/390/430 px, a horizontal bottom bar above the panel, every menu item
   reachable by scrolling, no horizontal overflow, contrast and type sizes at least 14 px for body and 12 px for
   secondary labels.
8. **Voice:** the mic listens with the device's own speech recognition (the internal AI
   on the phone), which writes exactly what is said into the message box in Persian, the
   language the coach answers in — no key, no service and nothing bought. A browser
   without that writes down nothing; it records a voice note instead and says so.

## Technical requirements

1. Arena vocabulary matches the backend the front end actually speaks: the client expects
   `status: LIVE | FINALS | UPCOMING | COMPLETED` and `scheduledAt`; map backend `open → UPCOMING`,
   `completed/cancelled → COMPLETED`, `created_at/starts_at → scheduledAt`, `fc27 → FC`, `cs2 → CS2`,
   `cod → COD`, and the MOBA games → MOBA. Prove it with a real `/api/v1/competitions` response and a rendered list.
2. Search suggestions must come from the real backend, with the endpoint and its response recorded.
3. Every change is followed by a real check and its exit code: HTTP status for each route, a headless browser
   run, a screenshot, console errors and failed requests. Anything not run is written as **NOT TESTED**.
4. Every server change takes a timestamped backup first and is reversible; report the backup path.
5. A plain sentence from Telegram becomes a mission, and a progress report is sent every 5 minutes, with the
   site line `home · menu · search` and the real numbers.
6. Keys live in Settings only (write-only). If the site is unreachable, say so in the report; never fake a pass.

## Stages, in order (each one small and verifiable)

| # | Stage | Proof required |
| --- | --- | --- |
| 1 | Fix arena status/game mapping (backend or client) | `/api/v1/competitions` returns the seeded match; the arena list renders it |
| 2 | Guest gating for SOCIAL and ARENA + header sign-in | screenshot of the locked state and the sign-in entry |
| 3 | Search suggestions at 2 characters (10 items) | request/response recorded, list rendered, loading and error states |
| 4 | Training card from the training repository | the card's data and repository link visible |
| 5 | The island profile: ten avatars, the live wallet, the password, the sign out | a screenshot of each, the chosen avatar in `aigameria.avatar`, and the wallet's dollars next to its address; the trail runs behind it |
| 6 | AIGAMERIA section from `universal-game-translator` | the translator screen renders and works |
| 7 | English copy, no placeholders, no mock pages | grep finds none; pages removed return 404 |
| 8 | Responsive pass at 360/390/430 px | measurements and screenshots for each width |
| 9 | Final acceptance | all checks exit 0, report written, everything else listed as a limitation |
| 10 | Publish | preview link and the English site checked once |

## What must appear in the final report

Original request, what was reused (name, URL, licence), what was written and why, per-stage proof
(commands, exit codes, test counts, screenshots), the site line at the end, and the remaining limitations.

## Rules

- Find first, reuse first, code last.
- Do not invent endpoints, results or capabilities.
- Do not mark a stage complete without a real check.
- Do not merge, deploy or change `main` without my approval.
- Stop only when the acceptance stage passes with evidence, or when a genuine blocker exists — and then state
  the blocker, the exact failing command and its exit code.

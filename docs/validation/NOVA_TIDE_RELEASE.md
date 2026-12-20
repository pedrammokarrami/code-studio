# NOVA TIDE — production integration and release readiness

Mission: integrate the completed AIGAMERIA Social (NOVA TIDE) page into the real
AIGAMERIA architecture without redesigning it, prove it against a real backend
with two signed-in players in a real browser, measure it, and say honestly what
is ready and what is not. Nothing here deploys to production and nothing is
merged.

## 1. Recommendation

**GO for the isolated feature branch. NO-GO for the production deploy until the
founder approves it and the production backend carries the same routes.**

- What is proven: the page, the backend and the sockets work together on one
  origin with no mocked responses — a message is written with a real 201, a
  second player receives it live, reactions, typing, presence, unread and the
  reload of the page are all real, and the database survives a restart of the
  preview edge.
- What blocks a production deploy: the live AIGAMERIA backend
  (`aigameria--backend-v2`, another repository, not in this workspace) still
  answers 404 for the capabilities that were never built there. Until those
  routes are added on that repository, the production page's global feed,
  direct messages, notifications, message editing, uploads, profile editing and
  reports stay device-only. The deploy itself (`deploy-hub.yml` on
  `feature/assembly-engine`) also needs the founder's explicit approval: a push
  to that branch is a production deploy.

## 2. Git safety

- Working tree on `feature/venture-os` carried uncommitted work from another
  chat (`public/room/`, `server/hq.js`, `tests/room.test.js`, `public/index.html`,
  `public/app.css`, parts of `server/index.js`).
- Nothing was discarded, reset or overwritten. This mission's own commit on
  `feature/venture-os` touches only its own files, and the other chat's work
  stays uncommitted in the working tree.
- The feature branch for review is `feature/nova-tide-social`, cut from
  `origin/feature/assembly-engine` (the branch the site deploys from) and
  carrying only the social files, the controlled backend, its tests, the
  acceptance script and the release workflow.
- No merge, no deploy, no pull request.
- `Dockerfile` is changed only so the preview container starts the NOVA TIDE
  edge; the production site is a folder on a server and does not read it.

## 3. Real backend integration

### What runs where

| Surface | Where | What serves it |
| --- | --- | --- |
| Preview (`code-studio-…--preview.freemilk.app/social/`) | preview container | `server/social/edge.js` |
| `/api/v1/*` | preview container | `server/social/backend.js` |
| `/ws/social/:room` | preview container | `server/social/backend.js` + `server/social/ws.js` |
| Database | `$DATA_DIR/social/social.json` | `server/social/store.js` (atomic rename) |
| Every other page (`/`, `/chat`, `/api/…`) | preview container | `server/index.js`, started by the edge on port 8091 and proxied chunk by chunk |
| Acceptance environment | the same modules, `server/social/server.js` | one process, no proxy |

- `server/index.js` is not modified: the edge starts it as a child, so ONE ROOM,
  the chat and every mission route keep working exactly as before.
- The page calls relative addresses (`/api/v1`, `/ws/social/`), so the same
  three files work on the preview and on the site with no build step and no
  environment switch.
- No mocked API responses anywhere: the acceptance script signs two accounts up
  through `/api/v1/auth/register` and every later step is HTTP or a socket.

### Accounts, sessions and sockets

- Passwords are stored as `scrypt` hashes with a per-account salt; a login
  compares them with `timingSafeEqual`.
- A session token is 24 random bytes, kept in the database only as its SHA-256,
  with a 30-day expiry. `GET /api/v1/users/session?token=` answers 401
  `invalid session` for a token that is expired, signed out or invented.
- The page sends `Authorization: Bearer <token>` on every request and puts the
  same token on the room socket. When a socket carries a token, the player is
  the token's own: a `user_id` in the query is ignored, a bad token is refused
  before the handshake, and a request that names another player in its body is
  answered 403.
- A socket seat is counted in and out for everyone in the lounge, and typing and
  reactions are broadcast to the room as the signed-in player.

### Database

- One JSON file, written whole after every change through a temporary file
  renamed into place, so a reader never sees half a write.
- A restart of the edge (and of the container) keeps every account, session,
  lounge, message, reaction, club, follow, post, comment, conversation,
  notification, upload and report.

## 4. Backend gap audit

The live backend answers only these social routes (probed on the site):
`GET /api/v1/games`, `GET /api/v1/social/rooms`,
`GET|POST /api/v1/social/rooms/:id/messages`, `GET /api/v1/clubs`,
`GET /api/v1/clubs/:id/members`, `POST /api/v1/clubs/:id/join|leave`,
`GET /api/v1/arena/matches`, `GET /api/v1/storefront/items`,
`GET /api/v1/users/session?token=`, `GET /api/v1/users/:id/followers`,
`POST /api/v1/users/:id/follow`, and `WS /ws/social/:room`. Everything else
answered 404.

| Capability | Controlled backend | The page uses it | Production backend |
| --- | --- | --- | --- |
| Global posts and feed | `GET|POST /api/v1/posts`, `GET /api/v1/feed`, `DELETE /api/v1/posts/:id` | no — the feed is still built from the real lounges | to add in `aigameria--backend-v2` |
| Comments and replies | `GET|POST /api/v1/posts/:id/comments`, `DELETE …/comments/:cid` | no | to add |
| Direct messaging | `GET|POST /api/v1/conversations`, `GET|POST /api/v1/conversations/:id/messages`, `PATCH|DELETE …/messages/:mid`, `POST …/read` | no | to add |
| Server notifications | `GET /api/v1/notifications`, `POST /api/v1/notifications/read` | no — the alerts tab still reads followers and unread lounges | to add |
| Editing and deleting a message | `PATCH|DELETE /api/v1/social/rooms/:id/messages/:mid` | no | to add |
| Voice and file uploads | `POST /api/v1/uploads`, `GET /uploads/:id` (4 MB, allowlist, no SVG) | no | to add |
| Profile editing | `PATCH /api/v1/users/me`, `GET /api/v1/users/:id` | no — the accent is a device note | to add |
| Reporting | `POST /api/v1/reports`, `GET /api/v1/reports/mine` | no | to add |
| Following lists | `GET /api/v1/users/:id/following`, `DELETE /api/v1/users/:id/follow` | no | to add |

The nine capabilities above are implemented, persisted and tested in the
controlled backend (`tests/social-backend.test.js`), so the integration work on
the production backend is a port of those routes, not a design question. Their
UI wiring is the next ticket: the page deliberately does not call a route that
the production backend does not answer yet, because it would show an error box
on the live site.

## 5. Security

Exercised by `tests/social-backend.test.js` against the running server:

- authentication: a wrong password, a token from another account's session, a
  signed-out token and no token at all are refused with 401; a taken username
  is 409; a stranger cannot write without a session;
- authorization and ownership: another player cannot edit or delete a lounge
  message, a direct message, a post or a comment they did not write, cannot
  delete the club they do not own, cannot follow themselves, and cannot write a
  message, join a club or follow another player by naming them in the body;
- user isolation: a conversation that is not yours is answered 404 — it is not
  confirmed to exist — notifications, reports and unread counts are the reader's
  own, and the feed shows only followed players;
- validation and sanitization: types, lengths and allowed values are enforced
  (empty or oversized text, unknown accent, a `javascript:` avatar address, an
  unknown report target, a file type or base64 the page does not take are 400;
  a body over the cap is 413); control characters are stripped; stored text is
  JSON and rendered as text, never as HTML;
- rate limiting: per address, per sign-in and per write, with a 429 that says
  to slow down; a flood of messages was refused while the rest of the API
  stayed up;
- WebSocket authentication: a bad token is refused before the handshake, the
  seat belongs to the token's player, frames are capped and an oversized frame
  closes the connection;
- file uploads: an allowlist of types (no SVG), 4 MB cap, the bytes served back
  with `x-content-type-options: nosniff` and `content-disposition: inline`.

## 6. Live browser acceptance

Run by `.github/workflows/nova-tide-release.yml` (job `verify`) with
`scripts/social-acceptance.js` against the preview edge on `127.0.0.1:8080`,
Chromium from Playwright, two real accounts, no mocks. The run, its report and
its screenshots are in the workflow run's artifacts
(`nova-tide-acceptance-<run id>`: `acceptance-report.json` and
`evidence/social/screenshots/*.png`).

Result of run 50610614744 (workflow `NOVA TIDE release readiness`, job
`verify`, commit `ec3f40a`):

- `node --test tests/social-experience.test.js tests/social-backend.test.js`:
  **14 of 14 passed** (11 backend and security tests, 3 page tests).
- `scripts/social-acceptance.js http://127.0.0.1:8080 evidence/social`:
  **41 of 41 checks passed**, with no console error, no page error, no failed
  request and no request to another origin on either player's page.

| Check | Result | What it saw |
| --- | --- | --- |
| auth: two real accounts registered and signed in | PASS | two user ids from `POST /api/v1/auth/register` |
| auth: the page shows the player the session names | PASS | the avatar carries the signed-in initials |
| presence: both players see two in the lounge | PASS | "2 here" on both pages, from `/ws/social/lounge_sunset` |
| message: user A writes and user B receives it live | PASS | A's words on B's page, no reload |
| typing: user B sees user A typing | PASS | the typing line on the other page |
| reaction: a reaction on one page lands on the other | PASS | the reaction chip with its count |
| reaction: it is kept in the lounge history | PASS | `[{"emoji":"❤️","count":1,"mine":false}]` from the API |
| backend: the message is stored on the server | PASS | read back from `GET …/messages` |
| unread: the dock counts the lounge that changed | PASS | the lounges badge after A's reload |
| persistence: the message survives a reload | PASS | B's words on A's page after `reload()` |
| unread: opening the lounge clears its badge | PASS | the badge hides once the room is open |
| reconnect: the socket comes back after a reload | PASS | the live pill in the room bar |
| browser user-a / user-b | PASS | no console errors, no page errors, no failed requests |
| backend user-a / user-b | PASS | only its own origin, `/api/v1/users/session` and `/api/v1/social/rooms` hit |
| backend: the message was written with a real 201 | PASS | `POST /api/v1/social/rooms/lounge_sunset/messages` |
| viewport desktop-1440, iphone-15-pro-max, iphone-se, android-pixel-7 | PASS (6 checks each) | dock and sky rendered, the WebGL sky started, the stored conversation shown, no errors |

- A restart of the preview edge: messages before the restart: **1**, after:
  **1** — the database survived.
- The preview itself (`/social/` on `code-studio-yuvo--preview.freemilk.app`)
  was opened in the app's browser and answered from its own backend:
  `GET /api/v1/social/rooms` → 200 with 4 lounges, `GET /api/v1/games` → 200
  with 5 games, `GET /api/v1/users/session?token=probe` → 401
  `{"error":"invalid session"}`.

Screenshots (in the run's artifact, `evidence/social/screenshots/`):
`desktop-1440-feed.png`, `desktop-1440-lounge.png`,
`iphone-15-pro-max-feed.png`, `iphone-15-pro-max-lounge.png`,
`iphone-se-feed.png`, `iphone-se-lounge.png`, `android-pixel-7-feed.png`,
`android-pixel-7-lounge.png`.

## 7. Performance

Measured on the same run for a 1440×900 desktop and three phone viewports
(iPhone 15 Pro Max 430×932, iPhone SE 375×667, Pixel 7 412×915). Chromium on a
Linux runner draws the WebGL sky through SwiftShader, so the frame rate is the
floor of a software renderer, not a mid-range phone's GPU.

| Viewport | Time to first byte | DOM ready | Requests | Bytes | Images | Sky fitted | Frames | Heap |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| desktop 1440×900 | 3 ms | 37 ms | 11 | 186 796 | 0 | 37 ms | 33.3 fps | 10 MB |
| iPhone 15 Pro Max 430×932 | 3 ms | 43 ms | 11 | 186 796 | 0 | 44 ms | 57.3 fps | 10 MB |
| iPhone SE 375×667 | 4 ms | 43 ms | 11 | 186 796 | 0 | 44 ms | 61.3 fps | 10 MB |
| Pixel 7 412×915 | 2 ms | 33 ms | 11 | 186 796 | 0 | 34 ms | 50.0 fps | 10 MB |

What the numbers say:

- Nothing is loaded from another origin: 11 requests, 186 796 bytes in total
  for the whole page (HTML, stylesheet, script, and the live API calls), and
  no images at all — the sky is a shader and the icons are inline SVG.
- The sky is fitted and drawing within 34–44 ms of navigation starting, and
  the WebGL context reports `WebKit WebGL` on the runner.
- The page holds about 10 MB of JavaScript heap after load on every viewport.
- The frames stay between 33 and 61 per second with SwiftShader, and the
  shader itself lowers its own resolution when a frame takes longer than 26 ms
  (`scale` in the `Stage` code), which is the guard for a slow phone GPU.

## 8. Changes

### Branches and commits

| What | Branch | Commit | Base |
| --- | --- | --- | --- |
| Source (verified, working branch) | `feature/venture-os` | `25b7056`, `ec3f40a`, `c3ea159` | `8da3d8d` |
| Destination (isolated, for review) | `feature/nova-tide-social` | `9e671653bb9239a55153afa3769a9980e4ec360e` | `8a44a1e8ae2acb10795610e0c0ecb9cc1e3ea05d` (`feature/assembly-engine`) |

- `25b7056` — the page, the controlled backend, the edge, the data layer, the
  socket server, the tests, the acceptance script, the release workflow and the
  `Dockerfile` line that starts the edge.
- `ec3f40a` — the acceptance run waits for the room history it reloaded, and
  measures the sky from the frame it fitted.
- `c3ea159` — this report.
- `9e671653bb9239a55153afa3769a9980e4ec360e` — the same 15 files carried onto
  `feature/nova-tide-social`, cut from `feature/assembly-engine`, made by the
  workflow itself after the tests passed.
- The branch was pushed with the workflow's own token, and a push made with that
  token does not start another run: the branch's verification is the run that
  created it, on the same files. A fresh run can be started on that branch from
  the Actions page (`NOVA TIDE release readiness` → Run workflow).
- Nothing was pushed to `feature/assembly-engine`, nothing was merged and no
  pull request was opened.

### Files changed on `feature/nova-tide-social` (15)

| File | Change |
| --- | --- |
| `site/social/index.html` | NOVA TIDE page (from the previous mission, now on the deploy branch) |
| `site/social/app.css` | NOVA TIDE styles |
| `site/social/app.js` | the page; now sends its session token as a bearer of every request and with its room socket |
| `server/social/store.js` | new: the JSON database, written whole through a temp file |
| `server/social/ws.js` | new: a WebSocket server with no dependency |
| `server/social/world.js` | new: the starter rows a fresh database begins with |
| `server/social/backend.js` | new: the HTTP API, sessions, sockets, ownership, validation and rate limits |
| `server/social/site.js` | new: the three social files served with a safe path |
| `server/social/server.js` | new: the social platform alone, for the controlled environment |
| `server/social/edge.js` | new: one port — the social page, API and sockets, with the factory server proxied behind it |
| `scripts/social-acceptance.js` | new: the two-user Playwright acceptance and measurement run |
| `tests/social-backend.test.js` | new: 11 tests over the API, the sockets, the database and security |
| `tests/social-experience.test.js` | new: 3 tests over the three social files |
| `.github/workflows/nova-tide-release.yml` | new: verify, then carry the files onto the isolated branch |
| `Dockerfile` | the preview container starts `server/social/edge.js` |

Unchanged: `server/index.js`, `deploy-hub.yml`, every other site page and every
other test. The other chat's uncommitted work (`public/room/`, `server/hq.js`,
`tests/room.test.js`, `public/index.html`, `public/app.css`) was left exactly as
it was.

## 9. Known limitations

- The production backend is another repository; until the nine routes in §4 are
  added there, those capabilities exist only in the controlled environment and
  are tested through the API, not through the page.
- The production deploy is by push to `feature/assembly-engine`; this mission
  did not push there and did not merge.
- The preview container's files are temporary: its database survives a restart
  of the process, not a rebuild of the container.
- The acceptance run emulates the iPhone and Android viewports in Chromium; it
  is not Safari on a real device.
- The frame rate on a real phone was not measured here.
- A signed-out visitor still sees the page's real lounges, clubs, arena and
  store; writing, reacting and following need a session, as the page says.
- The sound engine respects `prefers-reduced-motion` and the device's sound
  switch, so a headless run plays nothing audible.

## 10. Evidence trail

- Unit and security tests: `tests/social-experience.test.js`,
  `tests/social-backend.test.js`.
- Acceptance: `scripts/social-acceptance.js`, artifacts of the workflow run.
- Preview: `https://code-studio-yuvo--preview.freemilk.app/social/`.
- The page itself: `site/social/index.html`, `app.css`, `app.js`.
- The preview opened in the app's browser against its own backend:
  `/scratchpad/screenshots/nova-tide-on-the-preview-against-its-own-real-backend.jpg`
  and `/scratchpad/screenshots/feed-read-from-the-preview-s-own-real-api.jpg`.
- Workflow run 50610614744: `verify` passed (14 of 14 tests, 41 of 41
  acceptance checks, the restart proof) and `release-branch` passed.

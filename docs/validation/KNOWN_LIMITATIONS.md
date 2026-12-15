# KNOWN_LIMITATIONS — what was not verified, what stays broken, what to keep in mind

Date: 2026-12-15 · Branch: `feature/venture-os`

## Open defects (pre-existing, not fixed in this mission, not weakened)

| Id | Item | Evidence | Status |
| --- | --- | --- | --- |
| F7 | `tests/site-auth.test.js` — 3 tests fail | They assert an older deploy-workflow shape: test “the deploy publishes the account page, so a change of it reaches the site” ends with `the hub is re-pointed at it`. The workflow was rewritten by an earlier session. They sit outside the five Venture OS systems | FAIL |
| F8 | `tests/arena-adapter.test.js` — never completes | Two attempts were cut at ~55 s by the preview proxy (HTTP 504); the file's tests did not run to completion and are not counted anywhere | FAIL (did not complete) |

## What could not be tested on this device

- **Whole suite in one `node --test` run** — the preview proxy cuts a single request at about
  55 s; the same 33 files were covered in batches on the same image (32 completed, 1 hangs).
  A single-process run is still NOT TESTED.
- **A real container restart mid-mission** — deploys wipe the deployment data directory, so the
  live restart path could not be exercised; `tests/store.test.js` covers the recovery logic at
  unit level.
- **Hostile-URL / SSRF probe against a preview target** — only the unit tests and the `forbidden`
  guard in `server/index.js` were verified.
- **Prompt injection through fetched research content** — no crafted live injection input was run.
- **Model cost / usage accounting** — no such figures exist on the mission record; no paid
  provider was used.

## Environment constraints discovered during this validation

- The device has no shell; every test result came from `POST /api/system/self-test` inside the
  deployed container (the `files` filter was added for that reason), and every live check ran
  through the chat's in-app browser against the private preview.
- The container throttles when no event stream is open: tests and missions only progressed while
  the chat page held a mission's SSE stream. Any future validation must keep a mission open.
- `publish_preview` intermittently reports “Could not connect to the server” or “The build stopped
  when the server restarted”; retrying the publish succeeded both times.
- The deployment data directory is ephemeral: publishing wipes missions and settings. Every
  live mission in the evidence was created after the last publish.
- The deployment environment supplies a provider key, so `hasApiKey` stays `true` after clearing
  the stored setting; missions still use the built-in factory while `baseUrl`/`model` are empty.
- Provider settings cannot hold a key safely on a shared deployment while the API has no auth
  (see below).

## Product observations (not fixed; minor, recorded honestly)

- **No authentication on the factory HTTP API** — anyone with the preview link can create
  missions, change settings and run the self-test. Access rests on the private link. This is the
  first release condition.
- **General-app spec persona wording** — the spec for the Persian tracker still names the persona
  «کاربر بازدیدکنندهٔ سایت» (“site visitor”) although the blueprint is `general-app`. Since F10
  this text no longer affects planning, but the wording is website-flavoured.
- **Mission record shape** — the pathways winner is stored at `mission.pathways.judge.winner`
  (top-level `pathways` has `ran`, `reason`, `lang`, `source`, `pathways`, `judge`). Reads that
  look for `pathways.winner` find `undefined`.
- **Preview lifecycle at completion** — Mission C's preview stayed `live` (`kind: server`, 200);
  Mission B2's record shows `state: closed` at completion. Preview shutdown timing varies.
- **Generated-product quality varies** — Mission B2's audit passed with accessibility 86 and
  “3 input(s) without a label”; Mission C's passed with accessibility 86 and
  “public/index.html: no <h1>”. The audit records these reasons but the verdict bar is still met
  (engineering 75 / product 55).
- **External registries can be unreachable** — in Mission C's venture evidence GitHub and npm
  answered “unreachable” (while Hacker News and Wikipedia answered); the venture score was still
  computed and its completeness was recorded in the evidence list.
- **A mission read during a write can briefly report `Mission not found`** — observed once by
  polling; the following read returned the completed mission.

## Earlier validation note kept for traceability

- Mission B's first run (build B2) is historical: it completed 3/3 with audit passed 99/74 but
  planned the wrong blueprint (`website`, `APP_NAME: Site`) because of F10. After the fix, the
  fresh Mission B2 on the final build (`msn_9b88f791617d`) planned `general-app` with `Tracker`
  and is the acceptance run. No mission data from the old build is used as acceptance evidence.

# AIGAMERIA — Universal Console Stores Security Audit

Date: 2026-12-18 (reconciled 2026-12-19)
Repository: `pedrammokarrami/code-studio`
Branch: `feat/console-stores-only` (PR source) → `main` at `18d604c4eebb50cd50ff964b5d0d251cc5a93799` (PR target)
Tested code/config commit: `d0ee1683bd9affe9ddbef82b45874e20f56283f7` — `test: prove the console deploy gate fails without the HTTP header`
Product code is unchanged since `d646167e5ae74f88a438b2227eefa47f1693d9d9` — `ci: run the console gate on the shared test fixes`
Reports-only HEAD: the current reports commit (docs-only; no product code, test or workflow change)
CI run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623> (job `155716365076`, success)
Scope: the Console Stores page (`site/console/`), its archive adapter, runtime player, server launch probe, console route in `server/index.js`, and the production-readiness and deploy-preflight gate scripts.

**Verdict: PASS — no unresolved critical or high security finding.** Follow-up status: **S-01 High fixed in `987bb23`**; **S-02 Medium/Low fixed in `30daae2`**, with the production Nginx header still unconfigured (residual production clickjacking risk tracked by the mandatory deploy gate); **S-03 Low open**; **S-04 Low open**; **S-05 Low accepted**; **S-06 Low accepted**; **S-07–S-09 informational, verified**. That is five remaining non-informational follow-up records (S-02 production gate, S-03, S-04, S-05, S-06): two open Low, two accepted Low and one production deployment gate; no open Medium/High.

## 0. Baseline provenance

- Initial failing tree `b34b8e4` (docs commit adding the implementation report; product code `b35390e`…`6fa535c`); acceptance probe run `50318228490`, job `155213866896` — 12 surface-visible, 3 no-surface, 1 frame-blocked.
- Acceptance fix `cb340c8`; probe run `50321550050`, job `155225443768` — 16 surface-visible.
- Acceptance-tested baseline `28df5e2`, run `50326636872`, job `155243165222` — 48/48 acceptance, 12/12 existing browser, 10/10 unit. The report added after it (`fb327a7`) is docs-only and not a product-code test baseline.
- Original branch final product code `0a61a62` on `feat/universal-console-stores`; run `50357127567` succeeded. Its final head `fb610f3` is docs-only, with no separate CI run observed and no product-code change.
- Isolated branch `feat/console-stores-only` (based on `main` at `18d604c`): tested product code `d646167` passed 162/162 in run `50400281461` (job `155500674018`); `c524d1c` was an earlier docs-only head (run `50401580491`, job `155505158661`). Tested code/config `d0ee168` adds only the deploy-gate tests and workflow path/test wiring; product code is unchanged since `d646167`. Docs-only commits were not product-code changes and are not new product-code test baselines.

## 1. Findings

| ID | Severity | Status | Finding and evidence |
| --- | --- | --- | --- |
| S-01 | **High** | **Fixed in `987bb23`** (present in tested product code `d646167` and code/config `d0ee168`) | The Hextris `srcdoc` mirror fallback inherited the console page's origin because the iframe had `sandbox="allow-scripts allow-same-origin …"`. A browser probe on the preview before the fix returned `parentDoc: true` and `parentStorage: "object"`: third-party `raw.githack.com` JavaScript could read the parent DOM and `localStorage`, including `aigameria.token` used by `site/account/account.js`. The fallback now runs in an opaque sandbox without `allow-same-origin`, with a local in-memory `localStorage` shim; `onMessage` accepts `event.origin === 'null'` only while `state.fallbackUsed` and still requires `event.source === state.el.frame.contentWindow`, the message type and the current game id. Verified by unit tests, the browser gate (`sandbox="allow-scripts allow-forms allow-popups allow-modals allow-pointer-lock"`, Hextris canvas 1, Start `0 → 1`, origin tests `1 → 2 → 2 → 3`) and the final preview check. |
| S-02 | Medium/Low | **Fixed in `30daae2`**; production deployment gate added and tested (present in tested product code `d646167` and code/config `d0ee168`) | `frame-ancestors 'self'` was placed in the `<meta http-equiv="Content-Security-Policy">`; browsers ignore `frame-ancestors` in meta and Chromium emitted a console error. It is removed from the meta tag and sent as `content-security-policy: frame-ancestors 'self'` by `server/index.js` for console responses and by the browser-gate static server. The unit test asserts the meta has no `frame-ancestors` and the server sends the header; the browser gate asserts the response header. **Production gate:** the deployment workflow runs `node scripts/console-deploy-preflight.js --source` before publishing `/console/` and `--live` after read-back; the live check reads only the HTTP response header (an HTML meta tag fails), and the job fails closed if the header is missing or misstates `frame-ancestors 'self'`. Six tests in `tests/console-deploy-preflight.test.js` cover the accept/reject matrix, source checks and workflow ordering. The production nginx host itself was not modified in this task, so the residual production clickjacking risk remains until the operator adds the header; this is a production-deploy prerequisite, not a merge-code defect. |
| S-03 | Low | Open, documented | Direct game iframes keep `allow-same-origin` so each cross-origin game can use its own origin storage/cookies. This does not grant parent DOM access to a cross-origin game; all 16 current playable launch hosts are external and allowlisted. If a future archive launch URL were same-origin with `aigameria.com/console`, it would be able to access the console page's origin; current raw archive URLs are validated by the data gate. |
| S-04 | Low | Open, documented | The runtime's server probe allowlist (`server/console-launch-check.js`) protects the server-side status probe and every redirect target (exact hosts plus `.github.io` suffix, credentials/control characters/URL length rejected). The browser runtime still launches any valid `http(s)` archive launch URL if the probe returns `skipped` (it falls back to a browser `no-cors` fetch and then the sandboxed iframe). This is intentional for new archive games but means a new unknown host is not HTTP-status preflighted by the server. Current archive: 16 playable, 0 invalid launch/source/repository URLs. |
| S-05 | Low | Accepted | The CSP keeps `'unsafe-inline'` in `script-src`/`style-src` because the fallback injects an inline observer and storage shim into `srcdoc`; it also allows `https:`/`http:` for images, frames, media and connections so archive games and fonts work. Metadata is escaped with `esc()` in attributes/text; the poisoned NES metadata browser test rendered `<img src=x onerror=…>` as text with `window.__xss === undefined`, 0 injected images/scripts/handlers. |
| S-06 | Low | Accepted | The direct iframe sandbox permits scripts, same-origin, forms, popups, modals and pointer lock; popups inherit the sandbox (no `allow-popups-to-escape-sandbox`), no `allow-top-navigation`, no downloads/presentation. `allow` grants fullscreen/gamepad/autoplay/clipboard-write/picture-in-picture and denies camera, microphone and geolocation (`'none'`). Referrer policy is `strict-origin-when-cross-origin`. |
| S-07 | Info | Verified | `safeUrl`/`safeLaunchUrl` reject empty, non-http(s), `javascript:`, `data:`, `file:`, `vbscript:`, `ftp:`, `blob:`, credential-bearing URLs, control characters, relative URLs, missing hosts and URLs over 2,048 characters. The archive base configuration rejects credentials/control characters and only accepts a clean `http(s)` URL or a single-leading-slash path. Unit tests cover each case. |
| S-08 | Info | Verified | The secret scan in `tests/console-security.test.js` found no credential-like values in `index.html`, `archive-api.js`, `console-logos.js`, `runtime-player.js` or `console-store.js`; the `.password` URL accessor is explicitly treated as an API property, not a secret. The runtime log stores only launch metadata (game/port/title/URLs/events), not account tokens. |
| S-09 | Info | Verified | The official Hextris source is authenticated as `Hextris/hextris`, default branch `gh-pages`, archived `false`, via the GitHub API. The raw HTML is 11,710 bytes (`sha256 6b4a50382dfeddd3…`); 36 direct assets match the raw.githack mirror byte for byte; 56 browser mirror requests in run `50466059623`, 0 failures. `raw.githack.com` is a third-party external dependency (availability/supply-chain risk), documented in the production audit. |

## 2. Browser security checks (34-check gate)

Passed security checks on tested code/config `d0ee168` (product code unchanged since `d646167`; the same console code also ran on `0a61a62`):

- Page meta CSP is 581 characters; header CSP is 22 characters; **0** inline event-handler attributes (`onclick`, `onerror`, `onload`, `onmouseover`, `onfocus`).
- CSP directives include `default-src 'self'`, `object-src 'none'`, `base-uri 'self' https://raw.githack.com`, `frame-src https: http:`, `script-src 'self' 'unsafe-inline' https://raw.githack.com`, `connect-src` including `https://raw.githubusercontent.com`; header adds `frame-ancestors 'self'`.
- Content Security Policy is also delivered as the `content-security-policy: frame-ancestors 'self'` HTTP header; the meta tag contains no invalid `frame-ancestors` directive.
- Battle City frame: sandbox `allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-pointer-lock`; `allow="fullscreen; gamepad; autoplay; clipboard-write; picture-in-picture; camera 'none'; microphone 'none'; geolocation 'none'"`; `referrerpolicy="strict-origin-when-cross-origin"`; real launch URL `https://battle-city.berrry.app/`.
- Security browser session: **0** local console errors, **0** page errors, **0** failed local requests.
- Poisoned NES metadata route: title `"<img src=x onerror="window.__xss=1">Poison</img>"` rendered as text, `xss=undefined`, `images=0`, `scripts=0`, `onerror=0`; poisoned session **0** console/page errors.
- Hextris opaque fallback: sandbox excludes `allow-same-origin`; postMessage accepts only the current frame, current game and either the page origin or the fallback's `'null'` origin while the fallback is active; synthetic evil origin, wrong source and wrong game id were rejected; 0 local console/page errors.
- Mirror-failure state showed an honest error with Retry and source page; Retry recovered the real canvas; no silent untrusted fallback.

## 3. Unit security tests (7 tests) and deploy gate tests (6 tests)

`tests/console-security.test.js` passed 7/7 and verifies:

- Only clean `http(s)` launch URLs are accepted; URL injections and credential URLs are rejected; normalized games cannot launch unsafe URLs.
- HTML and attribute metadata escaping (`esc`, console mark, banner style, wordmark) with `<img onerror…>`, `"><script>…`, `<svg onload…>` payloads.
- Allowlist and redirects: exact hosts, `.github.io` suffix, spoofed `github.io.evil.example`/`evilgithub.io`, credential-bearing hosts, `javascript:` URLs; redirect loop/unsafe redirect/unknown host detection.
- Framing headers: `X-Frame-Options: DENY`/`SAMEORIGIN`, `Content-Security-Policy: frame-ancestors` with `'self'`, `'none'`, `*`, exact origin and wildcard subdomain matching.
- Launch check behavior against a local HTTP server: 200/404/500, empty body, safe/unsafe redirect, redirect loop, `X-Frame-Options`, `frame-ancestors`, timeout, allowlist skip and two-minute cache.
- CSP, iframe sandbox, no top-navigation/popup escape, postMessage origin/source validation, no third-party script tags/remote module imports and no leaked secrets; fallback sandbox excludes `allow-same-origin`; server route emits the frame-ancestors header.

`tests/console-deploy-preflight.test.js` passed 6/6 and verifies:

- Live `--live` accepts the HTTP `frame-ancestors 'self'` header (including with other CSP directives and mixed case) and rejects a missing header even when the HTML meta tag says `frame-ancestors 'self'`.
- Wrong header values — `frame-ancestors 'none'`, `frame-ancestors *`, another origin, an extra origin, unquoted `self` and no directive — fail the live gate.
- HTTP 404/500 responses fail even with the correct header, and an unreachable host fails with the read error.
- Source `--source` passes with two server header matches and no meta `frame-ancestors`; one header or a meta `frame-ancestors` fails; the real repository passes.
- The deploy workflow runs `--source` before publishing `/console/` and `--live` after read-back; it has no `continue-on-error`; the console workflow runs the gate tests and watches the new test file.

## 4. Data and supply-chain checks

- Raw archive scan: 53 catalog consoles, 47 archive platforms, 60 stores, 1,540 store cards, 1,344 unique games, 0 mapping mismatches, 0 duplicate records, 0 invalid launch/source/repository URLs, 16 playable games all with safe launch URLs.
- Hextris source authenticity: official `Hextris/hextris`, branch `gh-pages`, not archived.
- Hextris asset integrity: 36 direct assets, 0 failed, 0 mismatched; browser mirror requests 56 in run `50466059623` (55 or 54 on earlier runs), 0 failures.
- Direct `https://hextris.io/` fails TLS at audit time; the mirror HTML is served over valid HTTPS (`raw.githack.com` HTTP 200). Mirror HTML is 4 bytes smaller than raw HTML (11,706 vs 11,710); the runtime executes the raw HTML and loads assets from raw.githack; the data gate compares the 36 assets byte for byte. This difference is recorded as a limitation, not a failure.

## 5. Limitations and follow-ups

1. **Mandatory pre-deployment gate:** before any production deploy, production nginx must send `Content-Security-Policy: frame-ancestors 'self'` for `/console/`. The deploy workflow runs `node scripts/console-deploy-preflight.js --source` before publishing and `node scripts/console-deploy-preflight.js --live` after read-back; either absent or incorrect header fails the job. The live gate reads only the HTTP response header; an HTML meta `frame-ancestors` tag never satisfies it (covered by `tests/console-deploy-preflight.test.js`, 6/6 passed). Exact production nginx requirement: in the `server`/`location` block that serves `/console/`, add `add_header Content-Security-Policy "frame-ancestors 'self'" always;`. If that `location` has its own `add_header` directives, add it there because nginx does not inherit parent `add_header` lines when a child defines one. The workflow does not change nginx; deployment fails closed until the operator adds this line. The production host was not modified in this task, so the residual production clickjacking risk remains until then; this is a production-deploy prerequisite, not a merge-code defect.
2. Revisit Hextris if `hextris.io` TLS is fixed upstream; the fallback assumptions change.
3. The `raw.githack.com` mirror is a third-party dependency; it could change or fail independently. The runtime shows an honest error with Retry if it fails, and the data gate checks 36 assets.
4. No external penetration test, bug bounty or secrets scanner beyond the repository tests was run; no real-device security test.
5. **Follow-up register (five remaining non-informational records):** S-02 production Nginx header (medium/low residual production clickjacking risk until configured; automated gate fails closed), S-03 open Low (direct-iframe same-origin), S-04 open Low (unknown-host launch), S-05 accepted Low (CSP `'unsafe-inline'`), S-06 accepted Low (iframe permissions). S-07–S-09 are informational and verified. S-01 and S-02 are fixed in code (`987bb23`, `30daae2`). Revisit S-03/S-04 if the archive starts listing untrusted launch hosts or same-origin launches.

## 6. Evidence references

- CI run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623> (tested code/config `d0ee168`, job `155716365076`; 168/168 tests, 23/23 targeted console tests, 12/12 browser checks, 48/48 acceptance, 12/12 data, 34/34 browser gate).
- Browser gate summary (`production-readiness-gate-evidence` artifact): 34 passed, 0 failed; see `evidence/production-readiness-gate/browser-gate-summary.md` in artifact `17301650538`.
- Security unit tests: `tests/console-security.test.js` (7 passed) and `tests/console-deploy-preflight.test.js` (6 passed, including the live/source fail-closed header matrix and workflow ordering) in the 168/168 run.
- Data integrity: `evidence/production-readiness-gate/data-gate-summary.md` and `data-integrity.json` / `hextris-audit.json` in artifact `17301650538`.
- Preview evidence (manual check from product code `d646167`; product files unchanged since): exact response header `frame-ancestors 'self'`; meta CSP without `frame-ancestors`; opaque Hextris sandbox with a real canvas and `fallback` / `surface` / `ready` / `loaded` events; 0 page/console errors; iPhone WebKit preview screenshot `/scratchpad/screenshots/hextris-fallback-after-play-opaque-sandbox-srcdoc.jpg`.

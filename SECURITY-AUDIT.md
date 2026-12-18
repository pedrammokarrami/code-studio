# AIGAMERIA — Universal Console Stores Security Audit

Date: 2026-12-18
Repository: `pedrammokarrami/code-studio`
Branch: `feat/console-stores-only`
Tested code commit: `f97986a11dcc6326c866e1d45408785a196d3af4`
Reports-only HEAD: the current reports commit (no product code changed; the same workflow runs on it)
CI run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50397046777> (job `155489617665`)
Scope: the Console Stores page (`site/console/`), its archive adapter, runtime player, server launch probe, console route in `server/index.js`, and the new production-readiness gate scripts.

**Verdict: PASS — no unresolved critical or high security finding.** One high-severity issue was found and fixed; the remaining documented items are two open Low risks (`S-03`, `S-04`), two accepted Low risks (`S-05`, `S-06`) and the S-02 production deployment gate, now automated by the deploy workflow.

## 1. Findings

| ID | Severity | Status | Finding and evidence |
| --- | --- | --- | --- |
| S-01 | **High** | **Fixed in `987bb23`** (present in tested commit `f97986a`) | The Hextris `srcdoc` mirror fallback inherited the console page's origin because the iframe had `sandbox="allow-scripts allow-same-origin …"`. A browser probe on the preview before the fix returned `parentDoc: true` and `parentStorage: "object"`: third-party `raw.githack.com` JavaScript could read the parent DOM and `localStorage`, including `aigameria.token` used by `site/account/account.js`. The fallback now runs in an opaque sandbox without `allow-same-origin`, with a local in-memory `localStorage` shim; `onMessage` accepts `event.origin === 'null'` only while `state.fallbackUsed` and still requires `event.source === state.el.frame.contentWindow`, the message type and the current game id. Verified by unit tests, the browser gate (`sandbox="allow-scripts allow-forms allow-popups allow-modals allow-pointer-lock"`, Hextris canvas 1, Start `0 → 1`, origin tests `1 → 2 → 2 → 3`) and the final preview check. |
| S-02 | Medium/Low | **Fixed in `30daae2`**; production deployment gate added (present in tested commit `f97986a`) | `frame-ancestors 'self'` was placed in the `<meta http-equiv="Content-Security-Policy">`; browsers ignore `frame-ancestors` in meta and Chromium emitted a console error. It is removed from the meta tag and sent as `content-security-policy: frame-ancestors 'self'` by `server/index.js` for console responses and by the browser-gate static server. The unit test asserts the meta has no `frame-ancestors` and the server sends the header; the browser gate asserts the response header. **Production gate:** the deployment workflow now runs `node scripts/console-deploy-preflight.js --source` before publishing `/console/` and `--live` after read-back; the job fails if the production nginx host omits or misstates the header. The production nginx host itself was not modified in this task. |
| S-03 | Low | Open, documented | Direct game iframes keep `allow-same-origin` so each cross-origin game can use its own origin storage/cookies. This does not grant parent DOM access to a cross-origin game; all 16 current playable launch hosts are external and allowlisted. If a future archive launch URL were same-origin with `aigameria.com/console`, it would be able to access the console page's origin; current raw archive URLs are validated by the data gate. |
| S-04 | Low | Open, documented | The runtime's server probe allowlist (`server/console-launch-check.js`) protects the server-side status probe and every redirect target (exact hosts plus `.github.io` suffix, credentials/control characters/URL length rejected). The browser runtime still launches any valid `http(s)` archive launch URL if the probe returns `skipped` (it falls back to a browser `no-cors` fetch and then the sandboxed iframe). This is intentional for new archive games but means a new unknown host is not HTTP-status preflighted by the server. Current archive: 16 playable, 0 invalid launch/source/repository URLs. |
| S-05 | Low | Accepted | The CSP keeps `'unsafe-inline'` in `script-src`/`style-src` because the fallback injects an inline observer and storage shim into `srcdoc`; it also allows `https:`/`http:` for images, frames, media and connections so archive games and fonts work. Metadata is escaped with `esc()` in attributes/text; the poisoned NES metadata browser test rendered `<img src=x onerror=…>` as text with `window.__xss === undefined`, 0 injected images/scripts/handlers. |
| S-06 | Low | Accepted | The direct iframe sandbox permits scripts, same-origin, forms, popups, modals and pointer lock; popups inherit the sandbox (no `allow-popups-to-escape-sandbox`), no `allow-top-navigation`, no downloads/presentation. `allow` grants fullscreen/gamepad/autoplay/clipboard-write/picture-in-picture and denies camera, microphone and geolocation (`'none'`). Referrer policy is `strict-origin-when-cross-origin`. |
| S-07 | Info | Verified | `safeUrl`/`safeLaunchUrl` reject empty, non-http(s), `javascript:`, `data:`, `file:`, `vbscript:`, `ftp:`, `blob:`, credential-bearing URLs, control characters, relative URLs, missing hosts and URLs over 2,048 characters. The archive base configuration rejects credentials/control characters and only accepts a clean `http(s)` URL or a single-leading-slash path. Unit tests cover each case. |
| S-08 | Info | Verified | The secret scan in `tests/console-security.test.js` found no credential-like values in `index.html`, `archive-api.js`, `console-logos.js`, `runtime-player.js` or `console-store.js`; the `.password` URL accessor is explicitly treated as an API property, not a secret. The runtime log stores only launch metadata (game/port/title/URLs/events), not account tokens. |
| S-09 | Info | Verified | The official Hextris source is authenticated as `Hextris/hextris`, default branch `gh-pages`, archived `false`, via the GitHub API. The raw HTML is 11,710 bytes (`sha256 6b4a50382dfeddd3…`); 36 direct assets match the raw.githack mirror byte for byte; 55 browser mirror requests, 0 failures. `raw.githack.com` is a third-party external dependency (availability/supply-chain risk), documented in the production audit. |

## 2. Browser security checks (34-check gate)

Passed security checks on tested code `f97986a` (the same console code also ran on `0a61a62`):

- Page meta CSP is 581 characters; header CSP is 22 characters; **0** inline event-handler attributes (`onclick`, `onerror`, `onload`, `onmouseover`, `onfocus`).
- CSP directives include `default-src 'self'`, `object-src 'none'`, `base-uri 'self' https://raw.githack.com`, `frame-src https: http:`, `script-src 'self' 'unsafe-inline' https://raw.githack.com`, `connect-src` including `https://raw.githubusercontent.com`; header adds `frame-ancestors 'self'`.
- Content Security Policy is also delivered as the `content-security-policy: frame-ancestors 'self'` HTTP header; the meta tag contains no invalid `frame-ancestors` directive.
- Battle City frame: sandbox `allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-pointer-lock`; `allow="fullscreen; gamepad; autoplay; clipboard-write; picture-in-picture; camera 'none'; microphone 'none'; geolocation 'none'"`; `referrerpolicy="strict-origin-when-cross-origin"`; real launch URL `https://battle-city.berrry.app/`.
- Security browser session: **0** local console errors, **0** page errors, **0** failed local requests.
- Poisoned NES metadata route: title `"<img src=x onerror="window.__xss=1">Poison</img>"` rendered as text, `xss=undefined`, `images=0`, `scripts=0`, `onerror=0`; poisoned session **0** console/page errors.
- Hextris opaque fallback: sandbox excludes `allow-same-origin`; postMessage accepts only the current frame, current game and either the page origin or the fallback's `'null'` origin while the fallback is active; synthetic evil origin, wrong source and wrong game id were rejected; 0 local console/page errors.
- Mirror-failure state showed an honest error with Retry and source page; Retry recovered the real canvas; no silent untrusted fallback.

## 3. Unit security tests (7 tests)

`tests/console-security.test.js` passed 7/7 and verifies:

- Only clean `http(s)` launch URLs are accepted; URL injections and credential URLs are rejected; normalized games cannot launch unsafe URLs.
- HTML and attribute metadata escaping (`esc`, console mark, banner style, wordmark) with `<img onerror…>`, `"><script>…`, `<svg onload…>` payloads.
- Allowlist and redirects: exact hosts, `.github.io` suffix, spoofed `github.io.evil.example`/`evilgithub.io`, credential-bearing hosts, `javascript:` URLs; redirect loop/unsafe redirect/unknown host detection.
- Framing headers: `X-Frame-Options: DENY`/`SAMEORIGIN`, `Content-Security-Policy: frame-ancestors` with `'self'`, `'none'`, `*`, exact origin and wildcard subdomain matching.
- Launch check behavior against a local HTTP server: 200/404/500, empty body, safe/unsafe redirect, redirect loop, `X-Frame-Options`, `frame-ancestors`, timeout, allowlist skip and two-minute cache.
- CSP, iframe sandbox, no top-navigation/popup escape, postMessage origin/source validation, no third-party script tags/remote module imports and no leaked secrets; fallback sandbox excludes `allow-same-origin`; server route emits the frame-ancestors header.

## 4. Data and supply-chain checks

- Raw archive scan: 53 catalog consoles, 47 archive platforms, 60 stores, 1,540 store cards, 1,344 unique games, 0 mapping mismatches, 0 duplicate records, 0 invalid launch/source/repository URLs, 16 playable games all with safe launch URLs.
- Hextris source authenticity: official `Hextris/hextris`, branch `gh-pages`, not archived.
- Hextris asset integrity: 36 direct assets, 0 failed, 0 mismatched; browser mirror requests 55 (or 54 on an earlier run), 0 failures.
- Direct `https://hextris.io/` fails TLS at audit time; the mirror HTML is served over valid HTTPS (`raw.githack.com` HTTP 200). Mirror HTML is 4 bytes smaller than raw HTML (11,706 vs 11,710); the runtime executes the raw HTML and loads assets from raw.githack; the data gate compares the 36 assets byte for byte. This difference is recorded as a limitation, not a failure.

## 5. Limitations and follow-ups

1. **Mandatory pre-deployment gate:** before any production deploy, production nginx must send `Content-Security-Policy: frame-ancestors 'self'` for `/console/`. The deploy workflow runs `node scripts/console-deploy-preflight.js --source` before publishing and `node scripts/console-deploy-preflight.js --live` after read-back; either absent or incorrect header fails the job. Exact production nginx requirement: in the `server`/`location` block that serves `/console/`, add `add_header Content-Security-Policy "frame-ancestors 'self'" always;`. If that `location` has its own `add_header` directives, add it there because nginx does not inherit parent `add_header` lines when a child defines one. The workflow does not change nginx; deployment fails until the operator adds this line.
2. Revisit Hextris if `hextris.io` TLS is fixed upstream; the fallback assumptions change.
3. The `raw.githack.com` mirror is a third-party dependency; it could change or fail independently. The runtime shows an honest error with Retry if it fails, and the data gate checks 36 assets.
4. No external penetration test, bug bounty or secrets scanner beyond the repository tests was run; no real-device security test.
5. The two open Low observations (`S-03` direct-iframe same-origin and `S-04` unknown-host launch) and the two accepted Low observations (`S-05` CSP `'unsafe-inline'` and `S-06` iframe permissions) are documented for this release; revisit them if the archive starts listing untrusted launch hosts or same-origin launches.

## 6. Evidence references

- CI run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50397046777>
- Browser gate summary (`production-readiness-gate-evidence` artifact): 34 passed, 0 failed; see `evidence/production-readiness-gate/browser-gate-summary.md` in artifact `17253208502`.
- Security unit tests: `tests/console-security.test.js` (7 passed in the 162/162 run).
- Data integrity: `evidence/production-readiness-gate/data-gate-summary.md` and `data-integrity.json` / `hextris-audit.json` in artifact `17253208502`.
- Preview evidence: exact response header `frame-ancestors 'self'`; meta CSP without `frame-ancestors`; opaque Hextris sandbox with a real canvas and `fallback` / `surface` / `ready` / `loaded` events; 0 page/console errors; iPhone WebKit preview screenshot `/scratchpad/screenshots/hextris-fallback-after-play-opaque-sandbox-srcdoc.jpg`.

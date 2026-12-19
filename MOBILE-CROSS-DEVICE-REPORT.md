# AIGAMERIA — Universal Console Stores Mobile and Cross-Device Report

Date: 2026-12-18 (reconciled 2026-12-19)
Repository: `pedrammokarrami/code-studio`
Branch: `feat/console-stores-only` (PR source) → `main` at `18d604c4eebb50cd50ff964b5d0d251cc5a93799` (PR target)
Tested code/config commit: `d0ee1683bd9affe9ddbef82b45874e20f56283f7` — `test: prove the console deploy gate fails without the HTTP header`
Product code is unchanged since `d646167e5ae74f88a438b2227eefa47f1693d9d9` — `ci: run the console gate on the shared test fixes`
Reports-only HEAD: the current reports commit (docs-only; no product code, test or workflow change)
CI run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623> (job `155716365076`, success)
Final browser gate: **34/34 passed** (mobile profile rows all passed)
Preview check: manual iPhone/WebKit preview check performed from product code `d646167`; product files are unchanged since (preview is not production and not a CI step).

**Verdict: PASS** for the automated and preview cross-device matrix. No horizontal overflow, no clipped primary controls and no page/script errors were found. This is Chromium emulation plus one real iPhone/WebKit preview check, not a physical-device lab.

## 0. Baseline provenance

- Initial failing tree `b34b8e4` (docs commit adding the implementation report; product code `b35390e`…`6fa535c`); acceptance probe run `50318228490`, job `155213866896` — 12 surface-visible, 3 no-surface, 1 frame-blocked.
- Acceptance fix `cb340c8`; probe run `50321550050`, job `155225443768` — 16 surface-visible.
- Acceptance-tested baseline `28df5e2`, run `50326636872`, job `155243165222` — 48/48 acceptance, 12/12 existing browser, 10/10 unit; `fb327a7` is a docs-only report commit after it, not a product-code test baseline.
- Original branch final product code `0a61a62`; run `50357127567` succeeded. Its final head `fb610f3` is docs-only, with no separate CI run observed.
- Isolated branch: tested product code `d646167` passed 162/162 in run `50400281461` (job `155500674018`); `c524d1c` was an earlier docs-only head (run `50401580491`, job `155505158661`). Tested code/config `d0ee168` adds only the deploy-gate tests and workflow wiring; product code is unchanged. Final reports commit is docs-only; docs-only commits were not product-code changes.

## 1. Device profiles exercised in the production browser gate

Every profile opened the Console Stores wall, the NES store, the Battle City detail and the live runtime in a fresh context. `controls 0/0/0/0` means zero broken controls on wall/store/detail/runtime. `overflow` is the page's horizontal overflow in pixels.

| Profile | Viewport | Wall / store / detail / player overflow | Runtime frame | Controls | Local console/page errors |
| --- | --- | --- | --- | --- | --- |
| desktop-1440 | 1440×900 | 0 / 0 / 0 / 0 px | 1440×804 | 0/0/0/0 | 0 |
| iphone-15-pro-max | 430×932 | 0 / 0 / 0 / 0 px | 430×783 | 0/0/0/0 | 0 |
| iphone-se | 375×667 | 0 / 0 / 0 / 0 px | 375×491 | 0/0/0/0 | 0 |
| tablet | 820×1180 | 0 / 0 / 0 / 0 px | 820×1084 | 0/0/0/0 | 0 |
| iphone-15-pro-max-landscape | 932×430 | 0 / 0 / 0 / 0 px | 932×334 | 0/0/0/0 | 0 |
| tablet-landscape | 1180×820 | 0 / 0 / 0 / 0 px | 1180×724 | 0/0/0/0 | 0 |

Orientation resize: the iPhone 15 Pro Max context was resized 430×932 → 932×430 → 430×932 while the Battle City runtime was open: overflow 0px, runtime frame 783px → **334px** → 783px, controls still fit and ≥44px on both orientations. The two fixed landscape profiles (932×430 and 1180×820) also passed independently.

## 2. Acceptance mobile results (390×844, mobile context)

- Wall: **0px** overflow, **60/60** console cards, first card **180px** high.
- Store matrix: **60/60** stores at mobile size had 0px overflow and kept search, sort, Play/empty-state actions at least 44px.
- Detail: 0px overflow, sheet width **390px**, Close **46px**, Play **46px**.
- Multi-platform detail: 0px overflow, sheet 390px, both original releases listed (2/2).
- Mobile runtime representative launches: 2048, Battle City, River Raid, Pac-Man, Hextris and HexGL all launched and rendered a visible surface (`canvas 1` for 2048, Battle City, River Raid and Hextris; `canvas 2` for HexGL; `canvas 1` for Pac-Man); Hextris used the official TLS fallback and still rendered its canvas.
- Mobile store session: **0** console errors, **0** page errors, **0** failed local requests, **0** local HTTP errors.

## 3. Scrolling, keyboard and safe areas

- PS1 store: **442** cards, scrolled to the last card (`ZZZ_Unknown Japanese Title`) at scrollY **104,809px**; last card reachable; overflow **0px**.
- Escape closes the detail back to the store; Escape during the runtime closes the player overlay and returns to the list (`detail after Escape=null`, `player open=false`, `hidden=true`).
- Stylesheet contains `env(safe-area-inset-top, 0px)` and `env(safe-area-inset-bottom, 0px)` for the top bar, detail and player. In headless Chromium these resolve to `0px` (no physical notch), so real notch geometry was not physically measured; the safe-area variables are present and the layout uses them.
- 44px controls: all six profiles report 0 broken controls; every visible control in the NES store was at least 44px high and 45px wide in the real iPhone WebKit preview check below.

## 4. Real iPhone/WebKit preview check

The manual iPhone/WebKit preview check was run from product code `d646167` and opened in the chat's iPhone (WebKit) browser at 393×852. It is not a CI step; product files are unchanged since `d646167` (the later commits add tests, workflow wiring and reports only), so the preview was not republished for them:

- Response header `content-security-policy: frame-ancestors 'self'` is the exact header value; the meta CSP contains no invalid `frame-ancestors` directive.
- Wall: 60 store links (53 console + 7 archive-only), overflow **0**; Steam store overflow **0**; NES store overflow **0**.
- NES store: search input **46px**, sort select **46px**, Play button **46px**, genre/availability chips **44px**; no control clipped at the viewport level. The chip rows are intentional horizontal scroll containers.
- The previous WebKit check found the native iOS sort select at 27px; the tested CSS `height: 46px` now measures **46px** in this WebKit preview.
- Hextris fallback in the real iPhone WebKit preview: opaque sandbox (`allow-scripts allow-forms allow-popups allow-modals allow-pointer-lock`), `srcdoc` active, **real canvas 1**, events `opened` / `probe` / `fallback` / `surface` / `ready` / `loaded` (`via: mirror`), **0** page errors and **0** console errors. Screenshot: `/scratchpad/screenshots/hextris-fallback-after-play-opaque-sandbox-srcdoc.jpg` (preview-only, not production).

## 5. Automated coverage summary

- Production browser gate mobile rows: **8** mobile-related checks (stylesheet safe area; six profiles; 442-card scroll; Escape keyboard) + the acceptance mobile rows + existing check responsive layout.
- Existing console browser check: **12/12** passed, including its desktop, tablet and mobile responsive viewport rows (0px overflow, 46px Play/search), search/filter/sort, navigation, API failure/Retry and console health.
- Acceptance mobile: **60/60** stores, **6/6** representative runtime launches, wall/detail/multi-platform rows all passed.
- No test was weakened to make mobile pass; the chip strip is recognized as an intentional horizontal scroller, and the real WebKit select height was fixed in CSS rather than omitted from measurement.

## 6. Limitations and residual risks

1. **Emulation, not hardware.** The 60-store/6-profile matrix is Chromium emulation on Ubuntu; it is not a physical iPhone 15 Pro Max, iPhone SE or tablet. Real-device safe-area insets, virtual keyboard, touch gestures and Safari engine differences beyond the single preview check were not exhaustively tested.
2. **One real WebKit viewport.** The real iPhone/WebKit preview check covered the NES store and Hextris fallback at 393×852 (the app's phone viewport), not every profile or the 375/430 widths in Safari.
3. **No Android device.** Android Chrome/WebView was not separately tested; Chromium emulation is the proxy.
4. **Safe-area insets.** Headless Chromium resolves `env(safe-area-inset-*)` to 0px; the CSS variables are present and used, but notch/home-indicator geometry was not physically measured.
5. **Touch target width.** The CI mobile checks enforce height ≥44px for the control list; the real WebKit preview verified search/sort/Play at 46px and chips at 44px on the NES store. Not every control on every one of the 60 stores was width-measured in WebKit.
6. **Orientation.** The iPhone 15 Pro Max runtime was resized between portrait and landscape in the gate; other profiles were loaded directly at their orientation. No device rotation event was simulated on a physical device.
7. **Preview fragment open.** The preview inspector's direct open of `/console/#/console/nes` rendered the wall until a hashchange; the automated Chromium cold-deep-link check passed, and the preview tool's `open` action is known to strip URL fragments. A real navigation/hard reload with the fragment opens the store.

## 7. Evidence

- `evidence/production-readiness-gate/browser-gate-summary.md` — profile rows, scroll row, keyboard row and safe-area row (final run `50466059623`, 34/34 passed, tested code/config `d0ee168`) in artifact `17301650538`.
- `evidence/production-readiness-gate/mobile.json` — per-profile metrics in the same artifact.
- `evidence/console-store-acceptance/summary.md` — mobile wall/store/detail/runtime rows and 60-store mobile evidence in artifact `17300734624` (run `50466059623`).
- `evidence/console-store-evidence/layout.json` (existing browser check) in artifact `17301486100` (run `50466059623`).
- CI run: <https://github.com/pedrammokarrami/code-studio/actions/runs/50466059623>.

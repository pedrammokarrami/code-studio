# AIGAMERIA Economy OS — acceptance report

Run: 2026-12-21T10:01:44.788Z
Base: http://127.0.0.1:8099
Browser: real Chromium through Playwright (same suite as the social acceptance)
240 checks passed, 5 failed.

## Devices

| Device | Viewport | Checks passed | Hero figures |
| --- | --- | --- | --- |
| desktop-1440 | 1440×900 | 46/49 | 80 ms |
| ipad-820 | 820×1180 | 49/49 | 76 ms |
| iphone-15-pro-max | 430×932 | 49/49 | 71 ms |
| iphone-se | 375×667 | 48/49 | 58 ms |
| android-360 | 360×800 | 48/49 | 61 ms |

## What the run covers

- The Command Center: Total verified earnings, Available balance, Pending earnings, Monthly performance, Total crypto assets, Income sources.
- The chart: range change (7D), series change (Net) and the hover/tap tooltip with a real dollar value.
- The command palette: opens from the top bar, finds "wallet" and closes on Escape.
- The Frontier Guide: the character renders, the question goes to `POST /api/economy/advisor/ask`, and the answer carries the real pending figure ($125.40).
- Gaming & Quests: a quest is accepted, completed, XP grows and the level-up dialog opens when the level is reached.
- Wallet: the transfer confirmation sheet shows the fee, the final amount and the security warnings; confirming records the transfer as "Recorded — not broadcast".
- Referral: the tree renders every member, the search matches one member and dims the rest, and a member opens their own details.
- Sponsor desk (Business world): the offer sheet opens, the contract is signed with a stamp, a milestone is delivered and confirmed, and the sponsor income reaches the ledger.
- Reports and Settings: weekly/monthly/lifetime reports render; the settings say what is real and what is sample.
- Every view is checked for horizontal overflow and for every control being at least 44 px tall.
- Nothing is requested from another origin, no console error, no page error and no failed request.

## Failures

- **desktop-1440** · the chart answers the pointer with its tooltip — no tooltip appeared
- **desktop-1440** · a quest completes and raises XP — completed without a level change
- **desktop-1440** · the XP figure really grew — 180 → 180 XP
- **iphone-se** · the chart answers the pointer with its tooltip — no tooltip appeared
- **android-360** · the chart answers the pointer with its tooltip — no tooltip appeared

## What is real and what is sample

- Every figure the page shows is computed by `/api/economy` from the workspace ledger; the page never adds money up itself.
- A new workspace starts from a **sample ledger, sample network and demo sponsor catalogue**, flagged `demo: true` and shown on the page as "Sample workspace — demo data". No sample figure is presented as real income.
- The wallet portfolio is **sample** unless the wallet service answers with an account session; the page marks it "Sample portfolio" and shows the reason it was not read live.
- A transfer request is **recorded in the ledger**; AIGAMERIA holds no key and broadcasts nothing on-chain, and the page says so before and after confirmation.
- The Frontier Guide answers from the numbers in the ledger; every recommendation is labelled "Estimate — not guaranteed".
- A real sponsor catalogue, a real commission engine and a live chain fee oracle do not exist in this repository yet: the rates, the sponsor brands and the fee table are sample data from the economy service and are labelled as sample.

## Real screenshots

- `evidence/economy/screenshots/desktop-1440-overview.png`
- `evidence/economy/screenshots/desktop-1440-chart.png`
- `evidence/economy/screenshots/desktop-1440-earnings.png`
- `evidence/economy/screenshots/desktop-1440-guide.png`
- `evidence/economy/screenshots/desktop-1440-gaming.png`
- `evidence/economy/screenshots/desktop-1440-transfer-confirm.png`
- `evidence/economy/screenshots/desktop-1440-wallet.png`
- `evidence/economy/screenshots/desktop-1440-referral.png`
- `evidence/economy/screenshots/desktop-1440-business.png`
- `evidence/economy/screenshots/desktop-1440-offer-sheet.png`
- `evidence/economy/screenshots/desktop-1440-contract-accepted.png`
- `evidence/economy/screenshots/desktop-1440-reports.png`
- `evidence/economy/screenshots/desktop-1440-settings.png`
- `evidence/economy/screenshots/ipad-820-overview.png`
- `evidence/economy/screenshots/ipad-820-chart.png`
- `evidence/economy/screenshots/ipad-820-earnings.png`
- `evidence/economy/screenshots/ipad-820-guide.png`
- `evidence/economy/screenshots/ipad-820-gaming.png`
- `evidence/economy/screenshots/ipad-820-transfer-confirm.png`
- `evidence/economy/screenshots/ipad-820-wallet.png`
- `evidence/economy/screenshots/ipad-820-referral.png`
- `evidence/economy/screenshots/ipad-820-business.png`
- `evidence/economy/screenshots/ipad-820-offer-sheet.png`
- `evidence/economy/screenshots/ipad-820-contract-accepted.png`
- `evidence/economy/screenshots/ipad-820-reports.png`
- `evidence/economy/screenshots/ipad-820-settings.png`
- `evidence/economy/screenshots/iphone-15-pro-max-overview.png`
- `evidence/economy/screenshots/iphone-15-pro-max-chart.png`
- `evidence/economy/screenshots/iphone-15-pro-max-earnings.png`
- `evidence/economy/screenshots/iphone-15-pro-max-guide.png`
- `evidence/economy/screenshots/iphone-15-pro-max-gaming.png`
- `evidence/economy/screenshots/iphone-15-pro-max-transfer-confirm.png`
- `evidence/economy/screenshots/iphone-15-pro-max-wallet.png`
- `evidence/economy/screenshots/iphone-15-pro-max-referral.png`
- `evidence/economy/screenshots/iphone-15-pro-max-business.png`
- `evidence/economy/screenshots/iphone-15-pro-max-offer-sheet.png`
- `evidence/economy/screenshots/iphone-15-pro-max-contract-accepted.png`
- `evidence/economy/screenshots/iphone-15-pro-max-reports.png`
- `evidence/economy/screenshots/iphone-15-pro-max-settings.png`
- `evidence/economy/screenshots/iphone-se-overview.png`
- `evidence/economy/screenshots/iphone-se-chart.png`
- `evidence/economy/screenshots/iphone-se-earnings.png`
- `evidence/economy/screenshots/iphone-se-guide.png`
- `evidence/economy/screenshots/iphone-se-gaming.png`
- `evidence/economy/screenshots/iphone-se-transfer-confirm.png`
- `evidence/economy/screenshots/iphone-se-wallet.png`
- `evidence/economy/screenshots/iphone-se-referral.png`
- `evidence/economy/screenshots/iphone-se-business.png`
- `evidence/economy/screenshots/iphone-se-offer-sheet.png`
- `evidence/economy/screenshots/iphone-se-contract-accepted.png`
- `evidence/economy/screenshots/iphone-se-reports.png`
- `evidence/economy/screenshots/iphone-se-settings.png`
- `evidence/economy/screenshots/android-360-overview.png`
- `evidence/economy/screenshots/android-360-chart.png`
- `evidence/economy/screenshots/android-360-earnings.png`
- `evidence/economy/screenshots/android-360-guide.png`
- `evidence/economy/screenshots/android-360-gaming.png`
- `evidence/economy/screenshots/android-360-transfer-confirm.png`
- `evidence/economy/screenshots/android-360-wallet.png`
- `evidence/economy/screenshots/android-360-referral.png`
- `evidence/economy/screenshots/android-360-business.png`
- `evidence/economy/screenshots/android-360-offer-sheet.png`
- `evidence/economy/screenshots/android-360-contract-accepted.png`
- `evidence/economy/screenshots/android-360-reports.png`
- `evidence/economy/screenshots/android-360-settings.png`

The same list is in `evidence/economy/acceptance.json` beside every check and every measurement (smallest control per view, overflow widths, requests per device).

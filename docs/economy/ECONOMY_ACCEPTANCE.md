# AIGAMERIA Economy OS — acceptance report

Run: 2026-12-21T12:53:57.452Z
Base: http://127.0.0.1:8099
Browser: real Chromium through Playwright (same suite as the social acceptance)
267 checks passed, 0 failed.

## Devices

| Device | Viewport | Checks passed | Hero figures |
| --- | --- | --- | --- |
| desktop-1440 | 1440×900 | 50/50 | 137 ms |
| ipad-820 | 820×1180 | 50/50 | 67 ms |
| iphone-15-pro-max | 430×932 | 50/50 | 61 ms |
| iphone-se | 375×667 | 50/50 | 67 ms |
| android-360 | 360×800 | 50/50 | 79 ms |
| account-1440 | 1440×900 | 17/17 | 0 ms |

## What the run covers

- The Command Center (guest sample workspace): Total verified earnings, Available balance, Pending earnings, Monthly performance, Total crypto assets, Income sources.
- The chart: range change (7D), series change (Net) and the hover/tap tooltip with a real dollar value.
- The command palette: opens from the top bar, finds "wallet" and closes on Escape.
- The Frontier Guide (guest): the character renders, the question goes to `POST /api/economy/advisor/ask`, and the answer carries the real pending figure ($125.40).
- Gaming & Quests: a quest is accepted, completed, XP grows and the level-up dialog opens when the level is reached.
- Wallet: the transfer confirmation sheet shows the fee, the final amount and the security warnings; confirming records the transfer as "Recorded — not broadcast".
- Referral: the tree renders every member, the search matches one member and dims the rest, and a member opens their own details.
- Sponsor desk (Business world): the offer sheet opens, the contract is signed with a stamp, a milestone is delivered and confirmed, and the sponsor income reaches the ledger.
- Reports and Settings: weekly/monthly/lifetime reports render; the settings say what is real and what is sample.
- Every view is checked for horizontal overflow and for every control being at least 44 px tall.
- Nothing is requested from another origin, no console error, no page error and no failed request.

## The signed-in account run (Source → EarningEvent → Ledger → Commission → Audit → UI)

- Two signed-in accounts are verified by the stand-in users API (`scripts/economy-users-stub.mjs`); every other token is refused.
- The account starts with an empty, real ledger ($0.00, `demo: false`), no sample note and no sample badge.
- A member claims the sponsor's referral code from the authenticated accounts.
- The source posts a verified earning with the service key; it is recorded as pending, and a duplicate of the same (source, externalId, type) is refused and creates no second entry.
- The approval event moves the earning into Available balance; the page shows the pending figure from the real ledger before approval.
- The commission is generated only by the verified earning of the referred account, and the sponsor approves it to make it available.
- Completing a quest adds XP and points only: `entry: null`, `moneyCreated: false`, available and total are unchanged.
- The audit trail is hash-chained, recomputed from the first event, and holds the whole pipeline (referral, verified, approved, quest events).
- The account wallet is marked live when a wallet service is configured, and "Wallet unavailable — no sample figure" when it is not; it never shows sample numbers.
- Screenshots: `account-1440-account-overview.jpg` and `account-1440-account-wallet.jpg`.

## Failures

- None. Every check passed on every device.

## What is real and what is sample

- Every figure the page shows is computed by `/api/economy` from the event log of that identity; the page never adds money up itself.
- A **guest workspace** starts from the sample event log, sample network and demo sponsor catalogue, flagged `demo: true`, and the page says "Sample workspace — demo data". A **signed-in account** starts empty from its own `acct-…` folder, `demo: false`, and never sees sample data.
- The ledger is an append-only, hash-chained event log (`events.jsonl`, SHA-256 chained). A correction is a new event (a reversal or an approval); nothing is edited or deleted. `GET /api/economy/audit` recomputes the chain from the first event and reports the first break.
- A verified earning is posted by a source with a verification method and reference with the service key; a duplicate (source, externalId, type) is refused. Quest accept/complete add only XP and points and never create money.
- Referral commissions come from one engine: the rates live in `<DATA_DIR>/economy/commission.json` (not in the page), referrals are claimed by authenticated accounts, and a commission exists only for a verified earning of a referred account.
- The wallet portfolio is read from `ECONOMY_WALLET_URL` when configured and is marked "Live"; without it the account wallet says "Wallet unavailable" and shows no sample numbers. A guest workspace shows a sample portfolio marked "Sample". Transfers on an account are intents signed on the device; a transfer is a payout only after its transaction is confirmed (the chain check or the service operator), and the page says whether it was broadcast.
- The sponsor directory, profiles, offers, contracts and milestones are persisted JSON for real accounts; the demo catalogue is the guest sample data. A confirmed milestone becomes a verified earning event of the creator ledger through the same pipeline.
- The Frontier Guide answers from the ledger with event citations. A configured model (the server's provider router) rewrites an answer only when it cites a ledger event and every dollar figure in it exists in the ledger; otherwise the deterministic answer stands.
- Users, wallet prices, on-chain RPC and the model provider are external services: the users API is the stand-in in this run, and the wallet service is not configured in CI, so the page shows it as unavailable.

## Real screenshots

- `evidence/economy/screenshots/desktop-1440-overview.jpg`
- `evidence/economy/screenshots/desktop-1440-chart.jpg`
- `evidence/economy/screenshots/desktop-1440-earnings.jpg`
- `evidence/economy/screenshots/desktop-1440-guide.jpg`
- `evidence/economy/screenshots/desktop-1440-gaming.jpg`
- `evidence/economy/screenshots/desktop-1440-transfer-confirm.jpg`
- `evidence/economy/screenshots/desktop-1440-wallet.jpg`
- `evidence/economy/screenshots/desktop-1440-referral.jpg`
- `evidence/economy/screenshots/desktop-1440-business.jpg`
- `evidence/economy/screenshots/desktop-1440-offer-sheet.jpg`
- `evidence/economy/screenshots/desktop-1440-contract-accepted.jpg`
- `evidence/economy/screenshots/desktop-1440-reports.jpg`
- `evidence/economy/screenshots/desktop-1440-settings.jpg`
- `evidence/economy/screenshots/ipad-820-overview.jpg`
- `evidence/economy/screenshots/ipad-820-chart.jpg`
- `evidence/economy/screenshots/ipad-820-earnings.jpg`
- `evidence/economy/screenshots/ipad-820-guide.jpg`
- `evidence/economy/screenshots/ipad-820-gaming.jpg`
- `evidence/economy/screenshots/ipad-820-transfer-confirm.jpg`
- `evidence/economy/screenshots/ipad-820-wallet.jpg`
- `evidence/economy/screenshots/ipad-820-referral.jpg`
- `evidence/economy/screenshots/ipad-820-business.jpg`
- `evidence/economy/screenshots/ipad-820-offer-sheet.jpg`
- `evidence/economy/screenshots/ipad-820-contract-accepted.jpg`
- `evidence/economy/screenshots/ipad-820-reports.jpg`
- `evidence/economy/screenshots/ipad-820-settings.jpg`
- `evidence/economy/screenshots/iphone-15-pro-max-overview.jpg`
- `evidence/economy/screenshots/iphone-15-pro-max-chart.jpg`
- `evidence/economy/screenshots/iphone-15-pro-max-earnings.jpg`
- `evidence/economy/screenshots/iphone-15-pro-max-guide.jpg`
- `evidence/economy/screenshots/iphone-15-pro-max-gaming.jpg`
- `evidence/economy/screenshots/iphone-15-pro-max-transfer-confirm.jpg`
- `evidence/economy/screenshots/iphone-15-pro-max-wallet.jpg`
- `evidence/economy/screenshots/iphone-15-pro-max-referral.jpg`
- `evidence/economy/screenshots/iphone-15-pro-max-business.jpg`
- `evidence/economy/screenshots/iphone-15-pro-max-offer-sheet.jpg`
- `evidence/economy/screenshots/iphone-15-pro-max-contract-accepted.jpg`
- `evidence/economy/screenshots/iphone-15-pro-max-reports.jpg`
- `evidence/economy/screenshots/iphone-15-pro-max-settings.jpg`
- `evidence/economy/screenshots/iphone-se-overview.jpg`
- `evidence/economy/screenshots/iphone-se-chart.jpg`
- `evidence/economy/screenshots/iphone-se-earnings.jpg`
- `evidence/economy/screenshots/iphone-se-guide.jpg`
- `evidence/economy/screenshots/iphone-se-gaming.jpg`
- `evidence/economy/screenshots/iphone-se-transfer-confirm.jpg`
- `evidence/economy/screenshots/iphone-se-wallet.jpg`
- `evidence/economy/screenshots/iphone-se-referral.jpg`
- `evidence/economy/screenshots/iphone-se-business.jpg`
- `evidence/economy/screenshots/iphone-se-offer-sheet.jpg`
- `evidence/economy/screenshots/iphone-se-contract-accepted.jpg`
- `evidence/economy/screenshots/iphone-se-reports.jpg`
- `evidence/economy/screenshots/iphone-se-settings.jpg`
- `evidence/economy/screenshots/android-360-overview.jpg`
- `evidence/economy/screenshots/android-360-chart.jpg`
- `evidence/economy/screenshots/android-360-earnings.jpg`
- `evidence/economy/screenshots/android-360-guide.jpg`
- `evidence/economy/screenshots/android-360-gaming.jpg`
- `evidence/economy/screenshots/android-360-transfer-confirm.jpg`
- `evidence/economy/screenshots/android-360-wallet.jpg`
- `evidence/economy/screenshots/android-360-referral.jpg`
- `evidence/economy/screenshots/android-360-business.jpg`
- `evidence/economy/screenshots/android-360-offer-sheet.jpg`
- `evidence/economy/screenshots/android-360-contract-accepted.jpg`
- `evidence/economy/screenshots/android-360-reports.jpg`
- `evidence/economy/screenshots/android-360-settings.jpg`
- `evidence/economy/screenshots/account-1440-account-overview.jpg`
- `evidence/economy/screenshots/account-1440-account-wallet.jpg`

The same list is in `evidence/economy/acceptance.json` beside every check and every measurement (smallest control per view, overflow widths, requests per device).

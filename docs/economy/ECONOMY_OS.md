# AIGAMERIA Economy OS — the real economy engine and the Frontier design system

The Economy OS is the AIGAMERIA financial and gaming-economy experience: one page at `/economy/`
(three self-contained files in `site/economy/`) and one event-sourced ledger service in
`server/economy/` (`engine.js` with `events.js`, `projection.js`, `commission.js`, `wallet.js`,
`advisor.js` and `seed.js`) that computes every figure the page shows.

## The design system: the Frontier (RDR2-inspired menu language)

One system, two worlds, switched by `html[data-world]`:

| World | Palette | Where |
| --- | --- | --- |
| **Frontier** | Black `#0c0b09`, coal `#1a1714`, leather `#241f1a`, warm ivory `#e8dec7`, bright ivory `#f5eedb`, aged red `#b02a22`, bright red `#d24534`, deep red `#7a1c16`, brass `#c1a265` | Overview, Earnings, AI Advisor, Gaming & Quests, Wallet, Referral, Reports, Settings |
| **Business** (the same desk at dusk) | Deeper black `#090a0c`, oxblood `#9d241d` and `#c03a2b`, the same ivory and brass | Business & Sponsors (`/economy/#/business`) |

The rules the menus and buttons follow:

- Square corners (`--r: 2px`), thin rules, panels with a top border accent; no rounded SaaS pills.
- Menu words are uppercase and letter-spaced; headings and figures are a serif display face.
- The **aged red** marks what is chosen or signed: the selected rail item (left bar), the selected
  dock item (top bar), the pressed chip (bottom underline), the chosen sponsor path, the primary
  action and the chart line. The destructive action is outlined red.
- **Brass** marks what is verified: confirmed and paid statuses, verified tiles, the guide's glow and
  the contract stamp.
- No drawn scenery and no 3D: one textured `.ambient` layer (paper and vignette gradients) sits behind
  the page. There is no canvas dust, no sun, no ridge, no perspective tilt and no backdrop blur.
- The Frontier Guide is an original inline-SVG character (hat, bandana, ledger card) with CSS moods:
  `idle`, `talking` (answer being written), `happy` (recommendation) and `warning` (error or grounding
  failure). It never copies a game's art, logo or scene.
- Reduced motion is honoured from the device setting and from Settings: the guide stops moving, and
  animations and transitions collapse.

## Identity: account or guest workspace

- A signed-in AIGAMERIA account sends its session token as `x-aigameria-token` (or
  `Authorization: Bearer <token>`). The server verifies it with `GET <ECONOMY_USERS_API>/api/v1/users/session?token=…`
  and reads `data.profile.email` (or `username`). An invalid token is `401`; an unreachable users API
  is `503`. The account's data lives under `<DATA_DIR>/economy/accounts/<sha256(email) first 32 hex>/`.
- Without a token, a guest workspace id (`x-economy-workspace`, `eco-…`) is required and its data
  lives under `<DATA_DIR>/economy/guests/<workspace>/`. A guest workspace is the sample mode
  (`demo: true`); an account starts empty and real (`demo: false`) and never sees sample data.
- An account's referral code is registered the first time its session is read, so another account can
  claim the code.

## The ledger: append-only, hash-chained events

- Each identity has one `events.jsonl` in its folder. An event is
  `{ id: evt-00001, seq, at, userId, type, data, idempotencyKey, prevHash, hash }` where
  `hash = sha256(prevHash + "\n" + canonical(json))` and `GENESIS` is 64 zeros. `verifyChain`
  recomputes every hash from the first event and reports the first break.
- Events: `earning.verified`, `earning.approved`, `earning.reversed`, `commission.earned`,
  `commission.approved`, `commission.paid`, `expense.recorded`, `payout.recorded`, `payout.confirmed`,
  `quest.accepted`, `quest.completed`, `referral.claimed`, `wallet.linked`, `transfer.intent`,
  `transfer.signed`, `transfer.submitted`, `sponsor.profile.saved`, `sponsor.campaign.created`,
  `sponsor.proposal.sent|received|accepted|rejected`, `sponsor.application.rejected`,
  `sponsor.offer.sent|received|rejected|countered`, `sponsor.contract.signed`,
  `sponsor.milestone.delivered|confirmed`.
- A projection is always derived from the full event log: income and commission entries, quest status
  and XP/points, and the chart series. Nothing in the log is edited or deleted.
- **A correction is a new event**: `earning.reversed` (or a POST to `ledger/reversals`) appends a
  negative `kind: 'reversal'` entry that references the original; the original entry is untouched.
- **Idempotency**: a duplicate earning is refused by `(source, externalId, type)` and returns the
  original event; non-GET routes also honour the `Idempotency-Key` header (24 h, stored per identity,
  replay returns `replayed: true`).

## The balance rules

- A verified earning waits as **pending** and is not withdrawable until it is approved. Approval is a
  separate `earning.approved` event.
- **Total verified earnings** = confirmed income, commission and reversals + paid commission.
  **Pending earnings** = pending income, commission and reversals. **Available balance** =
  max(0, confirmed earnings − confirmed expenses − confirmed payouts).
- **Quest accept and complete add XP and points only**; `quest.completed` never creates a ledger
  entry (`entry: null`, `moneyCreated: false`) and never changes available or total.
- **Commission** comes from one engine (`commission.js`). Rates live in
  `<DATA_DIR>/economy/commission.json` (`{ version, direct, network, levels, currency }`, defaults
  10 % direct, 3 % network, 2 levels; env `ECONOMY_COMMISSION_DIRECT` / `ECONOMY_COMMISSION_NETWORK`
  seed the file; `PUT commission/config` bumps `version`). A commission exists only when a
  `earning.verified` event of a referred member is appended, is generated for each sponsor up the
  chain, and is deduplicated by `commission:<earningEventId>:<level>:<sponsorKey>`.
- **Referrals** live in `<DATA_DIR>/economy/referrals.json` (`{ byCode, byAccount }`); an account
  claims once, never itself, and a claim that would make a circle is refused.

## Wallet: watch-only, signed on the device

- `GET wallet` reads `ECONOMY_WALLET_URL` for an account. When it is not configured or does not
  answer, the account shows `source: 'unavailable'` and the page says "Wallet unavailable"; no sample
  figure stands in (market value and locked are `Unavailable`). A guest shows a sample portfolio marked
  "Sample". Live and unavailable are always distinguishable.
- A linked address keeps the address only (`wallet/link`); a self-custody wallet is made in the
  browser with Web Crypto Ed25519 and its key is stored only at the device key
  `aigameria.economy.devicekey.<address>`. Only the address is sent to the server.
- An account transfer creates an **intent** with a `signPayload`; `POST wallet/transfer/:id/signature`
  records the signature (`signatureVerified` is checked with Ed25519 for Solana, and `null` with an
  honest note for the other chains), then `txhash` records the hash as `submitted` (never paid), and
  `confirm` confirms it by the service operator (`operator: true` with the service key) or by checking
  the chain (Bitcoin via mempool.space, Ethereum via `eth_getTransactionReceipt`, Solana via
  `getTransaction`, Tron via trongrid). Only a confirmed transfer appends `payout.confirmed` and a
  confirmed payout entry. A guest transfer is recorded as a sample request ("Recorded — not broadcast").
- Fee estimates come from the service's schedule and are labelled as an estimate.

## Sponsor marketplace

- Accounts keep real directory, profile, campaigns, proposals, offers, contracts and milestones as
  JSON under `<DATA_DIR>/economy/directory.json` and each account's state; a guest keeps the demo
  offer and the demo sponsor catalogue.
- The two paths are "I need a sponsor" (creator) and "I want to sponsor" (brand). An offer moves
  offered → countered → accepted/rejected; accepting creates a contract on the creator's side with one
  milestone per month; the brand remembers its contract reference.
- A milestone is **delivered by the creator only** (403 otherwise) and **confirmed by the brand
  only** (403 otherwise). Confirming appends `earning.verified` (source `sponsor`, externalId
  `sponsor:<contractId>:<milestoneId>`, verification `{ method: 'sponsor-confirmation', reference }`)
  and `earning.approved` to the creator's ledger, so the money moves as pending → available and the
  commission engine follows the referral chain. The milestone records `paid` and its paying event.

## Frontend API (all under `/api/economy/`)

| Route | Identity | What it answers |
| --- | --- | --- |
| `GET session` | account or guest | `mode`, `demo`, masked account, `accountKey`, `referralCode`, commission config, `serviceConfigured` |
| `GET summary` · `series?range=&series=&from=&to=` | account or guest | totals, monthly performance, sources, crypto source, referral, quests, recommendation, recent, audit mini, series points |
| `GET ledger` · `orders`/`reports` · `audit` | account or guest | the ledger entries and integrity, weekly/monthly/lifetime reports, the hash-chain audit trail |
| `POST ledger/reversals { eventId, amountCents?, reason }` | owner | a reversal event (the original stays) |
| `GET quests` · `POST quests/:id/accept\|complete` | account or guest | quest board and progress (XP and points only) |
| `GET referrals` · `POST referrals/claim { code }` | account only to claim | dashboard, network tree, commissions; claim a sponsor code |
| `GET commissions` · `POST commissions/:evt/approve` | owner | commission list and approval |
| `POST commissions/:evt/pay` · `PUT commission/config` | service key | pay a confirmed commission; change the rates |
| `POST events/earnings { account\|accountKey, source, externalId, type?, label?, amountCents, verification }` | service key | record a verified earning (201; duplicate 200) |
| `POST events/earnings/:evt/approve { account }` · `…/reverse` | service key | approve or reverse an earning |
| `GET advisor` · `POST advisor/ask { question }` | account or guest | grounded answers with event citations (a model rewrite is kept only when it cites an event and every `$` figure exists in the facts) |
| `GET wallet` · `POST wallet/link\|estimate\|transfer` · `DELETE wallet/:id` | account or guest | watch-only wallet, fee estimate, transfer request |
| `POST wallet/transfer/:id/signature\|txhash\|confirm` | owner (confirm: operator or chain) | the signing, broadcast hash and confirmation steps |
| `GET sponsors` · POST `sponsors/profile\|campaigns\|proposals\|proposals/:id/respond\|applications/:id/respond\|offers/request\|offers\|offers/:id/respond\|contracts/:id/milestone` | account (guest demo flows for request) | the sponsor desk |
| `POST workspace/reset` | guest only (409 for account) | bring the sample workspace back |

## Honest about data

- Every figure the page shows comes from `/api/economy`; the page never adds money up itself.
- The sample workspace is marked "Sample workspace — demo data" in the top bar and above every view;
  an account never sees sample data.
- The Frontier Guide answers deterministically from the ledger and cites its event ids; with a
  configured model its reply is kept only with a valid citation and matching figures, otherwise the
  deterministic answer stands. Every recommendation is labelled "Estimate — not guaranteed".
- The users API, the wallet/price service and the model provider are external services. Their absence
  is shown as unavailable, never replaced with sample numbers.
- Sponsor brands, the commission rates and the fee table are configured JSON in this repository; they
  are not an external sponsor catalogue or a live chain fee oracle.

## Accessibility and motion

- Every control is at least 44px tall (checked in the real browser at five viewports).
- Focus rings on every control; dialogs are `role="dialog"` with a focus trap, focus restore and
  Escape to close; the chart is focusable and answers the arrow keys with an `aria-live` reading.
- Reduced motion is honoured from the device setting and from Settings.
- The chart and the referral tree are real SVG drawn from the API data.

## Checks

| Check | Command | What it proves |
| --- | --- | --- |
| Ledger API suite | `node --test tests/economy-api.test.js` | account auth, the verified-earning pipeline, duplicates, reversals, audit tamper detection, commissions, wallet signatures, sponsor contracts, the grounded advisor and durability |
| Static suite | `node --test tests/economy-experience.test.js` | the page compiles, stays self-contained, carries the RDR2 one-menu system and no drawn scenery or 3D, the event-sourced service and the workflows |
| Real Chromium acceptance | `node scripts/economy-acceptance.mjs <baseUrl> evidence/economy` | every guest view at five viewports and the signed-in account pipeline (with the users API stand-in), real screenshots and measurements |

The acceptance workflow (`.github/workflows/economy-acceptance.yml`) runs all three, boots the
users API stand-in (`scripts/economy-users-stub.mjs`) and the server with a service key, commits the
evidence and `docs/economy/ECONOMY_ACCEPTANCE.md` back, and fails the job when any check fails.

## Deploying

`deploy-hub.yml` watches `site/economy/**`, checks `node --check site/economy/app.js`, copies the
three files to `/var/www/aigameria-hub/economy/`, names each by its md5 in the page and reads
`https://aigameria.com/economy/` back. Nothing is merged or deployed without the founder's approval.

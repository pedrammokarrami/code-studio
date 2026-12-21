# AIGAMERIA Economy OS — design and engineering

The Economy OS is the AIGAMERIA financial and gaming-economy experience: one page at `/economy/`
(three self-contained files in `site/economy/`) and one ledger service in `server/economy.js` that
computes every figure the page shows.

## Two visual worlds, one design system

| World | Where it lives | Palette | Feeling |
| --- | --- | --- | --- |
| **Frontier Economy** | Overview, Earnings, AI Advisor, Gaming & Quests, Wallet, Referral, Reports, Settings | Dark walnut `#241a13`, frontier brown `#493326`, saddle leather `#765039`, aged paper `#d6c29d`, antique gold `#c49a54`, dust beige `#b7a17d`, charcoal `#191817`, forest green `#526548` | A vintage western financial ledger under a CSS sunset, a ridge silhouette and drifting dust. Serif display type, warm readable panels, gold only on what matters. |
| **Sports Business** | Business & Sponsors (`/economy/#/business`) | Deep navy, graphite, clean white, electric blue `#2f8cff`, subtle gold `#e6b450` | A premium club management desk: large panels, offer cards, contract milestones and a decision sheet for every sponsorship offer. |

Both worlds share the same tokens file (`site/economy/app.css`): spacing, radii, type stacks, motion
timings, focus rings and component classes. `html[data-world]` switches the token set; the view
decides the world, and the Frontier/Business switch in the top bar moves between them. Gold is
never decoration: it marks verified earnings, confirmations and the next important action.

The Frontier Guide is an original character drawn in inline SVG (hat, bandana, ledger card) with
CSS states: `idle`, `talking`, `happy` and `warning` (mouth, eyes, brows, head tilt, warm glow,
hand wave). No asset of any other game or brand is copied.

## One screen: the Economy Command Center

`/economy/#/overview` carries, at a glance: Total verified earnings, Available balance, Pending
earnings, Monthly performance, Total crypto assets, Income sources, the interactive chart, the
recommended next step, the referral mini-panel, active quests and recent transactions. Detail lives
in side panels, modals, the command palette and the other views — nothing important is only on
hover, and the main things are at most two interactions away (top bar, rail on desktop, a five-key
dock with a "More" sheet on mobile).

- **Navigation**: persistent rail at ≥1100px; a five-key bottom dock below that (Overview,
  Earnings, Guide, Wallet, More) that clears the home bar.
- **Command palette**: the search key or ⌘K / Ctrl+K opens it; it searches sections, actions,
  quests, sponsor offers and recent transactions with arrow keys and Enter.
- **Quick actions**: the floating button opens Ask the Guide, Find income, Open wallet, Grow
  referral and the Sponsor desk.
- **Progressive disclosure**: rows, offers and members open in a panel or a modal that can be
  dismissed with Escape, the backdrop or its close button.

## What each part does

| View | What it shows | Source |
| --- | --- | --- |
| Overview | Hero balances, ranges (`7D`…`ALL`, `Custom`), series (Gross, Net, Expenses, Referral, Gaming, Crypto, Creator), tooltip, sources, recommendation, referral, quests, recent entries | `/api/economy/summary`, `/api/economy/series` |
| Earnings | The full ledger, the `Pending` / `Income` / `Outgoing` filters, entry detail, CSV export | `/api/economy/ledger` |
| AI Advisor | The Frontier Guide, its conversation, recommendations with why / time / potential gross / estimated net / required investment / fees / risk / verification / source / next action | `/api/economy/advisor`, `POST /api/economy/advisor/ask` |
| Gaming & Quests | Level and XP, points, monetary rewards, badges and achievements, nine quest categories, full quest cards, accept and complete | `/api/economy/quests`, `POST /api/economy/quests/:id/accept|complete` |
| Wallet | Market value, available ledger balance, locked staking, unconfirmed income, tokens, NFTs, staking, vesting, connect an existing address, create a self-custody wallet on the device, transfer review and confirmation, transfer history | `/api/economy/wallet`, `POST /api/economy/wallet/link|estimate|transfer`, `DELETE /api/economy/wallet/:id` |
| Referral | Direct referrals, members, active members, network revenue, commission split (pending / confirmed / paid), commission rates, interactive zoomable and searchable tree with collapse, member panel, referral chart, commission history | `/api/economy/referrals`, `/api/economy/series?series=referral` |
| Business & Sponsors | Two paths ("I need a sponsor" / "I want to sponsor"), profile, campaigns, AI sponsor matching, offers, counter offer, contract signature, applications, proposals, contracts with monthly milestones, ROI | `/api/economy/sponsors` and its POST routes |
| Reports | Weekly, monthly and lifetime reports, source detail, CSV and JSON export | `/api/economy/reports` |
| Settings | World, reduced motion, workspace id, reset sample workspace, what is real and what is sample | `/api/economy/summary`, `POST /api/economy/workspace/reset` |

## The ledger service

`server/economy.js` keeps one durable JSON workspace per browser under
`<DATA_DIR>/economy/<workspace>.json` (atomic `writeJsonAtomic`). A workspace holds its ledger,
quest progress and XP/points, referral network, wallets (addresses only), transfers, advisor
conversation and sponsor record. A new workspace starts from a sample ledger, a sample network and
a demo sponsor catalogue, and every answer carries `demo: true`.

The rules the service owns:

- **Available balance** = confirmed income + confirmed commission − confirmed expenses − confirmed
  payouts. **Pending earnings** are not in it until their source verifies them. **Total verified
  earnings** counts only confirmed (and paid) entries.
- **Series** are bucketed by day (≤31 days), week (≤182 days) or month from the ledger; an unknown
  range or series falls back to `30d` / `gross`, and a custom range is validated (end after start,
  at most six years).
- **Quests**: accepted before completed, completed once, XP moves the level (250 XP per level),
  points are separate, and a monetary reward is added as a **pending** income entry.
- **Referral commission** is read from commission entries in the ledger (`pending`, `confirmed`,
  `paid`); rates and the member tree come from the server, not from the page.
- **Transfers** require `confirm: true`; the fee comes from the service and is marked sample; the
  request is recorded as a **pending payout** and nothing is broadcast on-chain, because no key is
  held. A wallet link keeps the address only; a self-custody key is made in the browser with Web
  Crypto (Ed25519, Solana network) and never sent to the server.
- **Sponsor desk**: an offer is negotiated (counter), accepted (contract with one milestone per
  month), delivered and then confirmed — only a confirmed milestone becomes confirmed sponsor
  income in the ledger. A campaign budget is compared with confirmed sponsor income for ROI.

### Honest about data

- Every figure the page shows comes from `/api/economy`; the page adds nothing up itself.
- The sample workspace is marked "Sample workspace — demo data" in the top bar and above every
  view; no sample figure is shown as real income.
- The wallet portfolio is **sample** unless the wallet service answers with an account session; the
  page shows the reason it was not read live.
- The Frontier Guide answers from the ledger numbers; every recommendation is labelled
  "Estimate — not guaranteed".
- Sponsor brands, commission rates and the network fee table are sample data from the service and
  are labelled sample. A real sponsor catalogue, commission engine and live chain fee oracle are
  the next integrations.

## Accessibility and motion

- Every control is at least 44px tall (checked in the real browser at five viewports).
- Focus rings on every control; dialogs are `role="dialog"` with a focus trap, focus restore and
  Escape to close; the chart is focusable and answers the arrow keys, with an `aria-live` reading.
- Reduced motion is honoured from the device setting and from Settings: the ambient dust stops
  moving, animations and transitions collapse, the card lift is turned off.
- Motion has a purpose: page rise, 3D card lift, chart growth, panel and sheet transitions, quest
  completion flash, coin microanimation, level-up seal, badge pop, offer arrival, contract stamp
  and referral tree expansion. Nothing loops for decoration.
- `backdrop-filter`, `perspective`, `transform-style` and CSS variables are used for the glass and
  3D surfaces; the chart and the referral tree are real SVG drawn from the API data.

## Checks

| Check | Command | What it proves |
| --- | --- | --- |
| Ledger API suite | `node --test tests/economy-api.test.js` | Balances, series, quests, referrals, wallet, sponsors, advisor and durability compute from the ledger |
| Static suite | `node --test tests/economy-experience.test.js` | The page compiles, stays self-contained, carries both worlds and the honest copy, and the server and workflows are wired |
| Real Chromium acceptance | `node scripts/economy-acceptance.mjs <baseUrl> evidence/economy` | Every view and flow in a real browser at desktop 1440×900, iPad 820×1180, iPhone 15 Pro Max 430×932, iPhone SE 375×667 and Android 360×800, with real screenshots and measurements |

The acceptance workflow (`.github/workflows/economy-acceptance.yml`) runs all three, commits the
evidence and `docs/economy/ECONOMY_ACCEPTANCE.md` back, and fails the job when any check fails.

## Deploying

`deploy-hub.yml` watches `site/economy/**`, checks `node --check site/economy/app.js`, copies the
three files to `/var/www/aigameria-hub/economy/`, names each by its md5 in the page and reads
`https://aigameria.com/economy/` back. The workflow runs on the deploy branch when the founder
merges this branch; nothing is merged or deployed without their approval.

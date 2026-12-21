import fsp from 'node:fs/promises';
import path from 'node:path';
import { ensureDir, readJson, uid, writeJsonAtomic } from './util.js';

/**
 * AIGAMERIA Economy OS — the ledger and every number the Economy page shows.
 *
 * The page never does arithmetic on money: every balance, series, commission
 * and sponsor figure in the page comes from here. A workspace is one durable
 * JSON file under `<DATA_DIR>/economy/<workspace>.json` holding its ledger,
 * quest progress, network, wallets (addresses only, never a key), transfers and
 * sponsor record.
 *
 * A new workspace starts from a sample ledger and a sample network, flagged
 * `demo: true` from the top of every answer, so the page can say "Sample
 * workspace" and never present a demo figure as real income. A real wallet is
 * read from the wallet service when the account has a session; a service that
 * cannot be read answers `usd: null` with its reason instead of a number.
 *
 * What it never does: it holds no private key or seed phrase, it broadcasts
 * nothing on-chain, and a transfer request is recorded in the ledger, not sent.
 */

const DAY = 86_400_000;
const WORKSPACE_RE = /^[a-z0-9][a-z0-9-]{2,39}$/;
const RANGE_DAYS = { '7d': 7, '30d': 30, '1m': 31, '3m': 91, '6m': 182, '1y': 365, '2y': 730, '3y': 1095, all: null };
const SERIES_KEYS = ['gross', 'net', 'expenses', 'referral', 'gaming', 'crypto', 'creator'];
const SERIES_LABELS = {
  gross: 'Gross income',
  net: 'Net income',
  expenses: 'Expenses',
  referral: 'Referral earnings',
  gaming: 'Gaming earnings',
  crypto: 'Crypto rewards',
  creator: 'Creator earnings',
};
const SOURCE_LABELS = {
  gaming: 'Gaming',
  creator: 'Creator',
  referral: 'Referral',
  crypto: 'Crypto rewards',
  translation: 'Translation',
  sponsor: 'Sponsors',
  quest: 'Quests',
  wallet: 'Wallet transfer',
};
const NETWORKS = {
  btc: { name: 'Bitcoin', symbol: 'BTC', pattern: /^(?:bc1[a-z0-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/, feeCents: 120 },
  eth: { name: 'Ethereum', symbol: 'ETH', pattern: /^0x[0-9a-fA-F]{40}$/, feeCents: 95 },
  sol: { name: 'Solana', symbol: 'SOL', pattern: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, feeCents: 2 },
  trx: { name: 'Tron', symbol: 'TRX', pattern: /^T[1-9A-HJ-NP-Za-km-z]{33}$/, feeCents: 1 },
};
const QUEST_CATEGORIES = [
  'Play & Earn',
  'Competitive Rewards',
  'Gaming Bounties',
  'Creator Missions',
  'Translation Missions',
  'Game Sub Contributions',
  'Arena Challenges',
  'External Gaming Opportunities',
  'Web3 Missions',
];
const XP_PER_LEVEL = 250;

// ---- formatting kept server-side, so a reply and the page say the same thing ----
function money(cents) {
  const value = Math.round(Number(cents) || 0) / 100;
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function cents(value) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function iso(dateMs) {
  return new Date(dateMs).toISOString();
}

function monthKey(value) {
  return String(value).slice(0, 7);
}

function previousMonthKey(nowMs) {
  const d = new Date(nowMs);
  const p = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - 1, 1));
  return `${p.getUTCFullYear()}-${String(p.getUTCMonth() + 1).padStart(2, '0')}`;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---- the sample data every new workspace starts from ----
function demoQuests() {
  return [
    { id: 'q-arena-wins', title: 'Arena Sprint: five ranked wins', category: 'Competitive Rewards', platform: 'AIGAMERIA Arena', description: 'Win five ranked matches in the arena before the weekly reset.', minutes: 45, difficulty: 'Medium', xp: 120, points: 300, rewardCents: 450, asset: 'USD', verification: 'Arena match records', withdrawal: 'Withdrawable after the arena verifies all five wins.' },
    { id: 'q-play-hour', title: 'Play & Earn: one hour in the arena', category: 'Play & Earn', platform: 'AIGAMERIA Arena', description: 'Complete sixty minutes of play in any arena mode.', minutes: 60, difficulty: 'Easy', xp: 60, points: 120, rewardCents: 150, asset: 'USD', verification: 'Automatic play-time records', withdrawal: 'Withdrawable once the session is verified.' },
    { id: 'q-bounty-ridge', title: 'Gaming Bounty: Ridgeline run', category: 'Gaming Bounties', platform: 'External game bounty board', description: 'Finish the Ridgeline run bounty on the partner game board.', minutes: 90, difficulty: 'Medium', xp: 140, points: 260, rewardCents: 740, asset: 'USD', verification: 'Manual review with a screenshot', withdrawal: 'Withdrawable after manual review.' },
    { id: 'q-creator-reel', title: 'Creator Mission: one gameplay reel', category: 'Creator Missions', platform: 'AIGAMERIA Social', description: 'Publish one short reel of an arena match with the mission tag.', minutes: 40, difficulty: 'Easy', xp: 90, points: 180, rewardCents: 300, asset: 'USD', verification: 'Published link check', withdrawal: 'Withdrawable after the link is verified.' },
    { id: 'q-translate-ui', title: 'Translation Mission: ten UI strings', category: 'Translation Missions', platform: 'Universal Game Translator', description: 'Translate ten game interface strings between two languages.', minutes: 25, difficulty: 'Easy', xp: 50, points: 100, rewardCents: 120, asset: 'USD', verification: 'Reviewer approval', withdrawal: 'Withdrawable after the reviewer approves.' },
    { id: 'q-subtitle-game', title: 'Game Sub Contribution: subtitle pass', category: 'Game Sub Contributions', platform: 'AIGAMERIA Game Sub', description: 'Attach one clear subtitle line to a recorded match.', minutes: 15, difficulty: 'Easy', xp: 40, points: 80, rewardCents: 60, asset: 'USD', verification: 'Automatic transcript check', withdrawal: 'Withdrawable after the transcript check.' },
    { id: 'q-arena-challenge', title: 'Arena Challenge: come back from behind', category: 'Arena Challenges', platform: 'AIGAMERIA Arena', description: 'Win a match after trailing by two points.', minutes: 30, difficulty: 'Hard', xp: 160, points: 320, rewardCents: 600, asset: 'USD', verification: 'Arena match records', withdrawal: 'Withdrawable after the arena verifies the match.' },
    { id: 'q-external-ladder', title: 'External Gaming Opportunity: ladder match', category: 'External Gaming Opportunities', platform: 'Partner ladder', description: 'Join one partner ladder match and report the result.', minutes: 50, difficulty: 'Medium', xp: 110, points: 200, rewardCents: 380, asset: 'USD', verification: 'Partner ladder report', withdrawal: 'Withdrawable after the partner confirms.' },
    { id: 'q-web3-checkin', title: 'Web3 Mission: on-chain check-in', category: 'Web3 Missions', platform: 'AIGAMERIA wallet', description: 'Sign in to the mission desk once with a linked wallet address.', minutes: 5, difficulty: 'Easy', xp: 30, points: 60, rewardCents: 0, asset: 'None — XP and points only', verification: 'Linked address record', withdrawal: 'No money is paid for this mission.' },
    { id: 'q-creator-guide', title: 'Creator Mission: write a starter guide', category: 'Creator Missions', platform: 'AIGAMERIA Social', description: 'Write a five-step starter guide for a game you play.', minutes: 55, difficulty: 'Medium', xp: 130, points: 240, rewardCents: 500, asset: 'USD', verification: 'Editor approval', withdrawal: 'Withdrawable after the editor approves.' },
    { id: 'q-play-streak', title: 'Play & Earn: three-day streak', category: 'Play & Earn', platform: 'AIGAMERIA Arena', description: 'Play on three separate days in a row.', minutes: 30, difficulty: 'Easy', xp: 70, points: 140, rewardCents: 0, asset: 'None — XP and points only', verification: 'Automatic play-time records', withdrawal: 'No money is paid for this mission.' },
    { id: 'q-bounty-compare', title: 'Gaming Bounty: compare two builds', category: 'Gaming Bounties', platform: 'Partner build board', description: 'Test two builds and file one clear comparison note.', minutes: 35, difficulty: 'Medium', xp: 100, points: 200, rewardCents: 0, asset: 'None — XP and points only', verification: 'Manual review', withdrawal: 'No money is paid for this mission.' },
  ];
}

const DEMO_CREATORS = [
  { id: 'creator-1', name: 'Mara Voss', category: 'Arena commentary', audience: 'AIGAMERIA arena players', platforms: ['Arena', 'Social'], followers: 18400 },
  { id: 'creator-2', name: 'Cole Hart', category: 'Game guides', audience: 'New players and builders', platforms: ['Social', 'Game Sub'], followers: 11200 },
  { id: 'creator-3', name: 'Juno Pike', category: 'Creator reels', audience: 'Short-form gaming viewers', platforms: ['Social'], followers: 26800 },
];

const DEMO_SPONSOR_BRANDS = [
  { id: 'brand-1', name: 'Ridgeline Outfitters', industry: 'Outdoor & gaming gear', audience: 'Arena players, 18–34', budgetCents: 500000, category: 'Gaming gear', mark: 'RO' },
  { id: 'brand-2', name: 'Copperline Energy', industry: 'Energy drinks', audience: 'Competitive players', budgetCents: 300000, category: 'Energy drinks', mark: 'CE' },
  { id: 'brand-3', name: 'Northgate Audio', industry: 'Headsets & audio', audience: 'Creator and arena players', budgetCents: 420000, category: 'Audio gear', mark: 'NA' },
];

const DEMO_APPLICATIONS = [
  { id: 'application-1', creatorId: 'creator-1', name: 'Mara Voss', category: 'Arena commentary', amountCents: 26000, months: 2, note: 'Two months of arena commentary with a weekly recap.', status: 'received' },
  { id: 'application-2', creatorId: 'creator-3', name: 'Juno Pike', category: 'Creator reels', amountCents: 34000, months: 3, note: 'Three months of short reels after arena nights.', status: 'received' },
];

function demoMembers(nowMs) {
  const names = [
    ['m1', 1, 'root', 'active'], ['m2', 1, 'root', 'active'], ['m3', 1, 'root', 'inactive'],
    ['m4', 2, 'm1', 'active'], ['m5', 2, 'm1', 'active'], ['m6', 2, 'm2', 'active'],
    ['m7', 2, 'm2', 'inactive'], ['m8', 2, 'm3', 'active'], ['m9', 3, 'm4', 'active'],
    ['m10', 3, 'm4', 'inactive'], ['m11', 3, 'm5', 'active'], ['m12', 3, 'm6', 'active'],
    ['m13', 3, 'm6', 'active'], ['m14', 3, 'm8', 'active'], ['m15', 3, 'm8', 'inactive'],
  ];
  const labels = ['Mara Voss', 'Cole Hart', 'Juno Pike', 'Ada Mercer', 'Silas Reed', 'Nell Draper', 'Otis Kane', 'Wren Hollis', 'Hattie Shaw', 'Ezra Doyle', 'Lena Cross', 'Tate Boone', 'Ivy Marsh', 'Rook Calder', 'Sage Wilder'];
  const rand = mulberry32(0x5eed0f);
  return names.map(([id, level, parentId, status], index) => ({
    id,
    name: labels[index],
    level,
    parentId,
    status,
    joinedAt: iso(nowMs - (300 - index * 17) * DAY),
    volumeCents: Math.round((2000 + rand() * 12000) * (4 - level) / 3) * 10,
  }));
}

function demoPortfolio(nowMs) {
  // Sample positions: both the amounts and the prices are demo figures, and the
  // page says "Sample portfolio" wherever they appear.
  return {
    tokens: [
      { id: 'sample-btc', chain: 'btc', symbol: 'BTC', amount: 0.0142, unitPriceCents: 9025000, usdCents: 1281550, label: 'Sample · Bitcoin' },
      { id: 'sample-eth', chain: 'eth', symbol: 'ETH', amount: 0.21, unitPriceCents: 318000, usdCents: 667800, label: 'Sample · Ethereum' },
      { id: 'sample-sol', chain: 'sol', symbol: 'SOL', amount: 3.4, unitPriceCents: 14850, usdCents: 504900, label: 'Sample · Solana' },
    ],
    nfts: [
      { id: 'sample-nft', name: 'Sample trail badge', chain: 'eth', usdCents: 42000, note: 'Sample NFT position' },
    ],
    staking: [
      { id: 'sample-stake', asset: 'ETH', amount: 0.05, usdCents: 15900, lockedUntil: iso(nowMs + 45 * DAY), note: 'Sample staking position' },
    ],
    vesting: [
      { id: 'sample-vest', asset: 'AIGA', amount: 1200, usdCents: 0, note: 'Sample vesting — no live quote is read for this asset' },
    ],
  };
}

function seedWorkspace(nowMs) {
  const rand = mulberry32(0xa1a6e21a);
  const dayStart = Math.floor(nowMs / DAY) * DAY;
  const at = (daysAgo, hour = 12) => iso(dayStart - daysAgo * DAY + hour * 3_600_000);
  const ledger = [];
  const add = (entry) => ledger.push({ id: uid('tx'), demo: true, ...entry });
  const range = (min, max) => min + Math.floor(rand() * (max - min + 1));

  // A year and a bit of sample history, measured so later weeks are bigger.
  for (let daysAgo = 390; daysAgo >= 8; daysAgo -= 7) {
    const growth = 1 + ((390 - daysAgo) / 390) * 0.6;
    add({ at: at(daysAgo), kind: 'income', source: 'gaming', label: 'Arena rewards — weekly pool', amountCents: Math.round(range(900, 2600) * growth), status: 'confirmed', asset: 'USD' });
    if (daysAgo % 14 === 0) {
      add({ at: at(daysAgo, 15), kind: 'income', source: 'creator', label: 'Creator fund — gameplay reel', amountCents: Math.round(range(1400, 3800) * growth), status: 'confirmed', asset: 'USD' });
    }
    if (daysAgo % 28 === 0) {
      add({ at: at(daysAgo, 9), kind: 'income', source: 'crypto', label: 'Crypto rewards — mission payout', amountCents: Math.round(range(600, 1900) * growth), status: 'confirmed', asset: 'USD' });
      add({ at: at(daysAgo, 16), kind: 'income', source: 'translation', label: 'Translation mission — batch', amountCents: Math.round(range(300, 900) * growth), status: 'confirmed', asset: 'USD' });
    }
    add({ at: at(daysAgo, 18), kind: 'expense', source: 'gaming', label: 'Arena entry fee', amountCents: range(180, 620), status: 'confirmed', asset: 'USD' });
  }
  // Referral commissions, confirmed and one still pending.
  for (let daysAgo = 240; daysAgo >= 10; daysAgo -= 21) {
    add({ at: at(daysAgo, 11), kind: 'commission', source: 'referral', label: 'Referral commission — network', amountCents: range(180, 720), status: 'confirmed', asset: 'USD', memberId: 'm1' });
  }
  add({ at: at(64, 10), kind: 'payout', source: 'wallet', label: 'Payout — previous withdrawal', amountCents: 5000, status: 'confirmed', asset: 'USD' });
  // The last week really has confirmed earnings, so the 7 day chart is not empty.
  add({ at: at(4, 13), kind: 'income', source: 'gaming', label: 'Arena rewards — weekly pool', amountCents: 3200, status: 'confirmed', asset: 'USD' });
  add({ at: at(5, 11), kind: 'income', source: 'creator', label: 'Creator fund — weekly reel', amountCents: 2100, status: 'confirmed', asset: 'USD' });
  // The one pending pair: $74.00 + $51.40 = $125.40 waiting for verification.
  add({ at: at(2, 14), kind: 'income', source: 'gaming', label: 'Gaming bounty — Ridgeline run', amountCents: 7400, status: 'pending', asset: 'USD' });
  add({ at: at(3, 10), kind: 'commission', source: 'referral', label: 'Referral commission — direct', amountCents: 5140, status: 'pending', asset: 'USD', memberId: 'm4' });
  ledger.sort((a, b) => (a.at < b.at ? 1 : -1));

  return {
    id: '',
    demo: true,
    createdAt: iso(nowMs),
    ledger,
    quests: {},
    xp: 180,
    points: 420,
    referrals: { rates: { direct: 0.1, network: 0.03 }, demo: true, members: demoMembers(nowMs) },
    sponsor: {
      profile: null,
      brand: null,
      campaigns: [],
      proposals: [],
      offers: [demoOffer(nowMs)],
      contracts: [],
      applications: DEMO_APPLICATIONS.map((application) => ({ ...application })),
    },
    wallets: [],
    transfers: [],
    advisor: { messages: [] },
  };
}

function demoOffer(nowMs) {
  const start = new Date(nowMs + 14 * DAY);
  const end = new Date(nowMs + 105 * DAY);
  return {
    id: uid('offer'),
    demo: true,
    from: 'Ridgeline Outfitters',
    brand: { name: 'Ridgeline Outfitters', industry: 'Outdoor & gaming gear', mark: 'RO' },
    amountCents: 48000,
    months: 3,
    obligations: ['Two feature streams per month', 'One social post per week'],
    audience: 'AIGAMERIA arena players, 18–34',
    kpi: '250,000 completed views and 1,200 referral visits',
    paymentTerms: 'Monthly, after each milestone is confirmed',
    startDate: start.toISOString().slice(0, 10),
    endDate: end.toISOString().slice(0, 10),
    status: 'offered',
    note: 'A three-month launch for the winter trail line.',
    createdAt: iso(nowMs - 1 * DAY),
  };
}

// ---- derived numbers: every figure below is computed from the ledger ----
function levelOf(xp) {
  const value = Math.max(0, Math.floor(Number(xp) || 0));
  return {
    level: 1 + Math.floor(value / XP_PER_LEVEL),
    xp: value,
    xpIntoLevel: value % XP_PER_LEVEL,
    xpForNext: XP_PER_LEVEL,
  };
}

function ledgerTotals(state) {
  const ledger = state.ledger || [];
  const sum = (list) => list.reduce((total, entry) => total + cents(entry.amountCents), 0);
  const incomeConfirmed = ledger.filter((e) => e.kind === 'income' && e.status === 'confirmed');
  const incomePending = ledger.filter((e) => e.kind === 'income' && e.status === 'pending');
  const commission = ledger.filter((e) => e.kind === 'commission');
  const commPending = commission.filter((e) => e.status === 'pending');
  const commConfirmed = commission.filter((e) => e.status === 'confirmed');
  const commPaid = commission.filter((e) => e.status === 'paid');
  const expenses = ledger.filter((e) => e.kind === 'expense' && e.status === 'confirmed');
  const payouts = ledger.filter((e) => e.kind === 'payout' && e.status === 'confirmed');
  const totalEarnedCents = sum(incomeConfirmed) + sum(commConfirmed) + sum(commPaid);
  const pendingCents = sum(incomePending) + sum(commPending);
  const availableCents = Math.max(0, sum(incomeConfirmed) + sum(commConfirmed) - sum(expenses) - sum(payouts));
  return {
    ledger,
    incomeConfirmed,
    incomePending,
    commission,
    commPending,
    commConfirmed,
    commPaid,
    expenses,
    payouts,
    totalEarnedCents,
    pendingCents,
    availableCents,
    expensesCents: sum(expenses),
    payoutsCents: sum(payouts),
  };
}

function monthlyPerformance(totals, nowMs) {
  const currentKey = monthKey(iso(nowMs));
  const previousKey = previousMonthKey(nowMs);
  const earnedIn = (key) =>
    totals.ledger
      .filter((e) => monthKey(e.at) === key)
      .filter((e) => (e.kind === 'income' && e.status === 'confirmed') || (e.kind === 'commission' && (e.status === 'confirmed' || e.status === 'paid')))
      .reduce((total, entry) => total + cents(entry.amountCents), 0);
  const currentCents = earnedIn(currentKey);
  const previousCents = earnedIn(previousKey);
  return {
    month: currentKey,
    previousMonth: previousKey,
    currentCents,
    previousCents,
    changePct: previousCents > 0 ? Math.round(((currentCents - previousCents) / previousCents) * 1000) / 10 : null,
  };
}

function incomeSources(totals) {
  const bySource = new Map();
  for (const entry of totals.ledger) {
    const counted =
      (entry.kind === 'income' && entry.status === 'confirmed') ||
      (entry.kind === 'commission' && (entry.status === 'confirmed' || entry.status === 'paid'));
    if (!counted) continue;
    const source = SOURCE_LABELS[entry.source] ? entry.source : 'gaming';
    bySource.set(source, (bySource.get(source) || 0) + cents(entry.amountCents));
  }
  const total = [...bySource.values()].reduce((sum, value) => sum + value, 0);
  return [...bySource.entries()]
    .map(([source, value]) => ({
      source,
      label: SOURCE_LABELS[source],
      cents: value,
      share: total > 0 ? Math.round((value / total) * 1000) / 10 : 0,
    }))
    .filter((row) => row.cents > 0)
    .sort((a, b) => b.cents - a.cents);
}

function publicEntry(entry) {
  return {
    id: entry.id,
    at: entry.at,
    kind: entry.kind,
    source: entry.source,
    sourceLabel: SOURCE_LABELS[entry.source] || entry.source,
    label: entry.label,
    amountCents: cents(entry.amountCents),
    status: entry.status,
    asset: entry.asset || 'USD',
    ref: entry.ref || null,
    memberId: entry.memberId || null,
  };
}

function questsView(state, nowMs) {
  const catalogue = demoQuests();
  const progress = levelOf(state.xp);
  const completed = Object.values(state.quests || {}).filter((status) => status === 'completed').length;
  const badges = [];
  if (completed >= 1) badges.push({ id: 'first-trail', name: 'First Trail', note: 'Completed your first mission' });
  if (progress.level >= 2) badges.push({ id: 'level-two', name: 'Trail Guide II', note: 'Reached level 2' });
  if (completed >= 3) badges.push({ id: 'trailblazer', name: 'Trailblazer', note: 'Completed three missions' });
  const achievements = [
    { id: 'first-trail', name: 'First Trail', earned: completed >= 1, note: 'Complete one mission' },
    { id: 'level-two', name: 'Trail Guide II', earned: progress.level >= 2, note: 'Reach level 2' },
    { id: 'trailblazer', name: 'Trailblazer', earned: completed >= 3, note: 'Complete three missions' },
  ];
  const quests = catalogue.map((quest) => {
    const status = (state.quests || {})[quest.id] || 'available';
    return { ...quest, status, demo: true };
  });
  const questMoney = (state.ledger || []).filter((entry) => entry.kind === 'income' && entry.source === 'quest');
  const pendingRewardsCents = questMoney.filter((entry) => entry.status === 'pending').reduce((sum, entry) => sum + cents(entry.amountCents), 0);
  const confirmedRewardsCents = questMoney.filter((entry) => entry.status === 'confirmed').reduce((sum, entry) => sum + cents(entry.amountCents), 0);
  return {
    demo: true,
    categories: QUEST_CATEGORIES,
    quests,
    progress: {
      ...progress,
      points: Math.max(0, Math.floor(Number(state.points) || 0)),
      badges,
      achievements,
      completed,
      pendingRewardsCents,
      confirmedRewardsCents,
    },
    asOf: iso(nowMs),
  };
}

function questById(id) {
  return demoQuests().find((quest) => quest.id === id) || null;
}

function referralView(state) {
  const members = state.referrals?.members || [];
  const totals = ledgerTotals(state);
  const direct = members.filter((member) => member.level === 1).length;
  const active = members.filter((member) => member.status === 'active').length;
  const networkRevenueCents = members.reduce((sum, member) => sum + cents(member.volumeCents), 0);
  const sum = (list) => list.reduce((total, entry) => total + cents(entry.amountCents), 0);
  const pendingCents = sum(totals.commPending);
  const confirmedCents = sum(totals.commConfirmed);
  const paidCents = sum(totals.commPaid);
  const history = totals.commission
    .slice()
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, 40)
    .map(publicEntry);
  return {
    demo: true,
    rates: state.referrals?.rates || { direct: 0, network: 0 },
    dashboard: {
      directReferrals: direct,
      totalMembers: members.length,
      activeMembers: active,
      networkRevenueCents,
      commission: {
        lifetimeCents: pendingCents + confirmedCents + paidCents,
        pendingCents,
        confirmedCents,
        paidCents,
      },
    },
    tree: { root: 'You', members },
    history,
  };
}

function seriesValue(entry, series) {
  const confirmedIncome = entry.kind === 'income' && entry.status === 'confirmed';
  const commission = entry.kind === 'commission' && (entry.status === 'confirmed' || entry.status === 'paid');
  const expense = entry.kind === 'expense' && entry.status === 'confirmed';
  const amount = cents(entry.amountCents);
  switch (series) {
    case 'gross':
      return (confirmedIncome ? amount : 0) + (commission ? amount : 0);
    case 'expenses':
      return expense ? amount : 0;
    case 'net':
      return ((confirmedIncome ? amount : 0) + (commission ? amount : 0)) - (expense ? amount : 0);
    case 'referral':
      return commission ? amount : 0;
    case 'gaming':
      return confirmedIncome && entry.source === 'gaming' ? amount : 0;
    case 'crypto':
      return confirmedIncome && entry.source === 'crypto' ? amount : 0;
    case 'creator':
      return confirmedIncome && entry.source === 'creator' ? amount : 0;
    default:
      return 0;
  }
}

function buildSeries(state, options, nowMs) {
  const wanted = SERIES_KEYS.includes(options.series) ? options.series : 'gross';
  const range = options.range === 'custom' ? 'custom' : Object.prototype.hasOwnProperty.call(RANGE_DAYS, options.range) ? options.range : '30d';
  const ledger = state.ledger || [];
  let startMs;
  let endMs = nowMs;
  if (range === 'custom') {
    const fromMs = Date.parse(String(options.from || ''));
    const toMs = Date.parse(String(options.to || ''));
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) {
      return { error: 'A custom range needs a valid from date and to date.' };
    }
    if (toMs < fromMs) return { error: 'The end of the range must come after its start.' };
    if (toMs - fromMs > 6 * 365 * DAY) return { error: 'A custom range can span at most six years.' };
    startMs = fromMs;
    endMs = Math.min(toMs, nowMs);
    if (endMs <= startMs) return { error: 'The custom range ends before it starts.' };
  } else if (RANGE_DAYS[range] == null) {
    const first = ledger.reduce((min, entry) => Math.min(min, Date.parse(entry.at)), nowMs);
    startMs = Math.max(Math.min(first, nowMs - 30 * DAY), nowMs - 1095 * DAY);
  } else {
    startMs = nowMs - RANGE_DAYS[range] * DAY;
  }

  const spanDays = Math.max(1, Math.round((endMs - startMs) / DAY));
  const bucket = spanDays <= 31 ? 'day' : spanDays <= 182 ? 'week' : 'month';
  const points = [];

  if (bucket === 'month') {
    const first = new Date(startMs);
    let year = first.getUTCFullYear();
    let month = first.getUTCMonth();
    const limit = new Date(endMs);
    for (let guard = 0; guard < 120; guard += 1) {
      const at = Date.UTC(year, month, 1);
      if (at > endMs) break;
      points.push({ at: Date.UTC(year, month + 1, 1) - 1, key: `${year}-${String(month + 1).padStart(2, '0')}`, label: `${year}-${String(month + 1).padStart(2, '0')}`, cents: 0 });
      month += 1;
      if (month > 11) {
        month = 0;
        year += 1;
      }
      if (year > limit.getUTCFullYear() + 1) break;
    }
  } else {
    const step = bucket === 'week' ? 7 : 1;
    const startDay = Math.floor(startMs / DAY) * DAY;
    for (let cursor = startDay, guard = 0; cursor <= endMs && guard < 400; cursor += step * DAY, guard += 1) {
      const key = iso(cursor).slice(0, 10);
      points.push({ at: cursor, key, label: key, cents: 0 });
    }
  }
  if (!points.length) {
    points.push({ at: startMs, key: iso(startMs).slice(0, 10), label: iso(startMs).slice(0, 10), cents: 0 });
  }

  const indexOf = (timeMs) => {
    if (bucket === 'month') {
      const key = monthKey(iso(timeMs));
      return points.findIndex((point) => point.key === key);
    }
    const step = bucket === 'week' ? 7 : 1;
    const startDay = Math.floor(startMs / DAY) * DAY;
    const day = Math.floor(timeMs / DAY) * DAY;
    const index = Math.floor((day - startDay) / (step * DAY));
    return index >= 0 && index < points.length ? index : -1;
  };

  for (const entry of ledger) {
    const timeMs = Date.parse(entry.at);
    if (!Number.isFinite(timeMs) || timeMs < startMs || timeMs > endMs) continue;
    const value = seriesValue(entry, wanted);
    if (!value) continue;
    const index = indexOf(timeMs);
    if (index >= 0) points[index].cents += value;
  }

  return {
    demo: true,
    range,
    series: wanted,
    seriesLabel: SERIES_LABELS[wanted],
    bucket,
    from: iso(startMs),
    to: iso(endMs),
    points: points.map((point) => ({ t: iso(point.at), label: point.label, cents: point.cents })),
    totalCents: points.reduce((sum, point) => sum + point.cents, 0),
    asOf: iso(nowMs),
  };
}

// ---- the Frontier Guide: answers built from the ledger, never a made-up figure ----
function recommendationList(state, nowMs) {
  const totals = ledgerTotals(state);
  const sources = incomeSources(totals);
  const out = [];
  if (totals.pendingCents > 0) {
    out.push({
      id: 'verify-pending',
      title: 'Confirm your pending earnings',
      summary: `${money(totals.pendingCents)} is waiting for verification, so it cannot be withdrawn yet.`,
      why: 'Pending entries count as earnings only after their source verifies them.',
      expectedMinutes: 5,
      potentialGrossCents: totals.pendingCents,
      estimatedNetCents: totals.pendingCents,
      requiredInvestmentCents: 0,
      feesCents: 0,
      risk: 'Low',
      riskNote: 'No new money is put in; the work is checking what is already pending.',
      verification: 'Read from your ledger: the pending entries are listed under Earnings.',
      source: 'Your ledger',
      nextAction: { label: 'Review pending transactions', view: 'earnings', action: 'pending' },
      estimate: true,
      guaranteed: false,
    });
  }
  if (sources.length) {
    const top = sources[0];
    const since = nowMs - 30 * DAY;
    const last30 = totals.ledger
      .filter((entry) => entry.kind === 'income' && entry.status === 'confirmed' && entry.source === top.source && Date.parse(entry.at) >= since)
      .reduce((sum, entry) => sum + cents(entry.amountCents), 0);
    if (last30 > 0) {
      out.push({
        id: `grow-${top.source}`,
        title: `Grow your strongest source: ${top.label}`,
        summary: `${top.label} brought ${money(top.cents)} in total (${top.share}% of your earned income). The last 30 days added ${money(last30)}.`,
        why: 'This is the source you already earn from, so one more step there is the shortest path.',
        expectedMinutes: 90,
        potentialGrossCents: last30,
        estimatedNetCents: last30,
        requiredInvestmentCents: 0,
        feesCents: 0,
        risk: 'Low',
        riskNote: 'Estimated from your last 30 days; a slow month can earn less.',
        verification: 'Read from your ledger: confirmed income from this source over the last 30 days.',
        source: 'Your ledger',
        nextAction: { label: `Open ${top.label.toLowerCase()} earnings`, view: 'earnings', action: 'source' },
        estimate: true,
        guaranteed: false,
      });
    }
  }
  const quest = demoQuests()
    .filter((item) => !((state.quests || {})[item.id] === 'completed'))
    .filter((item) => item.rewardCents > 0)
    .sort((a, b) => b.rewardCents / b.minutes - a.rewardCents / a.minutes)[0];
  if (quest) {
    out.push({
      id: `quest-${quest.id}`,
      title: `Try the quest: ${quest.title}`,
      summary: `${quest.rewardCents > 0 ? `${money(quest.rewardCents)} reward` : 'XP and points only'} · about ${quest.minutes} minutes · ${quest.difficulty} difficulty.`,
      why: `It pays ${money(quest.rewardCents)} for about ${quest.minutes} minutes, the best reward per minute in the demo quest catalogue.`,
      expectedMinutes: quest.minutes,
      potentialGrossCents: quest.rewardCents,
      estimatedNetCents: quest.rewardCents,
      requiredInvestmentCents: 0,
      feesCents: 0,
      risk: quest.difficulty === 'Hard' ? 'Medium' : 'Low',
      riskNote: 'The reward is paid only when the mission is verified.',
      verification: `Sample quest estimate — verification: ${quest.verification}.`,
      source: `Demo quest catalogue · ${quest.platform}`,
      nextAction: { label: 'Open the quest', view: 'gaming', action: 'quest', id: quest.id },
      estimate: true,
      guaranteed: false,
    });
  }
  if (totals.expensesCents > 0) {
    out.push({
      id: 'watch-expenses',
      title: 'Watch your expenses',
      summary: `${money(totals.expensesCents)} in confirmed expenses has been recorded against your earnings.`,
      why: 'Expenses lower what is available to withdraw; reviewing them keeps the net figure honest.',
      expectedMinutes: 10,
      potentialGrossCents: totals.expensesCents,
      estimatedNetCents: totals.expensesCents,
      requiredInvestmentCents: 0,
      feesCents: 0,
      risk: 'Low',
      riskNote: 'This is money already spent, not a forecast.',
      verification: 'Read from your ledger: confirmed expense entries.',
      source: 'Your ledger',
      nextAction: { label: 'Open income history', view: 'earnings', action: 'history' },
      estimate: true,
      guaranteed: false,
    });
  }
  return out;
}

function advisorGreeting(state, nowMs) {
  const totals = ledgerTotals(state);
  const perf = monthlyPerformance(totals, nowMs);
  const parts = [
    `Your verified earnings stand at ${money(totals.totalEarnedCents)}.`,
    `${money(totals.availableCents)} is available to withdraw now.`,
    totals.pendingCents > 0 ? `${money(totals.pendingCents)} is waiting for verification.` : 'Nothing is waiting for verification.',
    perf.changePct == null
      ? 'There is no previous month to compare with yet.'
      : `This month is ${perf.changePct >= 0 ? 'up' : 'down'} ${Math.abs(perf.changePct)}% against last month.`,
  ];
  return `${parts.join(' ')} These figures come from ${state.demo ? 'your sample ledger' : 'your ledger'}. Ask me about pending earnings, your income sources, referrals or the wallet.`;
}

function answerQuestion(state, question, nowMs) {
  const text = String(question || '').toLowerCase();
  const totals = ledgerTotals(state);
  const perf = monthlyPerformance(totals, nowMs);
  const sources = incomeSources(totals);
  const referrals = referralView(state);
  const demoNote = state.demo ? ' (These figures come from your sample ledger.)' : '';
  if (!text.trim()) {
    return { reply: 'Ask me one question about your earnings, your wallet or your referral network.', demo: state.demo };
  }
  if (/pending|verify|waiting|confirm/.test(text)) {
    const pendingEntries = totals.ledger.filter((entry) => (entry.kind === 'income' || entry.kind === 'commission') && entry.status === 'pending');
    if (!pendingEntries.length) return { reply: `Nothing is pending right now: ${money(totals.availableCents)} is available to withdraw.${demoNote}`, demo: state.demo };
    return {
      reply: `${money(totals.pendingCents)} is pending across ${pendingEntries.length} ${pendingEntries.length === 1 ? 'entry' : 'entries'}: ${pendingEntries.map((entry) => `${entry.label} (${money(entry.amountCents)})`).join(', ')}. It becomes available once its source verifies it.${demoNote}`,
      demo: state.demo,
    };
  }
  if (/referral|network|commission|member/.test(text)) {
    const c = referrals.dashboard.commission;
    return {
      reply: `Your network has ${referrals.dashboard.totalMembers} members (${referrals.dashboard.activeMembers} active, ${referrals.dashboard.directReferrals} direct). Commission so far: ${money(c.pendingCents)} pending, ${money(c.confirmedCents)} confirmed and ${money(c.paidCents)} paid.${demoNote}`,
      demo: state.demo,
    };
  }
  if (/wallet|crypto|coin|token|transfer/.test(text)) {
    return {
      reply: `The wallet holds a sample portfolio until a wallet service is read; nothing in the wallet is mixed with your ledger. Your ledger also has ${money(totals.expensesCents)} in expenses and ${money(totals.payoutsCents)} in confirmed payouts.${demoNote}`,
      demo: state.demo,
    };
  }
  if (/expense|fee|cost|spend/.test(text)) {
    return {
      reply: `Confirmed expenses are ${money(totals.expensesCents)}. They are already subtracted from the ${money(totals.availableCents)} that is available to withdraw.${demoNote}`,
      demo: state.demo,
    };
  }
  if (/source|where|come from|which/.test(text)) {
    if (!sources.length) return { reply: `No confirmed income has been recorded yet.${demoNote}`, demo: state.demo };
    return {
      reply: `Your confirmed income comes from: ${sources.map((row) => `${row.label} ${money(row.cents)} (${row.share}%)`).join(', ')}.${demoNote}`,
      demo: state.demo,
    };
  }
  if (/earn|more|opportunit|grow|quest|recommend|next/.test(text)) {
    const top = recommendationList(state, nowMs)[0];
    if (!top) return { reply: `There is no recommendation yet: record some income first.${demoNote}`, demo: state.demo };
    return {
      reply: `My next suggestion: ${top.title}. ${top.summary} Potential gross ${money(top.potentialGrossCents)}, estimated net ${money(top.estimatedNetCents)}, about ${top.expectedMinutes} minutes. This is an estimate, not a guarantee.${demoNote}`,
      demo: state.demo,
      recommendation: top,
    };
  }
  return {
    reply: `Your verified earnings are ${money(totals.totalEarnedCents)}. ${money(totals.availableCents)} is available to withdraw, ${money(totals.pendingCents)} is pending, and ${money(totals.expensesCents)} went to expenses.${perf.changePct == null ? '' : ` This month is ${perf.changePct >= 0 ? 'up' : 'down'} ${Math.abs(perf.changePct)}% against last month.`}${demoNote}`,
    demo: state.demo,
  };
}

// ---- wallets: read live when a session and a service exist, sample otherwise ----
async function readLiveWallet(ctx, token) {
  if (!token) return { source: 'unavailable', reason: 'No account session was found on this browser.', wallets: [] };
  if (!ctx.walletUrl) return { source: 'unavailable', reason: 'No wallet service is configured for this workspace.', wallets: [] };
  try {
    const answer = await ctx.fetch(`${ctx.walletUrl}?token=${encodeURIComponent(token)}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(ctx.timeoutMs),
    });
    if (!answer.ok) throw new Error(`the wallet service answered ${answer.status}`);
    const body = await answer.json();
    const wallet = body && body.wallet ? body.wallet : null;
    if (!wallet) return { source: 'unavailable', reason: 'The wallet service returned no wallet for this account.', wallets: [] };
    return {
      source: 'live',
      wallets: [
        {
          id: 'live-wallet',
          chain: wallet.chain,
          address: wallet.address,
          label: wallet.label || '',
          usdCents: Number.isFinite(Number(wallet.usd)) ? Math.round(Number(wallet.usd) * 100) : null,
          usdReason: wallet.usd == null ? String(wallet.usdReason || wallet.reason || 'The wallet service read no dollar value.') : null,
          live: true,
        },
      ],
    };
  } catch (error) {
    const reason = error && error.name === 'TimeoutError' ? 'The wallet service did not answer in time.' : String((error && error.message) || 'The wallet service did not answer.');
    return { source: 'unavailable', reason, wallets: [] };
  }
}

function chainOfAddress(address) {
  const text = String(address || '');
  if (/^0x[0-9a-fA-F]{40}$/.test(text)) return 'eth';
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(text)) return 'trx';
  if (/^(?:bc1|[13])/.test(text)) return 'btc';
  return 'sol';
}

function shortAddress(address) {
  const text = String(address || '');
  return text.length > 14 ? `${text.slice(0, 6)}…${text.slice(-4)}` : text;
}

// ---- the service ----
export function createEconomy(options = {}) {
  const ctx = {
    dataDir: path.resolve(options.dataDir || process.env.DATA_DIR || path.join(process.cwd(), 'data')),
    walletUrl: options.walletUrl !== undefined ? options.walletUrl : process.env.ECONOMY_WALLET_URL || '',
    timeoutMs: Number(options.timeoutMs || process.env.ECONOMY_WALLET_TIMEOUT_MS || 1200),
    now: options.now || (() => Date.now()),
    fetch: (url, init) => (options.fetch || globalThis.fetch)(url, init),
    cache: new Map(),
  };
  const dir = path.join(ctx.dataDir, 'economy');
  const fileFor = (workspace) => path.join(dir, `${workspace}.json`);

  function workspaceId(searchParams, headers) {
    const raw = String((headers && (headers['x-economy-workspace'] || headers['X-Economy-Workspace'])) || (searchParams && searchParams.get('workspace')) || 'local-economy')
      .trim()
      .toLowerCase();
    return WORKSPACE_RE.test(raw) ? raw : null;
  }

  async function load(id) {
    if (ctx.cache.has(id)) return ctx.cache.get(id);
    const stored = await readJson(fileFor(id), null);
    if (stored && stored.ledger) {
      stored.id = id;
      stored.quests = stored.quests || {};
      stored.wallets = stored.wallets || [];
      stored.transfers = stored.transfers || [];
      stored.advisor = stored.advisor || { messages: [] };
      stored.referrals = stored.referrals || { rates: { direct: 0, network: 0 }, demo: true, members: [] };
      stored.sponsor = stored.sponsor || { profile: null, brand: null, campaigns: [], proposals: [], offers: [], contracts: [], applications: [] };
      ctx.cache.set(id, stored);
      return stored;
    }
    const fresh = seedWorkspace(ctx.now());
    fresh.id = id;
    ctx.cache.set(id, fresh);
    await ensureDir(dir);
    await writeJsonAtomic(fileFor(id), fresh);
    return fresh;
  }

  async function save(state) {
    await writeJsonAtomic(fileFor(state.id), state);
    return state;
  }

  function ok(status, body) {
    return { status, body };
  }

  function fail(status, error) {
    return { status, body: { error } };
  }

  async function summary(state, headers, nowMs) {
    const totals = ledgerTotals(state);
    const perf = monthlyPerformance(totals, nowMs);
    const sources = incomeSources(totals);
    const referrals = referralView(state);
    const quests = questsView(state, nowMs);
    const insights = recommendationList(state, nowMs);
    const token = String((headers && (headers['x-aigameria-token'] || headers['authorization'] || '')) || '').replace(/^Bearer\s+/i, '');
    const live = await readLiveWallet(ctx, token);
    const portfolio = demoPortfolio(nowMs);
    const liveTotal = live.wallets.reduce((sum, wallet) => sum + (Number.isFinite(wallet.usdCents) ? wallet.usdCents : 0), 0);
    const sampleTotal = portfolio.tokens.reduce((sum, tokenRow) => sum + tokenRow.usdCents, 0) + portfolio.nfts.reduce((sum, nft) => sum + nft.usdCents, 0) + portfolio.staking.reduce((sum, row) => sum + row.usdCents, 0) + portfolio.vesting.reduce((sum, row) => sum + row.usdCents, 0);
    const crypto =
      live.source === 'live'
        ? { source: 'live', totalUsdCents: liveTotal, reason: null, assets: live.wallets }
        : { source: 'sample', totalUsdCents: sampleTotal, reason: live.reason, assets: portfolio.tokens, sample: true };
    const recent = totals.ledger.slice().sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 6).map(publicEntry);
    return {
      workspace: state.id,
      demo: Boolean(state.demo),
      asOf: iso(nowMs),
      totals: {
        totalEarnedCents: totals.totalEarnedCents,
        availableCents: totals.availableCents,
        pendingCents: totals.pendingCents,
        expensesCents: totals.expensesCents,
        payoutsCents: totals.payoutsCents,
        monthlyPerformance: perf,
      },
      sources,
      crypto,
      referral: {
        directReferrals: referrals.dashboard.directReferrals,
        totalMembers: referrals.dashboard.totalMembers,
        activeMembers: referrals.dashboard.activeMembers,
        networkRevenueCents: referrals.dashboard.networkRevenueCents,
        commission: referrals.dashboard.commission,
      },
      quests: {
        active: quests.quests.filter((quest) => quest.status === 'active').slice(0, 4),
        available: quests.quests.filter((quest) => quest.status === 'available').length,
        progress: quests.progress,
      },
      recommendation: insights[0] || null,
      recent,
    };
  }

  async function handle(method, pathname, searchParams, body, headers) {
    const query = searchParams || new URLSearchParams();
    const id = workspaceId(query, headers);
    if (!id) return fail(400, 'The workspace id must be 3 to 40 lowercase letters, digits or hyphens.');
    const route = pathname.replace(/^\/api\/economy\/?/, '').replace(/\/+$/, '');
    const nowMs = ctx.now();
    const state = await load(id);
    const demo = Boolean(state.demo);

    // ---- summary ----
    if (method === 'GET' && route === 'summary') {
      return ok(200, await summary(state, headers, nowMs));
    }

    // ---- series for the chart ----
    if (method === 'GET' && route === 'series') {
      const built = buildSeries(state, { range: query.get('range') || '30d', series: query.get('series') || 'gross', from: query.get('from') || '', to: query.get('to') || '' }, nowMs);
      if (built.error) return fail(422, built.error);
      return ok(200, built);
    }

    // ---- the full ledger and its reports ----
    if (method === 'GET' && route === 'ledger') {
      const totals = ledgerTotals(state);
      const rows = totals.ledger.slice().sort((a, b) => (a.at < b.at ? 1 : -1)).map(publicEntry);
      return ok(200, {
        demo,
        asOf: iso(nowMs),
        totals: {
          totalEarnedCents: totals.totalEarnedCents,
          availableCents: totals.availableCents,
          pendingCents: totals.pendingCents,
          expensesCents: totals.expensesCents,
          payoutsCents: totals.payoutsCents,
        },
        entries: rows,
      });
    }

    if (method === 'GET' && route === 'reports') {
      const totals = ledgerTotals(state);
      const dayStart = Math.floor(nowMs / DAY) * DAY;
      const weekStart = dayStart - 6 * DAY;
      const monthStart = nowMs - 30 * DAY;
      const inWindow = (since) =>
        totals.ledger
          .filter((entry) => Date.parse(entry.at) >= since)
          .filter((entry) => (entry.kind === 'income' && entry.status === 'confirmed') || (entry.kind === 'commission' && (entry.status === 'confirmed' || entry.status === 'paid')) || entry.kind === 'expense')
          .reduce((acc, entry) => {
            if (entry.kind === 'expense') acc.expensesCents += cents(entry.amountCents);
            else acc.grossCents += cents(entry.amountCents);
            acc.netCents = acc.grossCents - acc.expensesCents;
            return acc;
          }, { grossCents: 0, expensesCents: 0, netCents: 0 });
      return ok(200, {
        demo,
        asOf: iso(nowMs),
        reports: [
          { id: 'weekly', title: 'This week', from: iso(weekStart), to: iso(nowMs), ...inWindow(weekStart) },
          { id: 'monthly', title: 'Last 30 days', from: iso(monthStart), to: iso(nowMs), ...inWindow(monthStart) },
          { id: 'lifetime', title: 'Lifetime', from: totals.ledger.length ? totals.ledger[totals.ledger.length - 1].at : iso(nowMs), to: iso(nowMs), grossCents: totals.totalEarnedCents, expensesCents: totals.expensesCents, netCents: totals.totalEarnedCents - totals.expensesCents },
        ],
        sources: incomeSources(totals),
      });
    }

    // ---- quests and XP ----
    if (method === 'GET' && route === 'quests') {
      return ok(200, questsView(state, nowMs));
    }

    const questMatch = route.match(/^quests\/([a-z0-9-]+)\/(accept|complete)$/);
    if (method === 'POST' && questMatch) {
      const quest = questById(questMatch[1]);
      if (!quest) return fail(404, 'That quest is not in the quest catalogue.');
      const action = questMatch[2];
      const current = state.quests[quest.id] || 'available';
      if (action === 'accept') {
        if (current === 'completed') return fail(409, 'This quest is already completed.');
        if (current === 'active') return ok(200, { quest: { ...quest, status: 'active', demo: true }, progress: questsView(state, nowMs).progress, demo });
        state.quests[quest.id] = 'active';
        await save(state);
        return ok(200, { quest: { ...quest, status: 'active', demo: true }, progress: questsView(state, nowMs).progress, demo });
      }
      if (current !== 'active') return fail(409, 'Accept the quest before marking it complete.');
      const before = levelOf(state.xp);
      state.quests[quest.id] = 'completed';
      state.xp = Math.max(0, Number(state.xp) || 0) + quest.xp;
      state.points = Math.max(0, Number(state.points) || 0) + quest.points;
      let entry = null;
      if (quest.rewardCents > 0) {
        const reward = {
          id: uid('tx'),
          at: iso(nowMs),
          kind: 'income',
          source: 'quest',
          label: `Quest reward — ${quest.title}`,
          amountCents: quest.rewardCents,
          status: 'pending',
          asset: 'USD',
          demo: true,
        };
        state.ledger.unshift(reward);
        entry = publicEntry(reward);
      }
      await save(state);
      const view = questsView(state, nowMs);
      return ok(200, {
        quest: { ...quest, status: 'completed', demo: true },
        progress: view.progress,
        entry,
        levelUp: view.progress.level > before.level ? { from: before.level, to: view.progress.level } : null,
        rewardNote: quest.rewardCents > 0 ? `${money(quest.rewardCents)} was added to pending earnings until it is verified.` : 'No money is paid for this quest; XP and points were added.',
        demo,
      });
    }

    // ---- referrals ----
    if (method === 'GET' && route === 'referrals') {
      return ok(200, { ...referralView(state), asOf: iso(nowMs) });
    }

    // ---- advisor ----
    if (method === 'GET' && route === 'advisor') {
      const insights = recommendationList(state, nowMs);
      const stored = (state.advisor && state.advisor.messages) || [];
      const messages = stored.length
        ? stored
        : [{ id: uid('msg'), role: 'guide', text: advisorGreeting(state, nowMs), at: iso(nowMs), demo }];
      return ok(200, {
        demo,
        asOf: iso(nowMs),
        messages,
        insights,
        suggestions: [
          'Where did my income come from?',
          'What is pending right now?',
          'How can I earn more this week?',
          'How is my referral network doing?',
        ],
      });
    }

    if (method === 'POST' && route === 'advisor/ask') {
      const question = String((body && body.question) || '').trim().slice(0, 400);
      if (!question) return fail(422, 'Ask the guide a question first.');
      const answer = answerQuestion(state, question, nowMs);
      const stored = state.advisor && Array.isArray(state.advisor.messages) ? state.advisor.messages : [];
      if (!stored.length) stored.push({ id: uid('msg'), role: 'guide', text: advisorGreeting(state, nowMs), at: iso(nowMs), demo });
      stored.push({ id: uid('msg'), role: 'user', text: question, at: iso(nowMs) });
      stored.push({ id: uid('msg'), role: 'guide', text: answer.reply, at: iso(nowMs), demo: true, recommendation: answer.recommendation || null });
      state.advisor = { messages: stored.slice(-40) };
      await save(state);
      return ok(200, { ...answer, messages: state.advisor.messages });
    }

    // ---- wallet ----
    if (method === 'GET' && route === 'wallet') {
      return ok(200, await walletView(state, headers, nowMs));
    }

    if (method === 'POST' && route === 'wallet/link') {
      const address = String((body && body.address) || '').trim();
      if (address.length < 16 || address.length > 120) return fail(422, 'That is not a wallet address.');
      const chain = String((body && body.chain) || '').toLowerCase() || chainOfAddress(address);
      const network = NETWORKS[chain];
      if (!network) return fail(422, 'The network must be btc, eth, sol or trx.');
      if (!network.pattern.test(address)) return fail(422, `That is not a ${network.name} address.`);
      if (state.wallets.some((wallet) => wallet.address === address)) return fail(409, 'That wallet is already linked to this workspace.');
      const record = {
        id: uid('wallet'),
        chain,
        address,
        label: String((body && body.label) || '').trim().slice(0, 40) || `${network.symbol} wallet`,
        selfCustody: Boolean(body && body.selfCustody),
        createdAt: iso(nowMs),
        demo: true,
      };
      state.wallets.push(record);
      await save(state);
      return ok(201, { wallet: record, note: 'Only the address is kept here; no private key or seed phrase reaches the server.', demo });
    }

    const walletDelete = route.match(/^wallet\/([a-z0-9_-]+)$/);
    if (method === 'DELETE' && walletDelete) {
      const before = state.wallets.length;
      state.wallets = state.wallets.filter((wallet) => wallet.id !== walletDelete[1]);
      if (state.wallets.length === before) return fail(404, 'That wallet is not linked to this workspace.');
      await save(state);
      return ok(200, { removed: true });
    }

    if (method === 'POST' && route === 'wallet/estimate') {
      const chain = String((body && body.chain) || '').toLowerCase() || 'btc';
      const network = NETWORKS[chain];
      if (!network) return fail(422, 'The network must be btc, eth, sol or trx.');
      const amountCents = cents(body && body.amountCents);
      if (amountCents <= 0) return fail(422, 'Enter an amount above zero.');
      return ok(200, {
        chain,
        symbol: network.symbol,
        amountCents,
        feeCents: network.feeCents,
        finalCents: amountCents + network.feeCents,
        source: 'sample',
        note: 'Sample network fee — not a live quote.',
        demo,
      });
    }

    if (method === 'POST' && route === 'wallet/transfer') {
      const input = body || {};
      if (input.confirm !== true) return fail(422, 'Confirm the transfer before it is recorded.');
      const chain = String(input.chain || '').toLowerCase();
      const network = NETWORKS[chain];
      if (!network) return fail(422, 'The network must be btc, eth, sol or trx.');
      const address = String(input.address || '').trim();
      if (!network.pattern.test(address)) return fail(422, `That is not a ${network.name} address.`);
      const amountCents = cents(input.amountCents);
      if (amountCents <= 0) return fail(422, 'Enter an amount above zero.');
      const totals = ledgerTotals(state);
      const finalCents = amountCents + network.feeCents;
      if (finalCents > totals.availableCents) {
        return fail(409, `Not enough available balance: ${money(totals.availableCents)} is available and the transfer with its fee is ${money(finalCents)}.`);
      }
      const transfer = {
        id: uid('transfer'),
        at: iso(nowMs),
        chain,
        symbol: network.symbol,
        asset: String(input.asset || network.symbol).slice(0, 12),
        fromId: String(input.fromId || 'ledger'),
        address,
        amountCents,
        feeCents: network.feeCents,
        finalCents,
        status: 'recorded',
        broadcast: false,
        note: 'Recorded in your ledger. AIGAMERIA holds no key and broadcasts nothing on-chain.',
        demo: true,
      };
      state.transfers.unshift(transfer);
      const entry = {
        id: uid('tx'),
        at: iso(nowMs),
        kind: 'payout',
        source: 'wallet',
        label: `Transfer request to ${shortAddress(address)} (${network.symbol})`,
        amountCents: finalCents,
        status: 'pending',
        asset: 'USD',
        ref: transfer.id,
        demo: true,
      };
      state.ledger.unshift(entry);
      await save(state);
      return ok(201, {
        transfer,
        entry: publicEntry(entry),
        availableCents: ledgerTotals(state).availableCents,
        note: 'The transfer request is recorded in your ledger. Nothing was broadcast on-chain and no tx hash exists.',
        demo,
      });
    }

    // ---- sponsor business management ----
    if (method === 'GET' && route === 'sponsors') {
      return ok(200, sponsorView(state, nowMs));
    }

    if (method === 'POST' && route === 'sponsors/profile') {
      const input = body || {};
      const role = input.role === 'brand' ? 'brand' : input.role === 'creator' ? 'creator' : null;
      if (!role) return fail(422, 'Choose whether you are a creator or a brand.');
      const name = String(input.name || '').trim().slice(0, 60);
      if (name.length < 2) return fail(422, 'Enter your name or brand name.');
      const profile = {
        role,
        name,
        category: String(input.category || '').trim().slice(0, 60),
        audience: String(input.audience || '').trim().slice(0, 80),
        platforms: String(input.platforms || '').trim().slice(0, 80),
        contact: String(input.contact || '').trim().slice(0, 80),
        createdAt: iso(nowMs),
        demo: true,
      };
      state.sponsor.profile = profile;
      if (role === 'brand') state.sponsor.brand = profile;
      await save(state);
      return ok(200, { profile, note: 'Saved in this workspace. Sample data only.', demo });
    }

    if (method === 'POST' && route === 'sponsors/campaigns') {
      const input = body || {};
      const name = String(input.name || '').trim().slice(0, 80);
      if (name.length < 2) return fail(422, 'Name the campaign.');
      const budgetCents = cents(input.budgetCents);
      if (budgetCents <= 0) return fail(422, 'Enter a budget above zero.');
      if (budgetCents > 100_000_000) return fail(422, 'A demo campaign budget can be at most $1,000,000.');
      const campaign = {
        id: uid('campaign'),
        name,
        budgetCents,
        audience: String(input.audience || '').trim().slice(0, 100),
        features: String(input.features || '').trim().slice(0, 160),
        goal: String(input.goal || '').trim().slice(0, 160),
        status: 'active',
        createdAt: iso(nowMs),
        demo: true,
      };
      state.sponsor.campaigns.unshift(campaign);
      await save(state);
      return ok(201, { campaign, demo });
    }

    if (method === 'POST' && route === 'sponsors/proposals') {
      const input = body || {};
      const profile = state.sponsor.profile;
      if (!profile) return fail(409, 'Create your sponsorship profile before sending a proposal.');
      const target = String(input.target || '').trim().slice(0, 80);
      if (target.length < 2) return fail(422, 'Choose who the proposal is for.');
      const amountCents = cents(input.amountCents);
      if (amountCents <= 0) return fail(422, 'Enter a proposal amount above zero.');
      const months = Math.round(Number(input.months) || 0);
      if (months < 1 || months > 36) return fail(422, 'The proposal can run from 1 to 36 months.');
      const proposal = {
        id: uid('proposal'),
        direction: profile.role === 'brand' ? 'brand' : 'creator',
        from: profile.name,
        target,
        amountCents,
        months,
        note: String(input.note || '').trim().slice(0, 300),
        status: 'sent',
        createdAt: iso(nowMs),
        demo: true,
      };
      state.sponsor.proposals.unshift(proposal);
      await save(state);
      return ok(201, { proposal, demo });
    }

    const proposalRespond = route.match(/^sponsors\/proposals\/([a-z0-9_-]+)\/respond$/);
    if (method === 'POST' && proposalRespond) {
      const proposal = state.sponsor.proposals.find((row) => row.id === proposalRespond[1]);
      if (!proposal) return fail(404, 'That proposal was not found.');
      if (proposal.status !== 'sent') return fail(409, 'This proposal was already answered.');
      const action = String((body && body.action) || '');
      if (action === 'reject') {
        proposal.status = 'rejected';
        await save(state);
        return ok(200, { proposal, demo });
      }
      if (action !== 'accept') return fail(422, 'Answer with accept or reject.');
      proposal.status = 'accepted';
      proposal.acceptedAt = iso(nowMs);
      const contract = contractFrom(proposal, nowMs, null);
      state.sponsor.contracts.unshift(contract);
      await save(state);
      return ok(200, { proposal, contract, demo });
    }

    const applicationRespond = route.match(/^sponsors\/applications\/([a-z0-9_-]+)\/respond$/);
    if (method === 'POST' && applicationRespond) {
      const application = state.sponsor.applications.find((row) => row.id === applicationRespond[1]);
      if (!application) return fail(404, 'That application was not found.');
      if (application.status !== 'received') return fail(409, 'This application was already answered.');
      const action = String((body && body.action) || '');
      if (action === 'reject') {
        application.status = 'rejected';
        application.answeredAt = iso(nowMs);
        await save(state);
        return ok(200, { application, demo });
      }
      if (action !== 'accept') return fail(422, 'Answer with accept or reject.');
      application.status = 'accepted';
      application.answeredAt = iso(nowMs);
      const brandName = (state.sponsor.profile && state.sponsor.profile.role === 'brand' && state.sponsor.profile.name) || (state.sponsor.brand && state.sponsor.brand.name) || 'Your brand';
      const contract = contractFrom(
        { id: application.id, target: application.name, amountCents: application.amountCents, months: application.months, from: brandName },
        nowMs,
        {
          id: application.id,
          from: brandName,
          brand: { name: brandName, mark: brandName.slice(0, 2).toUpperCase() },
          obligations: [application.note || 'Deliverables agreed with the brand'],
          audience: (state.sponsor.profile && state.sponsor.profile.audience) || 'AIGAMERIA players',
          kpi: '250,000 completed views and 1,200 referral visits',
          paymentTerms: 'Monthly, after each milestone is confirmed',
          startDate: iso(nowMs + 14 * DAY).slice(0, 10),
          endDate: iso(nowMs + (14 + application.months * 30) * DAY).slice(0, 10),
        },
      );
      state.sponsor.contracts.unshift(contract);
      await save(state);
      return ok(200, { application, contract, demo });
    }

    if (method === 'POST' && route === 'sponsors/offers/request') {
      const input = body || {};
      const sponsor = DEMO_SPONSOR_BRANDS.find((brand) => brand.id === input.sponsorId || brand.name === input.sponsorId) || DEMO_SPONSOR_BRANDS[0];
      const months = Math.max(1, Math.min(12, Math.round(Number(input.months) || 3)));
      const offer = {
        id: uid('offer'),
        demo: true,
        from: sponsor.name,
        brand: { name: sponsor.name, industry: sponsor.industry, mark: sponsor.mark },
        amountCents: Math.round((sponsor.budgetCents * 0.4) / months) * months,
        months,
        obligations: ['One feature per month', 'One social post per week'],
        audience: sponsor.audience,
        kpi: '120,000 completed views and 600 referral visits',
        paymentTerms: 'Monthly, after each milestone is confirmed',
        startDate: iso(nowMs + 14 * DAY).slice(0, 10),
        endDate: iso(nowMs + (14 + months * 30) * DAY).slice(0, 10),
        status: 'offered',
        note: 'A sample offer from the demo sponsor catalogue.',
        createdAt: iso(nowMs),
      };
      state.sponsor.offers.unshift(offer);
      await save(state);
      return ok(201, { offer, note: 'Sample offer from the demo sponsor catalogue.', demo });
    }

    const offerRespond = route.match(/^sponsors\/offers\/([a-z0-9_-]+)\/respond$/);
    if (method === 'POST' && offerRespond) {
      const offer = state.sponsor.offers.find((row) => row.id === offerRespond[1]);
      if (!offer) return fail(404, 'That offer was not found.');
      if (!['offered', 'countered'].includes(offer.status)) return fail(409, 'This offer was already answered.');
      const input = body || {};
      const action = String(input.action || '');
      if (action === 'reject') {
        offer.status = 'rejected';
        offer.answeredAt = iso(nowMs);
        offer.note = String(input.note || offer.note || '').slice(0, 300);
        await save(state);
        return ok(200, { offer, demo });
      }
      if (action === 'counter') {
        const amountCents = cents(input.amountCents);
        const months = Math.round(Number(input.months) || 0);
        if (amountCents <= 0) return fail(422, 'Enter a counter amount above zero.');
        if (months < 1 || months > 36) return fail(422, 'A counter offer can run from 1 to 36 months.');
        offer.status = 'countered';
        offer.counter = { amountCents, months, note: String(input.note || '').slice(0, 300), at: iso(nowMs) };
        offer.answeredAt = iso(nowMs);
        await save(state);
        return ok(200, { offer, demo });
      }
      if (action !== 'accept') return fail(422, 'Answer with accept, reject or counter.');
      const terms = offer.counter && offer.status === 'countered'
        ? { amountCents: offer.counter.amountCents, months: offer.counter.months }
        : { amountCents: offer.amountCents, months: offer.months };
      offer.status = 'accepted';
      offer.acceptedAt = iso(nowMs);
      offer.acceptedTerms = terms;
      const contract = contractFrom({ ...offer, ...terms, id: offer.id, target: offer.from }, nowMs, offer);
      state.sponsor.contracts.unshift(contract);
      await save(state);
      return ok(200, { offer, contract, demo });
    }

    const milestoneMatch = route.match(/^sponsors\/contracts\/([a-z0-9_-]+)\/milestone$/);
    if (method === 'POST' && milestoneMatch) {
      const contract = state.sponsor.contracts.find((row) => row.id === milestoneMatch[1]);
      if (!contract) return fail(404, 'That contract was not found.');
      const input = body || {};
      const milestone = contract.milestones.find((row) => row.id === input.milestoneId);
      if (!milestone) return fail(404, 'That milestone was not found on this contract.');
      const action = String(input.action || '');
      if (action === 'deliver') {
        if (milestone.status !== 'pending') return fail(409, 'This milestone is already delivered or paid.');
        milestone.status = 'delivered';
        milestone.deliveredAt = iso(nowMs);
        await save(state);
        return ok(200, { contract, milestone, note: 'Deliverable marked as delivered; the sponsor still has to confirm it.', demo });
      }
      if (action === 'confirm') {
        if (milestone.status !== 'delivered') return fail(409, 'Mark the milestone delivered before it is confirmed.');
        milestone.status = 'paid';
        milestone.paidAt = iso(nowMs);
        let entry = null;
        if (milestone.amountCents > 0) {
          const reward = {
            id: uid('tx'),
            at: iso(nowMs),
            kind: 'income',
            source: 'sponsor',
            label: `Sponsor — ${contract.brandName} · ${milestone.title}`,
            amountCents: milestone.amountCents,
            status: 'confirmed',
            asset: 'USD',
            demo: true,
          };
          state.ledger.unshift(reward);
          entry = publicEntry(reward);
        }
        await save(state);
        return ok(200, { contract, milestone, entry, note: rewardNote(milestone.amountCents), demo });
      }
      return fail(422, 'Use deliver or confirm for a milestone.');
    }

    if (method === 'POST' && route === 'workspace/reset') {
      const fresh = seedWorkspace(nowMs);
      fresh.id = id;
      ctx.cache.set(id, fresh);
      await save(fresh);
      return ok(200, { reset: true, demo: true });
    }

    return fail(404, 'Not found');
  }

  function rewardNote(amountCents) {
    return amountCents > 0
      ? `${money(amountCents)} was added to your ledger as confirmed sponsor income.`
      : 'No money was attached to this milestone.';
  }

  function contractFrom(source, nowMs, offer) {
    const months = Math.max(1, Math.min(36, Math.round(Number(source.months) || 1)));
    const totalCents = cents(source.amountCents);
    const perMonth = Math.floor(totalCents / months);
    const monthsList = Array.from({ length: months }, (_, index) => {
      const isLast = index === months - 1;
      return {
        id: uid('ms'),
        title: `Month ${index + 1} deliverable`,
        amountCents: isLast ? totalCents - perMonth * (months - 1) : perMonth,
        status: 'pending',
      };
    });
    const brandName = String((offer && offer.from) || source.target || source.from || 'Sponsor');
    return {
      id: uid('contract'),
      demo: true,
      offerId: (offer && offer.id) || source.id || null,
      brandName,
      brand: (offer && offer.brand) || { name: brandName, mark: brandName.slice(0, 2).toUpperCase() },
      target: String(source.target || source.from || ''),
      amountCents: totalCents,
      months,
      kpi: String((offer && offer.kpi) || 'No KPI was written for this contract.'),
      obligations: Array.isArray(offer && offer.obligations) ? offer.obligations : [],
      paymentTerms: String((offer && offer.paymentTerms) || 'Monthly, after each milestone is confirmed'),
      startDate: String((offer && offer.startDate) || iso(nowMs).slice(0, 10)),
      endDate: String((offer && offer.endDate) || iso(nowMs + months * 30 * DAY).slice(0, 10)),
      status: 'active',
      createdAt: iso(nowMs),
      milestones: monthsList,
    };
  }

  function sponsorView(state, nowMs) {
    const sponsor = state.sponsor;
    const totals = ledgerTotals(state);
    const confirmedCents = totals.ledger.filter((entry) => entry.kind === 'income' && entry.status === 'confirmed' && entry.source === 'sponsor').reduce((sum, entry) => sum + cents(entry.amountCents), 0);
    const pendingCents = totals.ledger.filter((entry) => entry.kind === 'income' && entry.status === 'pending' && entry.source === 'sponsor').reduce((sum, entry) => sum + cents(entry.amountCents), 0);
    const budgetCents = sponsor.campaigns.reduce((sum, campaign) => sum + cents(campaign.budgetCents), 0);
    const profile = sponsor.profile || null;
    const matches = DEMO_SPONSOR_BRANDS.map((brand) => {
      let score = 40;
      const haystack = `${profile?.category || ''} ${profile?.audience || ''} ${profile?.platforms || ''}`.toLowerCase();
      for (const word of `${brand.industry} ${brand.category} ${brand.audience}`.toLowerCase().split(/[^a-z]+/)) {
        if (word.length > 3 && haystack.includes(word)) score += 12;
      }
      if (profile?.role === 'brand') score = Math.max(40, score - 20);
      return { ...brand, matchScore: Math.min(95, score), demo: true };
    }).sort((a, b) => b.matchScore - a.matchScore);

    return {
      demo: true,
      asOf: iso(nowMs),
      profile,
      brand: sponsor.brand,
      campaigns: sponsor.campaigns,
      creators: DEMO_CREATORS,
      sponsorOpportunities: DEMO_SPONSOR_BRANDS,
      matches,
      applications: sponsor.applications,
      proposals: sponsor.proposals,
      offers: sponsor.offers,
      contracts: sponsor.contracts,
      performance: {
        confirmedCents,
        pendingCents,
        budgetCents,
        roiPct: budgetCents > 0 ? Math.round((confirmedCents / budgetCents) * 1000) / 10 : null,
        activeContracts: sponsor.contracts.filter((contract) => contract.status === 'active').length,
      },
    };
  }

  async function walletView(state, headers, nowMs) {
    const token = String((headers && (headers['x-aigameria-token'] || headers['authorization'] || '')) || '').replace(/^Bearer\s+/i, '');
    const live = await readLiveWallet(ctx, token);
    const portfolio = demoPortfolio(nowMs);
    const totals = ledgerTotals(state);
    const sample = live.source !== 'live';
    const tokens = live.source === 'live'
      ? live.wallets.map((wallet) => ({
          id: wallet.id,
          chain: wallet.chain,
          symbol: NETWORKS[wallet.chain]?.symbol || String(wallet.chain || '').toUpperCase(),
          amount: null,
          usdCents: wallet.usdCents,
          usdReason: wallet.usdReason,
          address: wallet.address,
          label: wallet.label,
          live: true,
        }))
      : portfolio.tokens;
    const totalUsdCents =
      tokens.reduce((sum, row) => sum + (Number.isFinite(row.usdCents) ? row.usdCents : 0), 0) +
      (sample ? portfolio.nfts.reduce((sum, row) => sum + row.usdCents, 0) + portfolio.staking.reduce((sum, row) => sum + row.usdCents, 0) + portfolio.vesting.reduce((sum, row) => sum + row.usdCents, 0) : 0);
    return {
      demo: true,
      asOf: iso(nowMs),
      source: live.source === 'live' ? 'live' : 'sample',
      reason: sample ? live.reason : null,
      totalUsdCents,
      portfolio: {
        tokens,
        nfts: sample ? portfolio.nfts : [],
        staking: sample ? portfolio.staking : [],
        vesting: sample ? portfolio.vesting : [],
      },
      linked: state.wallets,
      transfers: state.transfers,
      ledger: {
        availableCents: totals.availableCents,
        pendingIncomeCents: totals.pendingCents,
        marketValueCents: totalUsdCents,
        lockedCents: sample ? portfolio.staking.reduce((sum, row) => sum + row.usdCents, 0) : 0,
      },
      networks: Object.entries(NETWORKS).map(([id, network]) => ({ id, name: network.name, symbol: network.symbol })),
      note: sample
        ? 'Sample portfolio — the wallet service was not read, so nothing here is a live balance.'
        : 'Read live from the wallet service; the balance is watch-only and no key is held.',
    };
  }

  return { handle, context: ctx };
}

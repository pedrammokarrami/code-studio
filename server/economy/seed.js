/**
 * Sample data for a guest workspace. It is written as an event log too, so the
 * same projection computes it, and every sample event carries `demo: true`.
 * An authenticated account never sees any of this.
 */

const DAY = 86_400_000;

function iso(ms) {
  return new Date(ms).toISOString();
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

export const QUEST_CATEGORIES = [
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

export const QUEST_CATALOGUE = [
  { id: 'q-arena-wins', title: 'Arena Sprint: five ranked wins', category: 'Competitive Rewards', platform: 'AIGAMERIA Arena', description: 'Win five ranked matches in the arena before the weekly reset.', minutes: 45, difficulty: 'Medium', xp: 120, points: 300, rewardCents: 450, asset: 'USD', verification: 'Arena match records', withdrawal: 'Paid only from a verified earning event of the arena.' },
  { id: 'q-play-hour', title: 'Play & Earn: one hour in the arena', category: 'Play & Earn', platform: 'AIGAMERIA Arena', description: 'Complete sixty minutes of play in any arena mode.', minutes: 60, difficulty: 'Easy', xp: 60, points: 120, rewardCents: 150, asset: 'USD', verification: 'Automatic play-time records', withdrawal: 'Paid only from a verified earning event of the arena.' },
  { id: 'q-bounty-ridge', title: 'Gaming Bounty: Ridgeline run', category: 'Gaming Bounties', platform: 'External game bounty board', description: 'Finish the Ridgeline run bounty on the partner game board.', minutes: 90, difficulty: 'Medium', xp: 140, points: 260, rewardCents: 740, asset: 'USD', verification: 'Manual review with a screenshot', withdrawal: 'Paid only after the bounty board verifies the run.' },
  { id: 'q-creator-reel', title: 'Creator Mission: one gameplay reel', category: 'Creator Missions', platform: 'AIGAMERIA Social', description: 'Publish one short reel of an arena match with the mission tag.', minutes: 40, difficulty: 'Easy', xp: 90, points: 180, rewardCents: 300, asset: 'USD', verification: 'Published link check', withdrawal: 'Paid only after the published link is verified.' },
  { id: 'q-translate-ui', title: 'Translation Mission: ten UI strings', category: 'Translation Missions', platform: 'Universal Game Translator', description: 'Translate ten game interface strings between two languages.', minutes: 25, difficulty: 'Easy', xp: 50, points: 100, rewardCents: 120, asset: 'USD', verification: 'Reviewer approval', withdrawal: 'Paid only after the reviewer approves.' },
  { id: 'q-subtitle-game', title: 'Game Sub Contribution: subtitle pass', category: 'Game Sub Contributions', platform: 'AIGAMERIA Game Sub', description: 'Attach one clear subtitle line to a recorded match.', minutes: 15, difficulty: 'Easy', xp: 40, points: 80, rewardCents: 60, asset: 'USD', verification: 'Automatic transcript check', withdrawal: 'Paid only after the transcript check.' },
  { id: 'q-arena-challenge', title: 'Arena Challenge: come back from behind', category: 'Arena Challenges', platform: 'AIGAMERIA Arena', description: 'Win a match after trailing by two points.', minutes: 30, difficulty: 'Hard', xp: 160, points: 320, rewardCents: 600, asset: 'USD', verification: 'Arena match records', withdrawal: 'Paid only from a verified earning event of the arena.' },
  { id: 'q-external-ladder', title: 'External Gaming Opportunity: ladder match', category: 'External Gaming Opportunities', platform: 'Partner ladder', description: 'Join one partner ladder match and report the result.', minutes: 50, difficulty: 'Medium', xp: 110, points: 200, rewardCents: 380, asset: 'USD', verification: 'Partner ladder report', withdrawal: 'Paid only after the partner confirms.' },
  { id: 'q-web3-checkin', title: 'Web3 Mission: on-chain check-in', category: 'Web3 Missions', platform: 'AIGAMERIA wallet', description: 'Sign in to the mission desk once with a linked wallet address.', minutes: 5, difficulty: 'Easy', xp: 30, points: 60, rewardCents: 0, asset: 'None — XP and points only', verification: 'Linked address record', withdrawal: 'No money is attached to this mission.' },
  { id: 'q-creator-guide', title: 'Creator Mission: write a starter guide', category: 'Creator Missions', platform: 'AIGAMERIA Social', description: 'Write a five-step starter guide for a game you play.', minutes: 55, difficulty: 'Medium', xp: 130, points: 240, rewardCents: 500, asset: 'USD', verification: 'Editor approval', withdrawal: 'Paid only after the editor approves.' },
  { id: 'q-play-streak', title: 'Play & Earn: three-day streak', category: 'Play & Earn', platform: 'AIGAMERIA Arena', description: 'Play on three separate days in a row.', minutes: 30, difficulty: 'Easy', xp: 70, points: 140, rewardCents: 0, asset: 'None — XP and points only', verification: 'Automatic play-time records', withdrawal: 'No money is attached to this mission.' },
  { id: 'q-bounty-compare', title: 'Gaming Bounty: compare two builds', category: 'Gaming Bounties', platform: 'Partner build board', description: 'Test two builds and file one clear comparison note.', minutes: 35, difficulty: 'Medium', xp: 100, points: 200, rewardCents: 0, asset: 'None — XP and points only', verification: 'Manual review', withdrawal: 'No money is attached to this mission.' },
];

export function questById(id) {
  return QUEST_CATALOGUE.find((quest) => quest.id === id) || null;
}

export const DEMO_CREATORS = [
  { id: 'creator-1', accountKey: 'sample-creator-1', name: 'Mara Voss', category: 'Arena commentary', audience: 'AIGAMERIA arena players', platforms: ['Arena', 'Social'], followers: 18400, sample: true },
  { id: 'creator-2', accountKey: 'sample-creator-2', name: 'Cole Hart', category: 'Game guides', audience: 'New players and builders', platforms: ['Social', 'Game Sub'], followers: 11200, sample: true },
  { id: 'creator-3', accountKey: 'sample-creator-3', name: 'Juno Pike', category: 'Creator reels', audience: 'Short-form gaming viewers', platforms: ['Social'], followers: 26800, sample: true },
];

export const DEMO_SPONSOR_BRANDS = [
  { id: 'brand-1', accountKey: 'sample-brand-1', name: 'Ridgeline Outfitters', industry: 'Outdoor & gaming gear', audience: 'Arena players, 18–34', budgetCents: 500000, category: 'Gaming gear', mark: 'RO', sample: true },
  { id: 'brand-2', accountKey: 'sample-brand-2', name: 'Copperline Energy', industry: 'Energy drinks', audience: 'Competitive players', budgetCents: 300000, category: 'Energy drinks', mark: 'CE', sample: true },
  { id: 'brand-3', accountKey: 'sample-brand-3', name: 'Northgate Audio', industry: 'Headsets & audio', audience: 'Creator and arena players', budgetCents: 420000, category: 'Audio gear', mark: 'NA', sample: true },
];

export const DEMO_APPLICATIONS = [
  { id: 'application-1', creatorId: 'creator-1', name: 'Mara Voss', category: 'Arena commentary', amountCents: 26000, months: 2, note: 'Two months of arena commentary with a weekly recap.', status: 'received' },
  { id: 'application-2', creatorId: 'creator-3', name: 'Juno Pike', category: 'Creator reels', amountCents: 34000, months: 3, note: 'Three months of short reels after arena nights.', status: 'received' },
];

export function demoMembers(nowMs) {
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

export function demoPortfolio(nowMs) {
  return {
    tokens: [
      { id: 'sample-btc', chain: 'btc', symbol: 'BTC', amount: 0.0142, unitPriceCents: 9025000, usdCents: 1281550, label: 'Sample · Bitcoin' },
      { id: 'sample-eth', chain: 'eth', symbol: 'ETH', amount: 0.21, unitPriceCents: 318000, usdCents: 667800, label: 'Sample · Ethereum' },
      { id: 'sample-sol', chain: 'sol', symbol: 'SOL', amount: 3.4, unitPriceCents: 14850, usdCents: 504900, label: 'Sample · Solana' },
    ],
    nfts: [{ id: 'sample-nft', name: 'Sample trail badge', chain: 'eth', usdCents: 42000, note: 'Sample NFT position' }],
    staking: [{ id: 'sample-stake', asset: 'ETH', amount: 0.05, usdCents: 15900, lockedUntil: iso(nowMs + 45 * DAY), note: 'Sample staking position' }],
    vesting: [{ id: 'sample-vest', asset: 'AIGA', amount: 1200, usdCents: 0, note: 'Sample vesting — no live quote is read for this asset' }],
  };
}

export function demoOffer(nowMs) {
  const start = new Date(nowMs + 14 * DAY);
  const end = new Date(nowMs + 105 * DAY);
  return {
    id: 'offer-seed-1',
    demo: true,
    from: 'Ridgeline Outfitters',
    fromKey: 'sample-brand-1',
    toKey: 'guest',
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

/** The sample event log for a guest workspace: every one carries demo: true. */
export function sampleEvents(nowMs) {
  const rand = mulberry32(0xa1a6e21a);
  const dayStart = Math.floor(nowMs / DAY) * DAY;
  const at = (daysAgo, hour = 12, plusMinutes = 0) => dayStart - daysAgo * DAY + hour * 3_600_000 + plusMinutes * 60_000;
  const range = (min, max) => min + Math.floor(rand() * (max - min + 1));
  const events = [];
  let counter = 0;

  const verified = (time, payload) => {
    counter += 1;
    const externalId = `sample-income-${counter}`;
    const refKey = `income-${counter}`;
    const base = {
      source: payload.source,
      externalId,
      type: 'sample',
      label: payload.label,
      amountCents: payload.amountCents,
      asset: 'USD',
      verification: { method: 'sample', reference: 'sample ledger' },
      refKey,
      demo: true,
    };
    events.push({ at: iso(time), userId: 'guest', type: 'earning.verified', data: base, idempotencyKey: `seed:${externalId}` });
    if (payload.status === 'confirmed') {
      events.push({ at: iso(time + 3_600_000), userId: 'guest', type: 'earning.approved', data: { refKey, demo: true }, idempotencyKey: `seed:approve:${externalId}` });
    }
  };
  const commission = (time, payload) => {
    counter += 1;
    const refKey = `commission-${counter}`;
    events.push({
      at: iso(time),
      userId: 'guest',
      type: 'commission.earned',
      data: { sourceEventId: `sample-commission-${counter}`, memberKey: payload.memberKey || 'm1', level: 1, rate: 0.1, amountCents: payload.amountCents, label: payload.label, refKey, demo: true, dedupeKey: `seed-commission:${counter}` },
      idempotencyKey: `seed:commission:${counter}`,
    });
    if (payload.status === 'confirmed') {
      events.push({ at: iso(time + 3_600_000), userId: 'guest', type: 'commission.approved', data: { refKey, demo: true }, idempotencyKey: `seed:commission-approve:${counter}` });
    }
  };

  for (let daysAgo = 390; daysAgo >= 8; daysAgo -= 7) {
    const growth = 1 + ((390 - daysAgo) / 390) * 0.6;
    verified(at(daysAgo, 12), { source: 'gaming', label: 'Arena rewards — weekly pool', amountCents: Math.round(range(900, 2600) * growth), status: 'confirmed' });
    if (daysAgo % 14 === 0) {
      verified(at(daysAgo, 15), { source: 'creator', label: 'Creator fund — gameplay reel', amountCents: Math.round(range(1400, 3800) * growth), status: 'confirmed' });
    }
    if (daysAgo % 28 === 0) {
      verified(at(daysAgo, 9), { source: 'crypto', label: 'Crypto rewards — mission payout', amountCents: Math.round(range(600, 1900) * growth), status: 'confirmed' });
      verified(at(daysAgo, 16), { source: 'translation', label: 'Translation mission — batch', amountCents: Math.round(range(300, 900) * growth), status: 'confirmed' });
    }
    events.push({
      at: iso(at(daysAgo, 18)),
      userId: 'guest',
      type: 'expense.recorded',
      data: { source: 'gaming', label: 'Arena entry fee', amountCents: range(180, 620), externalId: `sample-expense-${daysAgo}`, demo: true },
      idempotencyKey: `seed:expense:${daysAgo}`,
    });
  }
  for (let daysAgo = 240; daysAgo >= 10; daysAgo -= 21) {
    commission(at(daysAgo, 11), { label: 'Referral commission — network', amountCents: range(180, 720), status: 'confirmed' });
  }
  events.push({
    at: iso(at(64, 10)),
    userId: 'guest',
    type: 'payout.confirmed',
    data: { transferId: 'seed-payout', label: 'Payout — previous withdrawal', amountCents: 5000, txHash: null, verification: { method: 'sample', reference: 'sample ledger' }, demo: true },
    idempotencyKey: 'seed:payout:1',
  });
  verified(at(4, 13), { source: 'gaming', label: 'Arena rewards — weekly pool', amountCents: 3200, status: 'confirmed' });
  verified(at(5, 11), { source: 'creator', label: 'Creator fund — weekly reel', amountCents: 2100, status: 'confirmed' });
  verified(at(2, 14), { source: 'gaming', label: 'Gaming bounty — Ridgeline run', amountCents: 7400, status: 'pending' });
  commission(at(3, 10), { label: 'Referral commission — direct', amountCents: 5140, status: 'pending', memberKey: 'm4' });

  events.sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0));
  return events;
}

export function sampleState(nowMs) {
  return {
    demo: true,
    createdAt: iso(nowMs),
    quests: {},
    xpBaseline: 180,
    pointsBaseline: 420,
    referrals: { rates: { direct: 0.1, network: 0.03 }, demo: true, members: demoMembers(nowMs) },
    sponsor: {
      profile: null,
      brand: null,
      campaigns: [],
      proposals: [],
      offers: [demoOffer(nowMs)],
      contracts: [],
      applications: DEMO_APPLICATIONS.map((application) => ({ ...application })),
      inbox: [],
      outbox: [],
    },
    wallets: [],
    transfers: [],
    advisor: { messages: [] },
    idempotency: {},
  };
}

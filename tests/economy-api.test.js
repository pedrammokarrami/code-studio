import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createEconomy } from '../server/economy.js';

const NOW = Date.parse('2026-12-21T12:00:00.000Z');
const HEADERS = { 'x-economy-workspace': 'test-workspace' };
const BTC_ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';
const ETH_ADDRESS = '0x52908400098527886E0F7030069857D2E4169EE7';

async function fresh(options = {}) {
  const dataDir = options.dataDir || (await fsp.mkdtemp(path.join(os.tmpdir(), 'economy-api-')));
  const economy = createEconomy({ dataDir, now: () => NOW, fetch: options.fetch, walletUrl: options.walletUrl || '' });
  return { economy, dataDir };
}

function call(economy, method, route, body, headers = HEADERS) {
  const [pathname, query = ''] = String(route).split('?');
  return economy.handle(method, `/api/economy/${pathname}`, new URLSearchParams(query), body || {}, headers);
}

test('a new workspace starts from a sample ledger and every balance is computed from it', async () => {
  const { economy } = await fresh();
  const summary = await call(economy, 'GET', 'summary');
  assert.equal(summary.status, 200);
  assert.equal(summary.body.demo, true, 'the sample workspace says it is a sample');
  const ledger = await call(economy, 'GET', 'ledger');
  const rows = ledger.body.entries;
  const sum = (list) => list.reduce((total, entry) => total + entry.amountCents, 0);
  const confirmedIncome = rows.filter((entry) => entry.kind === 'income' && entry.status === 'confirmed');
  const pendingIncome = rows.filter((entry) => entry.kind === 'income' && entry.status === 'pending');
  const pendingCommission = rows.filter((entry) => entry.kind === 'commission' && entry.status === 'pending');
  const confirmedCommission = rows.filter((entry) => entry.kind === 'commission' && entry.status === 'confirmed');
  const paidCommission = rows.filter((entry) => entry.kind === 'commission' && entry.status === 'paid');
  const expenses = rows.filter((entry) => entry.kind === 'expense' && entry.status === 'confirmed');
  const payouts = rows.filter((entry) => entry.kind === 'payout' && entry.status === 'confirmed');

  assert.equal(summary.body.totals.totalEarnedCents, sum(confirmedIncome) + sum(confirmedCommission) + sum(paidCommission));
  assert.equal(summary.body.totals.pendingCents, sum(pendingIncome) + sum(pendingCommission));
  assert.equal(
    summary.body.totals.availableCents,
    Math.max(0, sum(confirmedIncome) + sum(confirmedCommission) - sum(expenses) - sum(payouts)),
  );
  assert.equal(summary.body.totals.pendingCents, 12540, 'the pending pair is $125.40');
  assert.ok(summary.body.totals.availableCents > 0, 'the sample ledger has something to withdraw');
  assert.ok(summary.body.totals.totalEarnedCents > summary.body.totals.availableCents);

  // Income sources add up to the confirmed earnings, and their shares add up to 100.
  const sources = summary.body.sources;
  const sourceTotal = sources.reduce((total, row) => total + row.cents, 0);
  assert.ok(sourceTotal > 0);
  assert.equal(sourceTotal, sum(confirmedIncome) + sum(confirmedCommission) + sum(paidCommission));
  const share = Math.round(sources.reduce((total, row) => total + row.share, 0));
  assert.ok(Math.abs(share - 100) <= 1, 'every source share adds up to about 100%');
});

test('the series is built from the window the page asks for and nothing outside it', async () => {
  const { economy } = await fresh();
  const gross = await call(economy, 'GET', 'series?range=30d&series=gross');
  assert.equal(gross.status, 200);
  assert.equal(gross.body.series, 'gross');
  assert.equal(gross.body.demo, true);
  const window = await call(economy, 'GET', 'ledger');
  const from = Date.parse(gross.body.from);
  const to = Date.parse(gross.body.to);
  const expected = window.body.entries
    .filter((entry) => Date.parse(entry.at) >= from && Date.parse(entry.at) <= to)
    .reduce((total, entry) => {
      if (entry.kind === 'income' && entry.status === 'confirmed') return total + entry.amountCents;
      if (entry.kind === 'commission' && (entry.status === 'confirmed' || entry.status === 'paid')) return total + entry.amountCents;
      return total;
    }, 0);
  assert.equal(gross.body.totalCents, expected);
  assert.equal(gross.body.points.reduce((total, point) => total + point.cents, 0), expected);
  assert.equal(gross.body.bucket, 'day', 'a 30 day window is drawn by day');

  const yearly = await call(economy, 'GET', 'series?range=1y&series=net');
  assert.equal(yearly.body.bucket, 'month', 'a year is drawn by month');
  const plus = await call(economy, 'GET', 'series?range=nonsense&series=unknown');
  assert.equal(plus.body.range, '30d', 'an unknown range falls back to 30 days');
  assert.equal(plus.body.series, 'gross', 'an unknown series falls back to gross');
  const bad = await call(economy, 'GET', 'series?range=custom&from=2026-12-01&to=2026-11-01');
  assert.equal(bad.status, 422);
  const custom = await call(economy, 'GET', 'series?range=custom&from=2026-11-21&to=2026-12-21&series=gaming');
  assert.equal(custom.status, 200);
  assert.equal(custom.body.range, 'custom');
  const forbidden = await call(economy, 'GET', 'series?range=custom&from=2019-01-01&to=2026-12-21');
  assert.equal(forbidden.status, 422, 'a custom range longer than six years is refused');
});

test('a quest is accepted, completed once, and its reward waits as pending earnings', async () => {
  const { economy } = await fresh();
  const list = await call(economy, 'GET', 'quests');
  assert.equal(list.status, 200);
  assert.equal(list.body.categories.length, 9, 'all nine quest categories are carried');
  const quest = list.body.quests.find((row) => row.id === 'q-arena-wins');
  assert.ok(quest);
  assert.equal(quest.status, 'available');
  assert.equal(list.body.progress.level, 1);
  assert.equal(list.body.progress.xp, 180);

  const before = await call(economy, 'GET', 'summary');
  const completedEarly = await call(economy, 'POST', 'quests/q-arena-wins/complete', {});
  assert.equal(completedEarly.status, 409, 'a quest is completed only after it is accepted');
  const accepted = await call(economy, 'POST', 'quests/q-arena-wins/accept', {});
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.quest.status, 'active');

  const done = await call(economy, 'POST', 'quests/q-arena-wins/complete', {});
  assert.equal(done.status, 200);
  assert.equal(done.body.quest.status, 'completed');
  assert.equal(done.body.progress.xp, 300, 'the quest XP is added');
  assert.equal(done.body.progress.points, 720, 'the quest points are added');
  assert.equal(done.body.progress.level, 2, 'the level is raised by the new XP');
  assert.deepEqual(done.body.levelUp, { from: 1, to: 2 });
  assert.equal(done.body.entry.status, 'pending', 'the reward waits for verification');
  assert.equal(done.body.entry.amountCents, 450);
  assert.ok(done.body.progress.badges.some((badge) => badge.id === 'first-trail'));
  assert.ok(done.body.progress.badges.some((badge) => badge.id === 'level-two'));

  const after = await call(economy, 'GET', 'summary');
  assert.equal(after.body.totals.pendingCents, before.body.totals.pendingCents + 450, 'pending earnings grow by the reward');
  assert.equal(after.body.totals.availableCents, before.body.totals.availableCents, 'a pending reward is not available yet');
  assert.equal(after.body.totals.totalEarnedCents, before.body.totals.totalEarnedCents, 'a pending reward is not verified yet');
  const again = await call(economy, 'POST', 'quests/q-arena-wins/complete', {});
  assert.equal(again.status, 409, 'a quest cannot be completed twice');
  const unknown = await call(economy, 'POST', 'quests/q-missing/accept', {});
  assert.equal(unknown.status, 404);
});

test('referral commissions and the network are read from the ledger and the member tree', async () => {
  const { economy } = await fresh();
  const referrals = await call(economy, 'GET', 'referrals');
  assert.equal(referrals.status, 200);
  const dashboard = referrals.body.dashboard;
  assert.equal(dashboard.totalMembers, 15);
  assert.equal(dashboard.directReferrals, 3, 'three members sit directly under the root');
  assert.ok(dashboard.activeMembers < dashboard.totalMembers, 'the sample network has inactive members too');
  const ledger = await call(economy, 'GET', 'ledger');
  const commission = ledger.body.entries.filter((entry) => entry.kind === 'commission');
  const sum = (status) =>
    commission.filter((entry) => entry.status === status).reduce((total, entry) => total + entry.amountCents, 0);
  assert.equal(dashboard.commission.pendingCents, sum('pending'));
  assert.equal(dashboard.commission.confirmedCents, sum('confirmed'));
  assert.equal(dashboard.commission.paidCents, sum('paid'));
  assert.equal(
    dashboard.commission.lifetimeCents,
    sum('pending') + sum('confirmed') + sum('paid'),
    'the lifetime commission is the three states added up',
  );
  assert.equal(dashboard.commission.pendingCents, 5140);
  assert.equal(referrals.body.history.length, commission.length);
  assert.ok(referrals.body.rates.direct > 0, 'the rates come from the service, not the page');
});

test('the wallet is a sample portfolio when no live wallet is read, and it says why', async () => {
  const { economy } = await fresh();
  const wallet = await call(economy, 'GET', 'wallet');
  assert.equal(wallet.status, 200);
  assert.equal(wallet.body.source, 'sample');
  assert.equal(wallet.body.reason, 'No account session was found on this browser.');
  assert.equal(wallet.body.ledger.marketValueCents, wallet.body.totalUsdCents);
  assert.ok(wallet.body.totalUsdCents > 0);
  assert.ok(wallet.body.portfolio.tokens.length > 0);
  assert.ok(wallet.body.portfolio.staking.length > 0, 'staking is kept apart from the tokens');
  assert.ok(wallet.body.portfolio.vesting.length > 0, 'vesting is kept apart from the tokens');
  assert.match(wallet.body.note, /Sample portfolio/);

  const live = createEconomy({
    dataDir: await fsp.mkdtemp(path.join(os.tmpdir(), 'economy-live-')),
    now: () => NOW,
    walletUrl: 'http://wallet.test/api/v1/users/wallet',
    fetch: async (url) => ({
      ok: true,
      json: async () => ({
        ok: true,
        wallet: { chain: 'btc', address: BTC_ADDRESS, label: 'Trail wallet', usd: 125.4 },
        elapsedMs: 12,
      }),
      url,
    }),
  });
  const liveWallet = await live.handle('GET', '/api/economy/wallet', new URLSearchParams(), {}, {
    'x-economy-workspace': 'live-workspace',
    'x-aigameria-token': 'token-abc',
  });
  assert.equal(liveWallet.body.source, 'live');
  assert.equal(liveWallet.body.totalUsdCents, 12540);
  assert.equal(liveWallet.body.portfolio.tokens[0].address, BTC_ADDRESS);
  assert.equal(liveWallet.body.portfolio.tokens[0].live, true);

  const broken = createEconomy({
    dataDir: await fsp.mkdtemp(path.join(os.tmpdir(), 'economy-broken-')),
    now: () => NOW,
    walletUrl: 'http://wallet.test/api/v1/users/wallet',
    fetch: async () => {
      throw new Error('connect ECONNREFUSED');
    },
  });
  const fallback = await broken.handle('GET', '/api/economy/wallet', new URLSearchParams(), {}, {
    'x-economy-workspace': 'broken-workspace',
    'x-aigameria-token': 'token-abc',
  });
  assert.equal(fallback.body.source, 'sample');
  assert.match(fallback.body.reason, /ECONNREFUSED/);
});

test('a wallet is linked by address only, and a transfer needs explicit confirmation', async () => {
  const { economy } = await fresh();
  const bad = await call(economy, 'POST', 'wallet/link', { address: 'not-an-address' });
  assert.equal(bad.status, 422);
  const wrongChain = await call(economy, 'POST', 'wallet/link', { address: ETH_ADDRESS, chain: 'btc' });
  assert.equal(wrongChain.status, 422);
  const linked = await call(economy, 'POST', 'wallet/link', { address: BTC_ADDRESS, label: 'Trail wallet', selfCustody: true });
  assert.equal(linked.status, 201);
  assert.equal(linked.body.wallet.address, BTC_ADDRESS);
  assert.match(linked.body.note, /no private key/i);
  const duplicate = await call(economy, 'POST', 'wallet/link', { address: BTC_ADDRESS });
  assert.equal(duplicate.status, 409);

  const estimate = await call(economy, 'POST', 'wallet/estimate', { chain: 'btc', amountCents: 5000 });
  assert.equal(estimate.status, 200);
  assert.equal(estimate.body.finalCents, 5000 + estimate.body.feeCents);
  assert.equal(estimate.body.source, 'sample');
  assert.match(estimate.body.note, /not a live quote/i);

  const before = await call(economy, 'GET', 'summary');
  const unconfirmed = await call(economy, 'POST', 'wallet/transfer', {
    chain: 'btc',
    address: BTC_ADDRESS,
    amountCents: 5000,
  });
  assert.equal(unconfirmed.status, 422, 'a transfer without confirm is not recorded');
  const tooMuch = await call(economy, 'POST', 'wallet/transfer', {
    chain: 'btc',
    address: BTC_ADDRESS,
    amountCents: before.body.totals.availableCents + 100000,
    confirm: true,
  });
  assert.equal(tooMuch.status, 409);
  const transfer = await call(economy, 'POST', 'wallet/transfer', {
    chain: 'btc',
    address: BTC_ADDRESS,
    amountCents: 5000,
    confirm: true,
  });
  assert.equal(transfer.status, 201);
  assert.equal(transfer.body.transfer.broadcast, false, 'nothing is broadcast on-chain');
  assert.equal(transfer.body.transfer.status, 'recorded');
  assert.equal(transfer.body.entry.kind, 'payout');
  assert.equal(transfer.body.entry.status, 'pending');
  assert.equal(transfer.body.entry.amountCents, 5000 + transfer.body.transfer.feeCents);
  assert.match(transfer.body.note, /Nothing was broadcast/);
  const after = await call(economy, 'GET', 'summary');
  assert.equal(after.body.totals.availableCents, before.body.totals.availableCents, 'a recorded request does not reduce the balance');
  const wallet = await call(economy, 'GET', 'wallet');
  assert.equal(wallet.body.transfers.length, 1);
  const removed = await call(economy, 'DELETE', 'wallet/unknown-id');
  assert.equal(removed.status, 404);
  const removeLinked = await call(economy, 'DELETE', `wallet/${linked.body.wallet.id}`);
  assert.equal(removeLinked.status, 200);
});

test('a sponsor offer is negotiated, accepted into a contract, and confirmed milestones reach the ledger', async () => {
  const { economy } = await fresh();
  const sponsors = await call(economy, 'GET', 'sponsors');
  assert.equal(sponsors.status, 200);
  assert.equal(sponsors.body.demo, true);
  const offer = sponsors.body.offers[0];
  assert.ok(offer);
  assert.equal(offer.status, 'offered');
  assert.equal(offer.amountCents, 48000);

  const noProfile = await call(economy, 'POST', 'sponsors/proposals', { target: 'Ridgeline Outfitters', amountCents: 20000, months: 2 });
  assert.equal(noProfile.status, 409);
  const profile = await call(economy, 'POST', 'sponsors/profile', {
    role: 'creator',
    name: 'Trail Team',
    category: 'Arena commentary',
    audience: 'arena players',
    platforms: 'Arena, Social',
  });
  assert.equal(profile.status, 200);
  const brandProfile = await call(economy, 'POST', 'sponsors/profile', {
    role: 'brand',
    name: 'Ridgeline Outfitters',
    category: 'Gaming gear',
    audience: 'arena players',
  });
  assert.equal(brandProfile.status, 200);
  const campaign = await call(economy, 'POST', 'sponsors/campaigns', {
    name: 'Winter trail launch',
    budgetCents: 200000,
    audience: 'Arena players',
    features: 'Social reels, arena takeover',
    goal: '1,000 completed views',
  });
  assert.equal(campaign.status, 201);
  const proposal = await call(economy, 'POST', 'sponsors/proposals', {
    target: 'Ridgeline Outfitters',
    amountCents: 30000,
    months: 2,
    note: 'Two months of arena commentary.',
  });
  assert.equal(proposal.status, 201);
  assert.equal(proposal.body.proposal.direction, 'brand');

  const rejected = await call(economy, 'POST', 'sponsors/offers/unknown-id/respond', { action: 'accept' });
  assert.equal(rejected.status, 404);
  const counter = await call(economy, 'POST', `sponsors/offers/${offer.id}/respond`, {
    action: 'counter',
    amountCents: 54000,
    months: 3,
    note: 'A three month counter.',
  });
  assert.equal(counter.status, 200);
  assert.equal(counter.body.offer.status, 'countered');
  assert.equal(counter.body.offer.counter.amountCents, 54000);

  const accepted = await call(economy, 'POST', `sponsors/offers/${offer.id}/respond`, { action: 'accept' });
  assert.equal(accepted.status, 200);
  assert.equal(accepted.body.offer.status, 'accepted');
  assert.equal(accepted.body.contract.amountCents, 54000, 'the contract uses the countered terms');
  assert.equal(accepted.body.contract.milestones.length, 3);
  const contract = accepted.body.contract;
  assert.equal(contract.milestones.reduce((total, row) => total + row.amountCents, 0), 54000, 'the milestones add up to the contract');
  const answered = await call(economy, 'POST', `sponsors/offers/${offer.id}/respond`, { action: 'reject' });
  assert.equal(answered.status, 409);

  const milestone = contract.milestones[0];
  const before = await call(economy, 'GET', 'summary');
  const early = await call(economy, 'POST', `sponsors/contracts/${contract.id}/milestone`, { milestoneId: milestone.id, action: 'confirm' });
  assert.equal(early.status, 409, 'a milestone is confirmed only after it is delivered');
  const delivered = await call(economy, 'POST', `sponsors/contracts/${contract.id}/milestone`, { milestoneId: milestone.id, action: 'deliver' });
  assert.equal(delivered.status, 200);
  assert.equal(delivered.body.milestone.status, 'delivered');
  const confirmed = await call(economy, 'POST', `sponsors/contracts/${contract.id}/milestone`, { milestoneId: milestone.id, action: 'confirm' });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.milestone.status, 'paid');
  assert.equal(confirmed.body.entry.source, 'sponsor');
  assert.equal(confirmed.body.entry.status, 'confirmed');
  assert.equal(confirmed.body.entry.amountCents, milestone.amountCents);
  const after = await call(economy, 'GET', 'summary');
  assert.equal(after.body.totals.totalEarnedCents, before.body.totals.totalEarnedCents + milestone.amountCents);
  assert.equal(after.body.totals.availableCents, before.body.totals.availableCents + milestone.amountCents);
  const view = await call(economy, 'GET', 'sponsors');
  assert.equal(view.body.performance.confirmedCents, milestone.amountCents);
  assert.ok(view.body.performance.budgetCents >= 200000);
  assert.ok(view.body.performance.roiPct != null);
  assert.ok(view.body.matches.length === 3);
  const requested = await call(economy, 'POST', 'sponsors/offers/request', { sponsorId: 'brand-2', months: 2 });
  assert.equal(requested.status, 201);
  assert.equal(requested.body.offer.demo, true);
  assert.match(requested.body.note, /Sample offer/);
});

test('the guide answers from the ledger and every recommendation says what it is worth', async () => {
  const { economy } = await fresh();
  const advisor = await call(economy, 'GET', 'advisor');
  assert.equal(advisor.status, 200);
  assert.equal(advisor.body.demo, true);
  assert.match(advisor.body.messages[0].text, /\$125\.40 is waiting for verification/);
  assert.ok(advisor.body.suggestions.length >= 3);
  const insight = advisor.body.insights[0];
  for (const field of [
    'why',
    'expectedMinutes',
    'potentialGrossCents',
    'estimatedNetCents',
    'requiredInvestmentCents',
    'feesCents',
    'risk',
    'verification',
    'source',
  ]) {
    assert.ok(insight[field] !== undefined, `a recommendation carries ${field}`);
  }
  assert.equal(insight.guaranteed, false, 'an estimate is never called guaranteed');
  assert.equal(insight.estimate, true);

  const empty = await call(economy, 'POST', 'advisor/ask', { question: '  ' });
  assert.equal(empty.status, 422);
  const pending = await call(economy, 'POST', 'advisor/ask', { question: 'What is pending right now?' });
  assert.equal(pending.status, 200);
  assert.match(pending.body.reply, /\$125\.40 is pending/);
  assert.ok(pending.body.messages.length >= 3, 'the question and the answer stay in the conversation');
  const sources = await call(economy, 'POST', 'advisor/ask', { question: 'Where did my income come from?' });
  assert.match(sources.body.reply, /Gaming/);
  const more = await call(economy, 'POST', 'advisor/ask', { question: 'How can I earn more this week?' });
  assert.match(more.body.reply, /estimate, not a guarantee/);
  assert.ok(more.body.recommendation, 'the answer carries the recommendation it names');
  const referral = await call(economy, 'POST', 'advisor/ask', { question: 'How is my referral network doing?' });
  assert.match(referral.body.reply, /15 members/);
});

test('the workspace is durable across a restart and says no to a workspace id it cannot keep', async () => {
  const { economy, dataDir } = await fresh();
  await call(economy, 'POST', 'quests/q-play-hour/accept', {});
  await call(economy, 'POST', 'quests/q-play-hour/complete', {});
  const reopened = createEconomy({ dataDir, now: () => NOW, fetch: async () => ({ ok: false }) });
  const quests = await call(reopened, 'GET', 'quests');
  assert.equal(quests.body.quests.find((row) => row.id === 'q-play-hour').status, 'completed');
  assert.equal(quests.body.progress.xp, 240);
  const wrong = await economy.handle('GET', '/api/economy/summary', new URLSearchParams(), {}, { 'x-economy-workspace': 'NO SPACES!' });
  assert.equal(wrong.status, 400);
  const missing = await call(economy, 'GET', 'nowhere');
  assert.equal(missing.status, 404);
  const reset = await call(economy, 'POST', 'workspace/reset', {});
  assert.equal(reset.status, 200);
  const after = await call(economy, 'GET', 'quests');
  assert.equal(after.body.progress.xp, 180, 'the reset brings the sample workspace back');
});

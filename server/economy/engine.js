import crypto from 'node:crypto';
import path from 'node:path';
import { complete, hasProvider } from '../agents/llm.js';
import { ensureDir, readJson, uid, writeJsonAtomic } from '../util.js';
import { EventLog, verifyChain, GENESIS } from './events.js';
import {
  derive, totalsOf, publicEntry, incomeSourcesOf, monthlyPerformanceOf, buildSeries, reportsOf, SOURCE_LABELS,
} from './projection.js';
import {
  loadCommissionConfig, saveCommissionConfig, loadReferrals, saveReferrals, claimReferral, commissionEventsFor, referralCode,
} from './commission.js';
import {
  NETWORKS, chainOfAddress, readWalletService, estimateFee, signPayloadOf, verifyEd25519, verifyTxOnChain,
} from './wallet.js';
import {
  QUEST_CATEGORIES, QUEST_CATALOGUE, questById, DEMO_CREATORS, DEMO_SPONSOR_BRANDS, DEMO_APPLICATIONS,
  demoPortfolio, sampleEvents, sampleState,
} from './seed.js';
import { recommendationsFor, advisorGreeting, answerQuestion, adviseWithModel, money } from './advisor.js';

/**
 * AIGAMERIA Economy OS — the real economy engine.
 *
 * Identity: a request is either an authenticated account (its session token is
 * checked against the users API, `GET /api/v1/users/session?token=`) or a guest
 * workspace (`x-economy-workspace`), and the two never share a ledger. A guest
 * starts from sample data, marked `demo: true`; an account starts empty.
 *
 * Money: every ledger entry is derived from the append-only event log of that
 * user (`events.jsonl`, numbered and hash-chained). A verified earning event is
 * the only thing that creates income, a commission is created only from a
 * verified earning of a referred account, and quests only carry XP and points.
 * A reversal is its own event; nothing is edited or deleted.
 */

const DAY = 86_400_000;
const XP_PER_LEVEL = 250;
const EARNING_SOURCES = ['gaming', 'creator', 'crypto', 'translation', 'sponsor', 'quest'];

function cents(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : 0;
}

function iso(ms) {
  return new Date(ms).toISOString();
}

function isoAt(ms) {
  return iso(ms);
}

function accountHash(account) {
  return crypto.createHash('sha256').update(String(account)).digest('hex').slice(0, 32);
}

function maskAccount(account) {
  const text = String(account || '');
  const at = text.indexOf('@');
  if (at <= 0) return 'account';
  const name = text.slice(0, at);
  const domain = text.slice(at + 1);
  return `${name.slice(0, 2)}${'*'.repeat(Math.max(3, Math.min(6, name.length - 2)))}@${domain}`;
}

function validAccount(account) {
  return /^[^@\s]+@[^@\s]+$/.test(String(account || '').trim().toLowerCase());
}

function levelOf(xp) {
  const value = Math.max(0, Math.floor(Number(xp) || 0));
  return {
    level: 1 + Math.floor(value / XP_PER_LEVEL),
    xp: value,
    xpIntoLevel: value % XP_PER_LEVEL,
    xpForNext: XP_PER_LEVEL,
  };
}

function ok(status, body) {
  return { status, body };
}

function fail(status, error) {
  return { status, body: { error } };
}

function markOf(name) {
  return String(name || '?').trim().split(/\s+/).slice(0, 2).map((part) => part.slice(0, 1).toUpperCase()).join('') || '?';
}

export function createEconomy(options = {}) {
  const ctx = {
    dataDir: path.resolve(options.dataDir || process.env.DATA_DIR || path.join(process.cwd(), 'data')),
    usersApi: String(options.usersApi !== undefined ? options.usersApi : (process.env.ECONOMY_USERS_API || process.env.USERS_API || 'http://127.0.0.1:8090')).replace(/\/+$/, ''),
    serviceKey: String(options.serviceKey !== undefined ? options.serviceKey : (process.env.ECONOMY_SERVICE_KEY || '')),
    walletUrl: String(options.walletUrl !== undefined ? options.walletUrl : (process.env.ECONOMY_WALLET_URL || '')),
    timeoutMs: Number(options.timeoutMs || process.env.ECONOMY_TIMEOUT_MS || 1500),
    now: options.now || (() => Date.now()),
    fetch: (url, init) => (options.fetch || globalThis.fetch)(url, init),
    provider: options.provider || null,
    aiComplete: options.aiComplete || complete,
    verifyTx: options.verifyTx || ((chain, txHash) => verifyTxOnChain(ctx, chain, txHash)),
    commissionOptions: options.commission || {},
    rateLimit: {
      perMinute: options.rateLimit && Number.isFinite(options.rateLimit.perMinute) ? options.rateLimit.perMinute : 600,
      mutationsPerMinute: options.rateLimit && Number.isFinite(options.rateLimit.mutationsPerMinute) ? options.rateLimit.mutationsPerMinute : 180,
      servicePerMinute: options.rateLimit && Number.isFinite(options.rateLimit.servicePerMinute) ? options.rateLimit.servicePerMinute : 1200,
    },
  };
  const economyRoot = path.join(ctx.dataDir, 'economy');
  const logs = new Map();
  const states = new Map();
  const queues = new Map();
  const windows = new Map();
  let commissionConfig = null;

  function queue(key, fn) {
    const previous = queues.get(key) || Promise.resolve();
    const next = previous.then(fn, fn);
    queues.set(key, next.catch(() => {}));
    return next;
  }

  async function commissionConfigNow() {
    if (commissionConfig) return commissionConfig;
    commissionConfig = await loadCommissionConfig(ctx.dataDir, ctx.commissionOptions);
    return commissionConfig;
  }

  function rateCheck(bucket, limit) {
    const nowMs = ctx.now();
    const key = `${bucket}:${Math.floor(nowMs / 60000)}`;
    const count = (windows.get(key) || 0) + 1;
    windows.set(key, count);
    if (windows.size > 5000) {
      for (const entry of [...windows.keys()]) {
        if (!entry.endsWith(`:${Math.floor(nowMs / 60000)}`)) windows.delete(entry);
      }
    }
    return count <= limit;
  }

  // ---------- identity ----------
  async function verifySession(token) {
    if (!token) return { status: 401, error: 'Sign in to read your economy.' };
    try {
      const answer = await ctx.fetch(`${ctx.usersApi}/api/v1/users/session?token=${encodeURIComponent(token)}`, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout(ctx.timeoutMs),
        cache: 'no-store',
      });
      if (!answer.ok) return { status: 401, error: 'The account session was not accepted. Sign in again.' };
      const body = await answer.json().catch(() => null);
      const profile = body && body.data && body.data.profile;
      const account = String((profile && (profile.email || profile.username)) || '').trim().toLowerCase();
      if (!validAccount(account)) return { status: 401, error: 'The account session carried no account. Sign in again.' };
      return { account };
    } catch (error) {
      return { status: 503, error: 'The account could not be verified just now. Try again.' };
    }
  }

  function identityFromKey(key) {
    const text = String(key || '');
    if (text.startsWith('acct-')) {
      const hash = text.slice(5);
      return { mode: 'account', key: text, hash, dir: path.join(economyRoot, 'accounts', hash), demo: false, token: '' };
    }
    if (text.startsWith('guest-')) {
      const workspace = text.slice(6);
      return { mode: 'guest', key: text, workspace, dir: path.join(economyRoot, 'guests', workspace), demo: true, token: '' };
    }
    return null;
  }

  async function identityOf(headers, searchParams) {
    const token = String(headers['x-aigameria-token'] || String(headers.authorization || '').replace(/^Bearer\s+/i, '') || '').trim();
    if (token) {
      const session = await verifySession(token);
      if (!session.account) return { error: { status: session.status, error: session.error } };
      const hash = accountHash(session.account);
      return {
        identity: { mode: 'account', key: `acct-${hash}`, hash, account: session.account, dir: path.join(economyRoot, 'accounts', hash), demo: false, token },
      };
    }
    const workspace = String(headers['x-economy-workspace'] || searchParams.get('workspace') || '').trim().toLowerCase();
    if (!/^[a-z0-9][a-z0-9-]{2,39}$/.test(workspace)) {
      return { error: { status: 400, error: 'The workspace id must be 3 to 40 lowercase letters, digits or hyphens.' } };
    }
    return { identity: { mode: 'guest', key: `guest-${workspace}`, workspace, account: null, dir: path.join(economyRoot, 'guests', workspace), demo: true, token: '' } };
  }

  function logFor(identity) {
    if (!logs.has(identity.key)) logs.set(identity.key, new EventLog({ dir: identity.dir, now: ctx.now }));
    return logs.get(identity.key);
  }

  function emptyState(identity) {
    return {
      demo: Boolean(identity.demo),
      createdAt: iso(ctx.now()),
      xpBaseline: 0,
      pointsBaseline: 0,
      quests: {},
      referrals: null,
      sponsor: {
        profile: null,
        brand: null,
        campaigns: [],
        proposals: [],
        offers: [],
        sentOffers: [],
        contracts: [],
        contractRefs: [],
        applications: [],
        inbox: [],
        outbox: [],
      },
      wallets: [],
      transfers: [],
      advisor: { messages: [] },
      idempotency: {},
    };
  }

  async function stateFor(identity) {
    if (states.has(identity.key)) return states.get(identity.key);
    const file = path.join(identity.dir, 'state.json');
    let state = await readJson(file, null);
    if (!state) {
      state = identity.mode === 'guest' ? sampleState(ctx.now()) : emptyState(identity);
      state.demo = Boolean(identity.demo);
      await ensureDir(identity.dir);
      await writeJsonAtomic(file, state);
      if (identity.mode === 'guest') {
        const log = logFor(identity);
        const existing = await log.load();
        if (!existing.length) {
          await log.append(sampleEvents(ctx.now()).map((event) => ({ ...event, userId: identity.key })));
        }
      }
    }
    if (!state.sponsor) state.sponsor = emptyState(identity).sponsor;
    state.sponsor.sentOffers = state.sponsor.sentOffers || [];
    state.sponsor.contractRefs = state.sponsor.contractRefs || [];
    state.sponsor.inbox = state.sponsor.inbox || [];
    state.sponsor.outbox = state.sponsor.outbox || [];
    state.idempotency = state.idempotency || {};
    state.wallets = state.wallets || [];
    state.transfers = state.transfers || [];
    state.advisor = state.advisor || { messages: [] };
    state.xpBaseline = Number(state.xpBaseline) || 0;
    state.pointsBaseline = Number(state.pointsBaseline) || 0;
    states.set(identity.key, state);
    return state;
  }

  async function saveState(identity, state) {
    await ensureDir(identity.dir);
    await writeJsonAtomic(path.join(identity.dir, 'state.json'), state);
    return state;
  }

  async function projectionFor(identity) {
    const events = await logFor(identity).load();
    return { events, projection: derive(events), integrity: verifyChain(events) };
  }

  // ---------- the directory of real sponsor profiles ----------
  async function directoryNow() {
    const file = path.join(economyRoot, 'directory.json');
    const stored = await readJson(file, null);
    return stored && stored.byKey ? { byKey: stored.byKey } : { byKey: {} };
  }

  async function saveDirectory(directory) {
    await ensureDir(economyRoot);
    await writeJsonAtomic(path.join(economyRoot, 'directory.json'), directory);
    return directory;
  }

  // ---------- cross-account helpers ----------
  async function appendCommissionFor(earningEvent, demo) {
    const config = await commissionConfigNow();
    const referrals = await loadReferrals(ctx.dataDir);
    const planned = commissionEventsFor({ earningEvent, index: referrals, config, demo });
    const appended = [];
    for (const item of planned) {
      const sponsor = identityFromKey(item.userId);
      if (!sponsor) continue;
      const sponsorLog = logFor(sponsor);
      const events = await sponsorLog.load();
      const duplicate = events.some((event) => event.type === 'commission.earned' && event.data && event.data.dedupeKey === item.data.dedupeKey);
      if (duplicate) continue;
      const [written] = await sponsorLog.append([{ userId: sponsor.key, type: 'commission.earned', data: item.data }]);
      appended.push(written);
    }
    return appended;
  }

  function referralConfig() {
    return commissionConfigNow();
  }

  async function referralNetwork(identity) {
    const config = await referralConfig();
    const referrals = await loadReferrals(ctx.dataDir);
    const { projection } = await projectionFor(identity);
    const commissionEntries = projection.entries.filter((entry) => entry.kind === 'commission');
    const sum = (status) => commissionEntries.filter((entry) => entry.status === status).reduce((total, entry) => total + cents(entry.amountCents), 0);
    const pendingCents = sum('pending');
    const confirmedCents = sum('confirmed');
    const paidCents = sum('paid');
    const commission = { lifetimeCents: pendingCents + confirmedCents + paidCents, pendingCents, confirmedCents, paidCents };
    const history = commissionEntries
      .slice()
      .sort((a, b) => (a.at < b.at ? 1 : -1))
      .slice(0, 60)
      .map(publicEntry);

    if (identity.mode === 'guest') {
      const state = await stateFor(identity);
      const members = (state.referrals && state.referrals.members) || [];
      return {
        demo: true,
        code: null,
        rates: (state.referrals && state.referrals.rates) || { direct: 0, network: 0, levels: 2 },
        configVersion: config.version || 1,
        dashboard: {
          directReferrals: members.filter((member) => member.level === 1).length,
          totalMembers: members.length,
          activeMembers: members.filter((member) => member.status === 'active').length,
          networkRevenueCents: members.reduce((total, member) => total + cents(member.volumeCents), 0),
          commission,
        },
        tree: { root: 'You', members },
        history,
      };
    }

    // Real accounts: the network is every account whose sponsor chain leads here.
    const members = [];
    for (const [memberKey, link] of Object.entries(referrals.byAccount)) {
      if (memberKey === identity.key) continue;
      const chain = [];
      let cursor = memberKey;
      let level = 0;
      let reached = false;
      const seen = new Set();
      while (cursor && !seen.has(cursor) && level < 10) {
        seen.add(cursor);
        const parent = referrals.byAccount[cursor];
        if (!parent) break;
        level += 1;
        if (parent.sponsorKey === identity.key) {
          reached = true;
          break;
        }
        chain.push(parent.sponsorKey);
        cursor = parent.sponsorKey;
      }
      if (!reached) continue;
      const memberIdentity = identityFromKey(memberKey);
      let volumeCents = 0;
      let lastAt = null;
      let active = false;
      if (memberIdentity) {
        const { events, projection: memberProjection } = await projectionFor(memberIdentity);
        const income = memberProjection.entries.filter((entry) => entry.kind === 'income' && entry.status !== 'failed');
        volumeCents = income.reduce((total, entry) => total + cents(entry.amountCents), 0);
        lastAt = events.length ? events[events.length - 1].at : null;
        active = events.some((event) => event.type === 'earning.verified' && ctx.now() - Date.parse(event.at) <= 30 * DAY);
      }
      const myCommission = commissionEntries
        .filter((entry) => entry.sourceEventId && entry.level)
        .reduce((total, entry) => total + 0, 0);
      void myCommission;
      members.push({
        id: memberKey,
        name: maskAccount(link.account || memberKey),
        level,
        parentId: level === 1 ? 'root' : link.sponsorKey,
        status: active ? 'active' : 'inactive',
        joinedAt: link.at || null,
        lastActivityAt: lastAt,
        volumeCents,
      });
    }
    members.sort((a, b) => a.level - b.level || (a.joinedAt || '').localeCompare(b.joinedAt || ''));
    return {
      demo: false,
      code: referralCode(identity.key),
      rates: { direct: config.direct, network: config.network, levels: config.levels },
      configVersion: config.version || 1,
      dashboard: {
        directReferrals: members.filter((member) => member.level === 1).length,
        totalMembers: members.length,
        activeMembers: members.filter((member) => member.status === 'active').length,
        networkRevenueCents: members.reduce((total, member) => total + cents(member.volumeCents), 0),
        commission,
      },
      tree: { root: 'You', members },
      history,
    };
  }

  // ---------- quests view ----------
  function questsView(identity, projection, state, nowMs) {
    const progressXp = projection.xp + (state.xpBaseline || 0);
    const progressPoints = projection.points + (state.pointsBaseline || 0);
    const progress = levelOf(progressXp);
    const completed = Object.values(projection.quests || {}).filter((status) => status === 'completed').length;
    const badges = [];
    if (completed >= 1) badges.push({ id: 'first-trail', name: 'First Trail', note: 'Completed your first mission' });
    if (progress.level >= 2) badges.push({ id: 'level-two', name: 'Trail Guide II', note: 'Reached level 2' });
    if (completed >= 3) badges.push({ id: 'trailblazer', name: 'Trailblazer', note: 'Completed three missions' });
    const achievements = [
      { id: 'first-trail', name: 'First Trail', earned: completed >= 1, note: 'Complete one mission' },
      { id: 'level-two', name: 'Trail Guide II', earned: progress.level >= 2, note: 'Reach level 2' },
      { id: 'trailblazer', name: 'Trailblazer', earned: completed >= 3, note: 'Complete three missions' },
    ];
    const quests = QUEST_CATALOGUE.map((quest) => ({ ...quest, status: (projection.quests || {})[quest.id] || 'available', demo: Boolean(identity.demo) }));
    const questMoney = projection.entries.filter((entry) => (entry.kind === 'income' || entry.kind === 'reversal') && entry.source === 'quest');
    const pendingRewardsCents = questMoney.filter((entry) => entry.status === 'pending').reduce((total, entry) => total + cents(entry.amountCents), 0);
    const confirmedRewardsCents = questMoney.filter((entry) => entry.status === 'confirmed').reduce((total, entry) => total + cents(entry.amountCents), 0);
    return {
      demo: Boolean(identity.demo),
      categories: QUEST_CATEGORIES,
      quests,
      progress: {
        level: progress.level,
        xp: progress.xp,
        xpIntoLevel: progress.xpIntoLevel,
        xpForNext: progress.xpForNext,
        points: Math.max(0, progressPoints),
        badges,
        achievements,
        completed,
        pendingRewardsCents,
        confirmedRewardsCents,
      },
      asOf: iso(nowMs),
    };
  }

  // ---------- wallet view ----------
  async function walletView(identity, state, projection, totals, nowMs) {
    const live = await readWalletService(ctx, identity.token);
    if (identity.mode === 'guest') {
      const portfolio = demoPortfolio(nowMs);
      const totalUsdCents = portfolio.tokens.reduce((sum, row) => sum + row.usdCents, 0)
        + portfolio.nfts.reduce((sum, row) => sum + row.usdCents, 0)
        + portfolio.staking.reduce((sum, row) => sum + row.usdCents, 0)
        + portfolio.vesting.reduce((sum, row) => sum + row.usdCents, 0);
      const lockedCents = portfolio.staking.reduce((sum, row) => sum + row.usdCents, 0);
      return {
        demo: true,
        asOf: iso(nowMs),
        source: 'sample',
        reason: live.reason || null,
        totalUsdCents,
        portfolio,
        linked: state.wallets,
        transfers: state.transfers,
        ledger: {
          availableCents: totals.availableCents,
          pendingIncomeCents: totals.pendingCents,
          pendingPayoutsCents: totals.pendingPayoutsCents,
          marketValueCents: totalUsdCents,
          lockedCents,
        },
        networks: Object.entries(NETWORKS).map(([id, network]) => ({ id, name: network.name, symbol: network.symbol })),
        note: 'Sample portfolio — the wallet service was not read for this guest workspace, so nothing here is a live balance.',
      };
    }
    const tokens = live.source === 'live'
      ? live.wallets.map((wallet) => ({
          id: wallet.id,
          chain: wallet.chain,
          symbol: (NETWORKS[wallet.chain] && NETWORKS[wallet.chain].symbol) || String(wallet.chain || '').toUpperCase(),
          amount: null,
          usdCents: wallet.usdCents,
          usdReason: wallet.usdReason,
          address: wallet.address,
          label: wallet.label,
          live: true,
          watchOnly: true,
        }))
      : [];
    const totalUsdCents = live.source === 'live' ? tokens.reduce((sum, row) => sum + (Number.isFinite(row.usdCents) ? row.usdCents : 0), 0) : null;
    return {
      demo: false,
      asOf: iso(nowMs),
      source: live.source,
      reason: live.reason,
      totalUsdCents,
      portfolio: { tokens, nfts: [], staking: [], vesting: [] },
      linked: state.wallets,
      transfers: state.transfers,
      ledger: {
        availableCents: totals.availableCents,
        pendingIncomeCents: totals.pendingCents,
        pendingPayoutsCents: totals.pendingPayoutsCents,
        marketValueCents: totalUsdCents,
        lockedCents: live.source === 'live' ? 0 : null,
      },
      networks: Object.entries(NETWORKS).map(([id, network]) => ({ id, name: network.name, symbol: network.symbol })),
      note: live.source === 'live'
        ? 'Read live from the wallet service. The wallet is watch-only: AIGAMERIA holds no key and signs nothing.'
        : `No live wallet balance is shown: ${live.reason || 'the wallet service did not answer.'}`,
    };
  }

  // ---------- summary ----------
  async function summaryOf(identity, state, projection, events, integrity, nowMs) {
    const totals = totalsOf(projection.entries);
    const perf = monthlyPerformanceOf(projection.entries, nowMs);
    const sources = incomeSourcesOf(projection.entries);
    const referral = await referralNetwork(identity);
    const quests = questsView(identity, projection, state, nowMs);
    const live = await readWalletService(ctx, identity.token);
    let crypto;
    if (identity.mode === 'guest') {
      const portfolio = demoPortfolio(nowMs);
      const sampleTotal = portfolio.tokens.reduce((sum, row) => sum + row.usdCents, 0)
        + portfolio.nfts.reduce((sum, row) => sum + row.usdCents, 0)
        + portfolio.staking.reduce((sum, row) => sum + row.usdCents, 0)
        + portfolio.vesting.reduce((sum, row) => sum + row.usdCents, 0);
      crypto = { source: 'sample', totalUsdCents: sampleTotal, reason: live.reason || 'Sample portfolio for a guest workspace.', assets: portfolio.tokens, sample: true };
    } else if (live.source === 'live') {
      const total = live.wallets.reduce((sum, wallet) => sum + (Number.isFinite(wallet.usdCents) ? wallet.usdCents : 0), 0);
      crypto = { source: 'live', totalUsdCents: total, reason: null, assets: live.wallets, sample: false };
    } else {
      crypto = { source: 'unavailable', totalUsdCents: null, reason: live.reason, assets: [], sample: false };
    }
    const insights = recommendationsFor(projection, totals, sources, nowMs);
    const recent = projection.entries.slice().sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 6).map(publicEntry);
    return {
      mode: identity.mode,
      workspace: identity.key,
      demo: Boolean(identity.demo),
      account: identity.mode === 'account' ? maskAccount(identity.account) : null,
      asOf: iso(nowMs),
      totals: {
        totalEarnedCents: totals.totalEarnedCents,
        availableCents: totals.availableCents,
        pendingCents: totals.pendingCents,
        expensesCents: totals.expensesCents,
        payoutsCents: totals.payoutsCents,
        pendingPayoutsCents: totals.pendingPayoutsCents,
        monthlyPerformance: perf,
      },
      sources,
      crypto,
      referral: {
        code: referral.code,
        directReferrals: referral.dashboard.directReferrals,
        totalMembers: referral.dashboard.totalMembers,
        activeMembers: referral.dashboard.activeMembers,
        networkRevenueCents: referral.dashboard.networkRevenueCents,
        commission: referral.dashboard.commission,
      },
      quests: {
        active: quests.quests.filter((quest) => quest.status === 'active').slice(0, 4),
        available: quests.quests.filter((quest) => quest.status === 'available').length,
        progress: quests.progress,
      },
      recommendation: insights[0] || null,
      recent,
      audit: { length: events.length, head: integrity.head || GENESIS, integrity: integrity.ok },
    };
  }

  // ---------- sponsor views ----------
  function sponsorPerformance(projection) {
    const confirmedCents = projection.entries.filter((entry) => entry.kind === 'income' && entry.status === 'confirmed' && entry.source === 'sponsor').reduce((sum, entry) => sum + cents(entry.amountCents), 0);
    const pendingCents = projection.entries.filter((entry) => entry.kind === 'income' && entry.status === 'pending' && entry.source === 'sponsor').reduce((sum, entry) => sum + cents(entry.amountCents), 0);
    return { confirmedCents, pendingCents };
  }

  async function sponsorView(identity, state, projection, nowMs) {
    const sponsor = state.sponsor;
    const profile = sponsor.profile || null;
    const directory = await directoryNow();
    const isGuest = identity.mode === 'guest';

    let opportunities;
    let creators;
    if (isGuest) {
      opportunities = DEMO_SPONSOR_BRANDS;
      creators = DEMO_CREATORS;
    } else {
      const others = Object.entries(directory.byKey).filter(([key]) => key !== identity.key).map(([key, entry]) => ({ id: key, accountKey: key, ...entry }));
      opportunities = others.filter((entry) => entry.role === 'brand');
      creators = others.filter((entry) => entry.role === 'creator');
    }

    const matches = opportunities.map((brand) => {
      let score = 40;
      const haystack = `${(profile && profile.category) || ''} ${(profile && profile.audience) || ''} ${(profile && profile.platforms) || ''}`.toLowerCase();
      const words = `${brand.industry || ''} ${brand.category || ''} ${brand.audience || ''}`.toLowerCase().split(/[^a-z]+/);
      for (const word of words) {
        if (word.length > 3 && haystack.includes(word)) score += 12;
      }
      return { ...brand, matchScore: Math.min(95, score), demo: Boolean(isGuest) };
    }).sort((a, b) => b.matchScore - a.matchScore);

    const performance = sponsorPerformance(projection);
    const budgetCents = sponsor.campaigns.reduce((sum, campaign) => sum + cents(campaign.budgetCents), 0);
    const contracts = [];
    if (isGuest) {
      contracts.push(...sponsor.contracts);
    } else {
      for (const ref of sponsor.contractRefs || []) {
        const owner = identityFromKey(ref.creatorKey);
        if (!owner) continue;
        const ownerState = await stateFor(owner);
        const contract = ownerState.sponsor.contracts.find((row) => row.id === ref.contractId);
        if (contract) contracts.push(contract);
      }
      for (const own of sponsor.contracts) {
        if (!contracts.some((row) => row.id === own.id)) contracts.push(own);
      }
    }
    return {
      demo: Boolean(identity.demo),
      mode: identity.mode,
      asOf: iso(nowMs),
      profile,
      brand: sponsor.brand,
      campaigns: sponsor.campaigns,
      creators,
      sponsorOpportunities: opportunities,
      matches,
      applications: isGuest ? sponsor.applications : sponsor.inbox.filter((item) => item.kind === 'application'),
      proposals: sponsor.proposals,
      offers: sponsor.offers,
      sentOffers: sponsor.sentOffers,
      inbox: sponsor.inbox,
      contracts,
      performance: {
        confirmedCents: performance.confirmedCents,
        pendingCents: performance.pendingCents,
        budgetCents,
        roiPct: budgetCents > 0 ? Math.round((performance.confirmedCents / budgetCents) * 1000) / 10 : null,
        activeContracts: contracts.filter((contract) => contract.status === 'active').length,
      },
    };
  }

  async function createContract(identity, state, source, offer, nowMs) {
    const months = Math.max(1, Math.min(36, Math.round(Number(source.months) || 1)));
    const totalCents = Math.abs(cents(source.amountCents));
    const perMonth = Math.floor(totalCents / months);
    const milestones = Array.from({ length: months }, (_, index) => {
      const isLast = index === months - 1;
      return {
        id: uid('ms'),
        title: `Month ${index + 1} deliverable`,
        amountCents: isLast ? totalCents - perMonth * (months - 1) : perMonth,
        status: 'pending',
        deliveredAt: null,
        confirmedAt: null,
        paymentStatus: 'unpaid',
        payingEventId: null,
      };
    });
    const brandName = String((offer && offer.from) || source.brandName || source.target || source.from || 'Sponsor');
    const brandKey = (offer && offer.fromKey) || source.brandKey || null;
    const contract = {
      id: uid('contract'),
      demo: Boolean(identity.demo),
      offerId: (offer && offer.id) || source.id || null,
      brandKey,
      brandName,
      brand: (offer && offer.brand) || { name: brandName, mark: markOf(brandName) },
      creatorKey: identity.key,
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
      milestones,
    };
    state.sponsor.contracts.unshift(contract);
    return contract;
  }

  async function eventFor(identity, inputs) {
    const list = [].concat(inputs).map((event) => ({ ...event, userId: event.userId || identity.key }));
    return logFor(identity).append(list);
  }

  // ---------- earning ingest (service or verified source) ----------
  async function ingestEarning(target, body, headers) {
    const source = String(body.source || '').trim().toLowerCase();
    if (!EARNING_SOURCES.includes(source)) return fail(422, `The source must be one of: ${EARNING_SOURCES.join(', ')}.`);
    const externalId = String(body.externalId || '').trim();
    if (externalId.length < 3 || externalId.length > 120) return fail(422, 'A verified earning needs an externalId of 3 to 120 characters.');
    const type = String(body.type || 'earning').trim().slice(0, 40) || 'earning';
    const amountCents = Math.round(Number(body.amountCents));
    if (!Number.isFinite(amountCents) || amountCents <= 0 || amountCents > 1e12) return fail(422, 'Enter an amount above zero.');
    const verification = body.verification && typeof body.verification === 'object'
      ? { method: String(body.verification.method || '').trim().slice(0, 60), reference: String(body.verification.reference || '').trim().slice(0, 200) }
      : null;
    if (!verification || !verification.method || !verification.reference) {
      return fail(422, 'A verified earning needs a verification method and a reference from its source.');
    }
    const label = String(body.label || '').trim().slice(0, 120) || `${SOURCE_LABELS[source]} earning`;
    const key = `${source}|${externalId}|${type}`;
    return queue(target.key, async () => {
      const log = logFor(target);
      const events = await log.load();
      const { projection } = await projectionFor(target);
      if (projection.earningKeys.has(key)) {
        const existing = projection.earningKeys.get(key);
        const entry = projection.entries.find((row) => row.eventId === existing.id);
        return ok(200, { duplicate: true, event: existing, entry: entry ? publicEntry(entry) : null, message: 'This earning event was already recorded; no second entry was created.' });
      }
      const [written] = await log.append([{
        userId: target.key,
        type: 'earning.verified',
        data: {
          source,
          externalId,
          type,
          label,
          amountCents,
          asset: 'USD',
          verification,
          demo: Boolean(target.demo),
        },
        idempotencyKey: `earning:${key}`,
      }]);
      const commissions = await appendCommissionFor(written, Boolean(target.demo));
      const nextProjection = await projectionFor(target);
      const entry = nextProjection.projection.entries.find((row) => row.eventId === written.id);
      return ok(201, {
        event: written,
        entry: entry ? publicEntry(entry) : null,
        commissions: commissions.map((event) => ({ eventId: event.id, beneficiary: event.userId, amountCents: event.data.amountCents, level: event.data.level })),
        notes: 'The earning is recorded as pending; it becomes available after its approval.',
      });
    });
  }

  async function approveEarning(target, eventId) {
    return queue(target.key, async () => {
      const log = logFor(target);
      const { projection } = await projectionFor(target);
      const entry = projection.earningEntries.get(eventId);
      if (!entry) return fail(404, 'That earning event was not found in this ledger.');
      if (entry.status !== 'pending') return fail(409, 'That earning is already approved.');
      const [written] = await log.append([{ userId: target.key, type: 'earning.approved', data: { eventId, demo: Boolean(target.demo) } }]);
      return ok(200, { event: written, entry: publicEntry({ ...entry, status: 'confirmed', approvalEventId: written.id, approvedAt: written.at }), totals: totalsOf((await projectionFor(target)).projection.entries) });
    });
  }

  async function reverseEarning(target, eventId, body) {
    const reason = String(body.reason || '').trim();
    if (reason.length < 3) return fail(422, 'A reversal needs a reason.');
    return queue(target.key, async () => {
      const log = logFor(target);
      const { projection } = await projectionFor(target);
      const entry = projection.earningEntries.get(eventId);
      if (!entry) return fail(404, 'That earning event was not found in this ledger.');
      const remaining = entry.amountCents - entry.reversedCents;
      if (remaining <= 0) return fail(409, 'That earning has already been fully reversed.');
      const asked = body.amountCents === undefined ? remaining : Math.round(Number(body.amountCents));
      if (!Number.isFinite(asked) || asked <= 0) return fail(422, 'Enter a reversal amount above zero.');
      if (asked > remaining) return fail(422, `A reversal can be at most ${money(remaining)} on this entry.`);
      const [written] = await log.append([{ userId: target.key, type: 'earning.reversed', data: { eventId, amountCents: asked, reason, demo: Boolean(entry.demo) } }]);
      const next = await projectionFor(target);
      const reversal = next.projection.entries.find((row) => row.eventId === written.id);
      const original = next.projection.earningEntries.get(eventId);
      return ok(201, { event: written, entry: reversal ? publicEntry(reversal) : null, original: original ? publicEntry(original) : null, totals: totalsOf(next.projection.entries) });
    });
  }

  // ---------- service identity check ----------
  function serviceAuthorised(headers) {
    if (!ctx.serviceKey) return { ok: false, status: 503, error: 'The economy service key is not configured.' };
    if (String(headers['x-economy-service-key'] || '') !== ctx.serviceKey) return { ok: false, status: 401, error: 'The service key was not accepted.' };
    return { ok: true };
  }

  function targetIdentityOf(body, headers) {
    const byKey = String((body && body.accountKey) || headers['x-economy-account-key'] || '').trim();
    if (byKey.startsWith('acct-')) {
      const identity = identityFromKey(byKey);
      if (identity) return identity;
    }
    const account = String((body && body.account) || headers['x-economy-account'] || '').trim().toLowerCase();
    if (!validAccount(account)) return null;
    const hash = accountHash(account);
    return { mode: 'account', key: `acct-${hash}`, hash, account, dir: path.join(economyRoot, 'accounts', hash), demo: false, token: '' };
  }

  async function auditView(identity) {
    const { events, integrity, projection } = await projectionFor(identity);
    return {
      mode: identity.mode,
      demo: Boolean(identity.demo),
      integrity,
      length: events.length,
      head: integrity.head || GENESIS,
      events: events.slice(-120).map((event) => ({
        seq: event.seq,
        id: event.id,
        type: event.type,
        at: event.at,
        hash: event.hash,
        prevHash: event.prevHash,
        amountCents: event.data && event.data.amountCents !== undefined ? event.data.amountCents : null,
      })),
      totals: totalsOf(projection.entries),
    };
  }

  // ---------- the request handler ----------
  async function handle(method, pathname, searchParams, body, headers) {
    const query = searchParams || new URLSearchParams();
    const h = headers || {};
    const route = pathname.replace(/^\/api\/economy\/?/, '').replace(/\/+$/, '');
    const nowMs = ctx.now();
    const payload = body || {};

    if (!rateCheck('all', ctx.rateLimit.perMinute)) return fail(429, 'Too many requests. Try again in a moment.');
    if (method !== 'GET' && !rateCheck('mutate', ctx.rateLimit.mutationsPerMinute)) return fail(429, 'Too many changes at once. Try again in a moment.');

    // Service routes: authenticated with the service key, never with a user token.
    const isServiceRoute = /^(events\/earnings|events\/earnings\/[^/]+\/(approve|reverse)|commissions\/[^/]+\/pay|commission\/config)$/.test(route);
    if (isServiceRoute) {
      const auth = serviceAuthorised(h);
      if (!auth.ok) return fail(auth.status, auth.error);
      if (!rateCheck('service', ctx.rateLimit.servicePerMinute)) return fail(429, 'Too many service requests. Try again in a moment.');
    }

    // ----- service: commission configuration -----
    if (route === 'commission/config') {
      if (method === 'GET') {
        const config = await commissionConfigNow();
        return ok(200, { config });
      }
      if (method === 'PUT') {
        const saved = await saveCommissionConfig(ctx.dataDir, payload);
        if (saved.error) return fail(422, saved.error);
        commissionConfig = saved.config;
        return ok(200, { config: saved.config });
      }
      return fail(405, 'Method not allowed');
    }

    // ----- service: earning events -----
    if (method === 'POST' && route === 'events/earnings') {
      const target = targetIdentityOf(payload, h);
      if (!target) return fail(404, 'Name the account this earning belongs to.');
      return ingestEarning(target, payload, h);
    }
    const earningAction = route.match(/^events\/earnings\/(evt-\d+)\/(approve|reverse)$/);
    if (method === 'POST' && earningAction) {
      const eventId = earningAction[1];
      if (earningAction[2] === 'approve') {
        const identityHeader = targetIdentityOf(payload, h);
        let target = identityHeader;
        if (!target) {
          const session = await identityOf(h, query);
          if (session.error) return fail(session.error.status, session.error.error);
          target = session.identity;
        }
        return approveEarning(target, eventId);
      }
      const identityHeader = targetIdentityOf(payload, h);
      if (!identityHeader) return fail(404, 'Name the account this reversal belongs to.');
      return reverseEarning(identityHeader, eventId, payload);
    }
    // The service pays a confirmed commission of a named account.
    const payAction = route.match(/^commissions\/(evt-\d+)\/pay$/);
    if (method === 'POST' && payAction) {
      const target = targetIdentityOf(payload, h);
      if (!target) return fail(404, 'Name the account whose commission is paid.');
      return queue(target.key, async () => {
        const log = logFor(target);
        const latest = await projectionFor(target);
        const entry = latest.projection.commissionEntries.get(payAction[1]);
        if (!entry) return fail(404, 'That commission event was not found in this ledger.');
        if (entry.status !== 'confirmed') return fail(409, 'Only a confirmed commission can be paid.');
        const [written] = await log.append([{ userId: target.key, type: 'commission.paid', data: { eventId: payAction[1], demo: Boolean(target.demo) } }]);
        return ok(200, {
          event: written,
          commission: publicEntry({ ...entry, status: 'paid', paidEventId: written.id, paidAt: written.at }),
          totals: totalsOf((await projectionFor(target)).projection.entries),
        });
      });
    }

    // ----- the caller identity for every user route -----
    const resolved = await identityOf(h, query);
    if (resolved.error) return fail(resolved.error.status, resolved.error.error);
    const identity = resolved.identity;
    const state = await stateFor(identity);
    const idempotencyKey = String(h['idempotency-key'] || payload.idempotencyKey || '').trim();
    const idempotencySlot = idempotencyKey ? `${method} ${route} ${idempotencyKey}` : null;
    if (method !== 'GET' && idempotencySlot && state.idempotency[idempotencySlot]) {
      const stored = state.idempotency[idempotencySlot];
      if (nowMs - Date.parse(stored.at) < DAY) {
        return ok(stored.status, { ...stored.body, replayed: true });
      }
    }
    const result = await userRoute(method, route, query, payload, h, identity, state);
    if (method !== 'GET' && idempotencySlot && result.status < 500) {
      state.idempotency[idempotencySlot] = { at: iso(nowMs), status: result.status, body: result.body };
      const keys = Object.keys(state.idempotency);
      if (keys.length > 120) {
        keys.sort((a, b) => String(state.idempotency[a].at).localeCompare(String(state.idempotency[b].at)));
        for (const key of keys.slice(0, keys.length - 120)) delete state.idempotency[key];
      }
      await saveState(identity, state);
    }
    return result;
  }

  async function userRoute(method, route, query, payload, h, identity, state) {
    const nowMs = ctx.now();
    const { projection, events, integrity } = await projectionFor(identity);

    // ----- session -----
    if (method === 'GET' && route === 'session') {
      const config = await commissionConfigNow();
      // An account's referral code is known as soon as its session is read, so
      // another account can claim the code before anyone has claimed from it.
      if (identity.mode === 'account') {
        const code = referralCode(identity.key);
        const index = await loadReferrals(ctx.dataDir);
        if (index.byCode[code] !== identity.key) {
          index.byCode[code] = identity.key;
          await saveReferrals(ctx.dataDir, index);
        }
      }
      return ok(200, {
        mode: identity.mode,
        demo: Boolean(identity.demo),
        account: identity.mode === 'account' ? maskAccount(identity.account) : null,
        accountKey: identity.mode === 'account' ? identity.key : null,
        referralCode: referralCode(identity.key),
        commission: { direct: config.direct, network: config.network, levels: config.levels, version: config.version || 1 },
        serviceConfigured: Boolean(ctx.serviceKey),
      });
    }

    // ----- summary / series / ledger / reports -----
    if (method === 'GET' && route === 'summary') {
      return ok(200, await summaryOf(identity, state, projection, events, integrity, nowMs));
    }
    if (method === 'GET' && route === 'series') {
      const built = buildSeries(projection.entries, {
        range: query.get('range') || '30d',
        series: query.get('series') || 'gross',
        from: query.get('from') || '',
        to: query.get('to') || '',
      }, nowMs);
      if (built.error) return fail(422, built.error);
      return ok(200, { ...built, demo: Boolean(identity.demo), mode: identity.mode });
    }
    if (method === 'GET' && route === 'ledger') {
      const totals = totalsOf(projection.entries);
      return ok(200, {
        demo: Boolean(identity.demo),
        mode: identity.mode,
        asOf: iso(nowMs),
        totals: {
          totalEarnedCents: totals.totalEarnedCents,
          availableCents: totals.availableCents,
          pendingCents: totals.pendingCents,
          expensesCents: totals.expensesCents,
          payoutsCents: totals.payoutsCents,
          pendingPayoutsCents: totals.pendingPayoutsCents,
        },
        entries: projection.entries.slice().sort((a, b) => (a.at < b.at ? 1 : -1)).map(publicEntry),
        integrity,
      });
    }
    if (method === 'GET' && route === 'reports') {
      return ok(200, { demo: Boolean(identity.demo), mode: identity.mode, ...reportsOf(projection.entries, nowMs) });
    }
    if (method === 'GET' && route === 'audit') {
      return ok(200, await auditView(identity));
    }

    // ----- reversal by the owner -----
    if (method === 'POST' && route === 'ledger/reversals') {
      const eventId = String(payload.eventId || '').trim();
      if (!/^evt-\d+$/.test(eventId)) return fail(422, 'Name the earning event to reverse.');
      return reverseEarning(identity, eventId, payload);
    }

    // ----- quests -----
    if (method === 'GET' && route === 'quests') {
      return ok(200, questsView(identity, projection, state, nowMs));
    }
    const questMatch = route.match(/^quests\/([a-z0-9-]+)\/(accept|complete)$/);
    if (method === 'POST' && questMatch) {
      const quest = questById(questMatch[1]);
      if (!quest) return fail(404, 'That quest is not in the quest catalogue.');
      const current = (projection.quests || {})[quest.id] || 'available';
      if (questMatch[2] === 'accept') {
        if (current === 'completed') return fail(409, 'This quest is already completed.');
        if (current === 'available') {
          await appendQuest(identity, 'quest.accepted', { questId: quest.id, xp: 0, points: 0, demo: Boolean(identity.demo) });
        }
        const next = await projectionFor(identity);
        return ok(200, {
          quest: { ...quest, status: 'active', demo: Boolean(identity.demo) },
          progress: questsView(identity, next.projection, state, nowMs).progress,
          demo: Boolean(identity.demo),
        });
      }
      if (current !== 'active') return fail(409, 'Accept the quest before marking it complete.');
      const before = levelOf((projection.xp || 0) + (state.xpBaseline || 0));
      await appendQuest(identity, 'quest.completed', { questId: quest.id, xp: quest.xp, points: quest.points, demo: Boolean(identity.demo) });
      const next = await projectionFor(identity);
      const view = questsView(identity, next.projection, state, nowMs);
      return ok(200, {
        quest: { ...quest, status: 'completed', demo: Boolean(identity.demo) },
        progress: view.progress,
        entry: null,
        levelUp: view.progress.level > before.level ? { from: before.level, to: view.progress.level } : null,
        rewardNote: `+${quest.xp} XP and +${quest.points} points. This quest created no money: its reward is paid only when a verified earning event of its source arrives.`,
        moneyCreated: false,
        demo: Boolean(identity.demo),
      });
    }

    // ----- referral -----
    if (method === 'GET' && route === 'referrals') {
      const view = await referralNetwork(identity);
      return ok(200, { ...view, asOf: iso(nowMs) });
    }
    if (method === 'POST' && route === 'referrals/claim') {
      if (identity.mode !== 'account') return fail(409, 'A guest workspace has no account to claim a referral for.');
      const claimed = await claimReferral(ctx.dataDir, { memberKey: identity.key, memberAccount: identity.account, code: payload.code, at: nowMs });
      if (claimed.error) return fail(claimed.status, claimed.error);
      await eventFor(identity, [{ type: 'referral.claimed', data: { sponsorKey: claimed.sponsorKey, demo: false } }]);
      return ok(201, { sponsorKey: claimed.sponsorKey, code: String(payload.code || '').toUpperCase(), demo: false });
    }

    // ----- commissions -----
    if (method === 'GET' && route === 'commissions') {
      const commissions = projection.entries
        .filter((entry) => entry.kind === 'commission')
        .slice()
        .sort((a, b) => (a.at < b.at ? 1 : -1))
        .map((entry) => ({
          ...publicEntry(entry),
          memberName: entry.memberKey ? maskAccount(entry.memberKey) : null,
          sourceEventId: entry.sourceEventId || null,
          level: entry.level || null,
          rate: entry.rate != null ? entry.rate : null,
        }));
      const totals = totalsOf(projection.entries);
      return ok(200, { demo: Boolean(identity.demo), mode: identity.mode, commissions, totals, rates: await referralConfig() });
    }
    const commissionAction = route.match(/^commissions\/(evt-\d+)\/(approve|pay)$/);
    if (method === 'POST' && commissionAction) {
      const eventId = commissionAction[1];
      const action = commissionAction[2];
      if (action === 'pay' && !serviceAuthorised(h).ok) return fail(serviceAuthorised(h).status, serviceAuthorised(h).error);
      return queue(identity.key, async () => {
        const log = logFor(identity);
        const latest = await projectionFor(identity);
        const entry = latest.projection.commissionEntries.get(eventId);
        if (!entry) return fail(404, 'That commission event was not found in this ledger.');
        const ownerEvent = latest.events.find((event) => event.id === eventId);
        if (!ownerEvent || ownerEvent.userId !== identity.key) return fail(403, 'That commission belongs to another account.');
        if (action === 'approve') {
          if (entry.status !== 'pending') return fail(409, 'That commission is not pending.');
          const [written] = await log.append([{ userId: identity.key, type: 'commission.approved', data: { eventId, demo: Boolean(identity.demo) } }]);
          return ok(200, { event: written, commission: publicEntry({ ...entry, status: 'confirmed', approvalEventId: written.id, approvedAt: written.at }), totals: totalsOf((await projectionFor(identity)).projection.entries) });
        }
        if (entry.status !== 'confirmed') return fail(409, 'Only a confirmed commission can be paid.');
        const [written] = await log.append([{ userId: identity.key, type: 'commission.paid', data: { eventId, demo: Boolean(identity.demo) } }]);
        return ok(200, { event: written, commission: publicEntry({ ...entry, status: 'paid', paidEventId: written.id, paidAt: written.at }), totals: totalsOf((await projectionFor(identity)).projection.entries) });
      });
    }

    // ----- advisor -----
    if (method === 'GET' && route === 'advisor') {
      const totals = totalsOf(projection.entries);
      const sources = incomeSourcesOf(projection.entries);
      const referral = await referralNetwork(identity);
      const insights = recommendationsFor(projection, totals, sources, nowMs);
      const stored = (state.advisor && Array.isArray(state.advisor.messages)) ? state.advisor.messages : [];
      const messages = stored.length
        ? stored
        : [{ id: uid('msg'), role: 'guide', text: advisorGreeting(projection, totals, nowMs, { demo: Boolean(identity.demo) }), at: iso(nowMs), citations: [], source: 'deterministic', model: null, demo: Boolean(identity.demo) }];
      return ok(200, {
        demo: Boolean(identity.demo),
        mode: identity.mode,
        asOf: iso(nowMs),
        messages,
        insights,
        modelConfigured: Boolean(ctx.provider),
        suggestions: [
          'Where did my income come from?',
          'What is pending approval right now?',
          'How can I earn more this week?',
          'How is my referral network doing?',
        ],
      });
    }
    if (method === 'POST' && route === 'advisor/ask') {
      const question = String(payload.question || '').trim().slice(0, 400);
      if (!question) return fail(422, 'Ask the guide a question first.');
      const totals = totalsOf(projection.entries);
      const sources = incomeSourcesOf(projection.entries);
      const referral = await referralNetwork(identity);
      const walletIdentity = identity;
      const wallet = await walletView(walletIdentity, state, projection, totals, nowMs);
      const extra = { demo: Boolean(identity.demo), sources, referral, wallet };
      let provider = null;
      if (ctx.provider) {
        try {
          provider = await ctx.provider();
        } catch {
          provider = null;
        }
      }
      const answer = await adviseWithModel({
        projection, totals, question, extra, provider, aiComplete: ctx.aiComplete, nowMs,
      });
      const stored = state.advisor && Array.isArray(state.advisor.messages) ? state.advisor.messages : [];
      if (!stored.length) {
        stored.push({ id: uid('msg'), role: 'guide', text: advisorGreeting(projection, totals, nowMs, { demo: Boolean(identity.demo) }), at: iso(nowMs), citations: [], source: 'deterministic', model: null, demo: Boolean(identity.demo) });
      }
      stored.push({ id: uid('msg'), role: 'user', text: question, at: iso(nowMs) });
      stored.push({ id: uid('msg'), role: 'guide', text: answer.reply, at: iso(nowMs), citations: answer.citations || [], source: answer.source, model: answer.model || null, groundingError: answer.error || null, demo: Boolean(identity.demo) });
      state.advisor = { messages: stored.slice(-40) };
      await saveState(identity, state);
      const insights = recommendationsFor(projection, totals, sources, nowMs);
      const recommendation = insights.find((item) => (answer.citations || []).some((id) => (item.citations || []).includes(id))) || null;
      return ok(200, { reply: answer.reply, citations: answer.citations || [], source: answer.source, model: answer.model || null, error: answer.error || null, recommendation, messages: state.advisor.messages, demo: Boolean(identity.demo) });
    }

    // ----- wallet -----
    if (method === 'GET' && route === 'wallet') {
      return ok(200, await walletView(identity, state, projection, totalsOf(projection.entries), nowMs));
    }
    if (method === 'POST' && route === 'wallet/link') {
      const address = String(payload.address || '').trim();
      if (address.length < 16 || address.length > 120) return fail(422, 'That is not a wallet address.');
      const chain = String(payload.chain || '').toLowerCase() || chainOfAddress(address);
      const network = NETWORKS[chain];
      if (!network) return fail(422, 'The network must be btc, eth, sol or trx.');
      if (!network.pattern.test(address)) return fail(422, `That is not a ${network.name} address.`);
      if (state.wallets.some((wallet) => wallet.address === address)) return fail(409, 'That wallet is already linked to this workspace.');
      const record = {
        id: uid('wallet'),
        chain,
        address,
        label: String(payload.label || '').trim().slice(0, 40) || `${network.symbol} wallet`,
        selfCustody: Boolean(payload.selfCustody),
        createdAt: iso(nowMs),
        demo: Boolean(identity.demo),
      };
      state.wallets.push(record);
      await saveState(identity, state);
      await eventFor(identity, [{ type: 'wallet.linked', data: { walletId: record.id, chain, address, demo: Boolean(identity.demo) } }]);
      return ok(201, { wallet: record, note: 'Only the address is kept here; no private key or seed phrase reaches the server.', demo: Boolean(identity.demo) });
    }
    const walletDelete = route.match(/^wallet\/([a-z0-9_-]+)$/);
    if (method === 'DELETE' && walletDelete) {
      const before = state.wallets.length;
      state.wallets = state.wallets.filter((wallet) => wallet.id !== walletDelete[1]);
      if (state.wallets.length === before) return fail(404, 'That wallet is not linked to this workspace.');
      await saveState(identity, state);
      return ok(200, { removed: true });
    }
    if (method === 'POST' && route === 'wallet/estimate') {
      const chain = String(payload.chain || '').toLowerCase() || 'btc';
      const estimated = estimateFee(chain, payload.amountCents);
      if (estimated.error) return fail(422, estimated.error);
      return ok(200, { ...estimated, demo: Boolean(identity.demo) });
    }
    if (method === 'POST' && route === 'wallet/transfer') {
      if (payload.confirm !== true) return fail(422, 'Confirm the transfer before it is sent.');
      const chain = String(payload.chain || '').toLowerCase();
      const network = NETWORKS[chain];
      if (!network) return fail(422, 'The network must be btc, eth, sol or trx.');
      const address = String(payload.address || '').trim();
      if (!network.pattern.test(address)) return fail(422, `That is not a ${network.name} address.`);
      const amountCents = Math.round(Number(payload.amountCents));
      if (!Number.isFinite(amountCents) || amountCents <= 0) return fail(422, 'Enter an amount above zero.');
      const totals = totalsOf(projection.entries);
      const finalCents = amountCents + network.feeCents;
      if (finalCents > totals.availableCents) {
        return fail(409, `Not enough available balance: ${money(totals.availableCents)} is available and the transfer with its fee is ${money(finalCents)}.`);
      }
      if (identity.mode === 'guest') {
        const transfer = {
          id: uid('transfer'),
          at: iso(nowMs),
          chain,
          symbol: network.symbol,
          asset: String(payload.asset || network.symbol).slice(0, 12),
          fromKey: identity.key,
          address,
          amountCents,
          feeCents: network.feeCents,
          finalCents,
          status: 'recorded',
          broadcast: false,
          txHash: null,
          verification: { method: 'sample', reference: 'sample request' },
          note: 'Sample request: recorded in your sample ledger. No key is held and nothing is broadcast on-chain.',
          demo: true,
        };
        state.transfers.unshift(transfer);
        await saveState(identity, state);
        await eventFor(identity, [{ type: 'payout.recorded', data: { transferId: transfer.id, label: `Transfer request to ${shortAddress(address)} (${network.symbol})`, amountCents: finalCents, demo: true } }]);
        return ok(201, {
          transfer,
          totals: totalsOf((await projectionFor(identity)).projection.entries),
          note: 'The sample transfer request is recorded in your ledger. Nothing was broadcast on-chain and no tx hash exists.',
          demo: true,
        });
      }
      const transfer = {
        id: uid('transfer'),
        at: iso(nowMs),
        chain,
        symbol: network.symbol,
        asset: String(payload.asset || network.symbol).slice(0, 12),
        fromKey: identity.key,
        address,
        amountCents,
        feeCents: network.feeCents,
        finalCents,
        status: 'intent',
        broadcast: false,
        signer: null,
        signature: null,
        signatureVerified: null,
        txHash: null,
        verification: null,
        note: 'Sign the payload in your own wallet, then submit the signature and the transaction hash. The server holds no key.',
        demo: false,
      };
      transfer.signPayload = signPayloadOf(transfer);
      state.transfers.unshift(transfer);
      await saveState(identity, state);
      await eventFor(identity, [{ type: 'transfer.intent', data: { transferId: transfer.id, chain, amountCents: finalCents, address, demo: false } }]);
      return ok(201, {
        transfer,
        totals,
        note: 'Transfer intent created. Sign the payload in your wallet, then submit the signature and the transaction hash. Nothing is marked paid until the transaction is confirmed.',
        demo: false,
      });
    }
    const transferAction = route.match(/^wallet\/transfer\/(transfer_[a-z0-9]+)\/(signature|txhash|confirm)$/);
    if (method === 'POST' && transferAction) {
      const transfer = state.transfers.find((row) => row.id === transferAction[1]);
      if (!transfer) return fail(404, 'That transfer was not found.');
      if (identity.mode === 'guest') return fail(409, 'A sample transfer needs no signature.');
      const action = transferAction[2];
      if (action === 'signature') {
        if (transfer.status !== 'intent') return fail(409, 'This transfer was already signed or submitted.');
        const signature = String(payload.signature || '').trim();
        if (!signature) return fail(422, 'Submit the signature from your wallet.');
        const signer = String(payload.signer || '').trim() || (state.wallets[0] && state.wallets[0].address) || '';
        if (!signer) return fail(422, 'Link the wallet that signs the transfer first.');
        transfer.signer = signer;
        transfer.signature = signature;
        if (transfer.chain === 'sol') {
          const checked = verifyEd25519({ address: signer, payload: transfer.signPayload, signatureBase64: signature });
          if (!checked.ok) return fail(422, `The signature was not accepted: ${checked.reason}`);
          transfer.signatureVerified = true;
        } else {
          transfer.signatureVerified = null;
          transfer.signatureNote = 'The signature is attached; a secp256k1 signature cannot be checked here without its own verifier.';
        }
        transfer.status = 'signed';
        transfer.signedAt = iso(nowMs);
        await saveState(identity, state);
        await eventFor(identity, [{ type: 'transfer.signed', data: { transferId: transfer.id, signer, verified: transfer.signatureVerified, demo: false } }]);
        return ok(200, { transfer, note: 'The signature is recorded. Broadcast the transaction in your wallet, then submit its transaction hash.', demo: false });
      }
      if (action === 'txhash') {
        if (transfer.status !== 'signed') return fail(409, 'Sign the transfer before its transaction hash is submitted.');
        const txHash = String(payload.txHash || '').trim();
        const network = NETWORKS[transfer.chain];
        if (!network.txPattern.test(txHash)) return fail(422, `That is not a ${network.name} transaction hash.`);
        transfer.txHash = txHash;
        transfer.status = 'submitted';
        transfer.submittedAt = iso(nowMs);
        transfer.broadcast = true;
        transfer.verification = { method: 'pending', reference: txHash };
        await saveState(identity, state);
        await eventFor(identity, [{ type: 'transfer.submitted', data: { transferId: transfer.id, txHash, demo: false } }]);
        return ok(200, { transfer, note: 'The transaction hash is recorded. The transfer stays submitted until the transaction is confirmed; it is not paid yet.', demo: false });
      }
      if (transfer.status !== 'submitted') return fail(409, 'Only a submitted transaction can be confirmed.');
      const serviceOk = Boolean(ctx.serviceKey) && String(h['x-economy-service-key'] || '') === ctx.serviceKey;
      let verified = null;
      if (serviceOk && payload.operator === true) {
        verified = { ok: true, confirmed: true, method: 'operator', reason: '', reference: String(payload.reference || transfer.txHash) };
      } else {
        const onChain = await ctx.verifyTx(transfer.chain, transfer.txHash);
        verified = { ok: onChain.ok, confirmed: Boolean(onChain.confirmed), method: 'chain', reason: onChain.reason || '', reference: transfer.txHash };
      }
      if (!verified.ok) return fail(502, `The transaction could not be verified: ${verified.reason || 'the explorer did not answer'}`);
      if (!verified.confirmed) return fail(409, `The transaction is not confirmed yet: ${verified.reason || 'the chain has not confirmed it'}`);
      return queue(identity.key, async () => {
        const [written] = await logFor(identity).append([{
          userId: identity.key,
          type: 'payout.confirmed',
          data: {
            transferId: transfer.id,
            label: `Payout to ${shortAddress(transfer.address)} (${transfer.symbol})`,
            amountCents: transfer.finalCents,
            txHash: transfer.txHash,
            verification: { method: verified.method, reference: verified.reference },
            demo: false,
          },
        }]);
        transfer.status = 'confirmed';
        transfer.confirmedAt = iso(nowMs);
        transfer.verification = { method: verified.method, reference: verified.reference };
        transfer.payoutEventId = written.id;
        await saveState(identity, state);
        const next = await projectionFor(identity);
        const entry = next.projection.entries.find((row) => row.eventId === written.id);
        return ok(200, {
          transfer,
          entry: entry ? publicEntry(entry) : null,
          totals: totalsOf(next.projection.entries),
          note: `The transaction is confirmed (${verified.method}); the payout is recorded in your ledger.`,
          demo: false,
        });
      });
    }

    // ----- sponsors -----
    if (method === 'GET' && route === 'sponsors') {
      return ok(200, await sponsorView(identity, state, projection, nowMs));
    }
    if (method === 'POST' && route === 'sponsors/profile') {
      const role = payload.role === 'brand' ? 'brand' : payload.role === 'creator' ? 'creator' : null;
      if (!role) return fail(422, 'Choose whether you are a creator or a brand.');
      const name = String(payload.name || '').trim().slice(0, 60);
      if (name.length < 2) return fail(422, 'Enter your name or brand name.');
      const profile = {
        role,
        name,
        category: String(payload.category || '').trim().slice(0, 60),
        audience: String(payload.audience || '').trim().slice(0, 80),
        platforms: String(payload.platforms || '').trim().slice(0, 80),
        contact: String(payload.contact || '').trim().slice(0, 80),
        updatedAt: iso(nowMs),
        demo: Boolean(identity.demo),
      };
      state.sponsor.profile = profile;
      if (role === 'brand') state.sponsor.brand = profile;
      await saveState(identity, state);
      if (identity.mode === 'account') {
        const directory = await directoryNow();
        directory.byKey[identity.key] = { ...profile, account: identity.account, updatedAt: iso(nowMs) };
        await saveDirectory(directory);
      }
      await eventFor(identity, [{ type: 'sponsor.profile.saved', data: { role, name, demo: Boolean(identity.demo) } }]);
      return ok(200, { profile, note: identity.demo ? 'Saved in this sample workspace. Sample data only.' : 'Saved to your account and listed in the sponsor directory.', demo: Boolean(identity.demo) });
    }
    if (method === 'POST' && route === 'sponsors/campaigns') {
      const name = String(payload.name || '').trim().slice(0, 80);
      if (name.length < 2) return fail(422, 'Name the campaign.');
      const budgetCents = Math.round(Number(payload.budgetCents));
      if (!Number.isFinite(budgetCents) || budgetCents <= 0) return fail(422, 'Enter a budget above zero.');
      if (budgetCents > 100_000_000) return fail(422, 'A campaign budget can be at most $1,000,000.');
      const campaign = {
        id: uid('campaign'),
        name,
        budgetCents,
        audience: String(payload.audience || '').trim().slice(0, 100),
        features: String(payload.features || '').trim().slice(0, 160),
        goal: String(payload.goal || '').trim().slice(0, 160),
        status: 'active',
        createdAt: iso(nowMs),
        demo: Boolean(identity.demo),
      };
      state.sponsor.campaigns.unshift(campaign);
      await saveState(identity, state);
      await eventFor(identity, [{ type: 'sponsor.campaign.created', data: { campaignId: campaign.id, budgetCents, demo: Boolean(identity.demo) } }]);
      return ok(201, { campaign, demo: Boolean(identity.demo) });
    }
    if (method === 'POST' && route === 'sponsors/proposals') {
      const profile = state.sponsor.profile;
      if (!profile) return fail(409, 'Create your sponsorship profile before sending a proposal.');
      const targetKey = String(payload.targetKey || '').trim();
      const target = String(payload.target || '').trim().slice(0, 80);
      const amountCents = Math.round(Number(payload.amountCents));
      if (!Number.isFinite(amountCents) || amountCents <= 0) return fail(422, 'Enter a proposal amount above zero.');
      const months = Math.round(Number(payload.months));
      if (!Number.isFinite(months) || months < 1 || months > 36) return fail(422, 'The proposal can run from 1 to 36 months.');
      if (identity.mode === 'account') {
        if (!targetKey || targetKey === identity.key) return fail(422, 'Choose the account the proposal is for.');
        const directory = await directoryNow();
        if (!directory.byKey[targetKey]) return fail(404, 'That account has no sponsor profile yet.');
      }
      const proposal = {
        id: uid('proposal'),
        direction: profile.role === 'brand' ? 'brand' : 'creator',
        fromName: profile.name,
        fromKey: identity.key,
        targetName: target || (targetKey ? maskAccount(targetKey) : ''),
        targetKey: targetKey || null,
        amountCents,
        months,
        note: String(payload.note || '').trim().slice(0, 300),
        status: 'sent',
        createdAt: iso(nowMs),
        demo: Boolean(identity.demo),
      };
      state.sponsor.proposals.unshift(proposal);
      await saveState(identity, state);
      await eventFor(identity, [{ type: 'sponsor.proposal.sent', data: { proposalId: proposal.id, targetKey: proposal.targetKey, amountCents, demo: Boolean(identity.demo) } }]);
      if (identity.mode === 'account' && targetKey) {
        const targetIdentity = identityFromKey(targetKey);
        if (targetIdentity) {
          const targetState = await stateFor(targetIdentity);
          const item = {
            id: proposal.id,
            kind: 'application',
            fromKey: identity.key,
            fromName: profile.name,
            category: profile.category,
            amountCents,
            months,
            note: proposal.note,
            status: 'received',
            createdAt: iso(nowMs),
          };
          targetState.sponsor.inbox.unshift(item);
          await saveState(targetIdentity, targetState);
          await eventFor(targetIdentity, [{ type: 'sponsor.proposal.received', data: { proposalId: proposal.id, fromKey: identity.key, demo: false } }]);
        }
      }
      return ok(201, { proposal, demo: Boolean(identity.demo) });
    }
    const proposalRespond = route.match(/^sponsors\/proposals\/([a-z0-9_-]+)\/respond$/);
    if (method === 'POST' && proposalRespond) {
      const proposal = state.sponsor.proposals.find((row) => row.id === proposalRespond[1]);
      if (!proposal) return fail(404, 'That proposal was not found.');
      if (proposal.status !== 'sent') return fail(409, 'This proposal was already answered.');
      const action = String(payload.action || '');
      if (action === 'reject') {
        proposal.status = 'rejected';
        await saveState(identity, state);
        await eventFor(identity, [{ type: 'sponsor.proposal.rejected', data: { proposalId: proposal.id, demo: Boolean(identity.demo) } }]);
        return ok(200, { proposal, demo: Boolean(identity.demo) });
      }
      if (action !== 'accept') return fail(422, 'Answer with accept or reject.');
      proposal.status = 'accepted';
      proposal.acceptedAt = iso(nowMs);
      const contract = await createContract(identity, state, proposal, null, nowMs);
      await saveState(identity, state);
      await eventFor(identity, [{ type: 'sponsor.contract.signed', data: { contractId: contract.id, proposalId: proposal.id, amountCents: contract.amountCents, demo: Boolean(identity.demo) } }]);
      await updateRemoteProposal(proposal.targetKey, proposal.id, 'accepted');
      return ok(200, { proposal, contract, demo: Boolean(identity.demo) });
    }
    const applicationRespond = route.match(/^sponsors\/applications\/([a-z0-9_-]+)\/respond$/);
    if (method === 'POST' && applicationRespond) {
      const application = identity.mode === 'guest'
        ? state.sponsor.applications.find((row) => row.id === applicationRespond[1])
        : state.sponsor.inbox.find((row) => row.id === applicationRespond[1] && row.kind === 'application');
      if (!application) return fail(404, 'That application was not found.');
      if (application.status !== 'received') return fail(409, 'This application was already answered.');
      const action = String(payload.action || '');
      if (action === 'reject') {
        application.status = 'rejected';
        application.answeredAt = iso(nowMs);
        await saveState(identity, state);
        await eventFor(identity, [{ type: 'sponsor.application.rejected', data: { applicationId: application.id, demo: Boolean(identity.demo) } }]);
        await updateRemoteProposal(identity.mode === 'account' ? application.fromKey : null, application.id, 'rejected');
        return ok(200, { application, demo: Boolean(identity.demo) });
      }
      if (action !== 'accept') return fail(422, 'Answer with accept or reject.');
      application.status = 'accepted';
      application.answeredAt = iso(nowMs);
      const brandName = (state.sponsor.profile && state.sponsor.profile.role === 'brand' && state.sponsor.profile.name) || 'Your brand';
      const offerShape = {
        id: application.id,
        from: brandName,
        fromKey: identity.key,
        brand: { name: brandName, mark: markOf(brandName) },
        obligations: [application.note || 'Deliverables agreed with the brand'],
        audience: (state.sponsor.profile && state.sponsor.profile.audience) || 'AIGAMERIA players',
        kpi: '250,000 completed views and 1,200 referral visits',
        paymentTerms: 'Monthly, after each milestone is confirmed',
        startDate: iso(nowMs + 14 * DAY).slice(0, 10),
        endDate: iso(nowMs + (14 + application.months * 30) * DAY).slice(0, 10),
      };
      const sourceShape = {
        id: application.id,
        target: application.name || application.fromName,
        amountCents: application.amountCents,
        months: application.months,
        brandKey: identity.key,
        brandName,
      };
      let contract;
      if (identity.mode === 'account') {
        const creator = identityFromKey(application.fromKey);
        if (!creator) return fail(404, 'The creator account of this application was not found.');
        const creatorState = await stateFor(creator);
        contract = await createContract(creator, creatorState, sourceShape, offerShape, nowMs);
        await saveState(creator, creatorState);
        await eventFor(creator, [{ type: 'sponsor.contract.signed', data: { contractId: contract.id, applicationId: application.id, amountCents: contract.amountCents, demo: false } }]);
        await rememberBrandContract(identity.key, { contractId: contract.id, creatorKey: creator.key });
      } else {
        contract = await createContract(identity, state, sourceShape, offerShape, nowMs);
      }
      await saveState(identity, state);
      await eventFor(identity, [{ type: 'sponsor.contract.signed', data: { contractId: contract.id, applicationId: application.id, amountCents: contract.amountCents, demo: Boolean(identity.demo) } }]);
      await updateRemoteProposal(identity.mode === 'account' ? application.fromKey : null, application.id, 'accepted');
      return ok(200, { application, contract, demo: Boolean(identity.demo) });
    }
    if (method === 'POST' && route === 'sponsors/offers/request') {
      if (identity.mode !== 'guest') return fail(409, 'In an account, an offer comes from a real brand account.');
      const sponsor = DEMO_SPONSOR_BRANDS.find((brand) => brand.id === payload.sponsorId || brand.name === payload.sponsorId) || DEMO_SPONSOR_BRANDS[0];
      const months = Math.max(1, Math.min(12, Math.round(Number(payload.months) || 3)));
      const offer = {
        id: uid('offer'),
        demo: true,
        from: sponsor.name,
        fromKey: sponsor.accountKey,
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
        toKey: identity.key,
      };
      state.sponsor.offers.unshift(offer);
      await saveState(identity, state);
      return ok(201, { offer, note: 'Sample offer from the demo sponsor catalogue.', demo: true });
    }
    if (method === 'POST' && route === 'sponsors/offers') {
      // A brand account sends a real offer to a creator account.
      const profile = state.sponsor.profile;
      if (!profile || profile.role !== 'brand') return fail(409, 'Create a brand profile before sending an offer.');
      const targetKey = String(payload.targetKey || '').trim();
      const targetIdentity = identityFromKey(targetKey);
      if (!targetIdentity || targetIdentity.mode !== 'account' || targetIdentity.key === identity.key) return fail(422, 'Choose the creator account the offer is for.');
      const amountCents = Math.round(Number(payload.amountCents));
      const months = Math.round(Number(payload.months) || 3);
      if (!Number.isFinite(amountCents) || amountCents <= 0) return fail(422, 'Enter an offer amount above zero.');
      if (months < 1 || months > 36) return fail(422, 'An offer can run from 1 to 36 months.');
      const offer = {
        id: uid('offer'),
        demo: false,
        from: profile.name,
        fromKey: identity.key,
        toKey: targetIdentity.key,
        brand: { name: profile.name, industry: profile.category, mark: markOf(profile.name) },
        amountCents,
        months,
        obligations: Array.isArray(payload.obligations) && payload.obligations.length ? payload.obligations.map((item) => String(item).slice(0, 120)).slice(0, 8) : ['Deliverables agreed with the brand'],
        audience: String(payload.audience || profile.audience || '').slice(0, 120),
        kpi: String(payload.kpi || '').slice(0, 160) || 'Agreed KPI',
        paymentTerms: String(payload.paymentTerms || 'Monthly, after each milestone is confirmed').slice(0, 120),
        startDate: String(payload.startDate || iso(nowMs + 14 * DAY).slice(0, 10)).slice(0, 10),
        endDate: String(payload.endDate || iso(nowMs + (14 + months * 30) * DAY).slice(0, 10)).slice(0, 10),
        status: 'offered',
        note: String(payload.note || '').slice(0, 300),
        createdAt: iso(nowMs),
      };
      const targetState = await stateFor(targetIdentity);
      targetState.sponsor.offers.unshift({ ...offer });
      await saveState(targetIdentity, targetState);
      state.sponsor.sentOffers.unshift({ ...offer });
      await saveState(identity, state);
      await eventFor(identity, [{ type: 'sponsor.offer.sent', data: { offerId: offer.id, toKey: targetIdentity.key, amountCents, demo: false } }]);
      await eventFor(targetIdentity, [{ type: 'sponsor.offer.received', data: { offerId: offer.id, fromKey: identity.key, amountCents, demo: false } }]);
      return ok(201, { offer, demo: false });
    }
    const offerRespond = route.match(/^sponsors\/offers\/([a-z0-9_-]+)\/respond$/);
    if (method === 'POST' && offerRespond) {
      const offer = state.sponsor.offers.find((row) => row.id === offerRespond[1]);
      if (!offer) return fail(404, 'That offer was not found.');
      if (!['offered', 'countered'].includes(offer.status)) return fail(409, 'This offer was already answered.');
      const action = String(payload.action || '');
      if (action === 'reject') {
        offer.status = 'rejected';
        offer.answeredAt = iso(nowMs);
        offer.note = String(payload.note || offer.note || '').slice(0, 300);
        await saveState(identity, state);
        await eventFor(identity, [{ type: 'sponsor.offer.rejected', data: { offerId: offer.id, demo: Boolean(identity.demo) } }]);
        await updateRemoteOffer(offer.fromKey, offer.id, { status: 'rejected' });
        return ok(200, { offer, demo: Boolean(identity.demo) });
      }
      if (action === 'counter') {
        const amountCents = Math.round(Number(payload.amountCents));
        const months = Math.round(Number(payload.months) || 0);
        if (!Number.isFinite(amountCents) || amountCents <= 0) return fail(422, 'Enter a counter amount above zero.');
        if (months < 1 || months > 36) return fail(422, 'A counter offer can run from 1 to 36 months.');
        offer.status = 'countered';
        offer.counter = { amountCents, months, note: String(payload.note || '').slice(0, 300), at: iso(nowMs) };
        offer.answeredAt = iso(nowMs);
        await saveState(identity, state);
        await eventFor(identity, [{ type: 'sponsor.offer.countered', data: { offerId: offer.id, amountCents, months, demo: Boolean(identity.demo) } }]);
        await updateRemoteOffer(offer.fromKey, offer.id, { status: 'countered', counter: offer.counter });
        return ok(200, { offer, demo: Boolean(identity.demo) });
      }
      if (action !== 'accept') return fail(422, 'Answer with accept, reject or counter.');
      const terms = offer.counter && offer.status === 'countered'
        ? { amountCents: offer.counter.amountCents, months: offer.counter.months }
        : { amountCents: offer.amountCents, months: offer.months };
      offer.status = 'accepted';
      offer.acceptedAt = iso(nowMs);
      offer.acceptedTerms = terms;
      const contract = await createContract(identity, state, { ...offer, ...terms, id: offer.id, target: offer.from }, offer, nowMs);
      await saveState(identity, state);
      await eventFor(identity, [{ type: 'sponsor.contract.signed', data: { contractId: contract.id, offerId: offer.id, amountCents: contract.amountCents, demo: Boolean(identity.demo) } }]);
      await updateRemoteOffer(offer.fromKey, offer.id, { status: 'accepted', acceptedTerms: terms, contractId: contract.id });
      await rememberBrandContract(offer.fromKey, { contractId: contract.id, creatorKey: identity.key });
      return ok(200, { offer, contract, demo: Boolean(identity.demo) });
    }
    const milestoneMatch = route.match(/^sponsors\/contracts\/([a-z0-9_-]+)\/milestone$/);
    if (method === 'POST' && milestoneMatch) {
      const owner = identity.mode === 'guest' || identity.key === null;
      let contract = state.sponsor.contracts.find((row) => row.id === milestoneMatch[1]);
      let holder = identity;
      if (!contract && identity.mode === 'account') {
        // A brand may confirm a milestone of a contract on the creator's side.
        const candidate = await findContractOwner(identity, milestoneMatch[1]);
        if (candidate) {
          holder = candidate.identity;
          contract = candidate.contract;
        }
      }
      if (!contract) return fail(404, 'That contract was not found.');
      const milestone = contract.milestones.find((row) => row.id === payload.milestoneId);
      if (!milestone) return fail(404, 'That milestone was not found on this contract.');
      const action = String(payload.action || '');
      const isCreator = identity.key === contract.creatorKey || identity.mode === 'guest';
      const isBrand = identity.mode === 'guest' || (contract.brandKey && identity.key === contract.brandKey);
      void owner;
      if (action === 'deliver') {
        if (milestone.status !== 'pending') return fail(409, 'This milestone is already delivered or paid.');
        if (!isCreator) return fail(403, 'Only the creator marks a milestone delivered.');
        milestone.status = 'delivered';
        milestone.deliveredAt = iso(nowMs);
        await saveState(holder, holder.mode === 'guest' ? state : await stateFor(holder));
        await eventFor(holder, [{ type: 'sponsor.milestone.delivered', data: { contractId: contract.id, milestoneId: milestone.id, demo: Boolean(holder.demo) } }]);
        return ok(200, { contract, milestone, note: 'Deliverable marked as delivered; the sponsor still has to confirm it.', demo: Boolean(holder.demo) });
      }
      if (action === 'confirm') {
        if (milestone.status !== 'delivered') return fail(409, 'Mark the milestone delivered before it is confirmed.');
        if (!isBrand) return fail(403, 'Only the sponsor confirms a milestone.');
        return queue(holder.key, async () => {
          const holderState = holder.mode === 'guest' ? state : await stateFor(holder);
          const externalId = `sponsor:${contract.id}:${milestone.id}`;
          const source = 'sponsor';
          const verifiedData = {
            source,
            externalId,
            type: 'milestone',
            label: `Sponsor — ${contract.brandName} · ${milestone.title}`,
            amountCents: milestone.amountCents,
            asset: 'USD',
            verification: { method: 'sponsor-confirmation', reference: `${contract.brandKey || 'guest'}:${contract.id}:${milestone.id}` },
            refKey: `sponsor:${externalId}`,
            demo: Boolean(holder.demo),
          };
          let written = null;
          const holderProjection = await projectionFor(holder);
          if (!holderProjection.projection.earningKeys.has(`${source}|${externalId}|milestone`)) {
            const eventsWritten = await logFor(holder).append([
              { userId: holder.key, type: 'earning.verified', data: verifiedData },
              { userId: holder.key, type: 'earning.approved', data: { refKey: `sponsor:${externalId}`, demo: Boolean(holder.demo) } },
            ]);
            written = eventsWritten[0];
            await appendCommissionFor(written, Boolean(holder.demo));
          }
          milestone.status = 'paid';
          milestone.confirmedAt = iso(nowMs);
          milestone.paymentStatus = 'paid';
          milestone.payingEventId = written ? written.id : null;
          await saveState(holder, holderState);
          await eventFor(holder, [{ type: 'sponsor.milestone.confirmed', data: { contractId: contract.id, milestoneId: milestone.id, amountCents: milestone.amountCents, payingEventId: milestone.payingEventId, demo: Boolean(holder.demo) } }]);
          if (contract.brandKey && contract.brandKey !== holder.key) {
            const brandIdentity = identityFromKey(contract.brandKey);
            if (brandIdentity) {
              await eventFor(brandIdentity, [{ type: 'sponsor.milestone.confirmed', data: { contractId: contract.id, milestoneId: milestone.id, amountCents: milestone.amountCents, demo: false } }]);
            }
          }
          const next = await projectionFor(holder);
          const entry = next.projection.entries.find((row) => row.eventId === (written && written.id));
          return ok(200, {
            contract,
            milestone,
            entry: entry ? publicEntry(entry) : null,
            note: milestone.amountCents > 0
              ? `${money(milestone.amountCents)} was recorded as verified sponsor income in the creator's ledger.`
              : 'No money was attached to this milestone.',
            demo: Boolean(holder.demo),
          });
        });
      }
      return fail(422, 'Use deliver or confirm for a milestone.');
    }

    if (method === 'POST' && route === 'workspace/reset') {
      if (identity.mode !== 'guest') return fail(409, 'A real account is never reset to sample data.');
      const fresh = sampleState(nowMs);
      fresh.demo = true;
      states.set(identity.key, fresh);
      await saveState(identity, fresh);
      const log = logFor(identity);
      log.events = [];
      await ensureDir(identity.dir);
      await writeJsonAtomic(log.file, '').catch(() => {});
      await log.append(sampleEvents(nowMs).map((event) => ({ ...event, userId: identity.key })));
      return ok(200, { reset: true, demo: true });
    }

    return fail(404, 'Not found');
  }

  async function appendQuest(identity, type, data) {
    return queue(identity.key, async () => {
      const [written] = await logFor(identity).append([{ userId: identity.key, type, data }]);
      return written;
    });
  }

  function shortAddress(address) {
    const text = String(address || '');
    return text.length > 14 ? `${text.slice(0, 6)}…${text.slice(-4)}` : text;
  }

  async function updateRemoteProposal(senderKey, proposalId, status) {
    if (!senderKey) return;
    const sender = identityFromKey(senderKey);
    if (!sender) return;
    const senderState = await stateFor(sender);
    const proposal = senderState.sponsor.proposals.find((row) => row.id === proposalId);
    if (!proposal) return;
    proposal.status = status;
    proposal.answeredAt = iso(ctx.now());
    await saveState(sender, senderState);
  }

  async function updateRemoteOffer(brandKey, offerId, patch) {
    if (!brandKey) return;
    const brand = identityFromKey(brandKey);
    if (!brand) return;
    const brandState = await stateFor(brand);
    const offer = brandState.sponsor.sentOffers.find((row) => row.id === offerId);
    if (!offer) return;
    Object.assign(offer, patch, { answeredAt: iso(ctx.now()) });
    await saveState(brand, brandState);
  }

  async function rememberBrandContract(brandKey, ref) {
    if (!brandKey || !String(brandKey).startsWith('acct-')) return;
    const brand = identityFromKey(brandKey);
    if (!brand) return;
    const brandState = await stateFor(brand);
    if (!brandState.sponsor.contractRefs.some((row) => row.contractId === ref.contractId)) {
      brandState.sponsor.contractRefs.push({ contractId: ref.contractId, creatorKey: ref.creatorKey, at: iso(ctx.now()) });
      await saveState(brand, brandState);
    }
  }

  async function findContractOwner(identity, contractId) {
    const state = await stateFor(identity);
    const candidates = new Set();
    for (const ref of state.sponsor.contractRefs || []) {
      if (ref.contractId === contractId) candidates.add(ref.creatorKey);
    }
    for (const offer of state.sponsor.sentOffers || []) {
      if (offer.contractId === contractId && offer.toKey) candidates.add(offer.toKey);
    }
    const directory = await directoryNow();
    for (const key of Object.keys(directory.byKey || {})) {
      if (key !== identity.key) candidates.add(key);
    }
    for (const key of candidates) {
      const candidate = identityFromKey(key);
      if (!candidate || candidate.key === identity.key) continue;
      const candidateState = await stateFor(candidate);
      const contract = candidateState.sponsor.contracts.find((row) => row.id === contractId);
      if (contract) return { identity: candidate, contract };
    }
    return null;
  }

  return { handle, context: ctx };
}

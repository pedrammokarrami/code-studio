import crypto from 'node:crypto';
import path from 'node:path';
import { ensureDir, readJson, writeJsonAtomic } from '../util.js';

/**
 * The commission engine: one place that knows the rates and who earns from
 * whom. Rates live in `<DATA_DIR>/economy/commission.json`, never in the page
 * and never in the ledger; a commission is generated only from a verified
 * earning event of a member who has a real sponsor account.
 */

export const COMMISSION_DEFAULTS = { version: 1, direct: 0.1, network: 0.03, levels: 2, currency: 'USD' };

export async function loadCommissionConfig(dataDir, options = {}) {
  const dir = path.join(dataDir, 'economy');
  const file = path.join(dir, 'commission.json');
  const stored = await readJson(file, null);
  if (stored && Number.isFinite(stored.direct) && Number.isFinite(stored.network)) {
    return { ...COMMISSION_DEFAULTS, ...stored, levels: Math.max(1, Math.min(3, Number(stored.levels) || 2)) };
  }
  const envDirect = Number(process.env.ECONOMY_COMMISSION_DIRECT);
  const envNetwork = Number(process.env.ECONOMY_COMMISSION_NETWORK);
  const direct = options.direct !== undefined
    ? Number(options.direct)
    : Number.isFinite(envDirect) && envDirect >= 0 && envDirect <= 1 ? envDirect : COMMISSION_DEFAULTS.direct;
  const network = options.network !== undefined
    ? Number(options.network)
    : Number.isFinite(envNetwork) && envNetwork >= 0 && envNetwork <= 1 ? envNetwork : COMMISSION_DEFAULTS.network;
  const config = {
    ...COMMISSION_DEFAULTS,
    direct,
    network,
    updatedAt: new Date().toISOString(),
  };
  await ensureDir(dir);
  await writeJsonAtomic(file, config);
  return config;
}

export async function saveCommissionConfig(dataDir, patch) {
  const dir = path.join(dataDir, 'economy');
  const file = path.join(dir, 'commission.json');
  const stored = await readJson(file, null);
  const base = stored && Number.isFinite(stored.direct) ? stored : { ...COMMISSION_DEFAULTS };
  const next = {
    ...base,
    direct: patch.direct !== undefined ? Number(patch.direct) : base.direct,
    network: patch.network !== undefined ? Number(patch.network) : base.network,
    levels: patch.levels !== undefined ? Number(patch.levels) : base.levels || 2,
    updatedAt: new Date().toISOString(),
  };
  if (!(next.direct >= 0 && next.direct <= 1) || !(next.network >= 0 && next.network <= 1)) {
    return { error: 'A commission rate must be between 0 and 1.' };
  }
  next.levels = Math.max(1, Math.min(3, Math.round(next.levels) || 2));
  next.version = Number(base.version || 1) + 1;
  await ensureDir(dir);
  await writeJsonAtomic(file, next);
  return { config: next };
}

/** The referral code of an account, the same on every request. */
export function referralCode(accountKey) {
  return `AIG-${crypto.createHash('sha256').update(String(accountKey)).digest('hex').slice(0, 8).toUpperCase()}`;
}

export function referralFile(dataDir) {
  return path.join(dataDir, 'economy', 'referrals.json');
}

export async function loadReferrals(dataDir) {
  const stored = await readJson(referralFile(dataDir), null);
  return stored && stored.byAccount ? { byCode: stored.byCode || {}, byAccount: stored.byAccount || {} } : { byCode: {}, byAccount: {} };
}

export async function saveReferrals(dataDir, index) {
  await ensureDir(path.join(dataDir, 'economy'));
  await writeJsonAtomic(referralFile(dataDir), index);
  return index;
}

/**
 * Claim a sponsor for an account. One sponsor per account, never itself, and an
 * account that is already above the new sponsor would make a circle.
 */
export async function claimReferral(dataDir, { memberKey, memberAccount, code, at }) {
  const index = await loadReferrals(dataDir);
  const wanted = String(code || '').trim().toUpperCase();
  if (!/^AIG-[0-9A-F]{8}$/.test(wanted)) return { error: 'That is not a referral code.', status: 422 };
  const sponsorKey = index.byCode[wanted];
  if (!sponsorKey) return { error: 'No account owns that referral code.', status: 422 };
  if (sponsorKey === memberKey) return { error: 'A referral cannot point at your own account.', status: 409 };
  if (index.byAccount[memberKey]) {
    return { error: 'This account already has a sponsor.', status: 409 };
  }
  const seen = new Set([memberKey]);
  let cursor = sponsorKey;
  for (let guard = 0; cursor && guard < 40; guard += 1) {
    if (seen.has(cursor)) return { error: 'That referral would make a circle in the network.', status: 422 };
    seen.add(cursor);
    const parent = index.byAccount[cursor];
    cursor = parent ? parent.sponsorKey : null;
  }
  index.byAccount[memberKey] = { sponsorKey, code: wanted, at: new Date(at || Date.now()).toISOString() };
  index.byCode[referralCode(memberKey)] = memberKey;
  await saveReferrals(dataDir, index);
  return { sponsorKey, index };
}

/** The sponsors above a member, up to the configured number of levels. */
export function sponsorChain(index, memberKey, levels = 2) {
  const chain = [];
  const seen = new Set([memberKey]);
  let cursor = memberKey;
  for (let level = 1; level <= Math.max(0, Math.min(3, levels)); level += 1) {
    const link = index.byAccount[cursor];
    if (!link) break;
    if (seen.has(link.sponsorKey)) break;
    seen.add(link.sponsorKey);
    chain.push({ sponsorKey: link.sponsorKey, level });
    cursor = link.sponsorKey;
  }
  return chain;
}

/** The commission event inputs generated by one verified earning event. */
export function commissionEventsFor({ earningEvent, index, config, demo }) {
  if (!earningEvent || earningEvent.type !== 'earning.verified') return [];
  const amount = Math.abs(Math.round(Number(earningEvent.data && earningEvent.data.amountCents) || 0));
  if (amount <= 0) return [];
  const chain = sponsorChain(index, earningEvent.userId, config.levels || 2);
  const out = [];
  for (const link of chain) {
    const rate = link.level === 1 ? config.direct : config.network;
    const commission = Math.round(amount * rate);
    if (commission <= 0) continue;
    out.push({
      userId: link.sponsorKey,
      type: 'commission.earned',
      data: {
        sourceEventId: earningEvent.id,
        memberKey: earningEvent.userId,
        level: link.level,
        rate,
        amountCents: commission,
        label: link.level === 1 ? 'Referral commission — direct' : 'Referral commission — network',
        dedupeKey: `commission:${earningEvent.id}:${link.level}:${link.sponsorKey}`,
        configVersion: config.version || 1,
        demo: Boolean(demo),
      },
    });
  }
  return out;
}

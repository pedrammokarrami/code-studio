/**
 * The ledger projection: every balance, entry, series and report is derived by
 * replaying the append-only event log, in order, from the first event.
 *
 * Nothing in here mutates the log. A verified earning event creates a pending
 * entry; its approval confirms it; a reversal is its own negative entry and
 * never rewrites the entry it corrects. A commission is created only from a
 * verified earning event and moves pending → confirmed → paid.
 */

const DAY = 86_400_000;

export const SOURCE_LABELS = {
  gaming: 'Gaming',
  creator: 'Creator',
  referral: 'Referral',
  crypto: 'Crypto rewards',
  translation: 'Translation',
  sponsor: 'Sponsors',
  quest: 'Quests',
  wallet: 'Wallet transfer',
};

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
const RANGE_DAYS = { '7d': 7, '30d': 30, '1m': 31, '3m': 91, '6m': 182, '1y': 365, '2y': 730, '3y': 1095, all: null };

function cents(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.round(number) : 0;
}

function iso(ms) {
  return new Date(ms).toISOString();
}

function monthKey(value) {
  return String(value).slice(0, 7);
}

function previousMonthKey(nowMs) {
  const date = new Date(nowMs);
  const previous = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1));
  return `${previous.getUTCFullYear()}-${String(previous.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Replay the events into ledger entries and the quest state. */
export function derive(events) {
  const entries = [];
  const earningEntries = new Map();
  const commissionEntries = new Map();
  const earningKeys = new Map();
  const refEntries = new Map();
  const quests = {};
  let xp = 0;
  let points = 0;

  const resolve = (map, ref) => {
    if (!ref) return null;
    return map.get(String(ref)) || refEntries.get(String(ref)) || null;
  };

  for (const event of events) {
    if (!event || typeof event !== 'object') continue;
    const data = event.data || {};
    if (event.type === 'earning.verified') {
      const key = `${data.source}|${data.externalId}|${data.type || 'earning'}`;
      if (earningKeys.has(key)) continue;
      const entry = {
        id: `le-${event.id}`,
        eventId: event.id,
        kind: 'income',
        source: String(data.source || 'gaming'),
        label: String(data.label || 'Verified earning'),
        amountCents: Math.abs(cents(data.amountCents)),
        status: 'pending',
        at: event.at,
        asset: data.asset || 'USD',
        ref: data.reference || null,
        externalId: String(data.externalId || ''),
        type: String(data.type || 'earning'),
        verification: data.verification || null,
        approvalEventId: null,
        approvedAt: null,
        reversedCents: 0,
        demo: Boolean(data.demo),
        seq: event.seq,
        key,
      };
      entries.push(entry);
      earningEntries.set(event.id, entry);
      earningKeys.set(key, event);
      if (data.refKey) refEntries.set(String(data.refKey), entry);
      continue;
    }
    if (event.type === 'earning.approved') {
      const entry = resolve(earningEntries, data.eventId || data.refKey);
      if (!entry) continue;
      if (entry.status !== 'pending') continue;
      entry.status = 'confirmed';
      entry.approvalEventId = event.id;
      entry.approvedAt = event.at;
      continue;
    }
    if (event.type === 'earning.reversed') {
      const original = resolve(earningEntries, data.eventId || data.refKey);
      if (!original) continue;
      if (original.kind !== 'income') continue;
      const remaining = original.amountCents - original.reversedCents;
      const amount = Math.min(remaining, Math.abs(cents(data.amountCents || remaining)));
      if (amount <= 0) continue;
      original.reversedCents += amount;
      entries.push({
        id: `le-${event.id}`,
        eventId: event.id,
        kind: 'reversal',
        source: original.source,
        label: `Reversal — ${original.label}`,
        amountCents: -amount,
        status: original.status === 'confirmed' ? 'confirmed' : 'pending',
        at: event.at,
        asset: 'USD',
        ref: original.eventId,
        externalId: original.externalId,
        type: 'reversal',
        verification: { method: 'operator', reference: String(data.reason || '') },
        approvalEventId: event.id,
        approvedAt: event.at,
        reversedCents: 0,
        demo: Boolean(original.demo),
        seq: event.seq,
        reason: String(data.reason || ''),
      });
      continue;
    }
    if (event.type === 'commission.earned') {
      const entry = {
        id: `le-${event.id}`,
        eventId: event.id,
        kind: 'commission',
        source: 'referral',
        label: String(data.label || 'Referral commission'),
        amountCents: Math.abs(cents(data.amountCents)),
        status: 'pending',
        at: event.at,
        asset: 'USD',
        ref: data.sourceEventId || null,
        sourceEventId: data.sourceEventId || null,
        level: Number(data.level) || 1,
        rate: Number(data.rate) || 0,
        memberKey: data.memberKey || null,
        externalId: `commission:${data.sourceEventId || event.id}:${data.level || 1}`,
        type: 'commission',
        verification: { method: 'commission-engine', reference: String(data.sourceEventId || event.id) },
        approvalEventId: null,
        approvedAt: null,
        reversedCents: 0,
        demo: Boolean(data.demo),
        seq: event.seq,
      };
      entries.push(entry);
      commissionEntries.set(event.id, entry);
      if (data.refKey) refEntries.set(String(data.refKey), entry);
      continue;
    }
    if (event.type === 'commission.approved') {
      const entry = resolve(commissionEntries, data.eventId || data.refKey);
      if (!entry || entry.status !== 'pending') continue;
      entry.status = 'confirmed';
      entry.approvalEventId = event.id;
      entry.approvedAt = event.at;
      continue;
    }
    if (event.type === 'commission.paid') {
      const entry = resolve(commissionEntries, data.eventId || data.refKey);
      if (!entry || entry.status !== 'confirmed') continue;
      entry.status = 'paid';
      entry.paidEventId = event.id;
      entry.paidAt = event.at;
      continue;
    }
    if (event.type === 'expense.recorded') {
      entries.push({
        id: `le-${event.id}`,
        eventId: event.id,
        kind: 'expense',
        source: String(data.source || 'gaming'),
        label: String(data.label || 'Expense'),
        amountCents: Math.abs(cents(data.amountCents)),
        status: 'confirmed',
        at: event.at,
        asset: 'USD',
        ref: null,
        externalId: String(data.externalId || ''),
        type: 'expense',
        verification: { method: 'operator', reference: event.id },
        demo: Boolean(data.demo),
        seq: event.seq,
        reversedCents: 0,
      });
      continue;
    }
    if (event.type === 'payout.recorded' || event.type === 'payout.confirmed') {
      entries.push({
        id: `le-${event.id}`,
        eventId: event.id,
        kind: 'payout',
        source: 'wallet',
        label: String(data.label || 'Transfer'),
        amountCents: Math.abs(cents(data.amountCents)),
        status: event.type === 'payout.confirmed' ? 'confirmed' : 'pending',
        at: event.at,
        asset: 'USD',
        ref: data.transferId || null,
        externalId: data.txHash || '',
        type: event.type === 'payout.confirmed' ? 'payout' : 'payout-request',
        txHash: data.txHash || null,
        verification: data.verification || null,
        demo: Boolean(data.demo),
        seq: event.seq,
        reversedCents: 0,
      });
      continue;
    }
    if (event.type === 'quest.accepted') {
      const id = String(data.questId || '');
      if (id && !quests[id]) quests[id] = 'active';
      continue;
    }
    if (event.type === 'quest.completed') {
      const id = String(data.questId || '');
      if (!id) continue;
      if (quests[id] === 'completed') continue;
      quests[id] = 'completed';
      xp += Math.max(0, Math.round(Number(data.xp) || 0));
      points += Math.max(0, Math.round(Number(data.points) || 0));
    }
  }

  return { entries, earningEntries, commissionEntries, earningKeys, quests, xp, points };
}

export function totalsOf(entries) {
  let pendingCents = 0;
  let confirmedEarnedCents = 0;
  let paidCents = 0;
  let expensesCents = 0;
  let payoutsCents = 0;
  let pendingPayoutsCents = 0;
  for (const entry of entries) {
    const amount = cents(entry.amountCents);
    if (entry.kind === 'income' || entry.kind === 'commission' || entry.kind === 'reversal') {
      if (entry.status === 'pending') pendingCents += amount;
      else if (entry.status === 'confirmed') confirmedEarnedCents += amount;
      else if (entry.status === 'paid') paidCents += amount;
    } else if (entry.kind === 'expense' && entry.status === 'confirmed') {
      expensesCents += amount;
    } else if (entry.kind === 'payout') {
      if (entry.status === 'confirmed') payoutsCents += amount;
      else if (entry.status === 'pending') pendingPayoutsCents += amount;
    }
  }
  return {
    totalEarnedCents: confirmedEarnedCents + paidCents,
    pendingCents,
    availableCents: Math.max(0, confirmedEarnedCents - expensesCents - payoutsCents),
    confirmedEarnedCents,
    expensesCents,
    payoutsCents,
    pendingPayoutsCents,
  };
}

export function publicEntry(entry) {
  return {
    id: entry.id,
    eventId: entry.eventId,
    kind: entry.kind,
    source: entry.source,
    sourceLabel: SOURCE_LABELS[entry.source] || entry.source,
    label: entry.label,
    amountCents: cents(entry.amountCents),
    status: entry.status,
    asset: entry.asset || 'USD',
    ref: entry.ref || null,
    memberId: entry.memberKey || (entry.sourceEventId ? null : null),
    sourceEventId: entry.sourceEventId || null,
    level: entry.level || null,
    rate: entry.rate != null ? entry.rate : null,
    externalId: entry.externalId || '',
    type: entry.type || entry.kind,
    verification: entry.verification || null,
    txHash: entry.txHash || null,
    approvalEventId: entry.approvalEventId || null,
    seq: entry.seq || null,
    demo: Boolean(entry.demo),
  };
}

export function incomeSourcesOf(entries) {
  const bySource = new Map();
  for (const entry of entries) {
    const counted =
      entry.kind === 'income' || entry.kind === 'commission' || entry.kind === 'reversal';
    if (!counted) continue;
    if (entry.status !== 'confirmed' && entry.status !== 'paid') continue;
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

export function monthlyPerformanceOf(entries, nowMs) {
  const currentKey = monthKey(iso(nowMs));
  const previousKey = previousMonthKey(nowMs);
  const earnedIn = (key) =>
    entries
      .filter((entry) => monthKey(entry.at) === key)
      .filter((entry) => (entry.kind === 'income' || entry.kind === 'commission' || entry.kind === 'reversal') && (entry.status === 'confirmed' || entry.status === 'paid'))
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

function seriesValue(entry, series) {
  const earned = (entry.kind === 'income' || entry.kind === 'commission' || entry.kind === 'reversal') && (entry.status === 'confirmed' || entry.status === 'paid');
  const expense = entry.kind === 'expense' && entry.status === 'confirmed';
  const amount = cents(entry.amountCents);
  switch (series) {
    case 'gross':
      return earned ? amount : 0;
    case 'expenses':
      return expense ? amount : 0;
    case 'net':
      return (earned ? amount : 0) - (expense ? amount : 0);
    case 'referral':
      return entry.kind === 'commission' && (entry.status === 'confirmed' || entry.status === 'paid') ? amount : 0;
    case 'gaming':
      return earned && entry.source === 'gaming' ? amount : 0;
    case 'crypto':
      return earned && entry.source === 'crypto' ? amount : 0;
    case 'creator':
      return earned && entry.source === 'creator' ? amount : 0;
    default:
      return 0;
  }
}

export function buildSeries(entries, options, nowMs) {
  const wanted = SERIES_KEYS.includes(options.series) ? options.series : 'gross';
  const range = options.range === 'custom' ? 'custom' : Object.prototype.hasOwnProperty.call(RANGE_DAYS, options.range) ? options.range : '30d';
  let startMs;
  let endMs = nowMs;
  if (range === 'custom') {
    const fromMs = Date.parse(String(options.from || ''));
    const toMs = Date.parse(String(options.to || ''));
    if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) {
      return { error: 'A custom range needs a valid from date and a to date.' };
    }
    if (toMs < fromMs) return { error: 'The end of the range must come after its start.' };
    if (toMs - fromMs > 6 * 365 * DAY) return { error: 'A custom range can span at most six years.' };
    startMs = fromMs;
    endMs = Math.min(toMs, nowMs);
    if (endMs <= startMs) return { error: 'The custom range ends before it starts.' };
  } else if (RANGE_DAYS[range] == null) {
    const first = entries.reduce((min, entry) => Math.min(min, Date.parse(entry.at)), nowMs);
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
    for (let guard = 0; guard < 120; guard += 1) {
      const at = Date.UTC(year, month, 1);
      if (at > endMs) break;
      points.push({ at: Date.UTC(year, month + 1, 1) - 1, key: `${year}-${String(month + 1).padStart(2, '0')}`, label: `${year}-${String(month + 1).padStart(2, '0')}`, cents: 0 });
      month += 1;
      if (month > 11) {
        month = 0;
        year += 1;
      }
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
    const key = iso(startMs).slice(0, 10);
    points.push({ at: startMs, key, label: key, cents: 0 });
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

  for (const entry of entries) {
    const timeMs = Date.parse(entry.at);
    if (!Number.isFinite(timeMs) || timeMs < startMs || timeMs > endMs) continue;
    const value = seriesValue(entry, wanted);
    if (!value) continue;
    const index = indexOf(timeMs);
    if (index >= 0) points[index].cents += value;
  }

  return {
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

export function reportsOf(entries, nowMs) {
  const dayStart = Math.floor(nowMs / DAY) * DAY;
  const weekStart = dayStart - 6 * DAY;
  const monthStart = nowMs - 30 * DAY;
  const inWindow = (since) => {
    let grossCents = 0;
    let expensesCents = 0;
    for (const entry of entries) {
      const timeMs = Date.parse(entry.at);
      if (!Number.isFinite(timeMs) || timeMs < since) continue;
      if ((entry.kind === 'income' || entry.kind === 'commission' || entry.kind === 'reversal') && (entry.status === 'confirmed' || entry.status === 'paid')) {
        grossCents += cents(entry.amountCents);
      } else if (entry.kind === 'expense' && entry.status === 'confirmed') {
        expensesCents += cents(entry.amountCents);
      }
    }
    return { grossCents, expensesCents, netCents: grossCents - expensesCents };
  };
  const totals = totalsOf(entries);
  const first = entries.reduce((min, entry) => Math.min(min, Date.parse(entry.at)), nowMs);
  return {
    asOf: iso(nowMs),
    reports: [
      { id: 'weekly', title: 'This week', from: iso(weekStart), to: iso(nowMs), ...inWindow(weekStart) },
      { id: 'monthly', title: 'Last 30 days', from: iso(monthStart), to: iso(nowMs), ...inWindow(monthStart) },
      { id: 'lifetime', title: 'Lifetime', from: iso(Number.isFinite(first) ? first : nowMs), to: iso(nowMs), grossCents: totals.totalEarnedCents, expensesCents: totals.expensesCents, netCents: totals.totalEarnedCents - totals.expensesCents },
    ],
    sources: incomeSourcesOf(entries),
  };
}

export { SERIES_KEYS, SERIES_LABELS, RANGE_DAYS };

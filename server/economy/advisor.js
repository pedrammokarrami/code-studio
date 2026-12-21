/**
 * The Frontier Guide.
 *
 * Every answer is grounded in the ledger: the deterministic answer is built from
 * the projected entries and carries the event ids it was built from. When a
 * model endpoint is configured, the model only rewrites an answer from the
 * facts it is given; its reply is accepted only when it cites an event id from
 * those facts and every dollar figure in it appears in the facts. Anything else
 * falls back to the deterministic answer — the Guide never invents a figure.
 */

import { hasProvider } from '../agents/llm.js';
import { QUEST_CATALOGUE } from './seed.js';

export function money(cents) {
  const value = Math.round(Number(cents) || 0) / 100;
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

const PENDING = (entry) => entry.status === 'pending';
const COUNTED = (entry) => (entry.kind === 'income' || entry.kind === 'commission' || entry.kind === 'reversal');

function pendingEntries(projection) {
  return projection.entries.filter((entry) => COUNTED(entry) && PENDING(entry));
}

function recentEntries(projection, limit = 12) {
  return projection.entries.slice().sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, limit);
}

export function recommendationsFor(projection, totals, sources, nowMs) {
  const out = [];
  const pending = pendingEntries(projection);
  const pendingTotal = pending.reduce((sum, entry) => sum + entry.amountCents, 0);
  if (pending.length > 0 && pendingTotal !== 0) {
    out.push({
      id: 'approve-pending',
      title: 'Pending entries are waiting for approval',
      summary: `${money(pendingTotal)} is verified but still waiting for approval, so it is not available to withdraw yet.`,
      why: 'A verified earning becomes available only after it is approved; the approval is its own event in the ledger.',
      expectedMinutes: 5,
      potentialGrossCents: pendingTotal,
      estimatedNetCents: pendingTotal,
      requiredInvestmentCents: 0,
      feesCents: 0,
      risk: 'Low',
      riskNote: 'No new money is put in; the work is approving what is already verified.',
      verification: `Read from your ledger: ${pending.map((entry) => `[${entry.eventId}]`).join(' ')}`,
      source: 'Your ledger',
      citations: pending.map((entry) => entry.eventId),
      nextAction: { label: 'Review pending entries', view: 'earnings', action: 'pending' },
      estimate: true,
      guaranteed: false,
    });
  }
  if (sources.length > 0) {
    const top = sources[0];
    const since = nowMs - 30 * 24 * 3_600_000;
    const counted = projection.entries.filter((entry) => COUNTED(entry) && entry.source === top.source && (entry.status === 'confirmed' || entry.status === 'paid') && Date.parse(entry.at) >= since);
    const last30 = counted.reduce((sum, entry) => sum + entry.amountCents, 0);
    if (last30 > 0) {
      out.push({
        id: `grow-${top.source}`,
        title: `Grow your strongest source: ${top.label}`,
        summary: `${top.label} brought ${money(top.cents)} in total (${top.share}% of your confirmed earnings). The last 30 days added ${money(last30)}.`,
        why: 'This is the source you already earn from, so one more verified step there is the shortest path.',
        expectedMinutes: 90,
        potentialGrossCents: last30,
        estimatedNetCents: last30,
        requiredInvestmentCents: 0,
        feesCents: 0,
        risk: 'Low',
        riskNote: 'Estimated from your last 30 days; a slow month can earn less.',
        verification: `Read from your ledger: ${counted.slice(0, 5).map((entry) => `[${entry.eventId}]`).join(' ')}`,
        source: 'Your ledger',
        citations: counted.slice(0, 5).map((entry) => entry.eventId),
        nextAction: { label: `Open ${top.label.toLowerCase()} earnings`, view: 'earnings', action: 'source' },
        estimate: true,
        guaranteed: false,
      });
    }
  }
  const quest = QUEST_CATALOGUE
    .filter((item) => item.rewardCents > 0)
    .sort((a, b) => b.rewardCents / b.minutes - a.rewardCents / a.minutes)[0];
  if (quest) {
    out.push({
      id: `quest-${quest.id}`,
      title: `Try the quest: ${quest.title}`,
      summary: `${money(quest.rewardCents)} reward on offer · about ${quest.minutes} minutes · ${quest.difficulty} difficulty.`,
      why: `The quest catalogue offers ${money(quest.rewardCents)} for about ${quest.minutes} minutes. The money is paid only when the source sends a verified earning event.`,
      expectedMinutes: quest.minutes,
      potentialGrossCents: quest.rewardCents,
      estimatedNetCents: quest.rewardCents,
      requiredInvestmentCents: 0,
      feesCents: 0,
      risk: quest.difficulty === 'Hard' ? 'Medium' : 'Low',
      riskNote: 'Completing the quest adds XP and points; the reward is paid only after the source verifies it.',
      verification: `Quest catalogue reward; source verification: ${quest.verification}.`,
      source: `Quest catalogue · ${quest.platform}`,
      citations: [],
      nextAction: { label: 'Open the quest', view: 'gaming', action: 'quest', id: quest.id },
      estimate: true,
      guaranteed: false,
    });
  }
  if (totals.expensesCents > 0) {
    const expenses = projection.entries.filter((entry) => entry.kind === 'expense');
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
      verification: `Read from your ledger: ${expenses.slice(0, 4).map((entry) => `[${entry.eventId}]`).join(' ')}`,
      source: 'Your ledger',
      citations: expenses.slice(0, 4).map((entry) => entry.eventId),
      nextAction: { label: 'Open income history', view: 'earnings', action: 'history' },
      estimate: true,
      guaranteed: false,
    });
  }
  return out;
}

export function advisorGreeting(projection, totals, nowMs, { demo = false } = {}) {
  const pending = pendingEntries(projection);
  const parts = [
    `Your verified earnings stand at ${money(totals.totalEarnedCents)}.`,
    `${money(totals.availableCents)} is available to withdraw now.`,
    totals.pendingCents > 0 ? `${money(totals.pendingCents)} is waiting for approval.` : 'Nothing is waiting for approval.',
    pending.length ? `Pending entries: ${pending.slice(0, 4).map((entry) => `[${entry.eventId}]`).join(' ')}.` : '',
  ].filter(Boolean);
  return `${parts.join(' ')} These figures are read from ${demo ? 'your sample ledger' : 'your ledger'}. Ask me about pending entries, your income sources, referrals or the wallet.`;
}

export function answerQuestion(projection, totals, question, nowMs, extra = {}) {
  const text = String(question || '').toLowerCase();
  const demoNote = extra.demo ? ' (These figures come from your sample ledger.)' : '';
  const sources = extra.sources || [];
  const referral = extra.referral || null;
  const wallet = extra.wallet || null;
  if (!text.trim()) {
    return { reply: 'Ask me one question about your earnings, your wallet or your referral network.', citations: [] };
  }
  if (/pending|approve|approval|waiting|confirm/.test(text)) {
    const pending = pendingEntries(projection);
    if (!pending.length) {
      return { reply: `Nothing is pending right now: ${money(totals.availableCents)} is available to withdraw.${demoNote}`, citations: [] };
    }
    return {
      reply: `${money(totals.pendingCents)} is waiting for approval across ${pending.length} ${pending.length === 1 ? 'entry' : 'entries'}: ${pending.map((entry) => `${entry.label} (${money(entry.amountCents)}) [${entry.eventId}]`).join(', ')}. It becomes available once it is approved.${demoNote}`,
      citations: pending.map((entry) => entry.eventId),
    };
  }
  if (/referral|network|commission|sponsor/.test(text)) {
    if (referral) {
      const commission = referral.dashboard.commission;
      return {
        reply: `Your network has ${referral.dashboard.totalMembers} members (${referral.dashboard.activeMembers} active, ${referral.dashboard.directReferrals} direct). Commission so far: ${money(commission.pendingCents)} pending, ${money(commission.confirmedCents)} confirmed and ${money(commission.paidCents)} paid.${demoNote}`,
        citations: (referral.history || []).slice(0, 4).map((entry) => entry.eventId).filter(Boolean),
      };
    }
    return { reply: `No referral network is read for this account yet. Share your referral code to start one.${demoNote}`, citations: [] };
  }
  if (/wallet|crypto|coin|token|transfer/.test(text)) {
    const walletNote = wallet
      ? wallet.source === 'live'
        ? `The wallet service answered with a live watch-only wallet worth ${money(wallet.totalUsdCents || 0)}.`
        : `The wallet service is unavailable (${wallet.reason || 'no answer'}), so no live wallet balance is shown.`
      : 'No wallet answer was read.';
    return {
      reply: `${walletNote} Your ledger has ${money(totals.expensesCents)} in expenses and ${money(totals.payoutsCents)} in confirmed payouts.${demoNote}`,
      citations: projection.entries.filter((entry) => entry.kind === 'payout').slice(0, 3).map((entry) => entry.eventId),
    };
  }
  if (/expense|fee|cost|spend/.test(text)) {
    const expenses = projection.entries.filter((entry) => entry.kind === 'expense');
    return {
      reply: `Confirmed expenses are ${money(totals.expensesCents)} ${expenses.slice(0, 4).map((entry) => `[${entry.eventId}]`).join(' ')}. They are already subtracted from the ${money(totals.availableCents)} that is available to withdraw.${demoNote}`,
      citations: expenses.slice(0, 4).map((entry) => entry.eventId),
    };
  }
  if (/source|where|come from|which/.test(text)) {
    if (!sources.length) return { reply: `No confirmed income has been recorded yet.${demoNote}`, citations: [] };
    const latest = projection.entries.filter((entry) => COUNTED(entry) && (entry.status === 'confirmed' || entry.status === 'paid')).slice(-4);
    return {
      reply: `Your confirmed income comes from: ${sources.map((row) => `${row.label} ${money(row.cents)} (${row.share}%)`).join(', ')}.${demoNote}`,
      citations: latest.map((entry) => entry.eventId),
    };
  }
  if (/earn|more|opportunit|grow|quest|recommend|next/.test(text)) {
    const top = recommendationsFor(projection, totals, sources, nowMs)[0];
    if (!top) return { reply: `There is no recommendation yet: record a verified earning first.${demoNote}`, citations: [] };
    return {
      reply: `My next suggestion: ${top.title}. ${top.summary} Potential gross ${money(top.potentialGrossCents)}, estimated net ${money(top.estimatedNetCents)}, about ${top.expectedMinutes} minutes. This is an estimate, not a guarantee.${demoNote}`,
      citations: top.citations || [],
    };
  }
  return {
    reply: `Your verified earnings are ${money(totals.totalEarnedCents)}. ${money(totals.availableCents)} is available to withdraw, ${money(totals.pendingCents)} is pending approval, and ${money(totals.expensesCents)} went to expenses.${demoNote}`,
    citations: recentEntries(projection, 4).map((entry) => entry.eventId),
  };
}

/** The facts handed to a model: only what the ledger says, each with its id. */
export function modelContext(projection, totals, extra = {}) {
  const lines = [];
  lines.push(`Verified earnings: ${money(totals.totalEarnedCents)}`);
  lines.push(`Available to withdraw now: ${money(totals.availableCents)}`);
  lines.push(`Pending for approval: ${money(totals.pendingCents)}`);
  lines.push(`Expenses: ${money(totals.expensesCents)}; confirmed payouts: ${money(totals.payoutsCents)}`);
  const recent = recentEntries(projection, 16);
  lines.push('Entries (event id, label, amount, status, source, date):');
  for (const entry of recent) {
    lines.push(`- [${entry.eventId}] ${entry.label}: ${money(entry.amountCents)} · ${entry.status} · ${entry.source} · ${String(entry.at).slice(0, 10)}`);
  }
  const pending = pendingEntries(projection);
  if (pending.length) lines.push(`Pending entry ids: ${pending.map((entry) => `[${entry.eventId}]`).join(' ')}`);
  const sources = extra.sources || [];
  if (sources.length) lines.push(`Income sources: ${sources.map((row) => `${row.label} ${money(row.cents)} (${row.share}%)`).join(', ')}`);
  if (extra.referral) {
    const commission = extra.referral.dashboard.commission;
    lines.push(`Referral network: ${extra.referral.dashboard.totalMembers} members; commission pending ${money(commission.pendingCents)}, confirmed ${money(commission.confirmedCents)}, paid ${money(commission.paidCents)}`);
  }
  if (extra.wallet) {
    lines.push(`Wallet: ${extra.wallet.source === 'live' ? 'live' : `unavailable (${extra.wallet.reason || 'no answer'})`}`);
  }
  return lines.join('\n');
}

function dollarAmountsIn(text) {
  const out = [];
  const pattern = /\$[0-9][0-9,]*(?:\.[0-9]{1,2})?/g;
  let match;
  while ((match = pattern.exec(String(text || ''))) !== null) out.push(match[0]);
  return out;
}

function normaliseAmount(value) {
  const number = Number(String(value).replace(/[$,]/g, ''));
  return Number.isFinite(number) ? number.toFixed(2) : null;
}

/**
 * Ask the configured model to rewrite the deterministic answer from the facts
 * it is given. The reply is kept only when it cites an event id from those
 * facts and every dollar figure it names appears in them.
 */
export async function adviseWithModel({ projection, totals, question, extra = {}, provider, aiComplete, nowMs }) {
  const deterministic = answerQuestion(projection, totals, question, nowMs, extra);
  if (!provider || !hasProvider(provider) || typeof aiComplete !== 'function') {
    return { reply: deterministic.reply, citations: deterministic.citations, source: 'deterministic', model: null, error: null };
  }
  const context = modelContext(projection, totals, extra);
  const system = [
    'You are the AIGAMERIA Frontier Guide, a finance advisor.',
    'Answer ONLY from the facts below. Never invent an income, balance, commission, opportunity or figure.',
    'Cite at least one event id in square brackets, exactly as it appears in the facts, for every claim.',
    'Write one short paragraph in English. Do not promise a guaranteed income.',
  ].join('\n');
  const user = `Facts:\n${context}\n\nQuestion: ${String(question || '').slice(0, 400)}\nDeterministic answer to rephrase:\n${deterministic.reply}`;
  try {
    const answer = await aiComplete({ provider, system, user, maxTokens: 400 });
    const text = String((answer && answer.text) || '').trim();
    if (!text) throw new Error('The model answered with no text.');
    const allowedIds = new Set();
    for (const match of context.matchAll(/\[(evt-\d+)\]/g)) allowedIds.add(match[1]);
    const cited = [...new Set([...text.matchAll(/\[(evt-\d+)\]/g)].map((match) => match[1]))].filter((id) => allowedIds.has(id));
    if (!cited.length) throw new Error('The model answer cited no ledger entry.');
    const allowedAmounts = new Set(dollarAmountsIn(context).map(normaliseAmount).filter(Boolean));
    const mentioned = dollarAmountsIn(text);
    for (const amount of mentioned) {
      if (!allowedAmounts.has(normaliseAmount(amount))) throw new Error(`The model answer used a figure that is not in the ledger facts (${amount}).`);
    }
    return { reply: text, citations: cited, source: 'model', model: provider.model || null, error: null };
  } catch (error) {
    return {
      reply: deterministic.reply,
      citations: deterministic.citations,
      source: 'deterministic',
      model: null,
      error: String((error && error.message) || 'The model did not answer.'),
    };
  }
}

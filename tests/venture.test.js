import assert from 'node:assert/strict';
import test from 'node:test';
import { selectBlueprint } from '../server/blueprints/index.js';
import {
  analyseVenture,
  approvalWords,
  asksForBusiness,
  publicVenture,
  readApprovalDecision,
  scoreOpportunity,
  searchTerms,
  ventureBrief,
  ventureMessages,
} from '../server/venture.js';

const GENERIC_SHOP = 'یک فروشگاه اینترنتی معمولی بساز';

function crowdedEvidence() {
  return {
    query: 'online shop store',
    offline: false,
    sources: [
      { id: 'github', label: 'GitHub', ok: true, total: 120, items: [{ name: 'acme/shop', url: 'https://github.com/acme/shop', stars: 2400 }] },
      { id: 'npm', label: 'npm', ok: true, total: 80, items: [{ name: 'shopkit', url: 'https://www.npmjs.com/package/shopkit' }] },
      { id: 'hackernews', label: 'Hacker News', ok: true, total: 3, items: [{ title: 'Show HN', points: 12, comments: 4, url: 'https://news.ycombinator.com/item?id=1' }] },
      { id: 'wikipedia', label: 'Wikipedia', ok: true, total: 1, items: [{ name: 'Online shopping', url: 'https://en.wikipedia.org/wiki/Online_shopping' }] },
    ],
  };
}

test('search terms are English even when the request is Persian', () => {
  const film = selectBlueprint('سایت فیلم دیدن بزن').blueprint;
  assert.equal(film.id, 'website');
  assert.match(searchTerms('سایت فیلم دیدن بزن', film), /movie/);
  const tracker = selectBlueprint('Build a task tracker').blueprint;
  assert.match(searchTerms('Build a task tracker', tracker), /task/);
});

test('a crowded generic idea scores low on differentiation and competitive room, with its basis kept', () => {
  const blueprint = selectBlueprint(GENERIC_SHOP).blueprint;
  const scored = scoreOpportunity({ prompt: GENERIC_SHOP, blueprint, evidence: crowdedEvidence() });
  assert.ok(scored.scores.differentiation < 40, `differentiation ${scored.scores.differentiation}`);
  assert.ok(scored.scores.competition < 45, `competitive room ${scored.scores.competition}`);
  assert.equal(scored.facts.github.total, 120);
  assert.equal(scored.facts.github.top.stars, 2400);
  assert.equal(scored.facts.wikipedia.title, 'Online shopping');
  assert.equal(scored.facts.generic, true);
  for (const key of ['value', 'market', 'competition', 'differentiation', 'feasibility', 'cost', 'time', 'overall']) {
    assert.ok(Number.isFinite(scored.scores[key]), `${key} is missing`);
  }
});

test('a weak idea gets a pushback and waits for the founder instead of changing the vision', async () => {
  const blueprint = selectBlueprint(GENERIC_SHOP).blueprint;
  const venture = await analyseVenture({ prompt: GENERIC_SHOP, blueprint, evidence: crowdedEvidence() });
  assert.equal(venture.lang, 'fa');
  assert.match(venture.goal, /فروش/);
  assert.ok(venture.differentiation.length >= 2);
  assert.ok(venture.pushback, 'no pushback for a weak idea');
  assert.ok(venture.pushback.reasons.length >= 1);
  assert.equal(venture.approval.required, true);
  assert.equal(venture.approval.decision, null);
  assert.ok(venture.approval.acceptLabel.includes('متمایز'));
  assert.ok(venture.approval.keepLabel.includes('ایدهٔ خودم'));

  const messages = ventureMessages(venture);
  assert.equal(messages.length, 2);
  assert.match(messages[0], /گیت‌هاب/);
  assert.match(messages[0], /۱۲۰/);
  assert.match(messages[1], /پیشنهاد من یک مسیر متمایز/);
  assert.match(messages[1], /چشم‌انداز تو را خودم عوض نمی‌کنم/);

  // Nothing reaches the planning brief until the founder decides.
  const mission = { prompt: GENERIC_SHOP, venture };
  assert.equal(ventureBrief(mission), '');
  mission.venture.approval.decision = 'accept';
  assert.match(ventureBrief(mission), /differentiated direction/);
  mission.venture.approval.decision = 'keep';
  assert.match(ventureBrief(mission), /original idea/);
});

test('a request to start a business is not turned into an invented product (regression)', async () => {
  const prompt = 'یه بیزینس واسم راه بنداز';
  assert.equal(asksForBusiness(prompt), true);
  assert.equal(asksForBusiness('یک سایت کافه با اسم کافه رز بساز'), false);
  assert.equal(asksForBusiness('یک برنامه برای پیگیری کارهای روزانهٔ تیم بساز'), false);
  assert.equal(asksForBusiness('Build a business dashboard for invoices'), false);

  const venture = await analyseVenture({ prompt, blueprint: null, evidence: { query: '', offline: true, sources: [] } });
  assert.equal(venture.facts.unspecified, true);
  assert.equal(venture.scores, null, 'a score was given for a business nobody named');
  assert.equal(venture.verdict, 'unclear');
  assert.equal(venture.approval.required, false);
  assert.equal(venture.pushback, null);
  assert.deepEqual(venture.differentiation, []);
  assert.match(venture.goal, /یه بیزینس واسم راه بنداز/);
  assert.match(venture.goal, /نگفتی/);

  const [message] = ventureMessages(venture);
  assert.equal(ventureMessages(venture).length, 1);
  assert.match(message, /هنوز نگفتی چه چیزی باید ساخته شود/);
  assert.match(message, /بازار و رقیب را بررسی نکردم/);
  // No records app, no fake competitors and no score for a request that named none.
  assert.ok(!/ثبت و پیگیری/.test(message));
  assert.ok(!/امتیاز فرصت/.test(message));
  assert.ok(!/ActivityWatch|پروژه در گیت‌هاب/.test(message));
});

test('a strong, specific idea asks no approval and goes straight on', async () => {
  const prompt = 'Build a task tracker with sign-in and a weekly report for a small studio team';
  const blueprint = selectBlueprint(prompt).blueprint;
  assert.equal(blueprint.id, 'taskflow');
  const evidence = {
    query: 'task management app',
    offline: false,
    sources: [
      { id: 'github', label: 'GitHub', ok: true, total: 2, items: [] },
      { id: 'npm', label: 'npm', ok: false, error: 'HTTP 503', total: 0, items: [] },
      { id: 'hackernews', label: 'Hacker News', ok: true, total: 4, items: [{ title: 'Task app', points: 60, comments: 30, url: 'u' }] },
      { id: 'wikipedia', label: 'Wikipedia', ok: true, total: 1, items: [{ name: 'Task management', url: 'u' }] },
    ],
  };
  const venture = await analyseVenture({ prompt, blueprint, evidence });
  assert.equal(venture.lang, 'en');
  assert.equal(venture.approval.required, false);
  assert.equal(venture.pushback, null);
  assert.ok(venture.differentiation.length >= 2);
  const messages = ventureMessages(venture);
  assert.equal(messages.length, 1);
  assert.match(messages[0], /Opportunity score/);
  // A source that failed is said so, never filled in.
  assert.match(messages[0], /npm: unreachable/);
});

test('with no sources at all the scores are still computed and failures are shown', async () => {
  const prompt = 'یک سایت فیلم دیدن بزن';
  const blueprint = selectBlueprint(prompt).blueprint;
  const venture = await analyseVenture({
    prompt,
    blueprint,
    evidence: {
      query: 'movie streaming films',
      offline: false,
      sources: [
        { id: 'github', label: 'GitHub', ok: false, error: 'HTTP 403', total: 0, items: [] },
        { id: 'npm', label: 'npm', ok: false, error: 'timeout', total: 0, items: [] },
        { id: 'hackernews', label: 'Hacker News', ok: false, error: 'timeout', total: 0, items: [] },
        { id: 'wikipedia', label: 'Wikipedia', ok: false, error: 'timeout', total: 0, items: [] },
      ],
    },
  });
  assert.equal(venture.lang, 'fa');
  const [message] = ventureMessages(venture);
  assert.match(message, /در دسترس نبود/);
  assert.ok(Number.isFinite(venture.scores.overall));
  assert.ok(venture.differentiation.length >= 2);
});

test('the founder’s reply is read conservatively: only a clear acceptance changes the direction', () => {
  const approval = { acceptLabel: 'Build the differentiated option', keepLabel: 'Build my idea as it is' };
  assert.equal(readApprovalDecision('1. How should I continue? → Build the differentiated option', approval), 'accept');
  assert.equal(readApprovalDecision('1. How should I continue? → Build my idea as it is', approval), 'keep');
  assert.equal(readApprovalDecision('بله', approval), 'accept');
  assert.equal(readApprovalDecision('نه', approval), 'keep');
  assert.equal(readApprovalDecision('something else entirely', approval), 'keep');
});

test('what the founder said at the approval gate is kept as their own words (regression)', () => {
  const approval = {
    required: true,
    question: 'چطور ادامه بدهم؟',
    acceptLabel: 'مسیر متمایز را بساز',
    keepLabel: 'همین ایدهٔ خودم را بساز',
    proposal: 'یک موضوع مشخص را انتخاب کن و همان را کامل بپوشان',
  };
  const kept = { ...approval, decision: 'keep', answer: 'من بستنی فروشی بلدم' };
  assert.equal(approvalWords({ venture: { approval: kept } }), 'من بستنی فروشی بلدم');
  assert.match(ventureBrief({ venture: { approval: kept } }), /بستنی فروشی/);

  // A picked option is the factory's wording, and a plain reply carries no idea.
  const picked = { ...kept, answer: `1. ${approval.question} → ${approval.keepLabel}` };
  assert.equal(approvalWords({ venture: { approval: picked } }), '');
  assert.equal(approvalWords({ venture: { approval: { ...kept, answer: 'نه' } } }), '');
  assert.equal(approvalWords({ venture: { approval: { ...kept, answer: 'بله' } } }), '');

  // An accepted direction is the venture's proposal the founder chose.
  const accepted = { ...approval, decision: 'accept', answer: 'بله' };
  assert.equal(approvalWords({ venture: { approval: accepted } }), approval.proposal);

  // Nothing is said before the founder decides, or when no gate was asked.
  assert.equal(approvalWords({ venture: { approval: { ...kept, decision: null } } }), '');
  assert.equal(approvalWords({ prompt: 'x' }), '');
});

test('an application is not “generic” just because it is not a website (regression)', async () => {
  const prompt =
    'Build a complete responsive task-management application with user authentication, project management, task assignments, notifications, database and administrative dashboard.';
  const blueprint = selectBlueprint(prompt).blueprint;
  assert.equal(blueprint.id, 'taskflow');
  const venture = await analyseVenture({ prompt, blueprint, evidence: { query: '', offline: true, sources: [] } });
  assert.equal(venture.facts.generic, false);
  assert.notEqual(venture.verdict, 'weak');
  assert.equal(venture.approval.required, false);
});

test('the snapshot keeps every decision and the API sees the evidence totals', async () => {
  const venture = await analyseVenture({
    prompt: GENERIC_SHOP,
    blueprint: selectBlueprint(GENERIC_SHOP).blueprint,
    evidence: crowdedEvidence(),
  });
  const shown = publicVenture(venture);
  assert.equal(shown.approval.required, true);
  assert.equal(shown.evidence.find((item) => item.id === 'github').total, 120);
  assert.ok(shown.scores.overall >= 0);
  assert.equal(shown.source, 'factory');
});

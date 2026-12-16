import assert from 'node:assert/strict';
import test from 'node:test';
import { getBlueprint } from '../server/blueprints/index.js';
import { initInterview, knownsOf, nextQuestion, receiveAnswer, WORDS } from '../server/interview.js';

test('what the request already says is never asked', () => {
  const mission = { prompt: 'یک سایت ورزشی به اسم باشگاه آفتاب بساز' };
  const { known } = knownsOf(mission);
  assert.equal(known.kind, 'sports');
  assert.equal(known.name, 'باشگاه آفتاب');
  initInterview(mission);
  assert.equal(nextQuestion(mission), null, 'a question was asked although everything is known');
  assert.equal(mission.interview.done, true);
  assert.equal(mission.interview.turns.length, 0);

  // The extracted name is the one the built site will carry.
  const variables = getBlueprint('website').variables(mission.prompt);
  assert.equal(variables.SITE_NAME, 'باشگاه آفتاب');
});

test('a generic site request is asked its kind, then its name for that kind', () => {
  const mission = { prompt: 'یک سایت می‌خوام' };
  initInterview(mission);

  const first = nextQuestion(mission);
  assert.equal(first.id, 'kind');
  assert.ok(first.options.includes('کافه'));
  assert.ok(first.options.includes('فروشگاه'));
  assert.ok(first.options.includes(WORDS.fa.dontKnow));
  mission.interview.current = first;
  const firstAnswer = receiveAnswer(mission, `1. ${first.text} → کافه`);
  assert.equal(firstAnswer.turn.answer, 'کافه');
  assert.equal(firstAnswer.turn.source, 'founder');
  assert.equal(firstAnswer.message, null);

  // The answer decides the next question: café names now, not shop names.
  const second = nextQuestion(mission);
  assert.equal(second.id, 'name');
  assert.ok(second.options.includes('کافه ما'));
  assert.ok(!second.options.includes('فروشگاه من'));
  mission.interview.current = second;
  receiveAnswer(mission, `1. ${second.text} → کافه رز`);

  assert.equal(nextQuestion(mission), null);
  assert.equal(mission.interview.done, true);
  assert.deepEqual(mission.interview.asked, ['kind', 'name']);
  assert.equal(mission.interview.turns.length, 2);
  assert.equal(mission.interview.turns[1].answer, 'کافه رز');
});

test('when the founder does not know, the interview suggests a name for the site', () => {
  const mission = { prompt: 'یک فروشگاه اینترنتی معمولی بساز' };
  initInterview(mission);
  const question = nextQuestion(mission);
  assert.equal(question.id, 'name', 'the shop kind is known from the request');
  mission.interview.current = question;
  const outcome = receiveAnswer(mission, WORDS.fa.dontKnow);
  assert.equal(outcome.turn.source, 'suggested');
  assert.equal(outcome.turn.answer, 'فروشگاه من');
  assert.match(outcome.message, /پیشنهاد من/);
  assert.equal(nextQuestion(mission), null);
});

test('an unknown kind of site is suggested from the check already done for the request', () => {
  const mission = {
    prompt: 'یک سایت می‌خوام',
    venture: {
      goal: 'یک سایت برای معرفی کار',
      differentiation: ['هر شب یک انتخاب برای هر حال‌وهوا', 'سینمای خانگی با فیلم‌های کلاسیک'],
    },
  };
  initInterview(mission);
  const question = nextQuestion(mission);
  assert.equal(question.id, 'kind');
  mission.interview.current = question;
  const outcome = receiveAnswer(mission, WORDS.fa.dontKnow);
  assert.equal(outcome.turn.source, 'suggested');
  assert.equal(outcome.turn.answer, 'فیلم و سریال');
  assert.match(outcome.message, /پیشنهاد من/);

  // The suggested kind decides the names offered next.
  const next = nextQuestion(mission);
  assert.equal(next.id, 'name');
  assert.ok(next.options.includes('فیلم‌بین'));
});

test('a question is never asked twice, even when the answer was not one of its options', () => {
  const mission = { prompt: 'یک سایت می‌خوام' };
  initInterview(mission);
  const first = nextQuestion(mission);
  mission.interview.current = first;
  receiveAnswer(mission, 'یک چیز خاص برای خودم');
  assert.deepEqual(mission.interview.asked, ['kind']);
  const second = nextQuestion(mission);
  assert.notEqual(second.id, 'kind');
  assert.equal(second.id, 'name');
});

test('an application is asked only its name, and nothing when the request already gives it', () => {
  const mission = { prompt: 'Build a task tracker for a small studio team' };
  initInterview(mission);
  const question = nextQuestion(mission);
  assert.equal(question.id, 'name');
  assert.equal(question.options[0], 'TaskFlow');
  assert.ok(question.options.includes(WORDS.en.dontKnow));
  mission.interview.current = question;
  receiveAnswer(mission, `1. ${question.text} → Workboard`);
  assert.equal(nextQuestion(mission), null);
  assert.equal(mission.interview.done, true);

  const named = { prompt: 'Build a task tracker named Workboard for a small studio team' };
  assert.equal(knownsOf(named).known.name, 'Workboard');
  initInterview(named);
  assert.equal(nextQuestion(named), null);
});

test('a request to start a business is asked which business first (regression)', () => {
  const mission = { prompt: 'یه بیزینس واسم راه بنداز' };
  initInterview(mission);
  const first = nextQuestion(mission);
  assert.equal(first.id, 'kind');
  assert.equal(first.text, WORDS.fa.businessKind);
  assert.ok(first.options.includes('کافه'));
  assert.ok(first.options.includes('فروشگاه'));
  assert.ok(first.options.includes(WORDS.fa.dontKnow));
  assert.ok(!first.options.includes('پیش‌بینی ورزشی'));
  mission.interview.current = first;
  receiveAnswer(mission, `1. ${first.text} → کافه`);

  // The business the founder picked decides the next question: its site name.
  const second = nextQuestion(mission);
  assert.equal(second.id, 'name');
  assert.equal(second.text, WORDS.fa.siteName);
  assert.ok(second.options.includes('کافه ما'));
  mission.interview.current = second;
  receiveAnswer(mission, `1. ${second.text} → کافه رز`);
  assert.equal(nextQuestion(mission), null);
  assert.equal(mission.interview.done, true);
});

test('a real-estate request knows its kind, so it is asked only its name (regression)', () => {
  const mission = { prompt: 'سایت مشاور املاک میخوام' };
  const knowns = knownsOf(mission);
  assert.equal(knowns.domain, 'realestate');
  assert.equal(knowns.known.kind, 'realestate');
  initInterview(mission);
  const question = nextQuestion(mission);
  assert.equal(question.id, 'name');
  assert.equal(question.text, WORDS.fa.siteName);
  assert.ok(question.options.includes('مشاور املاک ما'));
  assert.ok(!question.options.includes('فروشگاه'));
});

test('the idea the founder gave at the approval gate is known, so its kind is never asked (regression)', () => {
  // The founder's own words answered the venture's approval question, not the
  // request: the site is for the ice cream shop they named, and the interview
  // must not ask its kind again with the factory's list of kinds.
  const mission = {
    prompt: 'سایت بزام بزن',
    venture: {
      lang: 'fa',
      approval: {
        required: true,
        question: 'چطور ادامه بدهم؟',
        acceptLabel: 'مسیر متمایز را بساز',
        keepLabel: 'همین ایدهٔ خودم را بساز',
        proposal: 'یک موضوع مشخص را انتخاب کن و همان را کامل بپوشان',
        decision: 'keep',
        answer: 'من بستنی فروشی بلدم',
      },
    },
  };
  assert.equal(knownsOf(mission).known.kind, 'shop');
  initInterview(mission);
  const question = nextQuestion(mission);
  assert.equal(question.id, 'name', 'the kind was asked although the founder said it at the gate');
  assert.equal(question.text, WORDS.fa.siteName);
  assert.equal(question.options[0], 'فروشگاه من');
  assert.ok(!question.options.includes('کافه'));
  mission.interview.current = question;
  receiveAnswer(mission, `1. ${question.text} → بستنی رز`);
  assert.equal(nextQuestion(mission), null);
});

test('a picked approval option is the factory’s wording, not the founder’s idea', () => {
  const mission = {
    prompt: 'یک سایت می‌خوام',
    venture: {
      approval: {
        required: true,
        question: 'چطور ادامه بدهم؟',
        acceptLabel: 'مسیر متمایز را بساز',
        keepLabel: 'همین ایدهٔ خودم را بساز',
        decision: 'keep',
        answer: '1. چطور ادامه بدهم؟ → همین ایدهٔ خودم را بساز',
      },
    },
  };
  assert.equal(knownsOf(mission).known.kind, undefined);
  initInterview(mission);
  assert.equal(nextQuestion(mission).id, 'kind');
});

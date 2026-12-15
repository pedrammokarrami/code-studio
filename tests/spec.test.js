import assert from 'node:assert/strict';
import test from 'node:test';
import { publicSpec, specBrief, specFor, specMessage } from '../server/spec.js';

test('the specification carries every section the build reads, in the founder’s language', () => {
  const mission = {
    prompt: 'یک سایت فروشگاهی به اسم بازار آفتاب بساز',
    venture: { goal: 'یک سایت برای فروش آنلاین' },
    pathways: { ran: false },
    interview: { turns: [{ answer: 'فروشگاه' }] },
  };
  const spec = specFor(mission);
  assert.equal(spec.lang, 'fa');
  assert.equal(spec.blueprint, 'website');
  for (const key of ['vision', 'requirements', 'persona', 'journeys', 'features', 'nonFunctional', 'ux', 'architecture', 'dataModel', 'apiContracts', 'security', 'acceptance']) {
    const value = spec[key];
    const filled = typeof value === 'string' ? value.length > 4 : Boolean(value && Object.keys(value).length > 0);
    assert.ok(filled, `${key} is missing`);
  }
  assert.ok(spec.features.length >= 3);
  assert.ok(spec.acceptance.length >= 3);
  assert.match(spec.vision, /سایت/);
  assert.match(spec.persona.name, /خریدار|کاربر/);

  assert.match(specBrief({ spec }), /Vision:/);
  assert.match(specBrief({ spec }), /Persona:/);
  assert.match(specMessage(spec), /مشخصات محصول/);
  const shown = publicSpec(spec);
  assert.ok(shown.features.length >= 3);
  assert.ok(shown.acceptanceCount >= 3);
});

test('after the founder names the business, the vision is the site they asked for (regression)', () => {
  const mission = {
    prompt: 'یه بیزینس واسم راه بنداز',
    venture: {
      facts: { unspecified: true },
      goal: 'خواستهٔ تو «یه بیزینس واسم راه بنداز» است؛ ولی نگفتی چه کسب‌وکاری و چه چیزی باید ساخته شود.',
      verdict: 'unclear',
      scores: null,
    },
    interview: {
      turns: [
        { question: 'چه کسب‌وکاری؟', answer: 'کافه' },
        { question: 'اسم سایت چه باشد؟', answer: 'کافه رز' },
      ],
    },
  };
  const spec = specFor(mission);
  assert.equal(spec.blueprint, 'website');
  assert.equal(spec.lang, 'fa');
  assert.match(spec.vision, /کافه/);
  assert.ok(!/نگفتی/.test(spec.vision), 'the old “you did not say” line stayed after the founder said it');
  assert.match(spec.persona.name, /کافه/);
});

test('the vision follows the decision that was made', () => {
  const mission = {
    prompt: 'Build a task tracker for a small studio team',
    pathways: {
      ran: true,
      judge: { winner: 'beta' },
      pathways: [{ id: 'beta', concept: 'A new kind of task app with one view for today' }],
    },
  };
  const spec = specFor(mission);
  assert.equal(spec.lang, 'en');
  assert.equal(spec.blueprint, 'taskflow');
  assert.equal(spec.vision, 'A new kind of task app with one view for today');
  assert.ok(spec.features.some((feature) => feature.title.length > 3));
  assert.ok(spec.features.every((feature) => Array.isArray(feature.acceptance) && feature.acceptance.length > 0));
  assert.ok(spec.nonFunctional.length >= 3);
  assert.ok(spec.ux.length >= 2);
  assert.ok(spec.security.length >= 3);
  assert.match(specMessage(spec), /product specification/);
  assert.ok(specFor({ prompt: 'Build a task tracker for a small studio team' }).vision.length > 10);
});

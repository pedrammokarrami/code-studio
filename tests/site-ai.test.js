import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { getBlueprint } from '../server/blueprints/index.js';
import { readSite, sitePackFor, variablesFor } from '../server/blueprints/website/index.js';
import { initInterview, knownsOf, nextQuestion } from '../server/interview.js';
import { generateCapabilityFiles, planMission } from '../server/planner.js';
import { reviewVenture } from '../server/venture.js';

const DENTIST_PACK = {
  name: 'دندان‌پزشکی لبخند',
  tagline: 'درمان بی‌درد، هر روز',
  eyebrow: 'کلینیک دندان‌پزشکی',
  title: 'لبخندت را جدی بگیر',
  text: 'معاینه، ترمیم و جرم‌گیری با وقت قبلی و توضیح روشن هزینه‌ها.',
  cta: 'گرفتن نوبت',
  navItems: 'خدمات',
  itemsTitle: 'خدمات کلینیک',
  itemsLead: 'از معاینه تا ایمپلنت.',
  aboutTitle: 'دربارهٔ کلینیک',
  aboutText: 'کلینیکی کوچک با دو دندان‌پزشک و وقت‌های کوتاه.',
  contactTitle: 'تماس و نوبت',
  contact: ['تلفن: ۰۲۱-۱۲۳۴۵۶۷۸', 'ایمیل: hello@example.com', 'نشانی: تهران، خیابان نمونه', 'ساعت کاری: هر روز ۹ تا ۲۰'],
  add: 'افزودن به نوبت‌ها',
  items: [
    ['🦷', 'معاینه و مشاوره', 'بررسی کامل دهان', '۳۵۰٬۰۰۰ تومان'],
    ['🪥', 'جرم‌گیری', 'دو فک، یک جلسه', '۹۰۰٬۰۰۰ تومان'],
    ['🦷', 'ترمیم دندان', 'پرکردن هم‌رنگ', '۱٬۲۰۰٬۰۰۰ تومان'],
    ['😁', 'سفید کردن', 'جلسهٔ نیم‌ساعته', '۲٬۵۰۰٬۰۰۰ تومان'],
    ['🔧', 'ایمپلنت', 'از مشاوره تا تاج', 'از ۲۵٬۰۰۰٬۰۰۰ تومان'],
    ['👶', 'دندان‌پزشکی کودکان', 'با رفتار آرام', '۶۵۰٬۰۰۰ تومان'],
  ],
};

/** A stand-in for the model endpoint: it answers by what the call is for. */
async function stubProvider() {
  const calls = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    const system = String(body?.messages?.[0]?.content || '');
    calls.push({ system, user: String(body?.messages?.[1]?.content || '') });
    let answer = { ok: true };
    if (system.includes('You read a founder’s request for a website')) {
      answer = { named: true, id: 'dentist', label: 'دندان‌پزشکی', terms: 'dental clinic dentist' };
    } else if (system.includes('You write the content of one website page')) {
      answer = DENTIST_PACK;
    } else if (system.includes('You are the Venture Brain')) {
      answer = { goal: 'یک سایت برای کلینیک دندان‌پزشکی که نوبت و هزینه را روشن بگوید.', differentiation: ['نوبت آنلاین', 'قیمت شفاف'], reasons: [], proposal: '' };
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(answer) } }] }));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    provider: { baseUrl: `http://127.0.0.1:${port}/v1`, model: 'stub-model', apiKey: 'test-key' },
    calls,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

const ASK = 'سایت دندان‌پزشکی میخوام';

test('any business in the world is read by the model, not by a fixed list (regression)', async (t) => {
  const stub = await stubProvider();
  t.after(() => stub.close());

  // The fixed table knows nothing about a dentist: it falls back to the generic site.
  assert.equal(variablesFor(ASK).SITE_NAME, 'سایت من');

  const site = await readSite(ASK, { provider: stub.provider });
  assert.deepEqual(site, { id: 'dentist', label: 'دندان‌پزشکی', terms: 'dental clinic dentist' });
  assert.match(stub.calls[0].user, /دندان‌پزشکی/);

  const pack = await sitePackFor(ASK, { provider: stub.provider });
  assert.equal(pack.name, 'دندان‌پزشکی لبخند');
  const variables = variablesFor(ASK, pack);
  assert.equal(variables.SITE_NAME, 'دندان‌پزشکی لبخند');
  assert.equal(variables.HERO_TITLE, 'لبخندت را جدی بگیر');
  assert.match(variables.ITEMS, /ایمپلنت/);

  // The page built from it is the dentist's page, not the generic welcome page.
  const blueprint = getBlueprint('website');
  const page = generateCapabilityFiles(blueprint, blueprint.capabilities.find((item) => item.id === 'page'), variables);
  assert.match(page['public/index.html'], /دندان‌پزشکی لبخند/);
  assert.match(page['public/index.html'], /کلینیک دندان‌پزشکی/);
  assert.ok(!/به سایت ما خوش آمدید/.test(page['public/index.html']));
});

test('the plan of a request for any business carries the model’s own words for it', async (t) => {
  const stub = await stubProvider();
  t.after(() => stub.close());

  const plan = await planMission({ prompt: ASK, provider: stub.provider });
  assert.equal(plan.blueprint.id, 'website');
  assert.equal(plan.variables.SITE_NAME, 'دندان‌پزشکی لبخند');
  assert.equal(plan.variables.HERO_TITLE, 'لبخندت را جدی بگیر');
  assert.ok(stub.calls.some((call) => call.system.includes('You write the content of one website page')));
  assert.match(stub.calls.find((call) => call.system.includes('You write the content of one website page')).user, /دندان‌پزشکی/);

  // With no model connected the fixed pack is the fallback: the site still builds.
  const fallback = await planMission({ prompt: ASK, provider: { baseUrl: '', model: '', apiKey: '' } });
  assert.equal(fallback.blueprint.id, 'website');
  assert.equal(fallback.variables.SITE_NAME, 'سایت من');
});

test('the business the model read is known, so the interview never asks its kind', async (t) => {
  const stub = await stubProvider();
  t.after(() => stub.close());

  const venture = await reviewVenture(ASK, { provider: stub.provider, offline: true });
  assert.deepEqual(venture.site, { id: 'dentist', label: 'دندان‌پزشکی', terms: 'dental clinic dentist' });
  assert.match(venture.goal, /دندان‌پزشکی/);
  assert.equal(venture.facts.generic, false, 'a named business is not a generic site');
  assert.equal(venture.approval.required, false);

  const mission = { prompt: ASK, venture };
  assert.equal(knownsOf(mission).known.kind, 'دندان‌پزشکی');
  initInterview(mission);
  const question = nextQuestion(mission);
  assert.equal(question.id, 'name', 'the kind was asked although the model read the business');
  assert.equal(question.text, 'اسم سایت چه باشد؟');
});

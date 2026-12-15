import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { asksQuestions, briefFor, briefMessage, clarifyFor, cleanQuestions } from '../server/clarify.js';
import { variablesFor } from '../server/blueprints/website/index.js';

/** A stand-in for an OpenAI-compatible endpoint: it answers what the test says. */
async function stubProvider(reply) {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    seen.push({ url: req.url, body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') });
    res.writeHead(reply.status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(reply.body));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  return {
    provider: { baseUrl: `http://127.0.0.1:${port}/v1`, model: 'stub-model', apiKey: 'test-key' },
    seen,
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

test('with no model endpoint the factory works its own questions out for this request', async () => {
  const asked = await clarifyFor('برای شرط بندی سایت میخوام', { provider: { baseUrl: '', model: '', apiKey: '' } });
  assert.equal(asked.source, 'factory');
  assert.equal(asked.blueprint, 'website');
  assert.ok(asked.questions.length >= 1);
  assert.match(asked.intro, /سؤال/);
  for (const question of asked.questions) {
    assert.ok(question.options.length >= 2, `${question.id} has no options`);
  }
  // The request names the kind of site, so only its name is asked — offered from that kind.
  assert.deepEqual(asked.questions.map((question) => question.id), ['name']);
  assert.ok(asked.questions[0].options.includes('شرط‌نامه'));

  // A site whose kind the request leaves open asks its kind as well.
  const open = await clarifyFor('یک سایت میخوام', { provider: { baseUrl: '', model: '', apiKey: '' } });
  assert.deepEqual(open.questions.map((question) => question.id), ['topic', 'name']);
  assert.ok(open.questions[0].options.includes('فروشگاه'));
  assert.equal(new Set(open.questions[1].options).size, open.questions[1].options.length, 'an option is repeated');
});

test('a site mission on the server goes ahead without questions', () => {
  assert.equal(asksQuestions({ prompt: 'سایت را منتشر کن' }), false);
  assert.equal(asksQuestions({ prompt: 'یک سایت فروشگاهی بساز' }), true);
});

test('the model’s questions are kept only when they can be tapped and are asked once', () => {
  const cleaned = cleanQuestions({
    questions: [
      { text: 'کدام ورزش را پوشش بدهد؟', options: ['فوتبال', 'بسکتبال', 'تنیس'] },
      { text: 'Too few', options: ['only one'] },
      { text: 'کدام ورزش را پوشش بدهد؟', options: ['فوتبال', 'والیبال'] },
      { text: ' ', options: ['a', 'b'] },
      { text: 'What should the page show?', options: ['odds and analysis', 'the record of past tips'] },
      { text: 'Language?', options: ['fa', 'en'] },
    ],
  });
  assert.equal(cleaned.length, 3);
  assert.deepEqual(cleaned.map((question) => question.id), ['q1', 'q2', 'q3']);
  assert.deepEqual(cleaned[0].options, ['فوتبال', 'بسکتبال', 'تنیس']);
  for (const question of cleaned) assert.ok(question.options.length >= 2);
});

test('the answers travel with the request into the brief', () => {
  const mission = { prompt: 'یک سایت بساز', clarify: { answers: ['نام: کافه رز', 'منو: قهوه و کیک'] } };
  const brief = briefFor(mission);
  assert.match(brief, /یک سایت بساز/);
  assert.match(brief, /کافه رز/);
  assert.match(briefMessage(mission), /ممنون/);
  assert.equal(briefFor({ prompt: 'a prompt' }), 'a prompt');
});

test('the idea the founder gave at the approval gate travels into the brief (regression)', () => {
  const mission = {
    prompt: 'سایت بزام بزن',
    venture: {
      approval: {
        required: true,
        question: 'چطور ادامه بدهم؟',
        acceptLabel: 'مسیر متمایز را بساز',
        keepLabel: 'همین ایدهٔ خودم را بساز',
        decision: 'keep',
        answer: 'من بستنی فروشی بلدم',
      },
    },
  };
  const brief = briefFor(mission);
  assert.match(brief, /سایت بزام بزن/);
  assert.match(brief, /من بستنی فروشی بلدم/);
  // The blueprint that builds it reads the idea too: a shop, not an unknown site.
  assert.equal(variablesFor(brief).SITE_NAME, 'فروشگاه من');

  // A picked option is the factory's wording and never enters the brief as an idea.
  const picked = {
    prompt: 'سایت بزام بزن',
    venture: {
      approval: {
        required: true,
        question: 'چطور ادامه بدهم؟',
        keepLabel: 'همین ایدهٔ خودم را بساز',
        decision: 'keep',
        answer: '1. چطور ادامه بدهم؟ → همین ایدهٔ خودم را بساز',
      },
    },
  };
  assert.equal(briefFor(picked), 'سایت بزام بزن');
});

test('a connected model writes the questions for this exact request', async (t) => {
  const stub = await stubProvider({
    status: 200,
    body: {
      choices: [
        {
          message: {
            content: JSON.stringify({
              questions: [
                { text: 'کدام ورزش را پوشش بدهد؟', options: ['فوتبال', 'بسکتبال', 'تنیس'] },
                { text: 'صفحه چه چیزی نشان بدهد؟', options: ['ضریب و تحلیل', 'کارنامهٔ هفته'] },
              ],
            }),
          },
        },
      ],
    },
  });
  t.after(() => stub.close());

  const asked = await clarifyFor('برای شرط بندی سایت میخوام', { provider: stub.provider });
  assert.equal(asked.source, 'ai');
  assert.equal(asked.model, 'stub-model');
  assert.equal(asked.lang, 'fa');
  assert.equal(asked.questions.length, 2);
  assert.match(asked.intro, /دو سؤال/);
  assert.deepEqual(asked.questions[0].options, ['فوتبال', 'بسکتبال', 'تنیس']);

  // The request was sent to the endpoint with the request itself and its language.
  assert.equal(stub.seen.length, 1);
  assert.match(stub.seen[0].url, /\/v1\/chat\/completions$/);
  assert.equal(stub.seen[0].body.model, 'stub-model');
  const sent = JSON.stringify(stub.seen[0].body);
  assert.match(sent, /شرط بندی/);
  assert.match(sent, /Persian/);
});

test('a failing endpoint falls back to the factory’s own questions and says why', async (t) => {
  const stub = await stubProvider({ status: 500, body: { error: 'down' } });
  t.after(() => stub.close());
  const asked = await clarifyFor('برای شرط بندی سایت میخوام', { provider: stub.provider });
  assert.equal(asked.source, 'factory');
  assert.ok(asked.questions.length >= 1, 'the mission asked nothing when the endpoint failed');
  assert.match(asked.error, /Provider answered 500/);
});

test('an answer with no usable question falls back and reports it, not silently', async (t) => {
  const stub = await stubProvider({
    status: 200,
    body: { choices: [{ message: { content: '{"questions": [{"text": "Too few", "options": ["one"]}]}' } }] },
  });
  t.after(() => stub.close());
  const asked = await clarifyFor('برای شرط بندی سایت میخوام', { provider: stub.provider });
  assert.equal(asked.source, 'factory');
  assert.ok(asked.questions.length >= 1);
  assert.match(asked.error, /without usable questions/);
});

test('an answer written as content parts is read, not dropped', async (t) => {
  const stub = await stubProvider({
    status: 200,
    body: {
      choices: [
        {
          message: {
            content: [{ type: 'text', text: '{"questions":[{"text":"What should it be called?","options":["Reps","Workout Log"]}]}' }],
          },
        },
      ],
    },
  });
  t.after(() => stub.close());
  const asked = await clarifyFor('build a gym log', { provider: stub.provider });
  assert.equal(asked.source, 'ai');
  assert.equal(asked.questions[0].text, 'What should it be called?');
});

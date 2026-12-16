import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';
import { consult, isQuestion, publicAdvice } from '../server/consultant.js';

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

const PAGES = [
  {
    title: 'Pricing — Wikipedia',
    url: 'https://en.wikipedia.org/wiki/Pricing',
    description: 'Pricing is the process of setting the price for a product or service.',
  },
  {
    title: 'How to price a SaaS product',
    url: 'https://example.com/saas-pricing',
    description: 'Per-seat and usage pricing, with the numbers of both models.',
  },
];

function fakeSearch(result) {
  const calls = [];
  const search = async (query, options) => {
    calls.push({ query, options });
    return result;
  };
  search.calls = calls;
  return search;
}

test('a question is told apart from an order to build', () => {
  assert.equal(isQuestion('چطور یک فروشگاه اینترنتی راه بندازم؟'), true);
  assert.equal(isQuestion('قیمت‌گذاری چطوره'), true);
  assert.equal(isQuestion('چه چیزی برای شروع لازم دارم؟'), true);
  assert.equal(isQuestion('What is the best way to price a SaaS app?'), true);
  assert.equal(isQuestion('یک فروشگاه اینترنتی معمولی بساز'), false);
  assert.equal(isQuestion('سایت کافه رز بساز'), false);
  assert.equal(isQuestion('build me a website for my cafe'), false);
  assert.equal(isQuestion('یه بیزینس واسم راه بنداز'), false);
  assert.equal(isQuestion('مدل https://api.openai.com/v1 gpt-4o-mini'), false);
  assert.equal(isQuestion('سلام'), false);
});

test('a connected model answers the question from the pages that were really found', async (t) => {
  const stub = await stubProvider({
    status: 200,
    body: { choices: [{ message: { content: 'یک مدل اشتراکی را با عدد صفحه‌های واقعی انتخاب کن — [Pricing — Wikipedia].' } }] },
  });
  t.after(() => stub.close());
  const search = fakeSearch({ ok: true, query: 'قیمت‌گذاری چطوره', results: PAGES });

  const answer = await consult('قیمت‌گذاری چطوره', { provider: stub.provider, search });
  assert.equal(answer.source, 'model');
  assert.equal(answer.model, 'stub-model');
  assert.equal(answer.lang, 'fa');
  assert.match(answer.answer, /Pricing — Wikipedia/);
  assert.equal(answer.sources.length, 2);
  assert.equal(search.calls.length, 1);
  assert.equal(search.calls[0].query, 'قیمت‌گذاری چطوره');

  // The model was given the real pages and told never to invent a number.
  assert.equal(stub.seen.length, 1);
  assert.match(stub.seen[0].url, /\/v1\/chat\/completions$/);
  const sent = JSON.stringify(stub.seen[0].body);
  assert.match(sent, /https:\/\/en\.wikipedia\.org\/wiki\/Pricing/);
  assert.match(sent, /https:\/\/example\.com\/saas-pricing/);
  assert.match(sent, /Never invent a number/);
  assert.match(sent, /could not check/);
});

test('a failing endpoint says so and answers only from the real pages', async (t) => {
  const stub = await stubProvider({ status: 500, body: { error: 'down' } });
  t.after(() => stub.close());
  const search = fakeSearch({ ok: true, query: 'pricing', results: PAGES });

  const answer = await consult('قیمت‌گذاری چطوره', { provider: stub.provider, search });
  assert.equal(answer.source, 'factory');
  assert.match(answer.error, /Provider answered 500/);
  assert.match(answer.answer, /Pricing — Wikipedia/);
  assert.match(answer.answer, /https:\/\/example\.com\/saas-pricing/);
  assert.match(answer.answer, /مدل وصل نیست/);
  assert.match(answer.checked, /Firecrawl \/search — 2 result/);
});

test('with no model endpoint the answer is only what the search really returned', async () => {
  const search = fakeSearch({ ok: true, query: 'how to price', results: PAGES });
  const answer = await consult('What is the cost of a logo?', { provider: { baseUrl: '', model: '', apiKey: '' }, search });
  assert.equal(answer.source, 'factory');
  assert.equal(answer.lang, 'en');
  assert.match(answer.answer, /What the real pages say/);
  assert.match(answer.answer, /en\.wikipedia\.org\/wiki\/Pricing/);
  assert.match(answer.answer, /needs a model endpoint connected/);

  // A search that failed or found nothing is said plainly, never filled in.
  const failed = await consult('What is the cost of a logo?', {
    provider: { baseUrl: '', model: '', apiKey: '' },
    search: fakeSearch({ ok: false, error: 'Firecrawl search answered 402: no credits' }),
  });
  assert.match(failed.answer, /found no source/);
  assert.match(failed.checked, /Firecrawl \/search — Firecrawl search answered 402/);
  assert.deepEqual(failed.sources, []);
});

test('the advice the API shows keeps its sources and what was checked', async () => {
  const search = fakeSearch({ ok: true, query: 'how to price', results: PAGES });
  const answer = await consult('What is the cost of a logo?', { provider: null, search });
  const shown = publicAdvice({ ...answer, at: '2026-12-15T23:50:00.000Z' });
  assert.equal(shown.lang, 'en');
  assert.equal(shown.sources.length, 2);
  assert.equal(shown.sources[0].url, 'https://en.wikipedia.org/wiki/Pricing');
  assert.match(shown.checked, /Firecrawl \/search/);
  assert.equal(publicAdvice(null), null);
});

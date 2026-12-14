import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_BASE_URL,
  firecrawlConfig,
  firecrawlStatus,
  mapScrape,
  scrapeBody,
  validatePage,
} from '../server/firecrawl.js';

test('only an http(s) page without credentials is scraped', () => {
  assert.equal(validatePage('https://docs.firecrawl.dev').ok, true);
  assert.equal(validatePage('http://localhost:3002/v1/health').ok, true);
  assert.equal(validatePage('file:///etc/passwd').ok, false);
  assert.equal(validatePage('docs.firecrawl.dev').ok, false);
  assert.equal(validatePage('').ok, false);
  assert.match(validatePage('https://user:secret@example.com/page').reason, /password/);
  assert.match(validatePage(`https://example.com/${'a'.repeat(2100)}`).reason, /2048/);
});

test('the scrape body asks for the Markdown and keeps only a real freshness bound', () => {
  assert.deepEqual(scrapeBody({ url: 'https://example.com' }), {
    url: 'https://example.com',
    formats: ['markdown'],
    onlyMainContent: true,
  });
  assert.equal(scrapeBody({ url: 'https://example.com', maxAge: 0 }).maxAge, 0);
  assert.equal(scrapeBody({ url: 'https://example.com', maxAge: '900000' }).maxAge, 900000);
  assert.equal(scrapeBody({ url: 'https://example.com', maxAge: 'later' }).maxAge, undefined);
  assert.equal(scrapeBody({ url: 'https://example.com', maxAge: -1 }).maxAge, undefined);
});

test('a page is kept as Markdown, with where it came from and what was cached', () => {
  const mapped = mapScrape(
    {
      success: true,
      data: {
        markdown: '# Firecrawl\n\nTurn websites into...',
        metadata: {
          title: 'Firecrawl',
          statusCode: 200,
          cacheState: 'miss',
          sourceURL: 'https://firecrawl.dev',
          url: 'https://www.firecrawl.dev/',
        },
      },
    },
    { url: 'https://firecrawl.dev' },
  );
  assert.equal(mapped.ok, true);
  assert.equal(mapped.title, 'Firecrawl');
  assert.equal(mapped.statusCode, 200);
  assert.equal(mapped.cacheState, 'miss');
  // A different final URL means the request was redirected.
  assert.equal(mapped.finalUrl, 'https://www.firecrawl.dev/');
  assert.match(mapped.markdown, /Turn websites into/);
  assert.equal(mapped.characters, '# Firecrawl\n\nTurn websites into...'.length);
});

test('a refusal from Firecrawl is not read as a page', () => {
  const mapped = mapScrape({ success: false, error: 'Invalid URL' }, { url: 'https://example.com' });
  assert.equal(mapped.ok, false);
  assert.match(mapped.reason, /Invalid URL/);
  assert.equal(mapScrape({ success: true, data: {} }, { url: 'https://example.com' }).ok, true);
});

test('the key is optional, and its value is never reported', () => {
  const keyless = firecrawlConfig({});
  assert.equal(keyless.baseUrl, DEFAULT_BASE_URL);
  assert.equal(keyless.keyed, false);
  assert.equal(keyless.selfHosted, false);

  const keyed = firecrawlConfig({ FIRECRAWL_API_KEY: 'fc-test', FIRECRAWL_API_URL: 'https://firecrawl.internal/' });
  assert.equal(keyed.baseUrl, 'https://firecrawl.internal');
  assert.equal(keyed.keyed, true);
  assert.equal(keyed.selfHosted, true);

  const status = firecrawlStatus(keyed);
  assert.equal(status.keyed, true);
  assert.equal(JSON.stringify(status).includes('fc-test'), false);
  assert.ok(status.skills.includes('firecrawl-build-scrape'));
});

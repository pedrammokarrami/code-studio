import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const filesRoot = path.join(here, 'files');

function load(dir = filesRoot, prefix = '') {
  const out = {};
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) Object.assign(out, load(path.join(dir, entry.name), relative));
    else out[relative] = fs.readFileSync(path.join(dir, entry.name), 'utf8');
  }
  return out;
}

/**
 * Blueprint: a site audit that finds what a page really does wrong.
 *
 * Four things a page lies about, each one a rule with its file, its line and the
 * words or the numbers that broke it: its language (a Persian line in an English
 * page and the other way round), its console (the errors a real browser wrote),
 * its interface (a control nobody can name, a tap under 44 points, a colour too
 * faint to read, a page that moves without asking) and its search (the title, the
 * description, the tags and the record a crawler reads first).
 *
 * The auditor is plain Node with no dependency at all, so it reads the same
 * files the same way every time. The probe is a real Chromium, because only a
 * browser knows what a page does once its scripts have run. The report is the
 * same evidence twice: the markdown a person reads and the JSON a check reads,
 * and the command's own exit code.
 */
const source = load();

export default {
  id: 'site-audit',
  name: 'Site audit: language, console, interface and search',
  appName: 'SiteAudit',
  slug: 'site-audit',
  summary:
    'Finds what a site really does wrong: a Persian line in an English page and the other way round, the errors a browser wrote in the console, every control nobody can name and every tap too small to hit, and the title, description, tags and record a crawler reads first. A rule, a file, a line and the numbers, re-runnable after every change, with a real Chromium probe for what only a browser knows.',
  keywords: [
    'ui ux audit',
    'ui ux',
    'ux audit',
    'ui audit',
    'design audit',
    'accessibility audit',
    'a11y',
    'accessibility',
    'mixed language',
    'language interference',
    'language mixing',
    'translation',
    'persian',
    'console errors',
    'console error',
    'browser errors',
    'tap targets',
    'contrast',
    'wcag',
    'usability',
    'site audit',
    'seo audit',
    'seo',
    'meta tags',
    'heading',
    'crawler',
    'structured data',
    'quality audit',
    'find the problems',
    'review the site',
  ],
  stack: {
    runtime: 'Node.js 22',
    dependencies: [],
    probe: 'Playwright (a real Chromium, only for what a browser alone knows)',
    tests: 'node:test, with a page and a folder written for every rule',
    output: 'Markdown for a person, JSON for a check, the command\'s own exit code',
  },
  reuse: [
    {
      name: 'WCAG 2.1 contrast minimum',
      url: 'https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html',
      license: 'Reference guidance',
      reason: 'The 4.5:1 body floor and the relative-luminance formula are the standard, not a taste.',
    },
    {
      name: 'WCAG 2.1 target size',
      url: 'https://www.w3.org/WAI/WCAG21/Understanding/target-size.html',
      license: 'Reference guidance',
      reason: '44 by 44 points is the floor a finger needs, measured on the rendered page.',
    },
    {
      name: 'Playwright',
      url: 'https://playwright.dev/',
      license: 'Apache-2.0',
      reason: 'One real Chromium gives the console errors, the failed requests and the measured sizes that no static read can know.',
    },
    {
      name: 'node:test',
      url: 'https://nodejs.org/api/test.html',
      license: 'MIT',
      reason: 'The auditor\'s own tests run without a runner to install.',
    },
  ],
  files: source,
  dag: {
    scan: [],
    probe: [],
    report: ['scan', 'probe'],
  },
  capabilities: [
    {
      id: 'scan',
      module: 'audit',
      title: 'The rules, read from the files',
      objective:
        'Read every page, stylesheet and script of a folder and report each finding as a rule, a file, a line and the words or the numbers that broke it: language, search, interface and the script side of the console.',
      files: ['audit.js', 'audit.test.js'],
      tests: ['audit.test.js'],
      packages: [],
      references: [
        {
          name: 'WCAG 2.1 contrast minimum',
          url: 'https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html',
          reason: 'The floor and the formula a colour pair is judged by.',
        },
        {
          name: 'HTML: the lang attribute',
          url: 'https://html.spec.whatwg.org/multipage/dom.html#the-lang-and-xml:lang-attributes',
          reason: 'A page says which language it is in, and a Persian page is right to left.',
        },
      ],
      acceptance: [
        'A page that says the same thing in one language has no finding at all',
        'A Persian sentence in an English page is an error on its own line, as the words are written',
        'An English sentence in a Persian page is an error, and a left-to-right Persian page is a warning',
        'A page without lang, viewport, title, canonical, og card or structured record names each one',
        'An image without alt, a control without a name, a field named only by its placeholder and two elements sharing an id name each one',
        'A colour pair under 4.5:1 is reported with its ratio, and a 10px line, a missing still page and a missing focus ring are reported too',
        'A game name and a Persian name are kept whole, so the same rule finds the same line after the page is translated',
      ],
      complexity: 3,
      agentRole: 'coding',
    },
    {
      id: 'probe',
      module: 'probe',
      title: 'What only a browser knows',
      objective:
        'Open every address in a real Chromium and write what the browser itself did: the console errors, the scripts that stopped, the requests that failed, the taps too small to hit, the page wider than the screen and the lines in the wrong language once the page has been laid out.',
      files: ['probe.js'],
      tests: [],
      packages: ['playwright'],
      references: [
        {
          name: 'Playwright: page events',
          url: 'https://playwright.dev/docs/api/class-page#events',
          reason: 'The console, the page errors and the failed requests are the browser\'s own record.',
        },
      ],
      acceptance: [
        'Every address is opened at a phone size and read once its network has come to rest',
        'A console error, a script that stopped and a request over 400 are written with the address they happened on',
        'A tap under 44 by 44 points, a page wider than the screen and a Persian line in an English page are written after the page was laid out',
        'A browser that is not installed says so and how to install it, instead of pretending the page passed',
      ],
      complexity: 3,
      agentRole: 'coding',
    },
    {
      id: 'report',
      module: 'report',
      title: 'One report, and its own exit code',
      objective:
        'Join the files\' findings with the browser\'s, order them by file and line, and answer with the Markdown a person reads, the JSON a check reads and the command\'s own exit code.',
      files: ['audit.js', 'audit.test.js'],
      tests: ['audit.test.js'],
      packages: [],
      references: [
        {
          name: 'Node: the exit code',
          url: 'https://nodejs.org/api/process.html#processexitcode',
          reason: 'Zero only when no error is left, so a check can ask the command itself.',
        },
      ],
      acceptance: [
        'The report names every finding with its rule, its address and its line',
        'The JSON counts the files, the errors, the warnings and the rules that were broken',
        'The command answers 0 when no error is left, 1 when one is, and 2 when the folder is not there',
        'A probe that was written is joined to the same report, on the address the browser was on',
      ],
      complexity: 2,
      agentRole: 'coding',
    },
  ],
};

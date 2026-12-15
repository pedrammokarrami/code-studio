#!/usr/bin/env node
/**
 * site-audit — what a site really does, found in its own files.
 *
 * Nothing here asks a model. Every finding is a rule applied to a file: the line,
 * the words and the numbers that broke it, so the report can be checked again
 * after a change and reads the same. The rules cover the four things a page lies
 * about most: its language (a Persian line in an English page and the other way
 * round), its console (from the probe a real browser wrote), its interface (a
 * control nobody can name, a tap too small to hit, a colour too faint to read)
 * and its search (the title, the description and the tags a crawler reads first).
 *
 * Usage: node audit.js <dir> [--probe probe.json] [--json] [--report out.md]
 * Exit code 0 only when no error-severity finding was found.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const PERSIAN = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const LATIN_WORD = /^[A-Za-z][A-Za-z'’-]{1,}$/;
const PERSIAN_WORD = /[\u0600-\u06FF]/;

const MARKUP = /\.(html?|xhtml)$/i;
const STYLE = /\.css$/i;
const SKIP_DIR = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.next', 'vendor', 'out']);
const GENERIC_LINK = /^(here|click here|read more|more|link|این|اینجا|بیشتر|کلیک|ادامه)$/i;

/* A page's own extent: the lines of one file, and the tags and text on them. */
function lines(text) {
  return String(text).split('\n');
}

function attributes(source) {
  const out = {};
  const pattern = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g;
  let match;
  while ((match = pattern.exec(source))) {
    const name = match[1].toLowerCase();
    const value = match[3] ?? match[4] ?? match[5] ?? '';
    if (!(name in out)) out[name] = value;
  }
  return out;
}

/* One pass over a page: its tags with their line, and the text between them. */
function scan(text) {
  const parts = [];
  const pattern = /<!--[\s\S]*?-->|<![^>]*>|<(\/?)([a-zA-Z][a-zA-Z0-9:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let match;
  let line = 1;
  let last = 0;
  while ((match = pattern.exec(text))) {
    const before = text.slice(last, match.index);
    if (before) {
      parts.push({ kind: 'text', value: before, line });
      line += (before.match(/\n/g) || []).length;
    }
    const raw = match[0];
    const at = line;
    line += (raw.match(/\n/g) || []).length;
    if (match[3]) {
      parts.push({
        kind: 'tag',
        closing: match[2] === '/',
        name: match[3].toLowerCase(),
        attrs: attributes(match[4] || ''),
        line: at,
      });
    }
    last = pattern.lastIndex;
  }
  const rest = text.slice(last);
  if (rest) parts.push({ kind: 'text', value: rest, line });
  return parts;
}

/* The words of one run of text, each counted as one the language owns. */
function tongues(value) {
  const words = String(value)
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  let persian = 0;
  let latin = 0;
  for (const word of words) {
    if (PERSIAN_WORD.test(word)) persian += 1;
    else if (LATIN_WORD.test(word.replace(/[.,;:!?()"'«»]/g, ''))) latin += 1;
  }
  return { persian, latin, words: words.length };
}

/* A section between an opening tag and its closing one: its whole text. */
function inner(parts, name, from = 0) {
  const start = parts.findIndex((part, at) => at >= from && part.kind === 'tag' && part.name === name && !part.closing);
  if (start < 0) return null;
  let text = '';
  let depth = 1;
  for (let at = start + 1; at < parts.length; at++) {
    const part = parts[at];
    if (part.kind === 'tag' && part.name === name) {
      depth += part.closing ? -1 : 1;
      if (!depth) return { text, line: parts[start].line, attrs: parts[start].attrs };
    } else if (part.kind === 'text') {
      text += part.value;
    }
  }
  return { text, line: parts[start].line, attrs: parts[start].attrs };
}

function color(value, tokens) {
  let text = String(value || '').trim().toLowerCase();
  const variable = text.match(/var\(\s*(--[a-z0-9-]+)\s*(?:,\s*([^)]+))?\)/);
  if (variable) text = String(tokens[variable[1]] || variable[2] || '').trim().toLowerCase();
  const hex = text.match(/^#([0-9a-f]{3,8})$/);
  if (hex) {
    const digits = hex[1];
    const big = digits.length >= 6 ? digits.slice(0, 6) : digits.split('').map((one) => one + one).join('');
    return [0, 2, 4].map((at) => parseInt(big.slice(at, at + 2), 16));
  }
  const fn = text.match(/^rgba?\(([^)]+)\)$/);
  if (fn) {
    const numbers = fn[1].split(/[\s,/]+/).filter(Boolean).map(Number);
    if (numbers.length >= 3 && numbers.slice(0, 3).every((one) => Number.isFinite(one))) {
      return numbers.slice(0, 3).map((one) => Math.max(0, Math.min(255, one)));
    }
  }
  if (text === 'black') return [0, 0, 0];
  if (text === 'white') return [255, 255, 255];
  return null;
}

function luminance([red, green, blue]) {
  const channel = (one) => {
    const value = one / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(red) + 0.7152 * channel(green) + 0.0722 * channel(blue);
}

/* WCAG 2.1 contrast of two colours: 4.5 is the floor for body text. */
function contrast(one, other) {
  const first = luminance(one);
  const second = luminance(other);
  const light = Math.max(first, second);
  const dark = Math.min(first, second);
  return Math.round(((light + 0.05) / (dark + 0.05)) * 100) / 100;
}

function filesUnder(dir) {
  const out = [];
  const walk = (current) => {
    let entries;
    try {
      entries = fs.readdirSync(current, { withFileTypes: true });
    } catch (error) {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) {
        if (!SKIP_DIR.has(entry.name)) walk(full);
      } else {
        out.push(full);
      }
    }
  };
  walk(dir);
  return out.sort();
}

function gap(rule, severity, where, line, message, evidence = '') {
  return { rule, severity, where, line, message, evidence };
}

function auditMarkup(rel, text, add) {
  const parts = scan(text);
  const elements = parts.filter((part) => part.kind === 'tag' && !part.closing);
  const page = inner(parts, 'html');
  const lang = String((page && page.attrs.lang) || '').trim().toLowerCase();
  const dir = String((page && page.attrs.dir) || '').trim().toLowerCase();
  if (!lang) {
    add('language/no-lang', 'error', rel, (page && page.line) || 1, 'the page does not say which language it is in', '<html>');
  }
  if (lang.startsWith('fa') && dir === 'ltr') {
    add('language/dir', 'warn', rel, page.line, 'a Persian page is laid out left to right', 'dir="ltr"');
  }

  // A run of text in the wrong language is what a reader sees as a broken page.
  let inside = '';
  for (const part of parts) {
    if (part.kind === 'tag') {
      if (part.name === 'script' || part.name === 'style') inside = part.closing ? '' : part.name;
      continue;
    }
    if (inside) continue;
    const counted = tongues(part.value);
    if (lang.startsWith('fa')) {
      if (counted.latin >= 3 && !counted.persian) {
        add('language/english-in-persian', 'error', rel, part.line, 'an English sentence stands in a Persian page', first(part.value));
      } else if (counted.latin >= 2 && counted.persian >= 1) {
        add('language/mixed-run', 'warn', rel, part.line, 'one line mixes Persian and English', first(part.value));
      }
    } else if (counted.persian >= 2) {
      add('language/persian-in-english', 'error', rel, part.line, 'a Persian sentence stands in an English page', first(part.value));
    } else if (counted.persian === 1 && !counted.latin && !lang.startsWith('fa')) {
      add('language/persian-word', 'warn', rel, part.line, 'one Persian word stands in an English line', first(part.value));
    }
  }

  const title = inner(parts, 'title');
  const titleText = title ? title.text.replace(/\s+/g, ' ').trim() : '';
  if (!titleText) add('seo/no-title', 'error', rel, 1, 'the page has no title', '');
  else if (titleText.length < 10) add('seo/short-title', 'warn', rel, title.line, 'the title is shorter than 10 characters', `${titleText} (${titleText.length})`);
  else if (titleText.length > 60) add('seo/long-title', 'warn', rel, title.line, 'the title is longer than 60 characters', `${titleText.length}`);

  const meta = (name, value) => elements.filter((one) => one.name === 'meta' && String(one.attrs[name] || '').toLowerCase() === value);
  const description = meta('name', 'description')[0];
  const descriptionText = description ? String(description.attrs.content || '').trim() : '';
  if (!descriptionText) add('seo/no-description', 'warn', rel, description ? description.line : 1, 'the page has no description', '');
  else if (descriptionText.length < 50 || descriptionText.length > 160) {
    add('seo/description-length', 'warn', rel, description.line, 'the description is not 50 to 160 characters', `${descriptionText.length}`);
  }

  const viewport = meta('name', 'viewport')[0];
  const viewportText = viewport ? String(viewport.attrs.content || '') : '';
  if (!viewport) add('ui/no-viewport', 'error', rel, 1, 'the page does not set the viewport, so a phone lays it out at 980px', '');
  else if (!/width\s*=\s*device-width/i.test(viewportText)) {
    add('ui/viewport-width', 'error', rel, viewport.line, 'the viewport does not follow the device width', viewportText);
  } else if (/user-scalable\s*=\s*no|maximum-scale\s*=\s*1(\.0)?\b/i.test(viewportText)) {
    add('ui/viewport-zoom', 'warn', rel, viewport.line, 'the page takes zoom away from the reader', viewportText);
  }

  const headings = parts
    .map((part, at) => ({ part, at }))
    .filter((one) => one.part.kind === 'tag' && !one.part.closing && /^h[1-6]$/.test(one.part.name))
    .map((one) => ({ name: one.part.name, line: one.part.line, text: (inner(parts, one.part.name, one.at) || {}).text || '' }));
  const h1 = headings.filter((one) => one.name === 'h1');
  if (!h1.length) add('seo/no-h1', 'error', rel, 1, 'the page has no first heading', '');
  else if (h1.length > 1) add('seo/many-h1', 'error', rel, h1[1].line, 'the page has more than one first heading', `${h1.length}`);
  let previous = 0;
  for (const heading of headings) {
    const level = Number(heading.name.slice(1));
    if (!String(heading.text).trim()) {
      add('ui/empty-heading', 'error', rel, heading.line, 'a heading has no words', `<${heading.name}>`);
    }
    if (previous && level > previous + 1) {
      add('ui/heading-step', 'warn', rel, heading.line, 'a heading level is skipped', `${heading.name} after h${previous}`);
    }
    previous = level;
  }

  const canonical = elements.filter((one) => one.name === 'link' && /(^|\s)canonical(\s|$)/i.test(String(one.attrs.rel || '')))[0];
  if (!canonical) add('seo/no-canonical', 'warn', rel, 1, 'the page names no canonical address', '');
  else if (!/^https?:\/\//i.test(String(canonical.attrs.href || ''))) {
    add('seo/canonical-relative', 'warn', rel, canonical.line, 'the canonical address is not absolute', String(canonical.attrs.href || ''));
  }

  const missing = ['og:title', 'og:description', 'og:image'].filter(
    (name) => !elements.some((one) => one.name === 'meta' && String(one.attrs.property || one.attrs.name || '').toLowerCase() === name)
  );
  if (missing.length) add('seo/og', 'warn', rel, 1, 'the page has no card for a share or a search', missing.join(', '));

  if (!elements.some((one) => one.name === 'meta' && String(one.attrs.name || '').toLowerCase() === 'twitter:card')) {
    add('seo/twitter-card', 'warn', rel, 1, 'the page names no card for X', 'twitter:card');
  }

  for (const robots of meta('name', 'robots')) {
    if (/noindex/i.test(String(robots.attrs.content || ''))) {
      add('seo/noindex', 'warn', rel, robots.line, 'the page keeps every crawler out', String(robots.attrs.content));
    }
  }

  const structured = elements.filter(
    (one) => one.name === 'script' && String(one.attrs.type || '').toLowerCase() === 'application/ld+json'
  );
  if (!structured.length) add('seo/no-structured-data', 'warn', rel, 1, 'the page describes no record a crawler can read', '');

  const ids = new Map();
  for (const one of elements) {
    if (!one.attrs.id) continue;
    ids.set(one.attrs.id, [...(ids.get(one.attrs.id) || []), one.line]);
  }
  for (const [id, at] of ids) {
    if (at.length > 1) add('ui/duplicate-id', 'error', rel, at[1], 'two elements share one id', `id="${id}" at line ${at.join(', ')}`);
  }

  for (const one of elements) {
    if (one.name === 'img') {
      const hidden = String(one.attrs['aria-hidden'] || '') === 'true' || String(one.attrs.role || '') === 'presentation';
      if (!('alt' in one.attrs) && !hidden) {
        add('ui/image-alt', 'error', rel, one.line, 'an image has no words for a reader who cannot see it', String(one.attrs.src || ''));
      }
    }
    if (one.name === 'button' || one.name === 'a') {
      const name = inner(parts, one.name, parts.indexOf(one));
      const words = name ? String(name.text).replace(/\s+/g, ' ').trim() : '';
      const labelled = one.attrs['aria-label'] || one.attrs.title || one.attrs['aria-labelledby'];
      if (!words && !labelled && one.name === 'button') {
        add('ui/control-name', 'error', rel, one.line, 'a control has no name', '<button>');
      }
      if (one.name === 'a' && words && !labelled && GENERIC_LINK.test(words.replace(/[.!»]/g, ''))) {
        add('seo/generic-link', 'warn', rel, one.line, 'a link says nothing about where it goes', words);
      }
    }
    if (one.name === 'input') {
      const type = String(one.attrs.type || 'text').toLowerCase();
      if (['hidden', 'submit', 'button', 'reset', 'image'].includes(type)) continue;
      const labelled = one.attrs['aria-label'] || one.attrs['aria-labelledby'] || one.attrs.title;
      const forLabel =
        one.attrs.id && elements.some((other) => other.name === 'label' && String(other.attrs.for || '') === one.attrs.id);
      if (!labelled && !forLabel && !one.attrs.placeholder) {
        add('ui/field-label', 'error', rel, one.line, 'a field has nothing that names it', `<input type="${type}">`);
      } else if (!labelled && !forLabel) {
        add('ui/field-placeholder', 'warn', rel, one.line, 'a field is named only by its placeholder, which goes once it is typed in', String(one.attrs.placeholder));
      }
    }
  }

  if (!elements.length) add('ui/no-markup', 'warn', rel, 1, 'the file has no element at all', '');
}

function auditStyle(rel, text, add) {
  const tokens = {};
  const blocks = [];
  const pattern = /([^{}]+)\{([^{}]*)\}/g;
  let match;
  while ((match = pattern.exec(text))) {
    const line = (text.slice(0, match.index).match(/\n/g) || []).length + 1;
    const selector = match[1].replace(/\s+/g, ' ').trim();
    const body = match[2];
    const declarations = {};
    const declaration = /([a-zA-Z-]+)\s*:\s*([^;]+)/g;
    let one;
    while ((one = declaration.exec(body))) {
      declarations[one[1].toLowerCase()] = one[2].trim();
      if (selector === ':root' && one[1].startsWith('--')) tokens[one[1]] = one[2].trim();
    }
    blocks.push({ selector, line, declarations });
  }

  let motes = 0;
  let focus = false;
  for (const block of blocks) {
    const text_ = color(block.declarations.color, tokens);
    const ground = color(block.declarations['background-color'] || block.declarations.background, tokens);
    if (text_ && ground) {
      const ratio = contrast(text_, ground);
      if (ratio < 4.5) {
        add(
          'ui/contrast',
          ratio < 3 ? 'error' : 'warn',
          rel,
          block.line,
          'the words are too faint on their ground to read',
          `${block.selector}: ${block.declarations.color} on ${block.declarations['background-color'] || block.declarations.background} is ${ratio}:1, under 4.5:1`
        );
      }
    }
    const size = String(block.declarations['font-size'] || '').match(/^(\d+(?:\.\d+)?)px$/);
    if (size && Number(size[1]) < 12) {
      add('ui/small-text', 'warn', rel, block.line, 'the words are set under 12px', `${block.selector}: ${block.declarations['font-size']}`);
    }
    if (/(^|\s)transition(\s|:)|animation/.test(Object.keys(block.declarations).join(' '))) motes += 1;
    if (/outline\s*:\s*(none|0)/.test(Object.entries(block.declarations).map(([one, value]) => `${one}:${value}`).join(';'))) {
      if (!/:focus-visible/.test(block.selector)) {
        add('ui/focus-outline', 'warn', rel, block.line, 'a focused control has no ring at all', block.selector);
      }
    }
    if (/:focus-visible/.test(block.selector)) focus = true;
  }

  if (motes && !/prefers-reduced-motion/.test(text)) {
    add('ui/reduced-motion', 'warn', rel, 1, 'the page moves without asking whether the reader wants it still', `${motes} animated rules`);
  }
  if (!focus && blocks.length) {
    add('ui/focus-visible', 'warn', rel, 1, 'the page draws no ring for a control reached by the keyboard', '');
  }
}

function auditText(rel, text, add) {
  // A script in the page or the project that keeps a language of its own.
  const runs = lines(text);
  runs.forEach((line, at) => {
    const value = line.replace(/\/\/.*$|\/\*.*?\*\//g, '');
    const quoted = value.match(/['"`]([^'"`]*[\u0600-\u06FF][^'"`]*)['"`]/g) || [];
    for (const one of quoted) {
      const counted = tongues(one.slice(1, -1));
      if (counted.persian >= 2) {
        add('language/persian-in-code', 'warn', rel, at + 1, 'a Persian sentence is written into the code', first(one));
      }
    }
  });
}

function auditProbe(probe, add) {
  for (const record of (probe && probe.pages) || []) {
    const at = String(record.url || '');
    for (const error of record.consoleErrors || []) {
      add('console/error', 'error', at, 0, 'the console writes an error', first(error));
    }
    for (const error of record.pageErrors || []) {
      add('console/page-error', 'error', at, 0, 'a script stops with an error', first(error));
    }
    for (const one of record.failedRequests || []) {
      add('console/failed-request', 'error', at, 0, 'a request fails, so a part of the page never arrives', `${one.status || ''} ${one.url || ''} ${one.reason || ''}`.trim());
    }
    for (const one of record.tapTargets || []) {
      add('ui/tap-target', 'error', at, 0, 'a tap target is under 44 by 44 points', `${one.name || one.tag} ${one.width}x${one.height}`);
    }
    if (record.overflow) {
      add('ui/overflow', 'error', at, 0, 'the page is wider than the screen and scrolls sideways', String(record.overflow));
    }
  }
}

function first(value) {
  const text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  return text.length > 120 ? `${text.slice(0, 117)}…` : text;
}

export function audit({ dir, probe = null } = {}) {
  const findings = [];
  const seen = new Set();
  const add = (rule, severity, where, line, message, evidence) => {
    const key = `${rule}|${where}|${line}|${evidence}`;
    if (seen.has(key)) return;
    seen.add(key);
    findings.push(gap(rule, severity, where, line, message, evidence));
  };

  const files = filesUnder(dir);
  for (const file of files) {
    const rel = path.relative(dir, file) || path.basename(file);
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch (error) {
      continue;
    }
    if (MARKUP.test(file)) auditMarkup(rel, text, add);
    else if (STYLE.test(file)) auditStyle(rel, text, add);
    else if (/\.(m?js|jsx|tsx?|cjs|mjs)$/i.test(file)) auditText(rel, text, add);
  }

  auditProbe(probe, add);

  findings.sort((one, other) => one.where.localeCompare(other.where) || one.line - other.line || one.rule.localeCompare(other.rule));
  const errors = findings.filter((one) => one.severity === 'error');
  const warns = findings.filter((one) => one.severity === 'warn');
  return {
    findings,
    summary: {
      files: files.length,
      error: errors.length,
      warn: warns.length,
      rules: [...new Set(findings.map((one) => one.rule))].sort(),
      passed: errors.length === 0,
    },
  };
}

export function report(result) {
  const { findings, summary } = result;
  const out = [];
  out.push('# Site audit', '');
  out.push(`${summary.files} files read: ${summary.error} errors, ${summary.warn} warnings.`, '');
  out.push(summary.passed ? 'Every error rule passes; the warnings are the work left.' : 'The errors below are the work to do first.');
  out.push('');
  for (const severity of ['error', 'warn']) {
    const group = findings.filter((one) => one.severity === severity);
    if (!group.length) continue;
    out.push(`## ${severity === 'error' ? 'Errors' : 'Warnings'} (${group.length})`, '');
    for (const one of group) {
      const at = one.line ? `${one.where}:${one.line}` : one.where;
      out.push(`- **${one.rule}** at \`${at}\` — ${one.message}${one.evidence ? `: \`${one.evidence}\`` : ''}`);
    }
    out.push('');
  }
  return `${out.join('\n').trimEnd()}\n`;
}

function main(argv) {
  const args = argv.slice(2);
  const options = { dir: '', probe: null, json: false, out: '' };
  for (let at = 0; at < args.length; at++) {
    const one = args[at];
    if (one === '--json') options.json = true;
    else if (one === '--report') options.out = args[++at] || '';
    else if (one === '--probe') options.probe = args[++at] || null;
    else if (!options.dir) options.dir = one;
  }
  if (!options.dir) {
    console.error('usage: node audit.js <dir> [--probe probe.json] [--json] [--report out.md]');
    return 2;
  }
  if (!fs.existsSync(options.dir)) {
    console.error(`there is no folder at ${options.dir}`);
    return 2;
  }
  let probe = null;
  if (options.probe) {
    try {
      probe = JSON.parse(fs.readFileSync(options.probe, 'utf8'));
    } catch (error) {
      console.error(`the probe could not be read: ${error.message}`);
      return 2;
    }
  }
  const result = audit({ dir: options.dir, probe });
  if (options.out) fs.writeFileSync(options.out, report(result));
  if (options.json) console.log(JSON.stringify(result, null, 2));
  else console.log(report(result));
  return result.summary.passed ? 0 : 1;
}

const invoked = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (invoked) process.exit(main(process.argv));

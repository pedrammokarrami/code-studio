import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import path from 'node:path';
import test from 'node:test';
import { promisify } from 'node:util';
import { rootDir } from '../src/app.js';
import { startApp } from './helpers.js';

const exec = promisify(execFile);

test('the app shell is served at /', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const response = await fetch(`${app.base}/`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /text\/html/);
  const html = await response.text();
  assert.match(html, /id="app"/);
  assert.match(html, /\/app\.js/);
  assert.match(html, /\/style\.css/);
});

test('unknown paths fall back to the shell', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const response = await fetch(`${app.base}/projects/anything`);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /id="app"/);
});

test('the stylesheet is served with the right content type', async (t) => {
  const app = await startApp();
  t.after(() => app.close());
  const response = await fetch(`${app.base}/style.css`);
  assert.equal(response.status, 200);
  assert.match(response.headers.get('content-type') || '', /text\/css/);
});

test('the browser bundle parses', async () => {
  await exec(process.execPath, ['--check', path.join(rootDir, 'public', 'app.js')]);
});

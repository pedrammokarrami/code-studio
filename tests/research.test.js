import assert from 'node:assert/strict';
import test from 'node:test';
import { CURATED, buildQueries, licenseRisk } from '../server/research.js';

test('research queries come from the plan and the request', async () => {
  const queries = await buildQueries({
    prompt: 'Build a complete responsive task-management application with authentication',
    modules: [{ id: 'authentication' }, { id: 'notifications' }],
  });
  assert.ok(queries.length >= 2);
  assert.ok(queries.some((query) => query.includes('authentication')));
  assert.ok(queries.every((query) => !query.includes('  ')));
});

test('licences are classified before reuse', () => {
  assert.equal(licenseRisk('MIT'), 'permissive');
  assert.equal(licenseRisk('Apache-2.0'), 'permissive');
  assert.equal(licenseRisk('AGPL-3.0'), 'copyleft');
  assert.equal(licenseRisk('unknown'), 'unknown');
  assert.equal(licenseRisk(''), 'unknown');
});

test('the curated catalogue documents licence and source for every entry', () => {
  assert.ok(CURATED.length >= 8);
  for (const entry of CURATED) {
    assert.ok(entry.name);
    assert.match(entry.url, /^https:\/\//);
    assert.ok(entry.license);
    assert.ok(entry.why);
  }
});

import assert from 'node:assert/strict';
import test from 'node:test';
import { auditSummary } from '../server/assembly/audit.js';

test('an audit summary says what passed, what failed and what was not tested', () => {
  const summary = auditSummary({
    repo: { url: 'https://github.com/owner/repo', commit: '0123456789abcdef0123456789abcdef01234567' },
    verdict: 'FAIL',
    stages: [
      { name: 'validate', status: 'PASS' },
      { name: 'acquire', status: 'PASS', detail: 'github.com/owner/repo' },
      { name: 'tests', status: 'FAIL', detail: '2 failing' },
      { name: 'build', status: 'NOT TESTED', reason: 'no build script' },
    ],
    tests: { total: 10, passed: 8, failed: 2 },
    notTested: ['build: the repository declares no build script'],
    whatIsBroken: ['2 test(s) fail; see the command output'],
  });

  assert.match(summary, /Audit https:\/\/github.com\/owner\/repo @ 0123456789abcdef/);
  assert.match(summary, /verdict: FAIL/);
  assert.match(summary, /tests: FAIL \(2 failing\)/);
  assert.match(summary, /build: NOT TESTED \(no build script\)/);
  assert.match(summary, /tests: 8\/10 passed, 2 failed/);
  assert.match(summary, /not tested: build/);
  assert.match(summary, /broken: 2 test\(s\) fail/);
});

test('a passing audit has no broken line', () => {
  const summary = auditSummary({ repo: { url: 'u', commit: 'c' }, verdict: 'PASS', stages: [], tests: {}, notTested: [], whatIsBroken: [] });
  assert.match(summary, /verdict: PASS/);
  assert.doesNotMatch(summary, /broken:/);
});

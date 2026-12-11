import assert from 'node:assert/strict';
import test from 'node:test';
import { FIX_KINDS, selectNextStep, validateLoopSpec } from '../server/remote/repair-loop.js';

const spec = {
  slug: 'demo',
  checks: [
    {
      id: 'api',
      kind: 'http',
      url: 'https://example.test/api/v1/menu',
      expect: 200,
      fixes: [
        { id: 'proxy-menu', kind: 'proxy', addresses: ['api'], match: '/api/v1/menu', upstream: 'http://127.0.0.1:8090' },
      ],
    },
    {
      id: 'home',
      kind: 'http',
      url: 'https://example.test/',
      expect: 200,
      fixes: [{ id: 'css', kind: 'append', addresses: ['home'], file: '/opt/app/css/site.css', text: '.boot{display:none}' }],
    },
  ],
};

test('a loop spec describes checks and only the three known fix kinds', () => {
  assert.equal(validateLoopSpec(spec).ok, true);
  assert.deepEqual(FIX_KINDS.sort(), ['append', 'proxy', 'restart']);
  assert.equal(validateLoopSpec({}).ok, false);
  assert.equal(validateLoopSpec({ slug: 'Bad Slug', checks: spec.checks }).ok, false);

  const badFix = { slug: 'x', checks: [{ id: 'a', kind: 'http', url: 'https://x.test/', fixes: [{ id: 'f', kind: 'rm-rf', addresses: ['a'] }] }] };
  assert.equal(validateLoopSpec(badFix).ok, false);

  const noText = { slug: 'x', checks: [{ id: 'a', kind: 'http', url: 'https://x.test/', fixes: [{ id: 'f', kind: 'append', addresses: ['a'], file: '/x.css' }] }] };
  assert.equal(validateLoopSpec(noText).ok, false);

  const noAddresses = { slug: 'x', checks: [{ id: 'a', kind: 'http', url: 'https://x.test/', fixes: [{ id: 'f', kind: 'restart', unit: 'nginx' }] }] };
  assert.equal(validateLoopSpec(noAddresses).ok, false);
  assert.match(validateLoopSpec(noAddresses).problems.join(' '), /needs addresses/);
});

test('the loop picks the fix that addresses the first failing check', () => {
  const step = selectNextStep({ checks: spec.checks, failures: [{ id: 'api' }] });
  assert.equal(step.done, false);
  assert.equal(step.fix.id, 'proxy-menu');
});

test('a fix is never tried twice, and a check without a remaining fix blocks', () => {
  const step = selectNextStep({ checks: spec.checks, failures: [{ id: 'api' }], attempted: ['proxy-menu'] });
  assert.equal(step.blocked, true);
  assert.match(step.reason, /no unused fix/);
});

test('nothing left to fix means the loop is done', () => {
  assert.equal(selectNextStep({ checks: spec.checks, failures: [] }).done, true);
});

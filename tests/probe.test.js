import assert from 'node:assert/strict';
import test from 'node:test';
import { pickQuery, probeBrief, probeMessage, probeTechnical, publicProbes } from '../server/probe.js';

test('the query picks English words of the request, or the blueprint’s own word', () => {
  assert.match(pickQuery({ prompt: 'Build a task tracker for a small studio team' }, { id: 'taskflow', keywords: [] }), /^task tracker/);
  const fa = pickQuery({ prompt: 'برنامهٔ تمرین و ورزش برای ثبت تکرار و وزن بساز' }, { id: 'fitness', keywords: ['ورزش', 'workout', 'gym'] });
  assert.match(fa, /workout|gym|fitness/);
});

test('with research offline nothing is installed and the reason is kept', async () => {
  const probe = await probeTechnical({ prompt: 'Build a task tracker for a small team' }, { settings: { researchOffline: true }, sandbox: '/tmp/probe' });
  assert.equal(probe.ran, false);
  assert.match(probe.reason, /offline/);
  assert.deepEqual(probe.candidates, []);
  assert.equal(probeMessage(probe), '');
  assert.equal(probeBrief({ probes: probe }), '');
});

test('a candidate without a sandbox is refused, not guessed', async () => {
  const probe = await probeTechnical({ prompt: 'Build a task tracker' }, { settings: {}, sandbox: null });
  assert.equal(probe.ran, false);
  assert.match(probe.reason, /sandbox/);
});

test('the proof is told in the founder’s language and planning reads it', () => {
  const probe = {
    ran: true,
    lang: 'fa',
    query: 'ورزش',
    accepted: [],
    rejected: [{ name: 'left-pad', reason: 'stale: last release 900 days ago' }],
    candidates: [
      {
        name: 'left-pad',
        decision: 'rejected',
        reason: 'stale: last release 900 days ago',
        license: 'MIT',
        licenseRisk: 'permissive',
        capability: { ok: true },
        maintenance: { lastRelease: '2020-01-01', daysSinceRelease: 900, stale: true },
        vulnerabilities: null,
      },
    ],
  };
  const message = probeMessage(probe);
  assert.match(message, /آزمایش فنی/);
  assert.match(message, /رد شد/);
  assert.match(message, /left-pad/);
  const brief = probeBrief({ probes: probe });
  assert.match(brief, /Technical proof already run/);
  assert.match(brief, /left-pad: rejected — stale/);
  const shown = publicProbes(probe);
  assert.deepEqual(shown.rejected, [{ name: 'left-pad', reason: 'stale: last release 900 days ago' }]);
});

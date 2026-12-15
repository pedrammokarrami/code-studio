import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { auditMessage, auditVerdict, checkHtml, runAudit, scoreEngineering, scoreProduct } from '../server/quality.js';

test('an HTML document is held to what a finished page carries', () => {
  const good =
    '<!doctype html><html lang="fa"><head><title>فروشگاه</title><meta name="viewport" content="width=device-width"></head><body><main><h1>سلام</h1></main></body></html>';
  assert.equal(checkHtml(good).score, 100);
  assert.deepEqual(checkHtml(good).issues, []);

  const bad = '<html><body><img src="x.png"><button></button></body></html>';
  const checked = checkHtml(bad);
  assert.ok(checked.score < 40);
  assert.ok(checked.issues.some((issue) => /lang/.test(issue)));
  assert.ok(checked.issues.some((issue) => /alt/.test(issue)));
  assert.ok(checked.issues.some((issue) => /button/.test(issue)));
});

test('the two scorecards stand on measured evidence, and the auditor can reject', async (t) => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'audit-'));
  t.after(() => fsp.rm(dir, { recursive: true, force: true }));
  await fsp.mkdir(path.join(dir, 'public'), { recursive: true });
  await fsp.writeFile(
    path.join(dir, 'public', 'index.html'),
    '<!doctype html><html lang="en"><head><title>Site</title><meta name="viewport" content="width=device-width"></head><body><main><h1>Hi</h1></main></body></html>',
  );

  const mission = {
    prompt: 'Build a task tracker for a small studio team',
    tasks: {
      T1: { status: 'COMPLETED', evidence: { verified: true, tests: { passed: 4, total: 4 } } },
      T2: { status: 'COMPLETED', evidence: { verified: true, tests: { passed: 3, total: 3 } } },
    },
    blueprint: { id: 'taskflow', name: 'TaskFlow', capabilities: [{ id: 'a' }, { id: 'b' }] },
    venture: { scores: { value: 70, differentiation: 60 }, evidence: { sources: [{ ok: true }] } },
  };
  const verification = { tests: { passed: 11, total: 11 }, security: { auditNote: 'no dependencies', licenses: { problems: [] } } };
  const audit = await runAudit({ mission, verification, dir });
  assert.equal(audit.source, 'factory');
  assert.equal(audit.lang, 'en');
  assert.ok(audit.scores.engineering >= 75, `engineering ${audit.scores.engineering}`);
  assert.ok(audit.scores.product >= 55, `product ${audit.scores.product}`);
  assert.equal(audit.verdict, 'passed');
  assert.equal(audit.returnTo, null);
  assert.equal(audit.criteria.correctness, 100);
  assert.equal(audit.criteria.tests, 100);
  assert.equal(audit.criteria.accessibility, 100);
  assert.match(auditMessage(audit), /independent auditor/);
  assert.equal(audit.evidence.documents.length, 1);

  // The same project with failing tests and a weak product is rejected, back to its owning phase.
  const weak = await runAudit({
    mission: {
      prompt: 'یک سایت فروشگاهی معمولی بساز',
      tasks: { T1: { status: 'FAILED', evidence: { verified: false } } },
      venture: { scores: { value: 78, differentiation: 12 }, evidence: { sources: [{ ok: true }] } },
    },
    verification: { tests: { passed: 0, total: 0 }, security: { licenses: { problems: [{ name: 'x' }] } } },
    dir,
  });
  assert.equal(weak.verdict, 'rejected');
  assert.equal(weak.lang, 'fa');
  assert.equal(weak.returnTo, 'venture');
  assert.match(weak.reasons[0], /Rejected/);
  assert.match(auditMessage(weak), /رد شد/);
});

test('technical tests passing never means the product passed', () => {
  const engineering = {
    score: 96,
    criteria: { correctness: 100, security: 90, performance: 100, tests: 100, accessibility: 90 },
    bases: {},
  };
  const product = {
    score: 30,
    criteria: { value: 60, usability: 90, differentiation: 12, completeness: 100, viability: 70 },
    bases: {},
  };
  const verdict = auditVerdict(engineering, product);
  assert.equal(verdict.passed, false);
  assert.equal(verdict.returnTo, 'venture');

  const scan = { bytes: 1000, thirdPartyScripts: 0, documents: [], score: 60, issues: [] };
  const eng = scoreEngineering({ mission: { tasks: {} }, verification: { tests: { total: 0, passed: 0 } }, scan });
  assert.ok(eng.score < 75, `engineering ${eng.score}`);
  const prod = scoreProduct({ mission: { tasks: {}, venture: null }, scan });
  assert.ok(prod.score < 55, `product ${prod.score}`);
});

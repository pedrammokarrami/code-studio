import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createMemory, KINDS } from '../server/memory.js';

async function tempDir() {
  return fsp.mkdtemp(path.join(os.tmpdir(), 'memory-'));
}

test('six kinds of memory keep provenance, confidence and history across missions', async (t) => {
  const dataDir = await tempDir();
  t.after(() => fsp.rm(dataDir, { recursive: true, force: true }));
  const memory = createMemory({ dataDir });
  assert.deepEqual(KINDS, ['founder', 'venture', 'product', 'engineering', 'execution', 'learning']);

  const first = await memory.remember({
    kind: 'venture',
    project: 'msn_1',
    key: 'venture',
    fact: 'Venture: a shop for coffee — verdict promising (60/100)',
    source: { mission: 'msn_1', url: 'https://api.github.com/x' },
    confidence: 0.8,
  });
  assert.match(first.id, /^mem_venture_/);
  assert.equal(first.history[0].change, 'created');

  // The same fact is not stored twice.
  const again = await memory.remember({ kind: 'venture', project: 'msn_1', key: 'venture', fact: first.fact });
  assert.equal(again.id, first.id);

  // A newer fact supersedes the older one without deleting it.
  const second = await memory.remember({ kind: 'venture', project: 'msn_1', key: 'venture', fact: 'Venture: single-origin coffee club — verdict strong (80/100)' });
  assert.notEqual(second.id, first.id);
  const records = await memory.recall({ kinds: ['venture'], project: 'msn_1' });
  const old = records.find((record) => record.id === first.id);
  const fresh = records.find((record) => record.id === second.id);
  assert.equal(old.supersededBy, second.id);
  assert.equal(old.history.at(-1).change, 'superseded');
  assert.equal(fresh.supersededBy, undefined);

  // A reload from disk sees the same records.
  const reloaded = createMemory({ dataDir });
  const persisted = await reloaded.recall({ kinds: ['venture'], project: 'msn_1' });
  assert.equal(persisted.length, 2);
});

test('records are isolated per project; the digest is compact and company-wide facts are shared', async (t) => {
  const dataDir = await tempDir();
  t.after(() => fsp.rm(dataDir, { recursive: true, force: true }));
  const memory = createMemory({ dataDir });
  await memory.remember({ kind: 'founder', project: 'company', key: 'language', fact: 'The founder talks in Persian.' });
  await memory.remember({ kind: 'engineering', project: 'msn_a', key: 'architecture', fact: 'Architecture: Website — Node.js 22' });
  await memory.remember({ kind: 'engineering', project: 'msn_b', key: 'architecture', fact: 'Architecture: TaskFlow — Node.js 22' });

  const forA = await memory.recall({ project: 'msn_a' });
  assert.ok(forA.some((record) => record.fact.includes('Website')));
  assert.ok(!forA.some((record) => record.fact.includes('TaskFlow')));
  assert.ok(forA.some((record) => record.fact.includes('Persian')), 'company-wide facts are shared');

  const digest = await memory.summary({ project: 'msn_a' });
  assert.match(digest, /^- founder:/m);
  assert.match(digest, /Website/);
  assert.ok(!digest.includes('TaskFlow'));
  assert.ok(digest.length <= 900);
  assert.ok(digest.split('\n').length <= 8);
});

test('a finished mission records what it learned into the six kinds', async (t) => {
  const dataDir = await tempDir();
  t.after(() => fsp.rm(dataDir, { recursive: true, force: true }));
  const memory = createMemory({ dataDir });
  const mission = {
    id: 'msn_c',
    prompt: 'یک سایت فروشگاهی بساز',
    status: 'COMPLETED',
    venture: { goal: 'فروش آنلاین', verdict: 'promising', scores: { overall: 60 }, approval: { required: true, decision: 'keep', proposal: 'niche' } },
    pathways: { ran: true, judge: { winner: 'alpha' }, pathways: [{ id: 'alpha', name: 'ALPHA', concept: 'shop with niche' }] },
    spec: { vision: 'یک سایت برای فروش' },
    blueprint: { name: 'Website', stack: { runtime: 'Node.js 22' } },
    tasks: { T1: { status: 'COMPLETED', evidence: { verified: true } } },
    verification: { tests: { passed: 4, total: 4 } },
    probes: { candidates: [{ name: 'left-pad', decision: 'rejected', reason: 'stale' }] },
    audit: { verdict: 'passed', scores: { engineering: 90, product: 70 }, reasons: ['ok'] },
  };
  const count = await memory.recordMission(mission);
  assert.ok(count >= 6);
  const all = await memory.recall({ project: 'msn_c', limit: 30 });
  assert.ok(all.some((record) => record.kind === 'venture' && record.fact.includes('فروش آنلاین')));
  assert.ok(all.some((record) => record.kind === 'product' && record.fact.includes('Chosen pathway')));
  assert.ok(all.some((record) => record.kind === 'engineering' && record.fact.includes('Website')));
  assert.ok(all.some((record) => record.kind === 'execution' && record.fact.includes('1/1 task')));
  assert.ok(all.some((record) => record.kind === 'learning' && record.fact.includes('left-pad')));
  assert.ok(all.some((record) => record.kind === 'learning' && record.fact.includes('Auditor: passed')));
  assert.ok(all.every((record) => record.source?.mission === 'msn_c' || record.project === 'company'));
});

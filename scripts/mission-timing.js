import fsp from 'node:fs/promises';
import path from 'node:path';

/**
 * Time one mission from the prompt to the checked result, through the factory's
 * own HTTP API: the same path the chat uses. The clock starts just before the
 * prompt is posted and stops when the mission reports its final status, so the
 * number is the whole pipeline (plan, build, test, merge, verify, report), not a
 * subset of it.
 *
 * Usage: node scripts/mission-timing.js <baseUrl> <evidenceDir>
 * Exit code 0 only when the mission completed and every task completed.
 */

const [baseUrl = 'http://127.0.0.1:8097', evidenceDir = 'evidence'] = process.argv.slice(2);
const ACCEPTANCE =
  'Build a complete responsive task-management application with user authentication, project management, task assignments, notifications, database and administrative dashboard.';

const started = Date.now();
const response = await fetch(`${baseUrl}/api/missions`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ prompt: ACCEPTANCE, title: 'Timed mission' }),
});
if (response.status !== 201) {
  console.error(`[timing] the mission was not accepted: HTTP ${response.status}`);
  process.exit(1);
}
const created = await response.json();
const id = created.mission.id;
const orderAt = Date.now();
console.log(`[timing] prompt accepted as ${id} after ${orderAt - started} ms`);

const transitions = [];
let mission = null;
for (let attempt = 0; attempt < 1200; attempt += 1) {
  const poll = await fetch(`${baseUrl}/api/missions/${id}`);
  if (!poll.ok) throw new Error(`the mission could not be read: HTTP ${poll.status}`);
  mission = (await poll.json()).mission;
  const last = transitions[transitions.length - 1];
  if (!last || last.status !== mission.status || last.phase !== mission.phase) {
    transitions.push({ at: Date.now() - orderAt, status: mission.status, phase: mission.phase });
  }
  if (['COMPLETED', 'FAILED', 'CANCELLED'].includes(mission.status)) break;
  await new Promise((resolve) => setTimeout(resolve, 250));
}
const elapsedSeconds = (Date.now() - orderAt) / 1000;

const tasks = (mission.order || Object.keys(mission.tasks || {}))
  .map((taskId) => mission.tasks && mission.tasks[taskId])
  .filter(Boolean)
  .map((task) => ({
    id: task.id,
    status: task.status,
    attempts: task.attempts,
    tests: task.evidence?.testCounts || null,
    commit: task.evidence?.commit || null,
  }));
const unfinished = tasks.filter((task) => task.status !== 'COMPLETED');

console.log(`[timing] mission ${mission.status} in ${elapsedSeconds.toFixed(1)} s`);
for (const step of transitions) console.log(`  +${(step.at / 1000).toFixed(1)}s ${step.status} (${step.phase})`);
for (const task of tasks) console.log(`  ${task.status.padEnd(9)} ${task.id}${task.commit ? ` · ${task.commit.slice(0, 7)}` : ''}`);
console.log(`[timing] checks: ${(mission.checks || []).map((check) => `${check.id}=${check.ok}`).join(', ') || 'none'}`);
console.log(`[timing] report numbers: ${JSON.stringify(mission.report?.numbers || {})}`);

await fsp.mkdir(evidenceDir, { recursive: true });
await fsp.writeFile(
  path.join(evidenceDir, 'mission-timing.json'),
  `${JSON.stringify(
    {
      generatedAt: new Date().toISOString(),
      baseUrl,
      prompt: ACCEPTANCE,
      missionId: id,
      status: mission.status,
      seconds: Number(elapsedSeconds.toFixed(1)),
      transitions,
      tasks,
      checks: (mission.checks || []).map((check) => ({ id: check.id, ok: check.ok, detail: check.detail })),
      report: mission.report ? { numbers: mission.report.numbers, status: mission.report.status } : null,
    },
    null,
    2,
  )}\n`,
);

const ok = mission.status === 'COMPLETED' && unfinished.length === 0;
console.log(`[timing] ${ok ? 'PASS' : 'FAIL'} the mission and all ${tasks.length} tasks`);
process.exitCode = ok ? 0 : 1;

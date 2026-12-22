import assert from 'node:assert/strict';
import test from 'node:test';
import { buildReport } from '../server/report.js';

function siteMission() {
  return {
    id: 'msn_site',
    title: 'Aigameria — complete the live site',
    prompt: 'سایتم رو تکمیل کن',
    status: 'COMPLETED',
    modules: [{ id: 'site', name: 'Live site' }],
    tasks: {
      'T-site-arena': {
        id: 'T-site-arena',
        title: 'The arena feed lists the real matches',
        moduleId: 'site',
        deps: [],
        status: 'COMPLETED',
        note: 'Verified and merged.',
        evidence: {
          agent: 'site-server',
          verified: true,
          files: [{ path: 'site-reports/T-site-arena.md', lines: 15 }],
          commands: [],
          serverPatches: [
            {
              file: '/var/www/aigameria-hub/js/app.js',
              action: 'applied',
              ok: true,
              note: '',
              backup: '/root/code-studio-backups/app.js.20261212-014500',
            },
          ],
          serverCommands: [
            {
              id: 'matches',
              command: 'curl -s https://aigameria.com/api/v1/arena/matches',
              expect: 'matches',
              exitCode: 0,
              ok: true,
              note: '',
              output: '{"matches":[{"title":"FC 27 Ultimate Showdown"}]}',
            },
          ],
        },
      },
    },
    agentRuns: [{ taskId: 'T-site-arena', agent: 'site-server' }],
    stats: { retries: 0 },
    checks: [],
    research: { selected: [], findings: [], errors: [] },
  };
}

test('the report lists every command a task ran on the server', () => {
  const report = buildReport({ mission: siteMission(), verification: null, gitLog: null, stats: null });
  assert.match(report.markdown, /## Changes made on the server/);
  assert.match(report.markdown, /\/var\/www\/aigameria-hub\/js\/app.js \| applied \| PASS/);
  assert.match(report.markdown, /## Commands executed on the server/);
  assert.match(report.markdown, /T-site-arena \| matches/);
  assert.match(report.markdown, /\| 0 \| PASS \|/);
  assert.equal(report.tasks[0].serverPatches[0].action, 'applied');
  assert.equal(report.tasks[0].serverCommands[0].command, 'curl -s https://aigameria.com/api/v1/arena/matches');
});

test('the report carries the final status the scheduler is about to persist', () => {
  const mission = siteMission();
  mission.status = 'VERIFYING';
  const report = buildReport({ mission, verification: null, gitLog: null, stats: null, status: 'COMPLETED' });
  assert.equal(report.status, 'COMPLETED');
  assert.match(report.markdown, /status \*\*COMPLETED\*\*/);
  assert.equal(mission.status, 'VERIFYING', 'building the report does not finish the mission by itself');
});

test('a missed server session is named as a limitation', () => {
  const mission = siteMission();
  mission.tasks['T-site-arena'].evidence.serverCommands[0].exitCode = null;
  mission.tasks['T-site-arena'].evidence.serverCommands[0].ok = false;
  const report = buildReport({ mission, verification: null, gitLog: null, stats: null });
  // The command is still listed, as not run, and the report says why.
  assert.match(report.markdown, /## Commands executed on the server/);
  assert.match(report.markdown, /not run/);
  assert.match(report.markdown, /No server session was stored/);
});

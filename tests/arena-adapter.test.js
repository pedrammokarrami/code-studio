import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const adapter = path.join(here, '..', 'server', 'arena-adapter.js');

/**
 * The adapter, with its own store file and the real API unreachable
 * (`127.0.0.1:9`): everything the test sees comes from the store alone, so a
 * match that survives here is one the adapter itself wrote.
 */
async function start(store) {
  const file = store || path.join(await fsp.mkdtemp(path.join(os.tmpdir(), 'arena-')), 'challenges.json');
  const child = spawn(process.execPath, [adapter], {
    env: { ...process.env, PORT: '0', ARENA_STORE: file, AIGAMERIA_API: 'http://127.0.0.1:9' },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const port = await new Promise((resolve, reject) => {
    let output = '';
    const timer = setTimeout(() => reject(new Error(`the adapter did not start: ${output}`)), 15_000);
    child.stdout.on('data', (chunk) => {
      output += String(chunk);
      const match = output.match(/arena adapter on (\d+)/);
      if (!match) return;
      clearTimeout(timer);
      resolve(Number(match[1]));
    });
    child.stderr.on('data', (chunk) => {
      output += String(chunk);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      reject(new Error(`the adapter exited ${code}: ${output}`));
    });
  });
  return { child, base: `http://127.0.0.1:${port}`, store: file };
}

function stop(child) {
  return new Promise((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) {
      resolve();
      return;
    }
    child.on('exit', resolve);
    child.kill();
  });
}

function post(base, path, body) {
  return fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body || {}),
  });
}

test('a forged match, its join and its like outlive a reload and a restart', async () => {
  const server = await start();
  let restarted = null;
  try {
    const created = await post(server.base, '/api/v1/competitions/challenges', {
      title: 'TESTER ONE open challenge',
      discipline: 'fc27',
      mode: 'solo',
      initialPoolStake: 1000,
      user_id: 'usr_tester',
      display_name: 'TESTER ONE',
    });
    assert.equal(created.status, 201, 'the match is published');
    const answer = await created.json();
    const id = answer.match.id;
    assert.match(id, /^chl_/, 'the match has the arena id shape');
    assert.equal(answer.match.title, 'TESTER ONE open challenge');
    assert.equal(answer.match.game, 'FC 27', 'the game is the title, never the slug');
    assert.equal(answer.match.sides.a.name, 'TESTER ONE', 'the creator owns the first side');
    assert.equal(answer.match.sides.b.name, 'Open slot', 'the rival slot is still open');

    const list = await (await fetch(`${server.base}/api/v1/competitions`)).json();
    assert.equal(list.matches.length, 1, 'the published match is served');
    assert.equal(list.matches[0].engagement.joined, false, 'nothing was joined yet');

    assert.equal((await post(server.base, `/api/v1/competitions/${id}/join`, { joined: true })).status, 200);
    assert.equal((await post(server.base, `/api/v1/competitions/${id}/like`, {})).status, 200);
    assert.equal(
      (await post(server.base, `/api/v1/competitions/${id}/support`, { side: 'A' })).status,
      200
    );

    const again = await (await fetch(`${server.base}/api/v1/competitions`)).json();
    assert.equal(again.matches[0].engagement.joined, true, 'the join survives the reload');
    assert.equal(again.matches[0].engagement.likes, 1, 'the like survives the reload');
    assert.equal(again.matches[0].engagement.supported, 'A', 'the fan pick survives the reload');

    // A restart with the same file: the store is the record, not the process.
    await stop(server.child);
    restarted = await start(server.store);
    const afterRestart = await (await fetch(`${restarted.base}/api/v1/competitions`)).json();
    assert.equal(afterRestart.matches.length, 1, 'the match is still there after a restart');
    assert.equal(afterRestart.matches[0].engagement.joined, true, 'and so is the join');
  } finally {
    await stop(server.child);
    if (restarted) await stop(restarted.child);
  }
});

test('a match without a real title is refused, and nothing is invented', async () => {
  const server = await start();
  try {
    const refused = await post(server.base, '/api/v1/competitions/challenges', {
      title: 'x',
      discipline: 'fc27',
      mode: 'solo',
      initialPoolStake: 100,
    });
    assert.equal(refused.status, 422, 'a title of one letter is not a match');
    const body = await refused.json();
    assert.equal(body.ok, false);
    assert.match(body.error, /at least 3 characters/);

    const unknownGame = await post(server.base, '/api/v1/competitions/challenges', {
      title: 'TESTER ONE open challenge',
      discipline: 'chess',
      mode: 'solo',
      initialPoolStake: 100,
    });
    assert.equal(unknownGame.status, 422, 'a discipline the arena does not have is refused');

    const list = await (await fetch(`${server.base}/api/v1/competitions`)).json();
    assert.equal(list.matches.length, 0, 'nothing was created');
    assert.match(String(list.detail), /answered|fetch|ECONNREFUSED|not found/i, 'and the missing API list is named');
  } finally {
    await stop(server.child);
  }
});

test('a join on a match that is not there is refused, not recorded', async () => {
  const server = await start();
  try {
    const joined = await post(server.base, '/api/v1/competitions/chl_nothere/join', { joined: true });
    assert.equal(joined.status, 404, 'a match nobody published cannot be joined');
    const body = await joined.json();
    assert.equal(body.ok, false);
    assert.match(body.error, /No match/);
  } finally {
    await stop(server.child);
  }
});

test('a forged match is removed only by its own DELETE', async () => {
  const server = await start();
  try {
    const answer = await (await post(server.base, '/api/v1/competitions/challenges', {
      title: 'TESTER ONE open challenge',
      discipline: 'cs2',
      mode: 'squad',
      initialPoolStake: 500,
    })).json();
    const id = answer.match.id;
    assert.equal(answer.match.mode, 'squad');

    assert.equal((await fetch(`${server.base}/api/v1/competitions/${id}`, { method: 'DELETE' })).status, 200);
    const list = await (await fetch(`${server.base}/api/v1/competitions`)).json();
    assert.equal(list.matches.length, 0, 'the removed match is gone');

    const twice = await fetch(`${server.base}/api/v1/competitions/${id}`, { method: 'DELETE' });
    assert.equal(twice.status, 404, 'a second removal is not a success');
  } finally {
    await stop(server.child);
  }
});

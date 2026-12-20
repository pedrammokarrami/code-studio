import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fsp from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(() => resolve(port));
    });
  });
}

/** The real social server, on a port of its own and a database of its own. */
async function boot(dataDir) {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(root, 'server', 'social', 'server.js')], {
    env: { ...process.env, SOCIAL_PORT: String(port), DATA_DIR: dataDir },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let log = '';
  child.stdout.on('data', (chunk) => {
    log += chunk;
  });
  child.stderr.on('data', (chunk) => {
    log += chunk;
  });
  const base = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 20000;
  for (;;) {
    try {
      const answer = await fetch(`${base}/health`);
      if (answer.ok) break;
    } catch {
      /* the server is still coming up */
    }
    if (Date.now() > deadline) {
      child.kill();
      throw new Error(`the social server did not start: ${log}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  const stop = async () => {
    if (child.exitCode !== null) return;
    child.kill('SIGTERM');
    await new Promise((resolve) => child.once('exit', resolve));
  };
  return { base, ws: `ws://127.0.0.1:${port}`, stop, log: () => log };
}

async function withServer(run) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'nova-tide-'));
  const app = await boot(dir);
  try {
    await run(app, dir);
  } finally {
    await app.stop();
    await fsp.rm(dir, { recursive: true, force: true });
  }
}

async function api(base, pathname, { method = 'GET', body, token } = {}) {
  const headers = { accept: 'application/json' };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const answer = await fetch(base + pathname, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await answer.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = null;
  }
  return { status: answer.status, json, text };
}

async function register(base, username) {
  const out = await api(base, '/api/v1/auth/register', {
    method: 'POST',
    body: { username, display_name: username.toUpperCase(), password: 'tide-pass-123' },
  });
  assert.equal(out.status, 201, `register ${username}: ${out.text}`);
  return out.json.data;
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(url);
    const events = [];
    socket.addEventListener('message', (event) => {
      try {
        events.push(JSON.parse(event.data));
      } catch {
        /* not a frame this test reads */
      }
    });
    socket.addEventListener('open', () => resolve({ socket, events }));
    socket.addEventListener('error', () => reject(new Error(`the socket was refused: ${url}`)));
  });
}

async function until(check, ms = 6000) {
  const deadline = Date.now() + ms;
  for (;;) {
    if (await check()) return true;
    if (Date.now() > deadline) return false;
    await new Promise((resolve) => setTimeout(resolve, 40));
  }
}

test('accounts sign in with a real password and a bad session is refused', async () => {
  await withServer(async ({ base }) => {
    const first = await register(base, 'aurora_one');
    assert.match(first.token, /^[0-9a-f]{48}$/);
    const session = await api(base, `/api/v1/users/session?token=${first.token}`);
    assert.equal(session.status, 200);
    assert.equal(session.json.data.user_id, first.user_id);
    assert.equal(session.json.data.profile.display_name, 'AURORA_ONE');

    const bad = await api(base, '/api/v1/users/session?token=deadbeef');
    assert.equal(bad.status, 401);
    assert.equal(bad.json.error, 'invalid session');

    const wrong = await api(base, '/api/v1/auth/login', {
      method: 'POST',
      body: { username: 'aurora_one', password: 'not-the-password' },
    });
    assert.equal(wrong.status, 401);

    const again = await api(base, '/api/v1/auth/login', {
      method: 'POST',
      body: { username: 'aurora_one', password: 'tide-pass-123' },
    });
    assert.equal(again.status, 200);
    assert.notEqual(again.json.data.token, first.token);

    const taken = await api(base, '/api/v1/auth/register', {
      method: 'POST',
      body: { username: 'aurora_one', display_name: 'Again', password: 'tide-pass-123' },
    });
    assert.equal(taken.status, 409);

    const stranger = await api(base, '/api/v1/social/rooms/lounge_sunset/messages', {
      method: 'POST',
      body: { content: 'no session here' },
    });
    assert.equal(stranger.status, 401);

    // A token that was signed out is refused on the next request.
    await api(base, '/api/v1/auth/logout', { method: 'POST', token: first.token });
    const after = await api(base, `/api/v1/users/session?token=${first.token}`);
    assert.equal(after.status, 401);
  });
});

test('a message is kept across a restart and only its author can edit or delete it', async () => {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'nova-tide-'));
  let app = await boot(dir);
  let messageId = '';
  try {
    const a = await register(app.base, 'keeper_a');
    const b = await register(app.base, 'keeper_b');
    const posted = await api(app.base, '/api/v1/social/rooms/lounge_sunset/messages', {
      method: 'POST',
      token: a.token,
      body: { user_id: a.user_id, content: 'The sunset squad is here' },
    });
    assert.equal(posted.status, 201);
    messageId = posted.json.data.message_id;
    assert.equal(posted.json.data.display_name, 'KEEPER_A');

    const other = await api(app.base, `/api/v1/social/rooms/lounge_sunset/messages/${messageId}`, {
      method: 'PATCH',
      token: b.token,
      body: { content: 'rewritten by someone else' },
    });
    assert.equal(other.status, 403);

    const edited = await api(app.base, `/api/v1/social/rooms/lounge_sunset/messages/${messageId}`, {
      method: 'PATCH',
      token: a.token,
      body: { content: 'The sunset squad is still here' },
    });
    assert.equal(edited.status, 200);
    assert.equal(edited.json.data.content, 'The sunset squad is still here');

    await app.stop();
    app = await boot(dir);
    const history = await api(app.base, '/api/v1/social/rooms/lounge_sunset/messages');
    const kept = history.json.data.messages.find((one) => one.message_id === messageId);
    assert.ok(kept, 'the message is there after the restart');
    assert.equal(kept.content, 'The sunset squad is still here');
  } finally {
    await app.stop();
  }

  app = await boot(dir);
  try {
    const a = await api(app.base, '/api/v1/auth/login', {
      method: 'POST',
      body: { username: 'keeper_a', password: 'tide-pass-123' },
    });
    const b = await api(app.base, '/api/v1/auth/login', {
      method: 'POST',
      body: { username: 'keeper_b', password: 'tide-pass-123' },
    });
    const refused = await api(app.base, `/api/v1/social/rooms/lounge_sunset/messages/${messageId}`, {
      method: 'DELETE',
      token: b.json.data.token,
    });
    assert.equal(refused.status, 403);
    const removed = await api(app.base, `/api/v1/social/rooms/lounge_sunset/messages/${messageId}`, {
      method: 'DELETE',
      token: a.json.data.token,
    });
    assert.equal(removed.status, 200);
    const history = await api(app.base, '/api/v1/social/rooms/lounge_sunset/messages');
    const gone = history.json.data.messages.find((one) => one.message_id === messageId);
    assert.equal(gone.deleted, true);
    assert.equal(gone.content, '');
  } finally {
    await app.stop();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('a club is created, joined and left as the signed-in player only', async () => {
  await withServer(async ({ base }) => {
    const a = await register(base, 'club_owner');
    const b = await register(base, 'club_member');
    const created = await api(base, '/api/v1/clubs', {
      method: 'POST',
      token: a.token,
      body: { user_id: a.user_id, name: 'Night Watch', tag: 'night', description: 'Late squads', game_id: 'arena_nine' },
    });
    assert.equal(created.status, 201);
    const club = created.json.data.club;
    assert.equal(club.member_count, 1);
    assert.equal(club.game_title, 'Arena Nine');

    const spoofed = await api(base, `/api/v1/clubs/${club.club_id}/join`, {
      method: 'POST',
      token: b.token,
      body: { user_id: a.user_id },
    });
    assert.equal(spoofed.status, 403);

    const joined = await api(base, `/api/v1/clubs/${club.club_id}/join`, {
      method: 'POST',
      token: b.token,
      body: { user_id: b.user_id },
    });
    assert.equal(joined.status, 200);
    assert.equal(joined.json.data.member_count, 2);

    const members = await api(base, `/api/v1/clubs/${club.club_id}/members`);
    assert.equal(members.json.data.members.length, 2);

    const left = await api(base, `/api/v1/clubs/${club.club_id}/leave`, {
      method: 'POST',
      token: b.token,
      body: { user_id: b.user_id },
    });
    assert.equal(left.json.data.member_count, 1);

    const bad = await api(base, '/api/v1/clubs', {
      method: 'POST',
      token: a.token,
      body: { name: 'X', game_id: 'arena_nine' },
    });
    assert.equal(bad.status, 400);
  });
});

test('follows, followers and notifications belong to the players they name', async () => {
  await withServer(async ({ base }) => {
    const a = await register(base, 'followed_one');
    const b = await register(base, 'follower_one');
    const self = await api(base, `/api/v1/users/${a.user_id}/follow`, {
      method: 'POST',
      token: a.token,
      body: { user_id: a.user_id },
    });
    assert.equal(self.status, 400);

    const followed = await api(base, `/api/v1/users/${a.user_id}/follow`, {
      method: 'POST',
      token: b.token,
      body: { user_id: b.user_id },
    });
    assert.equal(followed.status, 200);
    assert.equal(followed.json.data.following, true);

    const followers = await api(base, `/api/v1/users/${a.user_id}/followers`);
    assert.deepEqual(followers.json.data.followers.map((one) => one.user_id), [b.user_id]);
    const following = await api(base, `/api/v1/users/${b.user_id}/following`);
    assert.deepEqual(following.json.data.following.map((one) => one.user_id), [a.user_id]);

    // The notification is the followed player's, and nobody else's.
    const mine = await api(base, '/api/v1/notifications', { token: a.token });
    assert.equal(mine.json.data.unread_count, 1);
    assert.equal(mine.json.data.notifications[0].kind, 'follow');
    assert.equal(mine.json.data.notifications[0].actor_id, b.user_id);
    const theirs = await api(base, '/api/v1/notifications', { token: b.token });
    assert.equal(theirs.json.data.notifications.length, 0);

    const read = await api(base, '/api/v1/notifications/read', { method: 'POST', token: a.token, body: {} });
    assert.equal(read.json.data.unread_count, 0);

    const off = await api(base, `/api/v1/users/${a.user_id}/follow`, { method: 'DELETE', token: b.token });
    assert.equal(off.json.data.following, false);
    const after = await api(base, `/api/v1/users/${a.user_id}/followers`);
    assert.equal(after.json.data.followers.length, 0);
  });
});

test('a direct message is private to its two players and only its author can change it', async () => {
  await withServer(async ({ base }) => {
    const a = await register(base, 'dm_anya');
    const b = await register(base, 'dm_boris');
    const c = await register(base, 'dm_stranger');
    const opened = await api(base, '/api/v1/conversations', {
      method: 'POST',
      token: a.token,
      body: { user_id: b.user_id },
    });
    assert.equal(opened.status, 201);
    const conversationId = opened.json.data.conversation.conversation_id;

    const sent = await api(base, `/api/v1/conversations/${conversationId}/messages`, {
      method: 'POST',
      token: a.token,
      body: { content: 'Meet me at the sunset lounge' },
    });
    assert.equal(sent.status, 201);
    const messageId = sent.json.data.message_id;

    const theirs = await api(base, `/api/v1/conversations/${conversationId}/messages`, { token: b.token });
    assert.equal(theirs.status, 200);
    assert.equal(theirs.json.data.messages[0].content, 'Meet me at the sunset lounge');
    assert.equal(theirs.json.data.messages[0].read, false);

    const flagged = await api(base, '/api/v1/notifications', { token: b.token });
    assert.equal(flagged.json.data.notifications[0].kind, 'message');

    const stranger = await api(base, `/api/v1/conversations/${conversationId}/messages`, { token: c.token });
    assert.equal(stranger.status, 404);
    const strangerWrite = await api(base, `/api/v1/conversations/${conversationId}/messages`, {
      method: 'POST',
      token: c.token,
      body: { content: 'let me in' },
    });
    assert.equal(strangerWrite.status, 404);

    const editedByPeer = await api(base, `/api/v1/conversations/${conversationId}/messages/${messageId}`, {
      method: 'PATCH',
      token: b.token,
      body: { content: 'changed by the reader' },
    });
    assert.equal(editedByPeer.status, 403);

    await api(base, `/api/v1/conversations/${conversationId}/read`, { method: 'POST', token: b.token, body: {} });
    const listed = await api(base, '/api/v1/conversations', { token: b.token });
    assert.equal(listed.json.data.conversations[0].unread, 0);

    const removed = await api(base, `/api/v1/conversations/${conversationId}/messages/${messageId}`, {
      method: 'DELETE',
      token: a.token,
    });
    assert.equal(removed.status, 200);
    const history = await api(base, `/api/v1/conversations/${conversationId}/messages`, { token: b.token });
    assert.equal(history.json.data.messages[0].deleted, true);
  });
});

test('the global feed shows followed players, and likes and comments tell the author', async () => {
  await withServer(async ({ base }) => {
    const a = await register(base, 'post_author');
    const b = await register(base, 'post_reader');
    const c = await register(base, 'post_other');
    const posted = await api(base, '/api/v1/posts', {
      method: 'POST',
      token: a.token,
      body: { content: 'NOVA TIDE is live on the site' },
    });
    assert.equal(posted.status, 201);
    const postId = posted.json.data.post_id;

    const publicList = await api(base, '/api/v1/posts?limit=5');
    assert.ok(publicList.json.data.posts.some((one) => one.post_id === postId));

    const notFollowed = await api(base, '/api/v1/feed', { token: b.token });
    assert.equal(notFollowed.json.data.posts.length, 0);

    await api(base, `/api/v1/users/${a.user_id}/follow`, {
      method: 'POST',
      token: b.token,
      body: { user_id: b.user_id },
    });
    const feed = await api(base, '/api/v1/feed', { token: b.token });
    assert.deepEqual(feed.json.data.posts.map((one) => one.post_id), [postId]);

    const liked = await api(base, `/api/v1/posts/${postId}/like`, { method: 'POST', token: b.token, body: {} });
    assert.equal(liked.json.data.liked, true);
    assert.equal(liked.json.data.like_count, 1);

    const commented = await api(base, `/api/v1/posts/${postId}/comments`, {
      method: 'POST',
      token: b.token,
      body: { content: 'This is the one' },
    });
    assert.equal(commented.status, 201);
    const commentId = commented.json.data.comment_id;

    const notes = await api(base, '/api/v1/notifications', { token: a.token });
    const kinds = notes.json.data.notifications.map((one) => one.kind);
    assert.ok(kinds.includes('like'));
    assert.ok(kinds.includes('comment'));

    const stranger = await api(base, `/api/v1/posts/${postId}/comments/${commentId}`, { method: 'DELETE', token: c.token });
    assert.equal(stranger.status, 403);
    const deleted = await api(base, `/api/v1/posts/${postId}`, { method: 'DELETE', token: c.token });
    assert.equal(deleted.status, 403);
    const owner = await api(base, `/api/v1/posts/${postId}`, { method: 'DELETE', token: a.token });
    assert.equal(owner.status, 200);
    const gone = await api(base, `/api/v1/posts/${postId}`);
    assert.equal(gone.status, 404);
  });
});

test('a profile is edited by its owner with the fields the page accepts', async () => {
  await withServer(async ({ base }) => {
    const a = await register(base, 'profile_one');
    const badAccent = await api(base, '/api/v1/users/me', {
      method: 'PATCH',
      token: a.token,
      body: { accent: 'neon-purple' },
    });
    assert.equal(badAccent.status, 400);
    const badPicture = await api(base, '/api/v1/users/me', {
      method: 'PATCH',
      token: a.token,
      body: { avatar_url: 'javascript:alert(1)' },
    });
    assert.equal(badPicture.status, 400);
    const empty = await api(base, '/api/v1/users/me', {
      method: 'PATCH',
      token: a.token,
      body: { display_name: '   ' },
    });
    assert.equal(empty.status, 400);
    const good = await api(base, '/api/v1/users/me', {
      method: 'PATCH',
      token: a.token,
      body: { display_name: 'Tide Rider', bio: 'Sunsets only', accent: 'ember' },
    });
    assert.equal(good.status, 200);
    assert.equal(good.json.data.profile.display_name, 'Tide Rider');
    assert.equal(good.json.data.profile.accent, 'ember');
    assert.equal(good.json.data.profile.bio, 'Sunsets only');
  });
});

test('an upload of a picture is served back, and a type the page does not take is refused', async () => {
  await withServer(async ({ base }) => {
    const a = await register(base, 'upload_one');
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
    const saved = await api(base, '/api/v1/uploads', {
      method: 'POST',
      token: a.token,
      body: { name: 'sunset.png', mime: 'image/png', data: png.toString('base64') },
    });
    assert.equal(saved.status, 201);
    const url = saved.json.data.url;
    const answer = await fetch(base + url);
    assert.equal(answer.status, 200);
    assert.equal(answer.headers.get('content-type'), 'image/png');
    assert.equal(answer.headers.get('x-content-type-options'), 'nosniff');
    const bytes = Buffer.from(await answer.arrayBuffer());
    assert.deepEqual(bytes, png);

    const script = await api(base, '/api/v1/uploads', {
      method: 'POST',
      token: a.token,
      body: { name: 'x.svg', mime: 'image/svg+xml', data: Buffer.from('<svg onload=alert(1)>').toString('base64') },
    });
    assert.equal(script.status, 400);
    const broken = await api(base, '/api/v1/uploads', {
      method: 'POST',
      token: a.token,
      body: { name: 'x.png', mime: 'image/png', data: 'not base64 !!' },
    });
    assert.equal(broken.status, 400);
    const anonymous = await api(base, '/api/v1/uploads', {
      method: 'POST',
      body: { name: 'x.png', mime: 'image/png', data: png.toString('base64') },
    });
    assert.equal(anonymous.status, 401);
  });
});

test('a report is recorded for its reporter and kept from other accounts', async () => {
  await withServer(async ({ base }) => {
    const a = await register(base, 'report_one');
    const b = await register(base, 'report_two');
    const bad = await api(base, '/api/v1/reports', {
      method: 'POST',
      token: a.token,
      body: { target_type: 'planet', target_id: 'x', reason: 'not a thing here' },
    });
    assert.equal(bad.status, 400);
    const short = await api(base, '/api/v1/reports', {
      method: 'POST',
      token: a.token,
      body: { target_type: 'user', target_id: b.user_id, reason: 'x' },
    });
    assert.equal(short.status, 400);
    const made = await api(base, '/api/v1/reports', {
      method: 'POST',
      token: a.token,
      body: { target_type: 'user', target_id: b.user_id, reason: 'spam in the lounge' },
    });
    assert.equal(made.status, 201);
    assert.equal(made.json.data.status, 'open');

    const mine = await api(base, '/api/v1/reports/mine', { token: a.token });
    assert.equal(mine.json.data.reports.length, 1);
    assert.equal(mine.json.data.reports[0].target_id, b.user_id);
    const theirs = await api(base, '/api/v1/reports/mine', { token: b.token });
    assert.equal(theirs.json.data.reports.length, 0);
    const anonymous = await api(base, '/api/v1/reports/mine');
    assert.equal(anonymous.status, 401);
  });
});

test('a flood of messages is answered with 429 and the rest of the API stays up', async () => {
  await withServer(async ({ base }) => {
    const a = await register(base, 'flood_one');
    let limited = 0;
    for (let i = 0; i < 45; i += 1) {
      const out = await api(base, '/api/v1/social/rooms/lounge_sunset/messages', {
        method: 'POST',
        token: a.token,
        body: { content: `flood ${i}` },
      });
      if (out.status === 429) limited += 1;
    }
    assert.ok(limited > 0, 'the flood was limited');
    assert.ok(limited >= 4, `the limit is forty a minute, saw ${limited} refused`);
    const rooms = await api(base, '/api/v1/social/rooms');
    assert.equal(rooms.status, 200);
  });
});

test('two players speak over the room socket, and a bad token is refused', async () => {
  await withServer(async ({ base, ws }) => {
    const a = await register(base, 'socket_anya');
    const b = await register(base, 'socket_boris');

    const url = (user, room = 'lounge_sunset') =>
      `${ws}/ws/social/${room}?user_id=${encodeURIComponent(user.user_id)}&token=${user.token}`;

    const seatA = await connect(url(a));
    const seatB = await connect(url(b));
    try {
      assert.ok(await until(() => seatA.events.some((one) => one.type === 'ready')), 'the first seat is ready');
      assert.ok(await until(() => seatB.events.some((one) => one.type === 'ready' && one.occupants === 2)), 'the second seat sees two players');
      assert.ok(await until(() => seatA.events.some((one) => one.type === 'presence' && one.occupants === 2)));

      // A message written over the API reaches the other player's socket.
      const posted = await api(base, '/api/v1/social/rooms/lounge_sunset/messages', {
        method: 'POST',
        token: a.token,
        body: { user_id: a.user_id, content: 'Socket sunset check' },
      });
      assert.equal(posted.status, 201);
      const messageId = posted.json.data.message_id;
      assert.ok(
        await until(() => seatB.events.some((one) => one.type === 'message' && one.message.message_id === messageId)),
        'the other seat received the message',
      );

      seatA.socket.send(JSON.stringify({ type: 'typing', is_typing: true }));
      assert.ok(
        await until(() => seatB.events.some((one) => one.type === 'typing' && one.is_typing === true && one.user_id === a.user_id)),
        'typing reached the other seat',
      );
      seatA.socket.send(JSON.stringify({ type: 'typing', is_typing: false }));
      assert.ok(
        await until(() => seatB.events.some((one) => one.type === 'typing' && one.is_typing === false)),
        'typing stopped on the other seat',
      );

      seatB.socket.send(JSON.stringify({ type: 'reaction', message_id: messageId, emoji: '\u{1F525}' }));
      assert.ok(
        await until(() =>
          seatA.events.some(
            (one) => one.type === 'reaction' && one.message_id === messageId && one.emoji === '\u{1F525}',
          ),
        ),
        'the reaction reached the other seat',
      );
      const forA = seatA.events.filter((one) => one.type === 'reaction').pop();
      assert.equal(forA.reactions[0].count, 1);
      assert.equal(forA.reactions[0].mine, false);

      // The reaction is in the lounge's own history, not only on the wire.
      const history = await api(base, '/api/v1/social/rooms/lounge_sunset/messages');
      const kept = history.json.data.messages.find((one) => one.message_id === messageId);
      assert.equal(kept.reactions[0].emoji, '\u{1F525}');
      assert.equal(kept.reactions[0].count, 1);

      // The same player reacting again takes it back.
      seatB.socket.send(JSON.stringify({ type: 'reaction', message_id: messageId, emoji: '\u{1F525}' }));
      assert.ok(
        await until(() => {
          const last = seatA.events.filter((one) => one.type === 'reaction').pop();
          return last && last.reactions.length === 0;
        }),
        'the reaction was toggled off',
      );

      // A seat the player leaves is counted out for everyone still there.
      seatB.socket.close();
      assert.ok(
        await until(() => seatA.events.some((one) => one.type === 'presence' && one.occupants === 1)),
        'the other seat saw the player leave',
      );
    } finally {
      seatA.socket.close();
      seatB.socket.close();
    }
  });

  // A token that signed nobody in opens no seat at all.
  await withServer(async ({ ws }) => {
    await assert.rejects(
      connect(`${ws}/ws/social/lounge_sunset?user_id=host_aurora&token=deadbeef`),
      /refused/,
    );
  });
});

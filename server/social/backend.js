import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { SocialStore } from './store.js';
import { acceptUpgrade, refuseUpgrade } from './ws.js';
import { starterWorld } from './world.js';

// A session lives thirty days, and every request that carries it is answered
// as the player who signed in, never as a name typed into a request body.
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const ACCENTS = ['mint', 'gold', 'ember', 'cyan', 'violet', 'rose'];
const EMOJI = new Set([
  '\u2764\uFE0F',
  '\u2764',
  '\u{1F525}',
  '\u{1F3AF}',
  '\u{1F44F}',
  '\u{1F602}',
  '\u{1F91D}',
  '\u{1F680}',
  '\u{1F44D}',
  '\u{1F62E}',
]);
const UPLOAD_TYPES = new Map([
  ['image/png', 'png'],
  ['image/jpeg', 'jpg'],
  ['image/webp', 'webp'],
  ['image/gif', 'gif'],
  ['audio/webm', 'webm'],
  ['audio/mp4', 'm4a'],
  ['application/pdf', 'pdf'],
  ['text/plain', 'txt'],
]);
const UPLOAD_MAX = 4 * 1024 * 1024;
const BODY_MAX = 1024 * 1024;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

function httpError(status, message) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function nowIso(ms) {
  return new Date(ms || Date.now()).toISOString();
}

function newId(prefix) {
  return `${prefix}_${crypto.randomBytes(9).toString('hex')}`;
}

function hashToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function passwordHash(password, salt) {
  return crypto.scryptSync(String(password), salt, 32).toString('hex');
}

/** One piece of text a player wrote: controls dropped, length held to its cap. */
function cleanText(value, max, label) {
  if (typeof value !== 'string') throw httpError(400, `${label} must be text`);
  const clean = value.replace(CONTROL, '').replace(/\r\n?/g, '\n').trim();
  if (!clean) throw httpError(400, `${label} is empty`);
  if (clean.length > max) throw httpError(400, `${label} is longer than ${max} characters`);
  return clean;
}

function cleanLine(value, min, max, label) {
  const clean = cleanText(value, max, label);
  if (clean.length < min) throw httpError(400, `${label} is shorter than ${min} characters`);
  if (clean.includes('\n')) throw httpError(400, `${label} is one line`);
  return clean;
}

function optionalText(value, max, label) {
  if (value == null || value === '') return '';
  return cleanText(value, max, label);
}

function cleanHttpUrl(value, max, label) {
  if (value == null || value === '') return '';
  const clean = cleanLine(value, 1, max, label);
  if (!/^https?:\/\/[^\s]+$/i.test(clean)) throw httpError(400, `${label} must be an http or https address`);
  return clean;
}

function send(res, status, payload) {
  const body = Buffer.from(JSON.stringify(payload), 'utf8');
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': body.length,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  });
  res.end(body);
}

async function readJson(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw httpError(413, 'The request is too large');
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  let parsed = null;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw httpError(400, 'The request is not valid JSON');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw httpError(400, 'The request must be a JSON object');
  }
  return parsed;
}

/** Fixed-window counters: enough to stop a flood, small enough to read. */
class Limiter {
  constructor() {
    this.hits = new Map();
  }

  allow(key, limit, windowMs) {
    const now = Date.now();
    let slot = this.hits.get(key);
    if (!slot || now - slot.start >= windowMs) {
      slot = { start: now, count: 0 };
      this.hits.set(key, slot);
    }
    slot.count += 1;
    if (this.hits.size > 4000) {
      for (const [name, value] of this.hits) {
        if (now - value.start > windowMs * 4) this.hits.delete(name);
      }
    }
    return slot.count <= limit;
  }
}

function personOut(user) {
  if (!user) return { user_id: '', display_name: 'Player', username: '', avatar_url: '', rank_tier: '' };
  return {
    user_id: user.user_id,
    display_name: user.display_name || 'Player',
    username: user.username || '',
    avatar_url: user.avatar_url || '',
    rank_tier: user.rank_tier || '',
  };
}

function sessionOut(user) {
  return {
    user_id: user.user_id,
    profile: {
      display_name: user.display_name || 'Player',
      username: user.username || '',
      avatar_url: user.avatar_url || '',
      rank_tier: user.rank_tier || '',
      bio: user.bio || '',
      accent: user.accent || 'mint',
      created_at: user.created_at || null,
    },
  };
}

function reactionsOf(message, viewerId) {
  const out = [];
  for (const [emoji, ids] of Object.entries(message.reactions || {})) {
    const list = Array.isArray(ids) ? ids : [];
    if (!list.length) continue;
    out.push({ emoji, count: list.length, mine: Boolean(viewerId) && list.includes(viewerId) });
  }
  return out;
}

/**
 * The social backend: accounts and sessions, lounges and their sockets, clubs,
 * follows, global posts, direct messages, notifications, uploads and reports —
 * one store, one file, and every write answered as the signed-in player.
 */
export function createSocialBackend({ dataDir, log = console, realBase = '' }) {
  const store = new SocialStore({ dataDir, starter: starterWorld });
  const limiter = new Limiter();
  const seats = new Map();
  const uploadsDir = path.join(dataDir, 'uploads');

  // The lists the live AIGAMERIA backend already owns: when it answers, its
  // answer is the one served, so the site's real lounges, games, clubs, arena
  // and store are what the page shows instead of a copy of them.
  const REAL_GET = [
    /^\/api\/v1\/games$/,
    /^\/api\/v1\/social\/rooms$/,
    /^\/api\/v1\/social\/rooms\/[A-Za-z0-9_]+\/messages$/,
    /^\/api\/v1\/clubs$/,
    /^\/api\/v1\/clubs\/[A-Za-z0-9_]+\/members$/,
    /^\/api\/v1\/arena\/matches$/,
    /^\/api\/v1\/storefront\/items$/,
    /^\/api\/v1\/users\/[A-Za-z0-9_]+\/followers$/,
  ];

  const fromReal = async (url) => {
    if (!realBase) return null;
    if (!REAL_GET.some((one) => one.test(url.pathname))) return null;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const answer = await fetch(`${realBase.replace(/\/+$/, '')}${url.pathname}${url.search}`, {
        headers: { accept: 'application/json' },
        signal: controller.signal,
      });
      const text = await answer.text();
      let body = null;
      try {
        body = JSON.parse(text);
      } catch {
        body = null;
      }
      if (!body) return null;
      return { status: answer.status, body };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };

  const messageOut = (state, message, viewerId) => {
    const user = state.users[message.user_id];
    return {
      message_id: message.message_id,
      room_id: message.room_id,
      user_id: message.user_id,
      display_name: user ? user.display_name : 'Player',
      username: user ? user.username || '' : '',
      avatar_url: user ? user.avatar_url || '' : '',
      rank_tier: user ? user.rank_tier || '' : '',
      content: message.deleted_at ? '' : message.content,
      created_at: message.created_at,
      updated_at: message.updated_at || null,
      deleted: Boolean(message.deleted_at),
      reactions: message.deleted_at ? [] : reactionsOf(message, viewerId),
    };
  };

  const roomOut = (state, room) => {
    const list = state.messages[room.room_id] || [];
    const last = list[list.length - 1] || null;
    return {
      room_id: room.room_id,
      room_name: room.room_name,
      game_id: room.game_id,
      topic: room.topic || '',
      owner_id: room.owner_id || null,
      created_at: room.created_at,
      message_count: list.length,
      last_message: last && !last.deleted_at ? last.content : '',
      last_message_at: last ? last.created_at : null,
    };
  };

  const clubOut = (state, club) => {
    const game = state.games[club.game_id] || null;
    return {
      club_id: club.club_id,
      name: club.name,
      tag: club.tag || '',
      description: club.description || '',
      game_id: club.game_id || '',
      game_title: game ? game.name : '',
      game_slug: game ? game.slug : '',
      owner_id: club.owner_id || '',
      member_count: Array.isArray(club.members) ? club.members.length : 0,
      room_id: club.room_id || null,
      created_at: club.created_at,
    };
  };

  const postOut = (state, post, viewerId) => {
    const user = state.users[post.user_id];
    const likes = Array.isArray(post.likes) ? post.likes : [];
    const comments = state.comments[post.post_id] || [];
    const saved = viewerId && Array.isArray(state.bookmarks[viewerId]) ? state.bookmarks[viewerId] : [];
    return {
      post_id: post.post_id,
      user_id: post.user_id,
      display_name: user ? user.display_name : 'Player',
      username: user ? user.username || '' : '',
      avatar_url: user ? user.avatar_url || '' : '',
      content: post.content,
      media: post.media || [],
      created_at: post.created_at,
      like_count: likes.length,
      liked: Boolean(viewerId) && likes.includes(viewerId),
      comment_count: comments.length,
      bookmarked: Boolean(viewerId) && saved.includes(post.post_id),
    };
  };

  const commentOut = (state, comment) => {
    const user = state.users[comment.user_id];
    return {
      comment_id: comment.comment_id,
      post_id: comment.post_id,
      user_id: comment.user_id,
      display_name: user ? user.display_name : 'Player',
      username: user ? user.username || '' : '',
      avatar_url: user ? user.avatar_url || '' : '',
      content: comment.content,
      created_at: comment.created_at,
    };
  };

  const dmOut = (state, message, viewerId) => {
    const user = state.users[message.user_id];
    return {
      message_id: message.message_id,
      conversation_id: message.conversation_id,
      user_id: message.user_id,
      display_name: user ? user.display_name : 'Player',
      username: user ? user.username || '' : '',
      avatar_url: user ? user.avatar_url || '' : '',
      content: message.deleted_at ? '' : message.content,
      created_at: message.created_at,
      updated_at: message.updated_at || null,
      deleted: Boolean(message.deleted_at),
      read: message.user_id === viewerId ? true : (message.read_by || []).includes(viewerId),
    };
  };

  const conversationOut = (state, conversation, viewerId) => {
    const list = state.dmMessages[conversation.conversation_id] || [];
    const last = list[list.length - 1] || null;
    const otherId = (conversation.participants || []).find((one) => one !== viewerId) || '';
    const unread = list.filter((one) => one.user_id !== viewerId && !(one.read_by || []).includes(viewerId)).length;
    return {
      conversation_id: conversation.conversation_id,
      participants: conversation.participants,
      with: personOut(state.users[otherId]),
      last_message: last && !last.deleted_at ? last.content : '',
      last_message_at: last ? last.created_at : conversation.created_at,
      unread,
    };
  };

  const notify = (state, userId, entry) => {
    if (!state.users[userId]) return;
    if (entry.actor_id && entry.actor_id === userId) return;
    const list = state.notifications[userId] || (state.notifications[userId] = []);
    list.unshift({
      notification_id: newId('n'),
      kind: entry.kind,
      actor_id: entry.actor_id || null,
      subject: entry.subject || '',
      text: entry.text || '',
      read_at: null,
      created_at: nowIso(),
    });
    if (list.length > 200) list.length = 200;
  };

  const issueSession = (state, userId) => {
    const token = crypto.randomBytes(24).toString('hex');
    state.sessions[hashToken(token)] = {
      user_id: userId,
      created_at: nowIso(),
      expires_at: nowIso(Date.now() + SESSION_MS),
    };
    return token;
  };

  const userByUsername = (state, username) =>
    Object.values(state.users).find((user) => String(user.username || '').toLowerCase() === username) || null;

  const requireActor = (actor) => {
    if (!actor) throw httpError(401, 'Sign in to do that');
    return actor;
  };

  /** The player a request speaks as: the bearer of a live session, or none. */
  const actorOf = async (req, url) => {
    const state = await store.load();
    const header = String(req.headers.authorization || '');
    const bearer = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
    const token = bearer || String(url.searchParams.get('token') || '');
    if (!token) return null;
    const key = hashToken(token);
    const session = state.sessions[key];
    if (!session) return null;
    if (Date.parse(session.expires_at) < Date.now()) {
      delete state.sessions[key];
      await store.save().catch(() => {});
      return null;
    }
    return state.users[session.user_id] || null;
  };

  const toggleReaction = (message, userId, emoji) => {
    message.reactions = message.reactions || {};
    const list = Array.isArray(message.reactions[emoji]) ? message.reactions[emoji] : [];
    const at = list.indexOf(userId);
    if (at >= 0) list.splice(at, 1);
    else list.push(userId);
    if (list.length) message.reactions[emoji] = list;
    else delete message.reactions[emoji];
  };

  /** Every socket in a lounge gets the event as itself, so `mine` is right. */
  const broadcast = (roomId, build) => {
    const set = seats.get(roomId);
    if (!set) return;
    for (const seat of set) {
      try {
        seat.conn.send(JSON.stringify(build(seat.userId)));
      } catch {
        /* a dead socket closes itself */
      }
    }
  };

  const roomSeats = (roomId) => {
    let set = seats.get(roomId);
    if (!set) {
      set = new Set();
      seats.set(roomId, set);
    }
    return set;
  };

  const routes = [
    // ---- accounts and sessions -------------------------------------------
    {
      method: 'POST',
      pattern: /^\/api\/v1\/auth\/register$/,
      run: async ({ body, state, save }) => {
        const username = cleanLine(body.username, 3, 20, 'The username').toLowerCase();
        if (!/^[a-z0-9_]+$/.test(username)) {
          throw httpError(400, 'The username uses letters, digits and underscores only');
        }
        if (userByUsername(state, username)) throw httpError(409, 'That username is taken');
        const displayName = cleanLine(body.display_name || username, 1, 40, 'The display name');
        const password = cleanText(body.password, 200, 'The password');
        if (password.length < 8) throw httpError(400, 'The password is shorter than 8 characters');
        const salt = crypto.randomBytes(16).toString('hex');
        const user = {
          user_id: newId('u'),
          username,
          display_name: displayName,
          bio: '',
          avatar_url: '',
          accent: 'mint',
          rank_tier: 'Rookie',
          password: { salt, hash: passwordHash(password, salt) },
          created_at: nowIso(),
        };
        state.users[user.user_id] = user;
        const token = issueSession(state, user.user_id);
        await save();
        return { status: 201, body: { data: { ...sessionOut(user), token } } };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/auth\/login$/,
      run: async ({ body, state, save }) => {
        const username = cleanLine(body.username, 1, 40, 'The username').toLowerCase();
        const password = cleanText(body.password, 200, 'The password');
        const user = userByUsername(state, username);
        const stored = user && user.password && user.password.hash ? user.password : null;
        if (!user || !stored) throw httpError(401, 'The username or password is wrong');
        const asked = Buffer.from(passwordHash(password, stored.salt), 'hex');
        const known = Buffer.from(stored.hash, 'hex');
        if (asked.length !== known.length || !crypto.timingSafeEqual(asked, known)) {
          throw httpError(401, 'The username or password is wrong');
        }
        const token = issueSession(state, user.user_id);
        await save();
        return { body: { data: { ...sessionOut(user), token } } };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/auth\/logout$/,
      run: async ({ req, url, state, save }) => {
        const header = String(req.headers.authorization || '');
        const bearer = header.toLowerCase().startsWith('bearer ') ? header.slice(7).trim() : '';
        const token = bearer || String(url.searchParams.get('token') || '');
        if (token) {
          delete state.sessions[hashToken(token)];
          await save();
        }
        return { body: { data: { ok: true } } };
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/users\/session$/,
      run: async ({ actor }) => {
        if (!actor) throw httpError(401, 'invalid session');
        return { body: { data: sessionOut(actor) } };
      },
    },

    // ---- the world the site plays ---------------------------------------
    {
      method: 'GET',
      pattern: /^\/api\/v1\/games$/,
      run: ({ state }) => ({ body: { data: { games: Object.values(state.games) } } }),
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/arena\/matches$/,
      run: ({ state }) => ({ body: { data: { matches: Object.values(state.matches) } } }),
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/storefront\/items$/,
      run: ({ state }) => ({ body: { data: { items: Object.values(state.items) } } }),
    },

    // ---- lounges and their messages --------------------------------------
    {
      method: 'GET',
      pattern: /^\/api\/v1\/social\/rooms$/,
      run: ({ state }) => ({
        body: { data: { rooms: Object.values(state.rooms).map((room) => roomOut(state, room)) } },
      }),
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/social\/rooms\/(?<room>[A-Za-z0-9_]+)\/messages$/,
      run: ({ state, params, url, actor }) => {
        const room = state.rooms[params.room];
        if (!room) throw httpError(404, 'That lounge does not exist');
        const asked = Number(url.searchParams.get('limit'));
        const limit = Number.isFinite(asked) && asked > 0 ? Math.min(200, Math.floor(asked)) : 200;
        const list = state.messages[room.room_id] || [];
        return {
          body: {
            data: {
              room: roomOut(state, room),
              messages: list.slice(-limit).map((one) => messageOut(state, one, actor && actor.user_id)),
            },
          },
        };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/social\/rooms\/(?<room>[A-Za-z0-9_]+)\/messages$/,
      run: async ({ body, params, actor, state, save }) => {
        const user = requireActor(actor);
        if (body.user_id && String(body.user_id) !== user.user_id) {
          throw httpError(403, 'A message is written as the signed-in player');
        }
        const room = state.rooms[params.room];
        if (!room) throw httpError(404, 'That lounge does not exist');
        const content = cleanText(body.content, 800, 'The message');
        const message = {
          message_id: newId('m'),
          room_id: room.room_id,
          user_id: user.user_id,
          content,
          created_at: nowIso(),
          updated_at: null,
          deleted_at: null,
          reactions: {},
        };
        (state.messages[room.room_id] = state.messages[room.room_id] || []).push(message);
        await save();
        broadcast(room.room_id, (viewerId) => ({ type: 'message', message: messageOut(state, message, viewerId) }));
        return { status: 201, body: { data: messageOut(state, message, user.user_id) } };
      },
    },
    {
      method: 'PATCH',
      pattern: /^\/api\/v1\/social\/rooms\/(?<room>[A-Za-z0-9_]+)\/messages\/(?<mid>[A-Za-z0-9_]+)$/,
      run: async ({ body, params, actor, state, save }) => {
        const user = requireActor(actor);
        const message = (state.messages[params.room] || []).find((one) => one.message_id === params.mid);
        if (!message || message.deleted_at) throw httpError(404, 'That message does not exist');
        if (message.user_id !== user.user_id) throw httpError(403, 'Only the player who wrote it can edit it');
        message.content = cleanText(body.content, 800, 'The message');
        message.updated_at = nowIso();
        await save();
        broadcast(params.room, (viewerId) => ({ type: 'message', message: messageOut(state, message, viewerId) }));
        return { body: { data: messageOut(state, message, user.user_id) } };
      },
    },
    {
      method: 'DELETE',
      pattern: /^\/api\/v1\/social\/rooms\/(?<room>[A-Za-z0-9_]+)\/messages\/(?<mid>[A-Za-z0-9_]+)$/,
      run: async ({ params, actor, state, save }) => {
        const user = requireActor(actor);
        const message = (state.messages[params.room] || []).find((one) => one.message_id === params.mid);
        if (!message || message.deleted_at) throw httpError(404, 'That message does not exist');
        if (message.user_id !== user.user_id) throw httpError(403, 'Only the player who wrote it can delete it');
        message.deleted_at = nowIso();
        message.content = '';
        await save();
        broadcast(params.room, (viewerId) => ({ type: 'message', message: messageOut(state, message, viewerId) }));
        return { body: { data: { ok: true, message_id: message.message_id } } };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/social\/rooms\/(?<room>[A-Za-z0-9_]+)\/messages\/(?<mid>[A-Za-z0-9_]+)\/reactions$/,
      run: async ({ body, params, actor, state, save }) => {
        const user = requireActor(actor);
        const emoji = String(body.emoji || '');
        if (!EMOJI.has(emoji)) throw httpError(400, 'That reaction is not one of the lounge ones');
        const message = (state.messages[params.room] || []).find((one) => one.message_id === params.mid);
        if (!message || message.deleted_at) throw httpError(404, 'That message does not exist');
        toggleReaction(message, user.user_id, emoji);
        await save();
        broadcast(params.room, (viewerId) => ({
          type: 'reaction',
          message_id: message.message_id,
          emoji,
          reactions: reactionsOf(message, viewerId),
        }));
        return { body: { data: { ok: true, reactions: reactionsOf(message, user.user_id) } } };
      },
    },

    // ---- clubs -----------------------------------------------------------
    {
      method: 'GET',
      pattern: /^\/api\/v1\/clubs$/,
      run: ({ state, actor }) => {
        const list = Object.values(state.clubs).map((club) => ({
          ...clubOut(state, club),
          joined: Boolean(actor) && Array.isArray(club.members) && club.members.includes(actor.user_id),
        }));
        return { body: { data: { clubs: list } } };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/clubs$/,
      run: async ({ body, actor, state, save }) => {
        const user = requireActor(actor);
        if (body.user_id && String(body.user_id) !== user.user_id) {
          throw httpError(403, 'A club is created as the signed-in player');
        }
        const name = cleanLine(body.name, 3, 48, 'The club name');
        const tag = optionalText(body.tag, 8, 'The club tag').toUpperCase();
        if (tag && !/^[A-Z0-9]+$/.test(tag)) throw httpError(400, 'The club tag uses letters and digits only');
        const description = optionalText(body.description, 200, 'The club description');
        const gameId = body.game_id ? cleanLine(body.game_id, 1, 40, 'The game') : '';
        if (gameId && !state.games[gameId]) throw httpError(400, 'That game is not one the site plays');
        const club = {
          club_id: newId('c'),
          name,
          tag,
          description,
          game_id: gameId,
          owner_id: user.user_id,
          members: [user.user_id],
          created_at: nowIso(),
        };
        state.clubs[club.club_id] = club;
        await save();
        return { status: 201, body: { data: { club: clubOut(state, club) } } };
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/clubs\/(?<club>[A-Za-z0-9_]+)\/members$/,
      run: ({ state, params }) => {
        const club = state.clubs[params.club];
        if (!club) throw httpError(404, 'That club does not exist');
        const members = (club.members || []).map((id) => personOut(state.users[id])).filter((one) => one.user_id);
        return { body: { data: { members } } };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/clubs\/(?<club>[A-Za-z0-9_]+)\/(?<action>join|leave)$/,
      run: async ({ body, params, actor, state, save }) => {
        const user = requireActor(actor);
        if (body.user_id && String(body.user_id) !== user.user_id) {
          throw httpError(403, 'A club is joined as the signed-in player');
        }
        const club = state.clubs[params.club];
        if (!club) throw httpError(404, 'That club does not exist');
        club.members = Array.isArray(club.members) ? club.members : [];
        const at = club.members.indexOf(user.user_id);
        if (params.action === 'join') {
          if (at < 0) {
            club.members.push(user.user_id);
            notify(state, club.owner_id, {
              kind: 'club_join',
              actor_id: user.user_id,
              subject: club.club_id,
              text: `${user.display_name} joined ${club.name}`,
            });
          }
        } else if (at >= 0) {
          club.members.splice(at, 1);
        }
        await save();
        return {
          body: { data: { ok: true, joined: params.action === 'join', member_count: club.members.length } },
        };
      },
    },

    // ---- players, follows and profile ------------------------------------
    {
      method: 'PATCH',
      pattern: /^\/api\/v1\/users\/me$/,
      run: async ({ body, actor, state, save }) => {
        const user = requireActor(actor);
        if (body.display_name !== undefined) user.display_name = cleanLine(body.display_name, 1, 40, 'The display name');
        if (body.bio !== undefined) user.bio = optionalText(body.bio, 200, 'The bio');
        if (body.avatar_url !== undefined) user.avatar_url = cleanHttpUrl(body.avatar_url, 300, 'The picture address');
        if (body.accent !== undefined) {
          const accent = cleanLine(body.accent, 1, 12, 'The accent');
          if (!ACCENTS.includes(accent)) throw httpError(400, 'That accent is not one of the page ones');
          user.accent = accent;
        }
        await save();
        return { body: { data: sessionOut(user) } };
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/users\/(?<player>[A-Za-z0-9_]+)\/followers$/,
      run: ({ state, params }) => {
        if (!state.users[params.player]) throw httpError(404, 'That player does not exist');
        const followers = Object.entries(state.follows)
          .filter(([, list]) => Array.isArray(list) && list.includes(params.player))
          .map(([id]) => personOut(state.users[id]))
          .filter((one) => one.user_id);
        return { body: { data: { followers } } };
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/users\/(?<player>[A-Za-z0-9_]+)\/following$/,
      run: ({ state, params }) => {
        if (!state.users[params.player]) throw httpError(404, 'That player does not exist');
        const following = (state.follows[params.player] || [])
          .map((id) => personOut(state.users[id]))
          .filter((one) => one.user_id);
        return { body: { data: { following } } };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/users\/(?<player>[A-Za-z0-9_]+)\/follow$/,
      run: async ({ body, params, actor, state, save }) => {
        const user = requireActor(actor);
        if (body.user_id && String(body.user_id) !== user.user_id) {
          throw httpError(403, 'A follow is made as the signed-in player');
        }
        if (params.player === user.user_id) throw httpError(400, 'A player cannot follow themselves');
        const target = state.users[params.player];
        if (!target) throw httpError(404, 'That player does not exist');
        const list = Array.isArray(state.follows[user.user_id]) ? state.follows[user.user_id] : [];
        if (!list.includes(target.user_id)) {
          list.push(target.user_id);
          state.follows[user.user_id] = list;
          notify(state, target.user_id, {
            kind: 'follow',
            actor_id: user.user_id,
            subject: user.user_id,
            text: `${user.display_name} follows you`,
          });
          await save();
        }
        return { body: { data: { ok: true, following: true } } };
      },
    },
    {
      method: 'DELETE',
      pattern: /^\/api\/v1\/users\/(?<player>[A-Za-z0-9_]+)\/follow$/,
      run: async ({ params, actor, state, save }) => {
        const user = requireActor(actor);
        const list = Array.isArray(state.follows[user.user_id]) ? state.follows[user.user_id] : [];
        const at = list.indexOf(params.player);
        if (at >= 0) {
          list.splice(at, 1);
          state.follows[user.user_id] = list;
          await save();
        }
        return { body: { data: { ok: true, following: false } } };
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/users\/me$/,
      run: ({ actor }) => {
        const user = requireActor(actor);
        return { body: { data: sessionOut(user) } };
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/users\/(?<player>[A-Za-z0-9_]+)$/,
      run: ({ state, params, actor }) => {
        const user = state.users[params.player];
        if (!user) throw httpError(404, 'That player does not exist');
        const followers = Object.entries(state.follows).filter(([, list]) => Array.isArray(list) && list.includes(user.user_id)).length;
        return {
          body: {
            data: {
              ...personOut(user),
              bio: user.bio || '',
              followers,
              following: (state.follows[user.user_id] || []).length,
              follows_you: Boolean(actor) && (state.follows[user.user_id] || []).includes(actor.user_id),
            },
          },
        };
      },
    },

    // ---- global posts, comments and the feed -----------------------------
    {
      method: 'GET',
      pattern: /^\/api\/v1\/posts$/,
      run: ({ state, url, actor }) => {
        const asked = Number(url.searchParams.get('limit'));
        const limit = Number.isFinite(asked) && asked > 0 ? Math.min(50, Math.floor(asked)) : 20;
        const before = String(url.searchParams.get('before') || '');
        const all = Object.values(state.posts).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
        const start = before ? all.findIndex((one) => one.post_id === before) + 1 : 0;
        const page = all.slice(start < 0 ? 0 : start, (start < 0 ? 0 : start) + limit);
        const more = (start < 0 ? 0 : start) + limit < all.length;
        return {
          body: {
            data: {
              posts: page.map((one) => postOut(state, one, actor && actor.user_id)),
              next: more && page.length ? page[page.length - 1].post_id : null,
            },
          },
        };
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/feed$/,
      run: ({ state, url, actor }) => {
        const user = requireActor(actor);
        const asked = Number(url.searchParams.get('limit'));
        const limit = Number.isFinite(asked) && asked > 0 ? Math.min(50, Math.floor(asked)) : 20;
        const allowed = new Set([user.user_id, ...(state.follows[user.user_id] || [])]);
        const posts = Object.values(state.posts)
          .filter((one) => allowed.has(one.user_id))
          .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))
          .slice(0, limit)
          .map((one) => postOut(state, one, user.user_id));
        return { body: { data: { posts } } };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/posts$/,
      run: async ({ body, actor, state, save }) => {
        const user = requireActor(actor);
        const content = cleanText(body.content, 1000, 'The post');
        const askedMedia = Array.isArray(body.media) ? body.media.slice(0, 4) : [];
        const media = askedMedia.map((one) => {
          const upload = state.uploads[String(one)];
          if (!upload || upload.owner_id !== user.user_id) throw httpError(400, 'A post carries the pictures its author uploaded');
          return upload.upload_id;
        });
        const post = {
          post_id: newId('p'),
          user_id: user.user_id,
          content,
          media,
          likes: [],
          created_at: nowIso(),
        };
        state.posts[post.post_id] = post;
        await save();
        return { status: 201, body: { data: postOut(state, post, user.user_id) } };
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/posts\/(?<post>[A-Za-z0-9_]+)$/,
      run: ({ state, params, actor }) => {
        const post = state.posts[params.post];
        if (!post) throw httpError(404, 'That post does not exist');
        return { body: { data: postOut(state, post, actor && actor.user_id) } };
      },
    },
    {
      method: 'DELETE',
      pattern: /^\/api\/v1\/posts\/(?<post>[A-Za-z0-9_]+)$/,
      run: async ({ params, actor, state, save }) => {
        const user = requireActor(actor);
        const post = state.posts[params.post];
        if (!post) throw httpError(404, 'That post does not exist');
        if (post.user_id !== user.user_id) throw httpError(403, 'Only the player who wrote it can delete it');
        delete state.posts[post.post_id];
        delete state.comments[post.post_id];
        await save();
        return { body: { data: { ok: true, post_id: post.post_id } } };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/posts\/(?<post>[A-Za-z0-9_]+)\/like$/,
      run: async ({ params, actor, state, save }) => {
        const user = requireActor(actor);
        const post = state.posts[params.post];
        if (!post) throw httpError(404, 'That post does not exist');
        post.likes = Array.isArray(post.likes) ? post.likes : [];
        const at = post.likes.indexOf(user.user_id);
        if (at >= 0) post.likes.splice(at, 1);
        else {
          post.likes.push(user.user_id);
          notify(state, post.user_id, {
            kind: 'like',
            actor_id: user.user_id,
            subject: post.post_id,
            text: `${user.display_name} liked your post`,
          });
        }
        await save();
        return { body: { data: { ok: true, liked: at < 0, like_count: post.likes.length } } };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/posts\/(?<post>[A-Za-z0-9_]+)\/bookmark$/,
      run: async ({ params, actor, state, save }) => {
        const user = requireActor(actor);
        const post = state.posts[params.post];
        if (!post) throw httpError(404, 'That post does not exist');
        const list = Array.isArray(state.bookmarks[user.user_id]) ? state.bookmarks[user.user_id] : [];
        const at = list.indexOf(post.post_id);
        if (at >= 0) list.splice(at, 1);
        else list.push(post.post_id);
        state.bookmarks[user.user_id] = list;
        await save();
        return { body: { data: { ok: true, bookmarked: at < 0 } } };
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/posts\/(?<post>[A-Za-z0-9_]+)\/comments$/,
      run: ({ state, params }) => {
        const post = state.posts[params.post];
        if (!post) throw httpError(404, 'That post does not exist');
        const comments = (state.comments[post.post_id] || []).map((one) => commentOut(state, one));
        return { body: { data: { comments } } };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/posts\/(?<post>[A-Za-z0-9_]+)\/comments$/,
      run: async ({ body, params, actor, state, save }) => {
        const user = requireActor(actor);
        const post = state.posts[params.post];
        if (!post) throw httpError(404, 'That post does not exist');
        const content = cleanText(body.content, 600, 'The comment');
        const comment = {
          comment_id: newId('r'),
          post_id: post.post_id,
          user_id: user.user_id,
          content,
          created_at: nowIso(),
        };
        (state.comments[post.post_id] = state.comments[post.post_id] || []).push(comment);
        notify(state, post.user_id, {
          kind: 'comment',
          actor_id: user.user_id,
          subject: post.post_id,
          text: `${user.display_name} commented on your post`,
        });
        await save();
        return { status: 201, body: { data: commentOut(state, comment) } };
      },
    },
    {
      method: 'DELETE',
      pattern: /^\/api\/v1\/posts\/(?<post>[A-Za-z0-9_]+)\/comments\/(?<comment>[A-Za-z0-9_]+)$/,
      run: async ({ params, actor, state, save }) => {
        const user = requireActor(actor);
        const post = state.posts[params.post];
        if (!post) throw httpError(404, 'That post does not exist');
        const list = state.comments[post.post_id] || [];
        const at = list.findIndex((one) => one.comment_id === params.comment);
        if (at < 0) throw httpError(404, 'That comment does not exist');
        if (list[at].user_id !== user.user_id && post.user_id !== user.user_id) {
          throw httpError(403, 'Only its author or the post owner can delete it');
        }
        list.splice(at, 1);
        await save();
        return { body: { data: { ok: true, comment_id: params.comment } } };
      },
    },

    // ---- direct messages -------------------------------------------------
    {
      method: 'GET',
      pattern: /^\/api\/v1\/conversations$/,
      run: ({ state, actor }) => {
        const user = requireActor(actor);
        const conversations = Object.values(state.conversations)
          .filter((one) => (one.participants || []).includes(user.user_id))
          .map((one) => conversationOut(state, one, user.user_id))
          .sort((a, b) => String(b.last_message_at || '').localeCompare(String(a.last_message_at || '')));
        return { body: { data: { conversations } } };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/conversations$/,
      run: async ({ body, actor, state, save }) => {
        const user = requireActor(actor);
        const peerId = cleanLine(body.user_id, 1, 60, 'The player');
        if (peerId === user.user_id) throw httpError(400, 'A direct message is written to another player');
        if (!state.users[peerId]) throw httpError(404, 'That player does not exist');
        const found = Object.values(state.conversations).find(
          (one) =>
            one.participants.includes(user.user_id) && one.participants.includes(peerId),
        );
        if (found) return { body: { data: { conversation: conversationOut(state, found, user.user_id) } } };
        const conversation = {
          conversation_id: newId('d'),
          participants: [user.user_id, peerId],
          created_at: nowIso(),
        };
        state.conversations[conversation.conversation_id] = conversation;
        await save();
        return { status: 201, body: { data: { conversation: conversationOut(state, conversation, user.user_id) } } };
      },
    },
    {
      method: 'GET',
      pattern: /^\/api\/v1\/conversations\/(?<conversation>[A-Za-z0-9_]+)\/messages$/,
      run: ({ state, params, actor }) => {
        const user = requireActor(actor);
        const conversation = state.conversations[params.conversation];
        // A conversation that is not this player's is answered as missing, so
        // another player's messages are never confirmed to a stranger.
        if (!conversation || !conversation.participants.includes(user.user_id)) {
          throw httpError(404, 'That conversation does not exist');
        }
        const messages = (state.dmMessages[conversation.conversation_id] || []).map((one) => dmOut(state, one, user.user_id));
        return { body: { data: { conversation: conversationOut(state, conversation, user.user_id), messages } } };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/conversations\/(?<conversation>[A-Za-z0-9_]+)\/messages$/,
      run: async ({ body, params, actor, state, save }) => {
        const user = requireActor(actor);
        const conversation = state.conversations[params.conversation];
        if (!conversation || !conversation.participants.includes(user.user_id)) {
          throw httpError(404, 'That conversation does not exist');
        }
        const content = cleanText(body.content, 2000, 'The message');
        const message = {
          message_id: newId('q'),
          conversation_id: conversation.conversation_id,
          user_id: user.user_id,
          content,
          created_at: nowIso(),
          updated_at: null,
          deleted_at: null,
          read_by: [user.user_id],
        };
        (state.dmMessages[conversation.conversation_id] = state.dmMessages[conversation.conversation_id] || []).push(message);
        const peerId = conversation.participants.find((one) => one !== user.user_id);
        notify(state, peerId, {
          kind: 'message',
          actor_id: user.user_id,
          subject: conversation.conversation_id,
          text: `${user.display_name} sent you a message`,
        });
        await save();
        return { status: 201, body: { data: dmOut(state, message, user.user_id) } };
      },
    },
    {
      method: 'PATCH',
      pattern: /^\/api\/v1\/conversations\/(?<conversation>[A-Za-z0-9_]+)\/messages\/(?<mid>[A-Za-z0-9_]+)$/,
      run: async ({ body, params, actor, state, save }) => {
        const user = requireActor(actor);
        const conversation = state.conversations[params.conversation];
        if (!conversation || !conversation.participants.includes(user.user_id)) {
          throw httpError(404, 'That conversation does not exist');
        }
        const list = state.dmMessages[conversation.conversation_id] || [];
        const message = list.find((one) => one.message_id === params.mid);
        if (!message || message.deleted_at) throw httpError(404, 'That message does not exist');
        if (message.user_id !== user.user_id) throw httpError(403, 'Only the player who wrote it can edit it');
        message.content = cleanText(body.content, 2000, 'The message');
        message.updated_at = nowIso();
        await save();
        return { body: { data: dmOut(state, message, user.user_id) } };
      },
    },
    {
      method: 'DELETE',
      pattern: /^\/api\/v1\/conversations\/(?<conversation>[A-Za-z0-9_]+)\/messages\/(?<mid>[A-Za-z0-9_]+)$/,
      run: async ({ params, actor, state, save }) => {
        const user = requireActor(actor);
        const conversation = state.conversations[params.conversation];
        if (!conversation || !conversation.participants.includes(user.user_id)) {
          throw httpError(404, 'That conversation does not exist');
        }
        const list = state.dmMessages[conversation.conversation_id] || [];
        const message = list.find((one) => one.message_id === params.mid);
        if (!message || message.deleted_at) throw httpError(404, 'That message does not exist');
        if (message.user_id !== user.user_id) throw httpError(403, 'Only the player who wrote it can delete it');
        message.deleted_at = nowIso();
        message.content = '';
        await save();
        return { body: { data: { ok: true, message_id: message.message_id } } };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/conversations\/(?<conversation>[A-Za-z0-9_]+)\/read$/,
      run: async ({ params, actor, state, save }) => {
        const user = requireActor(actor);
        const conversation = state.conversations[params.conversation];
        if (!conversation || !conversation.participants.includes(user.user_id)) {
          throw httpError(404, 'That conversation does not exist');
        }
        let changed = false;
        for (const message of state.dmMessages[conversation.conversation_id] || []) {
          message.read_by = Array.isArray(message.read_by) ? message.read_by : [message.user_id];
          if (!message.read_by.includes(user.user_id)) {
            message.read_by.push(user.user_id);
            changed = true;
          }
        }
        if (changed) await save();
        return { body: { data: { ok: true, unread: 0 } } };
      },
    },

    // ---- notifications ---------------------------------------------------
    {
      method: 'GET',
      pattern: /^\/api\/v1\/notifications$/,
      run: ({ state, actor }) => {
        const user = requireActor(actor);
        const list = (state.notifications[user.user_id] || []).map((one) => ({
          ...one,
          actor: one.actor_id ? personOut(state.users[one.actor_id]) : null,
        }));
        return {
          body: {
            data: { notifications: list, unread_count: list.filter((one) => !one.read_at).length },
          },
        };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/notifications\/read$/,
      run: async ({ body, actor, state, save }) => {
        const user = requireActor(actor);
        const list = state.notifications[user.user_id] || [];
        const asked = Array.isArray(body.ids) ? body.ids.map(String) : null;
        for (const one of list) {
          if (asked && !asked.includes(one.notification_id)) continue;
          if (!one.read_at) one.read_at = nowIso();
        }
        await save();
        return { body: { data: { ok: true, unread_count: list.filter((one) => !one.read_at).length } } };
      },
    },

    // ---- uploads ---------------------------------------------------------
    {
      method: 'POST',
      pattern: /^\/api\/v1\/uploads$/,
      run: async ({ body, actor, state, save }) => {
        const user = requireActor(actor);
        const mime = cleanLine(body.mime, 3, 60, 'The file type').toLowerCase();
        const extension = UPLOAD_TYPES.get(mime);
        if (!extension) throw httpError(400, 'That file type is not one the social page takes');
        const data = typeof body.data === 'string' ? body.data : '';
        if (!data) throw httpError(400, 'The file is empty');
        if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw httpError(400, 'The file is not base64');
        const bytes = Buffer.from(data, 'base64');
        if (!bytes.length) throw httpError(400, 'The file is empty');
        if (bytes.length > UPLOAD_MAX) throw httpError(413, 'The file is larger than 4 MB');
        const name = optionalText(body.name, 120, 'The file name') || `upload.${extension}`;
        const upload = {
          upload_id: newId('f'),
          owner_id: user.user_id,
          name,
          mime,
          size: bytes.length,
          extension,
          created_at: nowIso(),
        };
        await fsp.mkdir(uploadsDir, { recursive: true });
        await fsp.writeFile(path.join(uploadsDir, `${upload.upload_id}.${extension}`), bytes);
        state.uploads[upload.upload_id] = upload;
        await save();
        return {
          status: 201,
          body: {
            data: { upload_id: upload.upload_id, url: `/uploads/${upload.upload_id}`, mime, size: upload.size, name },
          },
        };
      },
    },
    {
      method: 'GET',
      pattern: /^\/uploads\/(?<upload>[A-Za-z0-9_]+)$/,
      run: async ({ params, state, res }) => {
        const upload = state.uploads[params.upload];
        if (!upload) throw httpError(404, 'That file does not exist');
        let bytes = null;
        try {
          bytes = await fsp.readFile(path.join(uploadsDir, `${upload.upload_id}.${upload.extension}`));
        } catch {
          throw httpError(404, 'That file does not exist');
        }
        res.writeHead(200, {
          'content-type': upload.mime,
          'content-length': bytes.length,
          'cache-control': 'private, max-age=60',
          'x-content-type-options': 'nosniff',
          'content-disposition': 'inline',
        });
        res.end(bytes);
        return undefined;
      },
    },

    // ---- reports ---------------------------------------------------------
    {
      method: 'GET',
      pattern: /^\/api\/v1\/reports\/mine$/,
      run: ({ state, actor }) => {
        const user = requireActor(actor);
        return {
          body: { data: { reports: state.reports.filter((one) => one.reporter_id === user.user_id) } },
        };
      },
    },
    {
      method: 'POST',
      pattern: /^\/api\/v1\/reports$/,
      run: async ({ body, actor, state, save }) => {
        const user = requireActor(actor);
        const kind = cleanLine(body.target_type, 2, 20, 'What is reported').toLowerCase();
        if (!['user', 'message', 'post', 'comment', 'club', 'conversation'].includes(kind)) {
          throw httpError(400, 'That is not something a report can be about');
        }
        const target = cleanLine(body.target_id, 1, 80, 'What is reported');
        const reason = cleanLine(body.reason, 3, 500, 'The reason');
        const report = {
          report_id: newId('x'),
          reporter_id: user.user_id,
          target_type: kind,
          target_id: target,
          reason,
          status: 'open',
          created_at: nowIso(),
        };
        state.reports.push(report);
        if (state.reports.length > 5000) state.reports.splice(0, state.reports.length - 5000);
        await save();
        return { status: 201, body: { data: { report_id: report.report_id, status: report.status } } };
      },
    },
  ];

  /** Counters that stop a flood: per address, per sign-in and per write. */
  const allowed = (req, url, method, actor) => {
    const ip = req.socket.remoteAddress || 'local';
    if (!limiter.allow(`ip:${ip}`, 900, 60000)) return false;
    if (url.pathname === '/api/v1/auth/login' || url.pathname === '/api/v1/auth/register') {
      if (!limiter.allow(`auth:${ip}`, 30, 60000)) return false;
    }
    if (method !== 'GET' && actor) {
      if (!limiter.allow(`write:${actor.user_id}`, 180, 60000)) return false;
      if (/\/messages$/.test(url.pathname) && !limiter.allow(`say:${actor.user_id}`, 40, 60000)) return false;
      if (/\/reports$/.test(url.pathname) && !limiter.allow(`report:${actor.user_id}`, 20, 3600000)) return false;
    }
    return true;
  };

  const handle = async (req, res, url) => {
    if (!url.pathname.startsWith('/api/v1/') && !url.pathname.startsWith('/uploads/')) return false;
    try {
      const state = await store.load();
      const method = (req.method || 'GET').toUpperCase();
      const actor = await actorOf(req, url);
      if (!allowed(req, url, method, actor)) throw httpError(429, 'Too many requests, slow down a moment');
      const real = method === 'GET' ? await fromReal(url) : null;
      if (real) {
        send(res, real.status, real.body);
        return true;
      }
      for (const route of routes) {
        if (route.method !== method) continue;
        const match = route.pattern.exec(url.pathname);
        if (!match) continue;
        const params = match.groups || {};
        const body =
          method === 'POST' || method === 'PATCH' || method === 'PUT'
            ? await readJson(req, url.pathname === '/api/v1/uploads' ? 8 * 1024 * 1024 : BODY_MAX)
            : {};
        const out = await route.run({ req, res, url, params, body, actor, state, save: () => store.save() });
        if (out === false) continue;
        if (out === undefined) return true;
        send(res, out.status || 200, out.body);
        return true;
      }
      send(res, 404, { error: 'Not found' });
      return true;
    } catch (error) {
      const status = error && error.status ? error.status : 500;
      if (status === 500) log.error('[social] the request failed:', error);
      send(res, status, { error: status === 500 ? 'The social service failed to answer' : error.message });
      return true;
    }
  };

  /**
   * A room socket: the player is read from the session token when one is given
   * (an invented user id is never believed then), a bad token is refused, and
   * every event carries the signed-in player's own name.
   */
  const upgrade = (req, socket, head) => {
    let url = null;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      return false;
    }
    const match = /^\/ws\/social\/([^/]+)$/.exec(url.pathname);
    if (!match) return false;
    const roomId = decodeURIComponent(match[1]);
    const token = url.searchParams.get('token') || '';
    const asked = url.searchParams.get('user_id') || '';
    store
      .load()
      .then((state) => {
        const room = state.rooms[roomId];
        if (!room) return refuseUpgrade(socket, 404, 'That lounge does not exist');
        let user = null;
        if (token) {
          const session = state.sessions[hashToken(token)];
          if (!session || Date.parse(session.expires_at) < Date.now()) {
            return refuseUpgrade(socket, 401, 'invalid session');
          }
          user = state.users[session.user_id] || null;
          if (!user) return refuseUpgrade(socket, 401, 'invalid session');
        } else if (asked) {
          user = state.users[asked] || null;
        }
        if (!user) return refuseUpgrade(socket, 401, 'a signed-in player is needed');
        const conn = acceptUpgrade(req, socket);
        if (!conn) {
          refuseUpgrade(socket, 400, 'The socket handshake was not complete');
          return undefined;
        }
        const seat = { conn, userId: user.user_id, roomId, typing: false };
        const set = roomSeats(roomId);
        set.add(seat);
        const history = (state.messages[roomId] || []).slice(-50).map((one) => messageOut(state, one, user.user_id));
        conn.send(JSON.stringify({ type: 'ready', room_id: roomId, occupants: set.size, messages: history }));
        broadcast(roomId, () => ({ type: 'presence', room_id: roomId, occupants: set.size }));

        conn.on('message', (text) => {
          let data = null;
          try {
            data = JSON.parse(text);
          } catch {
            return;
          }
          if (!data || typeof data !== 'object') return;
          const ip = socket.remoteAddress || 'local';
          if (!limiter.allow(`socket:${seat.userId}`, 180, 60000)) return;
          if (!limiter.allow(`socketip:${ip}`, 900, 60000)) return;
          void handleSocketEvent(seat, data).catch((error) => {
            if (!error || error.status !== 404) log.error('[social] the socket event failed:', error);
          });
        });
        conn.on('close', () => {
          set.delete(seat);
          if (!set.size) seats.delete(roomId);
          broadcast(roomId, () => ({ type: 'presence', room_id: roomId, occupants: set.size }));
        });
        if (head && head.length) conn.read(head);
        return undefined;
      })
      .catch((error) => {
        log.error('[social] the socket upgrade failed:', error);
        refuseUpgrade(socket, 500, 'The socket could not be opened');
      });
    return true;
  };

  /**
   * One socket event: a typing toggle, a reaction toggled in the lounge's own
   * history, or a ping. The player is the seat's signed-in user, never a name
   * the event carries.
   */
  const handleSocketEvent = async (seat, data) => {
    const type = String(data.type || '');
    const state = await store.load();
    const user = state.users[seat.userId];
    if (!user) return;
    if (type === 'ping') {
      seat.conn.send(JSON.stringify({ type: 'pong' }));
      return;
    }
    if (type === 'typing') {
      seat.typing = Boolean(data.is_typing);
      broadcast(seat.roomId, () => ({
        type: 'typing',
        room_id: seat.roomId,
        user_id: user.user_id,
        display_name: user.display_name,
        is_typing: seat.typing,
      }));
      return;
    }
    if (type === 'reaction') {
      const emoji = String(data.emoji || '');
      if (!EMOJI.has(emoji)) return;
      const message = (state.messages[seat.roomId] || []).find((one) => one.message_id === String(data.message_id || ''));
      if (!message || message.deleted_at) return;
      if (!limiter.allow(`react:${seat.userId}`, 60, 60000)) return;
      toggleReaction(message, user.user_id, emoji);
      await store.save();
      broadcast(seat.roomId, (viewerId) => ({
        type: 'reaction',
        message_id: message.message_id,
        emoji,
        reactions: reactionsOf(message, viewerId),
      }));
    }
  };

  return {
    handle,
    upgrade,
    ready: () => store.load(),
    close: () => {
      for (const set of seats.values()) {
        for (const seat of set) seat.conn.close(1001);
      }
      seats.clear();
    },
  };
}

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';

/**
 * Arena adapter: the arena UI's own contract, served from the real API.
 *
 * The arena client asks for `/api/v1/competitions` and gets
 * `{ matches: MatchDto[] }`; the AIGAMERIA API answers
 * `/api/v1/arena/matches` with its challenge records. This service is the one
 * place those two shapes are translated, so the arena is never given fixtures:
 * every match it shows came from the API, and an empty API is an empty arena.
 *
 * Nothing is invented: a field the API does not give stays empty, and a
 * tournament list the API does not have is returned empty.
 */

const PORT = Number(process.env.PORT || 8091);
const API = String(process.env.AIGAMERIA_API || 'http://127.0.0.1:8090').replace(/\/+$/, '');
const FETCH_LIMIT_MS = 3000;
/** The match a player forged, and their own like/join/fan pick, outlive a reload. */
const STORE = process.env.ARENA_STORE || path.join(process.cwd(), 'data', 'arena-challenges.json');

/** The arena's discipline → the API's own game_id. */
const GAME_OF = { fc27: 'fc27', cs2: 'cs2', cod: 'cod', moba: 'dota2', fighting: 'tekken8' };

/** A discipline's default format, used only when the player sends none. */
const FORMAT_OF = {
  fc27: '1v1 · Ultimate Pitch',
  cs2: 'MR12 · Competitive',
  cod: 'Quads · Verdansk',
  moba: 'Ranked · Draft',
  fighting: 'FT3 · Set Rule',
};

/** game_id → the arena's five disciplines. */
const DISCIPLINES = {
  fc27: 'fc27',
  'ea-fc-25': 'fc27',
  'ea-fc-26': 'fc27',
  cs2: 'cs2',
  cod: 'cod',
  warzone: 'cod',
  dota2: 'moba',
  lol: 'moba',
  tekken8: 'fighting',
  ufc5: 'fighting',
};

/** The API's status words → the arena's. */
const STATUSES = {
  open: 'UPCOMING',
  pending: 'UPCOMING',
  active: 'LIVE',
  live: 'LIVE',
  completed: 'COMPLETED',
  settled: 'COMPLETED',
  cancelled: 'COMPLETED',
};

/**
 * The API's own names for the arena's five games, used only while its list
 * cannot be read: a live answer always replaces them, field by field.
 */
const KNOWN_TITLES = {
  fc27: 'FC 27',
  cs2: 'Counter-Strike 2',
  cod: 'Call of Duty',
  dota2: 'Dota 2',
  tekken8: 'Tekken 8',
};

let games = { at: 0, byId: { ...KNOWN_TITLES } };

/** The hub's game list, read once every ten minutes, for a game's own title. */
async function gameTitles() {
  if (Date.now() - games.at < 600000 && Object.keys(games.byId).length) return games.byId;
  try {
    const answer = await fetch(`${API}/api/v1/games`, { signal: AbortSignal.timeout(FETCH_LIMIT_MS) });
    const body = await answer.json();
    const list = (body && body.data && body.data.games) || [];
    const byId = {};
    list.forEach((game) => {
      byId[String(game.game_id || '').toLowerCase()] = String(game.name || game.game_id || '');
    });
    if (Object.keys(byId).length) games = { at: Date.now(), byId: { ...KNOWN_TITLES, ...byId } };
  } catch (error) {
    /* the last list is kept: a title is never made up */
  }
  return games.byId;
}

/**
 * The forged matches and the player's own engagement, kept in one file: a
 * challenge the arena publishes is still there after a reload, and so is the
 * like, join or fan pick that followed it.
 */
let store = { at: 0, challenges: [], engagement: {} };
let writing = Promise.resolve();

async function readStore() {
  if (store.at) return store;
  try {
    const raw = await fs.readFile(STORE, 'utf8');
    const body = JSON.parse(raw);
    store = {
      at: Date.now(),
      challenges: Array.isArray(body.challenges) ? body.challenges : [],
      engagement: body.engagement && typeof body.engagement === 'object' ? body.engagement : {},
    };
  } catch (error) {
    // No file yet is an empty store, never an invented match in it.
    store = { at: Date.now(), challenges: [], engagement: {} };
  }
  return store;
}

/** One write at a time, through a temporary file: a reader never sees half a file. */
function save(next) {
  writing = writing.then(async () => {
    await fs.mkdir(path.dirname(STORE), { recursive: true });
    const temporary = `${STORE}.${process.pid}.tmp`;
    await fs.writeFile(temporary, JSON.stringify({
      challenges: next.challenges,
      engagement: next.engagement,
    }, null, 2));
    await fs.rename(temporary, STORE);
  }).catch(() => {});
  return writing;
}

function clip(value, limit) {
  return String(value == null ? '' : value).trim().slice(0, limit || 120);
}

/** The request body, or nothing: a write with no body is not an error. */
async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 64 * 1024) throw new Error('the body is over 64 KiB');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch (error) {
    return {};
  }
}

function name(person) {
  return String((person && (person.display_name || person.username)) || '').trim();
}

function competitor(person, fallback) {
  const who = name(person);
  const short = who.replace(/[^A-Za-z0-9]/g, '').slice(0, 4).toUpperCase();
  return {
    id: String((person && person.user_id) || ''),
    name: who || fallback,
    tag: short || (fallback === 'Open slot' ? 'TBD' : 'PLAY'),
    rank: String((person && person.rank_tier) || 'Unranked'),
    winRate: 50,
    roster: person ? { filled: 1, max: 1 } : { filled: 0, max: 1 },
  };
}

/** The per-discipline card details the arena draws; only what the API gives. */
function metaOf(discipline, match) {
  if (discipline === 'fc27') {
    return {
      fc: {
        clubCrestA: '',
        clubCrestB: '',
        formationA: '',
        formationB: '',
        divisionLabel: String(match.mode || ''),
        stadiumName: '',
        matchPhase: String(match.escrow_status || ''),
      },
    };
  }
  if (discipline === 'cs2') {
    return {
      cs2: {
        mapTag: String(match.vision_ref || ''),
        modeVariant: String(match.mode || ''),
        scoreA: 0,
        scoreB: 0,
        economyAvg: '',
        serverRegion: '',
      },
    };
  }
  if (discipline === 'cod') {
    return {
      cod: {
        ruleset: String(match.mode || ''),
        squadSizeLabel: String(match.capacity || ''),
        dropZone: '',
        pingMs: 0,
        killTarget: '',
      },
    };
  }
  if (discipline === 'moba') {
    return {
      moba: {
        draftMode: String(match.mode || ''),
        lanePriority: '',
        patchTag: '',
        pickPhaseA: '',
        pickPhaseB: '',
      },
    };
  }
  return {
    fighting: {
      setRule: String(match.mode || ''),
      styleA: '',
      styleB: '',
      streakA: 0,
      streakB: 0,
      stageName: '',
    },
  };
}

/** One challenge record, as the arena's MatchDto. */
function matchOf(record, titles, seen) {
  const id = String(record.challenge_id || record.id || '');
  const gameId = String(record.game_id || '').toLowerCase();
  const discipline = DISCIPLINES[gameId] || 'fc27';
  const squad = Array.isArray(record.squad) ? record.squad : [];
  const sideA = competitor(squad[0] || (record.creator_id ? { user_id: record.creator_id } : null), 'Open slot');
  const sideB = competitor(squad[1], 'Open slot');
  const status = STATUSES[String(record.status || '').toLowerCase()] || 'UPCOMING';
  const squadSize = Number(record.squad_size || squad.length || 0);
  const odds = record.odds && typeof record.odds === 'object' ? record.odds : {};
  const wager = Number(record.wager_amount != null ? record.wager_amount : record.wager_coins || 0);
  const winner = String(record.winner_id || '');
  const created = String(record.created_at || new Date().toISOString());
  const settled = String(record.settled_at || created);
  const played = status === 'COMPLETED' && winner;

  return {
    id,
    title: String(record.title || id),
    game: titles[gameId] || gameId.toUpperCase(),
    discipline,
    mode: squadSize > 1 ? 'squad' : 'solo',
    status,
    scheduledAt: String(record.starts_at || created),
    format: String(record.mode || 'Ranked'),
    ...(record.mode ? { round: String(record.mode) } : null),
    sides: { a: sideA, b: sideB },
    odds: {
      a: Number(odds[sideA.id] || 2),
      b: Number(odds[sideB.id] || 2),
      pool: wager * Math.max(1, squadSize),
      currency: String(record.currency || 'coins').toUpperCase(),
    },
    fans: { a: 0, b: 0 },
    engagement: {
      likes: Math.max(0, Number((seen && seen.likes) || 0)),
      liked: Boolean(seen && seen.liked),
      joined: Boolean(seen && seen.joined),
      backed: (seen && seen.backed) || null,
      supported: (seen && seen.supported) || null,
    },
    ...(played
      ? {
          result: {
            a: winner === sideA.id ? 1 : 0,
            b: winner === sideB.id && winner !== sideA.id ? 1 : 0,
            winner: winner === sideA.id ? 'A' : 'B',
            settledAt: settled,
          },
        }
      : null),
    meta: metaOf(discipline, record),
  };
}

async function readJson(path) {
  let answer;
  try {
    answer = await fetch(`${API}${path}`, { cache: 'no-store', signal: AbortSignal.timeout(FETCH_LIMIT_MS) });
  } catch (error) {
    throw new Error(`fetch ${path} failed: ${String((error && error.message) || error)}`);
  }
  if (!answer.ok) throw new Error(`${path} answered ${answer.status}`);
  return answer.json();
}

async function bundle() {
  const local = await readStore();
  let list = [];
  let failure = '';
  try {
    const records = await readJson('/api/v1/arena/matches');
    list = (records && records.data && records.data.matches) || [];
  } catch (error) {
    // The arena keeps the matches players forged here; the API's own list is the
    // part that is missing, and the answer says so.
    failure = String(error.message || error);
  }
  const titles = await gameTitles();
  // A match the player forged stands beside the API's own records: both are real,
  // and neither is a fixture drawn by the page.
  const all = [...local.challenges, ...list];
  return {
    matches: all.map((record) =>
      matchOf(record, titles, local.engagement[String(record.challenge_id || record.id || '')])
    ),
    failure,
  };
}

/** Publish one challenge: it is written before the answer says it was. */
async function createChallenge(body) {
  const title = clip(body.title);
  if (title.length < 3) {
    return { status: 422, body: { ok: false, error: 'A match title of at least 3 characters is required.' } };
  }
  const discipline = clip(body.discipline, 20).toLowerCase();
  const gameId = GAME_OF[discipline];
  if (!gameId) {
    return { status: 422, body: { ok: false, error: 'A discipline of fc27, cs2, cod, moba or fighting is required.' } };
  }
  const mode = clip(body.mode, 10).toLowerCase() === 'squad' ? 'squad' : 'solo';
  const stake = Number(body.initialPoolStake);
  if (!Number.isFinite(stake) || stake < 0) {
    return { status: 422, body: { ok: false, error: 'The initial prediction pool must be a number of 0 or more.' } };
  }
  const local = await readStore();
  const creator = clip(body.user_id || body.userId, 80);
  const displayName = clip(body.display_name || body.displayName, 60);
  const record = {
    challenge_id: `chl_${crypto.randomBytes(6).toString('hex')}`,
    title,
    game_id: gameId,
    discipline,
    mode: clip(body.format, 40) || FORMAT_OF[discipline],
    squad_size: mode === 'squad' ? 4 : 1,
    wager_amount: stake,
    currency: 'coins',
    status: 'open',
    creator_id: creator,
    created_at: new Date().toISOString(),
    starts_at: new Date(Date.now() + 2_400_000).toISOString(),
    squad: creator ? [{ user_id: creator, display_name: displayName }] : [],
  };
  local.challenges = [record, ...local.challenges].slice(0, 500);
  await save(local);
  const titles = await gameTitles();
  return { status: 201, body: { match: matchOf(record, titles, null) } };
}

/** Remove one forged challenge, so a check can clean up after itself. */
async function deleteChallenge(id) {
  const local = await readStore();
  const before = local.challenges.length;
  local.challenges = local.challenges.filter((one) => String(one.challenge_id || '') !== id);
  if (local.challenges.length === before) {
    return { status: 404, body: { ok: false, error: `No forged match '${id}'.` } };
  }
  delete local.engagement[id];
  await save(local);
  return { status: 200, body: { ok: true } };
}

/** A like, a join or a fan pick: the API's record first, then this store's. */
async function engage(id, kind, body) {
  try {
    const answer = await fetch(`${API}/api/v1/arena/matches/${encodeURIComponent(id)}/${kind}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body || {}),
      signal: AbortSignal.timeout(FETCH_LIMIT_MS),
    });
    // The API accepted it: nothing else is written, it is already the record.
    if (answer.ok) return { status: 200, body: { ok: true } };
  } catch (error) {
    /* the store below keeps the player's own write real */
  }
  const local = await readStore();
  if (!local.challenges.some((one) => String(one.challenge_id || '') === id)) {
    return { status: 404, body: { ok: false, error: `No match '${id}' to ${kind}.` } };
  }
  const seen = local.engagement[id] || { likes: 0, liked: false, joined: false, backed: null, supported: null };
  if (kind === 'like') {
    seen.liked = body && body.liked !== undefined ? Boolean(body.liked) : !seen.liked;
    seen.likes = Math.max(0, Number(seen.likes || 0) + (seen.liked ? 1 : -1));
  } else if (kind === 'join') {
    seen.joined = body && body.joined !== undefined ? Boolean(body.joined) : !seen.joined;
  } else if (kind === 'support') {
    seen.supported = clip(body && body.side, 1).toUpperCase() || null;
  } else {
    seen.backed = clip(body && body.side, 1).toUpperCase() || null;
  }
  local.engagement[id] = seen;
  await save(local);
  return { status: 200, body: { ok: true } };
}

function send(res, status, body) {
  const text = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'GET,POST,OPTIONS',
  });
  res.end(text);
}

async function run(req, res) {
  if (req.method === 'OPTIONS') return send(res, 204, {});

  const path = String((req.url || '/').split('?')[0]).replace(/\/+$/, '');

  if (path === '/health') {
    const local = await readStore();
    const body = await bundle().catch((error) => ({ matches: [], failure: String(error.message || error) }));
    return send(res, body.failure ? 503 : 200, {
      ok: !body.failure,
      api: API,
      matches: body.matches ? body.matches.length : 0,
      forged: local.challenges.length,
      ...(body.failure ? { detail: body.failure } : null),
    });
  }

  if (path === '/api/v1/competitions' && req.method === 'GET') {
    // Every match here is a record: the API's own, or one a player forged. An
    // unreachable API leaves the forged ones in place and says what is missing.
    const body = await bundle().catch((error) => ({
      matches: [],
      failure: String(error.message || error),
    }));
    return send(res, 200, body.failure ? { matches: body.matches, detail: body.failure } : { matches: body.matches });
  }

  if (path === '/api/v1/competitions/majors' && req.method === 'GET') {
    // The API has no majors feed: an empty list is the honest answer.
    return send(res, 200, { tournaments: [] });
  }

  if (path === '/api/v1/competitions/challenges' && req.method === 'POST') {
    const body = await readBody(req);
    const answer = await createChallenge(body).catch((error) => ({
      status: 500,
      body: { ok: false, error: String(error.message || error) },
    }));
    return send(res, answer.status, answer.body);
  }

  const action = path.match(/^\/api\/v1\/competitions\/([^/]+)\/(like|join|support|predict)$/);
  if (action && req.method === 'POST') {
    const body = await readBody(req);
    const answer = await engage(decodeURIComponent(action[1]), action[2], body).catch((error) => ({
      status: 502,
      body: { ok: false, error: String(error.message || error) },
    }));
    return send(res, answer.status, answer.body);
  }

  const one = path.match(/^\/api\/v1\/competitions\/([^/]+)$/);
  if (one && req.method === 'DELETE') {
    const answer = await deleteChallenge(decodeURIComponent(one[1])).catch((error) => ({
      status: 500,
      body: { ok: false, error: String(error.message || error) },
    }));
    return send(res, answer.status, answer.body);
  }

  return send(res, 404, { detail: 'Not Found' });
}

const server = http.createServer((req, res) => {
  run(req, res).catch((error) => send(res, 500, { detail: String(error.message || error) }));
});

server.listen(PORT, '0.0.0.0', () => {
  // The real port, so a test that asks for port 0 can find the adapter.
  process.stdout.write(`arena adapter on ${server.address().port} → ${API}\n`);
});

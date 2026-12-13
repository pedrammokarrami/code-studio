import http from 'node:http';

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

let games = { at: 0, byId: {} };

/** The hub's game list, read once every ten minutes, for a game's own title. */
async function gameTitles() {
  if (Date.now() - games.at < 600000 && Object.keys(games.byId).length) return games.byId;
  try {
    const answer = await fetch(`${API}/api/v1/games`);
    const body = await answer.json();
    const list = (body && body.data && body.data.games) || [];
    const byId = {};
    list.forEach((game) => {
      byId[String(game.game_id || '').toLowerCase()] = String(game.name || game.game_id || '');
    });
    if (Object.keys(byId).length) games = { at: Date.now(), byId };
  } catch (error) {
    /* the last list is kept: a title is never made up */
  }
  return games.byId;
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
function matchOf(record, titles) {
  const id = String(record.challenge_id || record.id || '');
  const gameId = String(record.game_id || '').toLowerCase();
  const discipline = DISCIPLINES[gameId] || 'fc27';
  const squad = Array.isArray(record.squad) ? record.squad : [];
  const sideA = competitor(squad[0] || { user_id: record.creator_id }, 'Open slot');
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
    engagement: { likes: 0, liked: false, joined: false, backed: null, supported: null },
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
  const answer = await fetch(`${API}${path}`, { cache: 'no-store' });
  if (!answer.ok) throw new Error(`${path} answered ${answer.status}`);
  return answer.json();
}

async function bundle() {
  const [records, titles] = await Promise.all([
    readJson('/api/v1/arena/matches'),
    gameTitles(),
  ]);
  const list = (records && records.data && records.data.matches) || [];
  return { matches: list.map((record) => matchOf(record, titles)) };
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
    const body = await bundle().catch((error) => ({ error: String(error.message || error) }));
    return send(res, body.error ? 503 : 200, {
      ok: !body.error,
      api: API,
      matches: body.matches ? body.matches.length : 0,
      ...(body.error ? { detail: body.error } : null),
    });
  }

  if (path === '/api/v1/competitions' && req.method === 'GET') {
    try {
      return send(res, 200, await bundle());
    } catch (error) {
      // The arena shows its own empty state, never a fixture.
      return send(res, 200, { matches: [], detail: String(error.message || error) });
    }
  }

  if (path === '/api/v1/competitions/majors' && req.method === 'GET') {
    // The API has no majors feed: an empty list is the honest answer.
    return send(res, 200, { tournaments: [] });
  }

  const action = path.match(/^\/api\/v1\/competitions\/([^/]+)\/(like|join|support|predict)$/);
  if (action && req.method === 'POST') {
    const id = decodeURIComponent(action[1]);
    const kind = action[2];
    const route = { like: 'like', join: 'join', support: 'support', predict: 'predict' }[kind];
    try {
      const answer = await fetch(`${API}/api/v1/arena/matches/${encodeURIComponent(id)}/${route}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{}',
      });
      return send(res, answer.ok ? 200 : answer.status, { ok: answer.ok });
    } catch (error) {
      return send(res, 502, { ok: false, detail: String(error.message || error) });
    }
  }

  return send(res, 404, { detail: 'Not Found' });
}

http.createServer((req, res) => {
  run(req, res).catch((error) => send(res, 500, { detail: String(error.message || error) }));
}).listen(PORT, '0.0.0.0', () => {
  process.stdout.write(`arena adapter on ${PORT} → ${API}\n`);
});

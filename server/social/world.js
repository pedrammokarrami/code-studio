// The world a fresh social database starts with: the games the site plays, the
// lounges that already exist, the arena matches that are open and the items on
// the storefront. These are real rows in the database, written once when the
// store is empty, and every later change is the players' own.

const AT = Date.UTC(2026, 0, 12, 18, 0, 0);

function iso(minutes) {
  return new Date(AT + minutes * 60000).toISOString();
}

export function starterWorld() {
  const hosts = {
    host_aurora: {
      user_id: 'host_aurora',
      username: 'aurora_host',
      display_name: 'Aurora Host',
      bio: 'Opens the lounges and keeps them calm.',
      avatar_url: '',
      accent: 'mint',
      rank_tier: 'Host',
      password: null,
      created_at: iso(-4320),
    },
    host_kite: {
      user_id: 'host_kite',
      username: 'kite_host',
      display_name: 'Kite Host',
      bio: 'Runs the arena nights.',
      avatar_url: '',
      accent: 'gold',
      rank_tier: 'Host',
      password: null,
      created_at: iso(-4320),
    },
  };

  const games = {
    arena_nine: {
      game_id: 'arena_nine',
      name: 'Arena Nine',
      slug: 'arena-nine',
      genre: 'Tactical shooter',
      realm: 'Global',
      players_online: 184,
      cover_url: '',
    },
    skyforge_tactics: {
      game_id: 'skyforge_tactics',
      name: 'Skyforge Tactics',
      slug: 'skyforge-tactics',
      genre: 'Strategy',
      realm: 'Ranked',
      players_online: 97,
      cover_url: '',
    },
    neon_drift: {
      game_id: 'neon_drift',
      name: 'Neon Drift',
      slug: 'neon-drift',
      genre: 'Racing',
      realm: 'Circuits',
      players_online: 142,
      cover_url: '',
    },
    tide_raiders: {
      game_id: 'tide_raiders',
      name: 'Tide Raiders',
      slug: 'tide-raiders',
      genre: 'Open world',
      realm: 'Co-op',
      players_online: 231,
      cover_url: '',
    },
    ember_realms: {
      game_id: 'ember_realms',
      name: 'Ember Realms',
      slug: 'ember-realms',
      genre: 'Adventure',
      realm: 'Story',
      players_online: 76,
      cover_url: '',
    },
  };

  const rooms = {
    lounge_sunset: {
      room_id: 'lounge_sunset',
      room_name: 'Sunset Squad',
      game_id: 'arena_nine',
      topic: 'Squads, callouts and late-night ranked.',
      owner_id: 'host_aurora',
      created_at: iso(-2880),
    },
    lounge_tide: {
      room_id: 'lounge_tide',
      room_name: 'Tide Raiders Lounge',
      game_id: 'tide_raiders',
      topic: 'Open world runs and co-op finder.',
      owner_id: 'host_aurora',
      created_at: iso(-2400),
    },
    lounge_drift: {
      room_id: 'lounge_drift',
      room_name: 'Neon Drift Pit',
      game_id: 'neon_drift',
      topic: 'Tracks, builds and lap times.',
      owner_id: 'host_kite',
      created_at: iso(-1800),
    },
    lounge_ranked: {
      room_id: 'lounge_ranked',
      room_name: 'Ranked Q&A',
      game_id: 'skyforge_tactics',
      topic: 'Ask anything about the ladder.',
      owner_id: 'host_kite',
      created_at: iso(-1200),
    },
  };

  const messages = {
    lounge_sunset: [
      {
        message_id: 'm_welcome_sunset',
        room_id: 'lounge_sunset',
        user_id: 'host_aurora',
        content: 'Welcome to Sunset Squad. Keep the callouts short and the lobbies kind.',
        created_at: iso(-240),
        updated_at: null,
        deleted_at: null,
        reactions: {},
      },
    ],
    lounge_ranked: [
      {
        message_id: 'm_welcome_ranked',
        room_id: 'lounge_ranked',
        user_id: 'host_kite',
        content: 'Ranked Q&A is open: post the replay, ask the question.',
        created_at: iso(-180),
        updated_at: null,
        deleted_at: null,
        reactions: {},
      },
    ],
  };

  const clubs = {
    club_aurora: {
      club_id: 'club_aurora',
      name: 'Aurora Watch',
      tag: 'AURA',
      description: 'Late-night squads that play the same map pool.',
      game_id: 'arena_nine',
      owner_id: 'host_aurora',
      members: ['host_aurora'],
      created_at: iso(-2000),
    },
    club_kite: {
      club_id: 'club_kite',
      name: 'Kite Circuit',
      tag: 'KITE',
      description: 'Time trials on the Neon Drift circuits.',
      game_id: 'neon_drift',
      owner_id: 'host_kite',
      members: ['host_kite'],
      created_at: iso(-1500),
    },
  };

  const matches = {
    match_nine: {
      challenge_id: 'match_nine',
      title: 'Arena Nine open ladder',
      game_id: 'arena_nine',
      status: 'open',
      squad_size: 5,
      description: 'Open ladder, five players a squad, every night at 20:00 UTC.',
      created_at: iso(-600),
    },
    match_drift: {
      challenge_id: 'match_drift',
      title: 'Neon Drift time trial',
      game_id: 'neon_drift',
      status: 'live',
      squad_size: 1,
      description: 'One lap, one driver, best time on the board.',
      created_at: iso(-90),
    },
    match_tide: {
      challenge_id: 'match_tide',
      title: 'Tide Raiders co-op hunt',
      game_id: 'tide_raiders',
      status: 'open',
      squad_size: 4,
      description: 'Four players, one island, no respawns.',
      created_at: iso(-300),
    },
  };

  const items = {
    item_banner: {
      item_id: 'item_banner',
      title: 'Tide banner',
      subtitle: 'Profile banner that follows the sky.',
      category: 'Profile',
      price_coins: 240,
      game_id: 'tide_raiders',
      game_title: 'Tide Raiders',
    },
    item_frame: {
      item_id: 'item_frame',
      title: 'Ember frame',
      subtitle: 'A warm border for your avatar.',
      category: 'Profile',
      price_coins: 180,
      game_id: 'ember_realms',
      game_title: 'Ember Realms',
    },
    item_horn: {
      item_id: 'item_horn',
      title: 'Kite horn',
      subtitle: 'A finish-line sound for your clip.',
      category: 'Audio',
      price_coins: 120,
      game_id: 'neon_drift',
      game_title: 'Neon Drift',
    },
    item_crest: {
      item_id: 'item_crest',
      title: 'Aurora crest',
      subtitle: 'Club crest for Aurora Watch members.',
      category: 'Club',
      price_coins: 320,
      game_id: 'arena_nine',
      game_title: 'Arena Nine',
    },
    item_marker: {
      item_id: 'item_marker',
      title: 'Tide marker',
      subtitle: 'Pin the friends you sail with.',
      category: 'Map',
      price_coins: 90,
      game_id: 'tide_raiders',
      game_title: 'Tide Raiders',
    },
    item_card: {
      item_id: 'item_card',
      title: 'Skyforge card skin',
      subtitle: 'A calm card face for the ladder.',
      category: 'Ladder',
      price_coins: 210,
      game_id: 'skyforge_tactics',
      game_title: 'Skyforge Tactics',
    },
  };

  return {
    users: hosts,
    sessions: {},
    games,
    rooms,
    messages,
    clubs,
    matches,
    items,
    follows: {},
    posts: {},
    comments: {},
    bookmarks: {},
    conversations: {},
    dmMessages: {},
    notifications: {},
    uploads: {},
    reports: [],
  };
}

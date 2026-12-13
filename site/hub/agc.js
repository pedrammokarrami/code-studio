/* AIGAMERIA — the suggestions collection.
 *
 * Two characters in the hub's search are enough: every layer of the answer
 * /api/v1/search gives becomes one section of the collection, drawn in the cards
 * of agc.css, and a card opens its game in the coaching room.
 *
 * Nothing here is written by hand: a badge, a title and a line are the answer's
 * own words, and the genre accent is the game's own realm.
 */
(function () {
  'use strict';

  var MIN_CHARS = 2;
  var WAIT = 220;
  var SEARCH = '/api/v1/search?q=';
  var GAMES = '/api/v1/games';
  var SOCIAL = '/api/v1/social/rooms';
  var ARENA = '/api/v1/arena/matches';
  var FEED_MS = 60000;
  var AGAIN_MS = 20000;

  // A layer of the answer is a section: the four the user gave, and every other
  // layer of the answer is a guide, so the collection stays those four.
  var SECTIONS = [
    { layers: ['game', 'games'], look: 'agc-type-intro', title: 'Games' },
    { layers: ['maps', 'map', 'level', 'levels'], look: 'agc-type-tutorial', title: 'Maps' },
    { layers: ['tips', 'tip', 'tutorial', 'tutorials', 'guides', 'guide'], look: 'agc-type-tutorial', title: 'Guides' },
    { layers: ['social', 'club', 'clubs', 'chat', 'post', 'posts'], look: 'agc-type-social', title: 'Community' },
    { layers: ['arena', 'match', 'matches', 'tournament', 'tournaments', 'competition'], look: 'agc-type-arena', title: 'Arena' }
  ];
  var ELSEWHERE = SECTIONS[2];

  var GENRES = ['shooter', 'sports', 'story', 'strategy'];

  var sheet = null;
  var root = null;
  var games = {};
  var gamesAsk = null;
  var rooms = [];
  var challenges = [];
  var feedAsk = null;
  var feedAt = 0;
  var opened = '';
  var refreshTimer = null;
  var timer = null;
  var ask = 0;

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function words(value) {
    return String(value || '').replace(/_/g, ' ').trim();
  }

  function sectionOf(layer) {
    for (var i = 0; i < SECTIONS.length; i += 1) {
      if (SECTIONS[i].layers.indexOf(layer) >= 0) return SECTIONS[i];
    }
    return ELSEWHERE;
  }

  function rank(section) {
    var place = SECTIONS.indexOf(section);
    return place < 0 ? SECTIONS.indexOf(ELSEWHERE) : place;
  }

  function look() {
    if (sheet) return sheet;
    sheet = el('div', 'agc-sheet');
    sheet.id = 'agc-sheet';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'false');
    sheet.setAttribute('aria-label', 'Suggestions');
    var bar = el('div', 'agc-bar');
    bar.appendChild(el('span', 'agc-bar-title', 'Suggestions'));
    var close = el('button', 'agc-close', '\u2715');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close suggestions');
    close.addEventListener('click', hide);
    bar.appendChild(close);
    sheet.appendChild(bar);
    var scroll = el('div', 'agc-scroll');
    root = el('div', 'agc-wrapper');
    root.id = 'aigameria-dynamic-collection';
    root.setAttribute('dir', 'ltr');
    scroll.appendChild(root);
    sheet.appendChild(scroll);
    document.body.appendChild(sheet);
    return sheet;
  }

  function show() {
    look().classList.add('is-open');
    if (!refreshTimer) refreshTimer = setInterval(refresh, AGAIN_MS);
  }

  /* While the collection is open its counts are asked for again, so the card
     says how many are in the lounge now and not how many were a minute ago. */
  function refresh() {
    feedAt = 0;
    if (opened) find(opened);
  }

  function hide() {
    ask += 1;
    opened = '';
    if (refreshTimer) {
      clearInterval(refreshTimer);
      refreshTimer = null;
    }
    if (sheet) sheet.classList.remove('is-open');
  }

  function loadGames() {
    if (gamesAsk) return gamesAsk;
    gamesAsk = fetch(GAMES)
      .then(function (answer) { return answer.json(); })
      .then(function (body) {
        var list = (body && body.data && body.data.games) || [];
        list.forEach(function (game) {
          games[String(game.game_id || '').trim().toLowerCase()] = game;
        });
      })
      .catch(function () { /* a card keeps the answer's own words */ });
    return gamesAsk;
  }

  /* The lounges and the matches of the hub, one minute old at most, so a card
     says how many are in a room or whether a match is still open. */
  function loadFeed() {
    if (feedAsk && Date.now() - feedAt < FEED_MS) return feedAsk;
    feedAt = Date.now();
    feedAsk = Promise.all([
      fetch(SOCIAL).then(function (answer) { return answer.json(); }).catch(function () { return null; }),
      fetch(ARENA).then(function (answer) { return answer.json(); }).catch(function () { return null; })
    ]).then(function (out) {
      rooms = ((out[0] && out[0].data) || {}).rooms || [];
      challenges = ((out[1] && out[1].data) || {}).matches || [];
    });
    return feedAsk;
  }

  function number(value) {
    var count = Number(value);
    return isFinite(count) ? count : 0;
  }

  function plural(count, one, many) {
    return count + ' ' + (count === 1 ? one : many);
  }

  /* A lounge or a match is shown when it belongs to a game the answer found,
     or when the query is in its own words: nothing is made up here. */
  function feedHits(query, ids) {
    var text = String(query || '').toLowerCase();

    function related(id) {
      return ids.indexOf(String(id || '').toLowerCase()) >= 0;
    }

    function about(title, line) {
      if (!text) return false;
      return String(title || '').toLowerCase().indexOf(text) >= 0 ||
        String(line || '').toLowerCase().indexOf(text) >= 0;
    }

    var lounges = rooms.filter(function (room) {
      // A lounge nobody is in and nothing was said in is noise, unless the
      // query is its own name: then the player is looking for that lounge.
      var idle = !number(room.occupants) && !number(room.message_count);
      if (idle && !about(room.room_name, room.room_id)) return false;
      return related(room.game_id) || about(room.room_name, room.last_message);
    }).sort(function (a, b) {
      return number(b.occupants) - number(a.occupants) || number(b.message_count) - number(a.message_count);
    }).slice(0, 8).map(function (room) {
      var live = number(room.occupants);
      var messages = number(room.message_count);
      return {
        layer: 'social',
        game_id: room.game_id,
        title: room.room_name || room.room_id || '',
        badge: live ? live + ' online' : plural(messages, 'message', 'messages'),
        snippet: room.last_message || 'Open the lounge',
        href: '/social/'
      };
    });

    var arenas = challenges.filter(function (match) {
      return related(match.game_id) || about(match.title, match.description);
    }).sort(function (a, b) {
      var order = ['active', 'open', 'pending', 'completed'];
      return order.indexOf(String(a.status || '').toLowerCase()) - order.indexOf(String(b.status || '').toLowerCase());
    }).slice(0, 8).map(function (match) {
      var status = String(match.status || 'open');
      var size = number(match.squad_size);
      var capacity = number(match.capacity);
      var wager = match.wager_amount != null ? match.wager_amount : match.wager_coins;
      return {
        layer: 'arena',
        game_id: match.game_id,
        title: match.title || match.challenge_id || '',
        badge: status.charAt(0).toUpperCase() + status.slice(1) + (capacity ? ' \u00b7 ' + size + '/' + capacity : ''),
        snippet: match.description ||
          [words(match.mode), wager != null ? wager + ' ' + String(match.currency || 'coins') : ''].filter(Boolean).join(' \u00b7 '),
        href: '/arena/'
      };
    });

    return lounges.concat(arenas);
  }

  function gameOf(hit) {
    return games[String(hit.game_id || '').trim().toLowerCase()] || null;
  }

  /* Two characters are shorter than the search takes, so the games the hub
     already holds are matched here, and the card is the game's own record. */
  function matches(query) {
    var text = String(query || '').toLowerCase();
    if (!text) return [];
    var found = [];
    Object.keys(games).forEach(function (id) {
      var game = games[id];
      var line = [game.name, game.realm, game.genre].filter(Boolean).join(' ').toLowerCase();
      if (line.indexOf(text) < 0) return;
      found.push({
        game_id: id,
        layer: 'game',
        title: game.name || id
      });
    });
    return found;
  }

  function open(hit) {
    hide();
    if (hit.href) { location.href = hit.href; return; }
    var game = gameOf(hit);
    var name = (game && game.name) || hit.title || hit.game_id || '';
    // The card's own game is passed on, so the coaching room opens that game and
    // never another one the hub happens to hold.
    var id = String((game && game.game_id) || hit.game_id || '');
    if (window.agRoom && typeof window.agRoom.open === 'function') {
      window.agRoom.open(name, id);
      return;
    }
    var input = document.getElementById('q');
    if (!input) return;
    input.value = name;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function badge(hit, game) {
    if (game) {
      var parts = [words(game.realm), words(game.genre)].filter(function (one, at, all) {
        return one && all.indexOf(one) === at;
      });
      if (parts.length) return parts.join(' \u00b7 ');
    }
    return words(hit.layer);
  }

  /* A line that only repeats the badge (a game's own realm and genre) is not
     said twice on one card. */
  function repeats(line, mark) {
    function parts(value) {
      return String(value || '').toLowerCase().replace(/_/g, ' ').split('\u00b7')
        .map(function (one) { return one.trim(); })
        .filter(Boolean);
    }
    var held = parts(mark);
    var said = parts(line);
    if (!said.length) return true;
    for (var i = 0; i < said.length; i += 1) {
      if (held.indexOf(said[i]) < 0) return false;
    }
    return true;
  }

  function card(hit, place) {
    var game = gameOf(hit);
    var genre = game && GENRES.indexOf(String(game.realm || '')) >= 0 ? String(game.realm) : '';
    var item = el('article', 'agc-card' + (genre ? ' agc-genre-' + genre : ''));
    if (genre) item.setAttribute('data-genre', genre);
    item.setAttribute('role', 'button');
    item.setAttribute('tabindex', '0');
    item.style.animationDelay = Math.min(place, 8) * 55 + 'ms';
    var mark = hit.badge || badge(hit, game);
    if (mark) item.appendChild(el('span', 'agc-badge', mark));
    item.appendChild(el('h4', 'agc-card-title', String(hit.title || (game && game.name) || '')));
    var line = String(hit.snippet || '');
    if (line && mark && repeats(line, mark)) line = '';
    if (!line && game && !mark) line = [words(game.realm), words(game.genre)].filter(Boolean).join(' \u00b7 ');
    if (line) item.appendChild(el('p', 'agc-card-sub', line));
    item.addEventListener('click', function () { open(hit); });
    item.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      ev.preventDefault();
      open(hit);
    });
    return item;
  }

  function draw(hits, locals, extra, query) {
    look();
    root.replaceChildren();
    var groups = {};
    var order = [];

    function group(hit) {
      var meta = sectionOf(String(hit.layer || '').trim().toLowerCase());
      if (!groups[meta.title]) {
        groups[meta.title] = { meta: meta, items: [] };
        order.push(meta.title);
      }
      groups[meta.title].items.push(hit);
    }

    hits.forEach(group);
    locals.forEach(group);
    extra.forEach(group);

    if (!order.length) {
      root.appendChild(el('p', 'agc-empty', 'No match for "' + query + '".'));
      return;
    }

    order.sort(function (a, b) { return rank(groups[a].meta) - rank(groups[b].meta); });
    order.forEach(function (name) {
      var one = groups[name];
      var items = one.items.slice(0, 8);
      var box = el('section', 'agc-section ' + one.meta.look);
      var head = el('div', 'agc-section-header');
      head.appendChild(el('h3', 'agc-section-title', one.meta.title));
      head.appendChild(el('span', 'agc-section-count', items.length + (items.length === 1 ? ' item' : ' items')));
      box.appendChild(head);
      var track = el('div', 'agc-scroll-track');
      items.forEach(function (hit, place) { track.appendChild(card(hit, place)); });
      box.appendChild(track);
      root.appendChild(box);
    });
  }

  function find(query) {
    var mine = ++ask;
    Promise.all([
      loadGames(),
      loadFeed(),
      fetch(SEARCH + encodeURIComponent(query))
        .then(function (answer) { return answer.json(); })
        .catch(function () { return null; })
    ]).then(function (out) {
      if (mine !== ask) return;
      var body = out[2];
      var hits = (body && body.data && body.data.hits) || [];
      var locals = matches(query).filter(function (one) {
        return !hits.some(function (hit) {
          return String(hit.game_id || '') === one.game_id && String(hit.layer || '') === 'game';
        });
      });
      var ids = [];
      hits.concat(locals).forEach(function (hit) {
        var id = String(hit.game_id || '').trim().toLowerCase();
        if (id && ids.indexOf(id) < 0) ids.push(id);
      });
      var extra = feedHits(query, ids);
      if (!hits.length && !locals.length && !extra.length) { hide(); return; }
      draw(hits, locals, extra, query);
      opened = query;
      show();
    });
  }

  function start() {
    var input = document.getElementById('q');
    var clear = document.getElementById('clear');
    var form = document.getElementById('searchForm');
    if (!input) return;

    function typed() {
      var value = String(input.value || '').trim();
      clearTimeout(timer);
      ask += 1;
      if (value.length < MIN_CHARS) { hide(); return; }
      timer = setTimeout(function () { find(value); }, WAIT);
    }

    input.addEventListener('input', function () {
      if (clear) clear.hidden = !input.value;
      typed();
    });

    if (form) {
      form.addEventListener('submit', function (ev) {
        ev.preventDefault();
        var value = String(input.value || '').trim();
        clearTimeout(timer);
        if (value.length >= MIN_CHARS) find(value);
      });
    }

    if (clear) {
      clear.addEventListener('click', function () {
        input.value = '';
        clear.hidden = true;
        hide();
        input.focus();
      });
    }

    document.addEventListener('keydown', function (ev) {
      if (ev.key === 'Escape') hide();
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();

  window.agc = { find: find, hide: hide };
})();

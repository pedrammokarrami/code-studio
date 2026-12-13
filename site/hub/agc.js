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

  // A layer of the answer is a section, in this order, in the look it belongs to.
  var SECTIONS = [
    { layers: ['game', 'games'], look: 'agc-type-intro', title: 'Games' },
    { layers: ['maps', 'map', 'level', 'levels'], look: 'agc-type-tutorial', title: 'Maps' },
    { layers: ['tips', 'tip', 'tutorial', 'tutorials', 'guides', 'guide'], look: 'agc-type-tutorial', title: 'Guides' },
    { layers: ['social', 'club', 'clubs', 'chat', 'post', 'posts'], look: 'agc-type-social', title: 'Community' },
    { layers: ['arena', 'match', 'matches', 'tournament', 'tournaments', 'competition'], look: 'agc-type-arena', title: 'Arena' }
  ];

  var GENRES = ['shooter', 'sports', 'story', 'strategy'];

  var sheet = null;
  var root = null;
  var games = {};
  var gamesAsk = null;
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
    var name = words(layer);
    return {
      layers: [layer],
      look: 'agc-type-intro',
      title: name ? name.charAt(0).toUpperCase() + name.slice(1) : 'More'
    };
  }

  function rank(layer) {
    for (var i = 0; i < SECTIONS.length; i += 1) {
      if (SECTIONS[i].layers.indexOf(layer) >= 0) return i;
    }
    return SECTIONS.length;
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
  }

  function hide() {
    ask += 1;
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
        title: game.name || id,
        snippet: [words(game.realm), words(game.genre)].filter(Boolean).join(' \u00b7 ')
      });
    });
    return found;
  }

  function open(hit) {
    var game = gameOf(hit);
    var name = (game && game.name) || hit.title || hit.game_id || '';
    hide();
    if (window.agRoom && typeof window.agRoom.open === 'function') {
      window.agRoom.open(name);
      return;
    }
    var input = document.getElementById('q');
    if (!input) return;
    input.value = name;
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }

  function badge(hit, game) {
    if (game) {
      var parts = [words(game.realm), words(game.genre)].filter(Boolean);
      if (parts.length) return parts.join(' \u00b7 ');
    }
    return words(hit.layer);
  }

  function card(hit, place) {
    var game = gameOf(hit);
    var genre = game && GENRES.indexOf(String(game.realm || '')) >= 0 ? String(game.realm) : '';
    var item = el('article', 'agc-card' + (genre ? ' agc-genre-' + genre : ''));
    if (genre) item.setAttribute('data-genre', genre);
    item.setAttribute('role', 'button');
    item.setAttribute('tabindex', '0');
    item.style.animationDelay = Math.min(place, 8) * 55 + 'ms';
    var mark = badge(hit, game);
    if (mark) item.appendChild(el('span', 'agc-badge', mark));
    item.appendChild(el('h4', 'agc-card-title', String(hit.title || (game && game.name) || '')));
    var line = String(hit.snippet || '');
    if (!line && game) line = [words(game.realm), words(game.genre)].filter(Boolean).join(' \u00b7 ');
    if (line) item.appendChild(el('p', 'agc-card-sub', line));
    item.addEventListener('click', function () { open(hit); });
    item.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      ev.preventDefault();
      open(hit);
    });
    return item;
  }

  function draw(hits, locals, query) {
    look();
    root.replaceChildren();
    var groups = {};
    var order = [];

    function group(hit) {
      var layer = String(hit.layer || '').trim().toLowerCase() || 'more';
      if (!groups[layer]) { groups[layer] = []; order.push(layer); }
      groups[layer].push(hit);
    }

    hits.forEach(group);
    locals.forEach(group);

    if (!order.length) {
      root.appendChild(el('p', 'agc-empty', 'No match for "' + query + '".'));
      return;
    }

    order.sort(function (a, b) { return rank(a) - rank(b); });
    order.forEach(function (layer) {
      var meta = sectionOf(layer);
      var items = groups[layer].slice(0, 12);
      var box = el('section', 'agc-section ' + meta.look);
      var head = el('div', 'agc-section-header');
      head.appendChild(el('h3', 'agc-section-title', meta.title));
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
      fetch(SEARCH + encodeURIComponent(query))
        .then(function (answer) { return answer.json(); })
        .catch(function () { return null; })
    ]).then(function (out) {
      if (mine !== ask) return;
      var body = out[1];
      var hits = (body && body.data && body.data.hits) || [];
      var locals = matches(query).filter(function (one) {
        return !hits.some(function (hit) {
          return String(hit.game_id || '') === one.game_id && String(hit.layer || '') === 'game';
        });
      });
      if (!hits.length && !locals.length) { hide(); return; }
      draw(hits, locals, query);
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

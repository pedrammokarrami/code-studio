/*
 * AIGAMERIA — analysis and suggestions under the hub's search.
 *
 * Two characters are enough: the field asks the API's own search at once and the
 * sheet under it shows the four sections the user asked for, each in its own card
 * language, in rotation. The AI's guess is the answer's own words: a game name or
 * a guide title that starts with what was typed becomes the rest of the question.
 *
 * Nothing here is written by hand: every badge, title and line is a word of the
 * API's answer, and a card opens its game's room.
 */
(function () {
  'use strict';

  var MIN_CHARS = 2;
  var WAIT = 180;
  var SEARCH = '/api/v1/search?q=';
  var GAMES = '/api/v1/games';
  var SOCIAL = '/api/v1/social/rooms';
  var ARENA = '/api/v1/arena/matches';
  var FEED_MS = 60000;
  var AGAIN_MS = 20000;

  /* The sheet is the page's own words, in the language the page is in: an
     English hub says "Suggestions", never a Persian word among its English. */
  var SPEECH = {
    en: {
      dir: 'ltr',
      sections: {
        intro: 'Games and what to play',
        tutorial: 'Lessons and tips',
        social: 'Rooms and social',
        arena: 'Matches and arenas',
      },
      sheet: 'Suggestions',
      close: 'Close the suggestions',
      online: ' online',
      messageOne: 'message',
      messageMany: 'messages',
      lobby: 'Join the lobby',
      guess: 'guess',
      guessHint: 'Tap this to see the results',
      itemOne: 'item',
      itemMany: 'items',
      empty: 'Nothing was found for this search.',
      thinking: 'Analysing…',
      count: function (count) {
        return count + ' ' + (count === 1 ? 'item' : 'items');
      },
      plural: function (count, one, many) {
        return count + ' ' + (count === 1 ? one : many);
      },
    },
    fa: {
      dir: 'rtl',
      sections: {
        intro: 'معرفی و بازی‌های پیشنهادی',
        tutorial: 'آموزش‌ها و ترفندها',
        social: 'گفتگوها و سوشال',
        arena: 'مسابقات و آرناهای فعال',
      },
      sheet: 'پیشنهادها',
      close: 'بستن پیشنهادها',
      online: ' آنلاین',
      messageOne: 'پیام',
      messageMany: 'پیام',
      lobby: 'ورود به لابی',
      guess: 'حدس',
      guessHint: 'برای دیدن نتایج این را لمس کن',
      itemOne: 'مورد',
      itemMany: 'مورد',
      empty: 'چیزی برای این جست‌وجو پیدا نشد.',
      thinking: 'در حال تحلیل…',
      count: function (count) {
        return count + ' مورد';
      },
      plural: function (count, one, many) {
        return count + ' ' + (count === 1 ? one : many);
      },
    },
  };
  var pageLanguage = String(document.documentElement.lang || '').trim().toLowerCase();
  var say = SPEECH[pageLanguage.slice(0, 2)] || SPEECH.en;

  var SECTION_META = {
    intro: { title: say.sections.intro, className: 'agc-type-intro' },
    tutorial: { title: say.sections.tutorial, className: 'agc-type-tutorial' },
    social: { title: say.sections.social, className: 'agc-type-social' },
    arena: { title: say.sections.arena, className: 'agc-type-arena' },
  };
  var ORDER = ['intro', 'tutorial', 'social', 'arena'];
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
  var searched = 'fa';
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

  /* The language the search was typed in, so the cards come back in it too. */
  var TRANSLATE = '/translate/translate_a/single?client=gtx&dt=t';
  var CHUNK = 800;

  function languageOf(value) {
    var text = String(value || '');
    if (/[\u0600-\u06FF]/.test(text)) {
      // Persian and Arabic share the letters; only an Arabic-only letter (ة ى ك ي)
      // makes it Arabic, and a Persian-only letter (پ چ ژ گ) makes it Persian.
      if (/[\u0629\u0649\u0643\u064A]/.test(text)) return 'ar';
      return 'fa';
    }
    if (/[\u0400-\u04FF]/.test(text)) return 'ru';
    if (/[\u4E00-\u9FFF]/.test(text)) return 'zh-CN';
    if (/[\u3040-\u30FF]/.test(text)) return 'ja';
    if (/[\uAC00-\uD7AF]/.test(text)) return 'ko';
    if (/[\u0E00-\u0E7F]/.test(text)) return 'th';
    if (/[\u0590-\u05FF]/.test(text)) return 'iw';
    if (/[\u0900-\u097F]/.test(text)) return 'hi';
    if (/[\u0370-\u03FF]/.test(text)) return 'el';
    return 'en';
  }

  /* A translation is kept on the device, so the same card is never asked for
     twice and a search in a language that was searched before is instant. */
  var CACHE = 'aigameria.tr.';

  function stamp(text, language) {
    var value = language + '|' + text;
    var hash = 5381;
    for (var i = 0; i < value.length; i++) {
      hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
    }
    return CACHE + (hash >>> 0).toString(36) + '.' + value.length.toString(36);
  }

  function kept(key) {
    try {
      return window.localStorage.getItem(key) || '';
    } catch (error) {
      return '';
    }
  }

  function keep(key, words) {
    try {
      window.localStorage.setItem(key, words);
      var count = 0;
      for (var i = 0; i < window.localStorage.length; i++) {
        if (String(window.localStorage.key(i)).indexOf(CACHE) === 0) count += 1;
      }
      if (count > 600) {
        var drop = [];
        for (var j = 0; j < window.localStorage.length; j++) {
          var name = String(window.localStorage.key(j));
          if (name.indexOf(CACHE) === 0) drop.push(name);
        }
        drop.slice(0, drop.length - 500).forEach(function (name) {
          window.localStorage.removeItem(name);
        });
      }
    } catch (error) {
      /* a full device keeps nothing; the translator is asked again */
    }
  }

  function translate(text, from, to) {
    var key = stamp(text, to);
    var stored = kept(key);
    if (stored) return Promise.resolve(stored);
    var url =
      TRANSLATE +
      '&sl=' + encodeURIComponent(from) +
      '&tl=' + encodeURIComponent(to) +
      '&q=' + encodeURIComponent(text);
    // A translator that never answers must not hold the cards back: the sheet
    // shows them as they came instead.
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, 12000);
    return fetch(url, { signal: controller.signal })
      .then(function (answer) {
        if (!answer.ok) throw new Error('the translator answered ' + answer.status);
        return answer.json();
      })
      .then(function (body) {
        var words = ((body && body[0]) || [])
          .map(function (part) {
            return (part && part[0]) || '';
          })
          .join('')
          .trim();
        /* What the translator answered is kept here, so the next search reads
           it from the device instead of asking again. */
        if (words) keep(key, words);
        return words;
      })
      .finally(function () {
        clearTimeout(timer);
      });
  }

  /* A game's name is a name, not a word to translate: the brackets keep it
     whole, so "Valorant" never comes back as something else. The agents and
     the abilities a tip names are names too. */
  var KEEP = [
    'Valorant', 'Counter-Strike 2', 'CS2', 'CS:GO', 'Call of Duty', 'Warzone', 'Modern Warfare',
    'Apex Legends', 'Overwatch 2', 'Battlefield', 'PUBG', 'Tarkov', 'Rainbow Six', 'Halo',
    'Destiny 2', 'Marvel Rivals', 'The Finals', 'EA Sports FC', 'FC 26', 'FC 27', 'FIFA',
    'Dota 2', 'League of Legends', 'Rocket League', 'Minecraft', 'Fortnite', 'Elden Ring',
    'Cyberpunk 2077', 'Baldur', 'The Witcher', 'NBA 2K', 'GTA', 'Mario', 'Zelda', 'Pokemon',
    'God of War', 'Gran Turismo', 'Riot Games', 'Activision', 'Epic Games', 'Ubisoft', 'Steam',
    'FPS', 'DPI', 'eDPI', 'ADS', 'FOV', 'HUD', 'MMR', 'DPS', 'AoE', 'MOBA', 'MMO', 'RPG',
    'GPU', 'CPU', 'PS5', 'Xbox', 'Nintendo', 'SEGA', 'Konami', 'Square Enix', 'Rockstar', '2K',
    'Jett', 'Sage', 'Viper', 'Sova', 'Fade', 'Phoenix', 'Reyna', 'Omen', 'Cypher', 'Killjoy',
    'Skye', 'Yoru', 'Astra', 'Chamber', 'Neon', 'Harbor', 'Gekko', 'Iso', 'Clove', 'Vyse',
    'Raze', 'Breach', 'Brimstone', 'KAY/O', 'Deadlock', 'Tejo', 'Waylay',
    'Updraft', 'Tailwind', 'Cloudburst', 'Blade Storm', 'Recon Dart', 'Haunt', 'Prowler',
  ];

  function messed(text) {
    var masked = String(text);
    KEEP.forEach(function (term) {
      // A name is written however the site wrote it, in any case: "VALORANT"
      // is the same name as "Valorant", and it is kept as it was written.
      var pattern = new RegExp('\\b' + term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi');
      masked = masked.replace(pattern, function (found) {
        return '[[' + found + ']]';
      });
    });
    return masked;
  }

  function undone(text) {
    return String(text).replace(/\[\[\s*([^[\]]+?)\s*\]\]/g, '$1');
  }

  /* A line that is only a name is the name itself, and is never translated:
     a translator can spell even what the brackets hold ("VALORANT" becomes
     "شجاع"), so the site's own name is what the card shows. */
  function isName(line) {
    var text = String(line).trim().toLowerCase();
    if (!text) return false;
    return KEEP.some(function (term) {
      return term.toLowerCase() === text;
    });
  }

  function translateLines(text, language) {
    var chunks = [];
    var current = '';
    String(text)
      .split('\n')
      .forEach(function (line) {
        if (current && current.length + line.length + 1 > CHUNK) {
          chunks.push(current);
          current = line;
          return;
        }
        current = current ? current + '\n' + line : line;
      });
    if (current) chunks.push(current);
    // Every piece is asked at once, so a search is not held by a queue of them.
    return Promise.all(chunks.map(function (chunk) {
      if (!chunk.trim()) return Promise.resolve(chunk);
      return translate(chunk, 'auto', language)
        .then(function (word) {
          return word;
        })
        .catch(function () {
          return chunk;
        });
    })).then(function (parts) {
      return parts.join('\n');
    });
  }

  /* Every card's own words, in the language the search was typed in. */
  function translated(answer, language) {
    var lines = [];
    var items = [];
    ORDER.forEach(function (type) {
      (answer[type] || []).forEach(function (item) {
        items.push(item);
        lines.push(String(item.title || ''));
        lines.push(String(item.subtitle || ''));
      });
    });
    if (!items.length) return Promise.resolve(answer);
    // The words as they came, so a translator that drops a line cannot leave a
    // card without its title: the cards are then shown as they were.
    var titles = items.map(function (item) {
      return String(item.title || '');
    });
    var subtitles = items.map(function (item) {
      return String(item.subtitle || '');
    });
    return translateLines(messed(lines.join('\n')), language).then(function (words) {
      var back = undone(words).split('\n');
      if (back.length !== lines.length) return answer;
      items.forEach(function (item, place) {
        var title = String(back[place * 2] || '').trim();
        var subtitle = String(back[place * 2 + 1] || '').trim();
        // The game's own name stays as the site wrote it.
        if (title && !item.named && !isName(titles[place])) item.title = title;
        if (subtitle) item.subtitle = subtitle;
      });
      var lost = items.some(function (item, place) {
        return titles[place] && !String(item.title || '').trim();
      });
      if (lost) {
        items.forEach(function (item, place) {
          item.title = titles[place];
          item.subtitle = subtitles[place];
        });
      }
      return answer;
    });
  }

  function number(value) {
    var count = Number(value);
    return isFinite(count) ? count : 0;
  }

  function plural(count, one, many) {
    return count + ' ' + (count === 1 ? one : many);
  }

  function look() {
    if (sheet) return sheet;
    sheet = el('div', 'agc-sheet');
    sheet.id = 'agc-sheet';
    sheet.setAttribute('role', 'dialog');
    sheet.setAttribute('aria-modal', 'false');
    sheet.setAttribute('aria-label', say.sheet);
    var bar = el('div', 'agc-bar');
    bar.appendChild(el('span', 'agc-bar-title', say.sheet));
    var close = el('button', 'agc-close', '\u2715');
    close.type = 'button';
    close.setAttribute('aria-label', say.close);
    close.addEventListener('click', hide);
    bar.appendChild(close);
    sheet.appendChild(bar);
    var scroll = el('div', 'agc-scroll');
    root = el('div', 'agc-wrapper');
    root.id = 'aigameria-dynamic-collection';
    root.setAttribute('dir', say.dir);
    scroll.appendChild(root);
    sheet.appendChild(scroll);
    document.body.appendChild(sheet);
    return sheet;
  }

  function show() {
    look().classList.add('is-open');
    if (!refreshTimer) refreshTimer = setInterval(refresh, AGAIN_MS);
  }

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
    filmOff();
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

  function gameOf(hit) {
    return games[String(hit.game_id || '').trim().toLowerCase()] || null;
  }

  /* The AI's guess: a game, a map or a guide whose own title starts with what
     was typed is the rest of the question, word for word from the answer. */
  function guesses(query, hits, locals) {
    var text = String(query || '').toLowerCase();
    if (!text) return [];
    var found = [];
    var seen = {};

    function take(title, gameId, layer) {
      var line = String(title || '').trim();
      var key = line.toLowerCase();
      if (!line || seen[key]) return;
      seen[key] = true;
      found.push({ game_id: gameId, layer: layer, title: line });
    }

    Object.keys(games).forEach(function (id) {
      var game = games[id];
      var name = String(game.name || '');
      if (name.toLowerCase().indexOf(text) === 0) take(name, id, 'game');
    });
    hits.concat(locals).forEach(function (hit) {
      var title = String(hit.title || '');
      if (title.toLowerCase().indexOf(text) === 0) take(title, hit.game_id, 'guess');
    });
    return found.slice(0, 6);
  }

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
      var idle = !number(room.occupants) && !number(room.message_count);
      if (idle && !about(room.room_name, room.room_id)) return false;
      return related(room.game_id) || about(room.room_name, room.last_message);
    }).sort(function (a, b) {
      return number(b.occupants) - number(a.occupants) || number(b.message_count) - number(a.message_count);
    }).slice(0, 8).map(function (room) {
      var live = number(room.occupants);
      var messages = number(room.message_count);
      return {
        game_id: room.game_id,
        layer: 'social',
        badge: live ? live + say.online : say.plural(messages, say.messageOne, say.messageMany),
        title: room.room_name || room.room_id || '',
        snippet: room.last_message || say.lobby,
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
        game_id: match.game_id,
        layer: 'arena',
        badge: status.charAt(0).toUpperCase() + status.slice(1) + (capacity ? ' \u00b7 ' + size + '/' + capacity : ''),
        title: match.title || match.challenge_id || '',
        snippet: match.description ||
          [words(match.mode), wager != null ? wager + ' ' + String(match.currency || 'coins') : ''].filter(Boolean).join(' \u00b7 '),
        href: '/arena/'
      };
    });

    return { social: lounges, arena: arenas };
  }

  function toCollection(query, hits, locals) {
    var out = { intro: [], tutorial: [], social: [], arena: [] };
    var ids = [];

    guesses(query, hits, locals).forEach(function (hit) {
      out.intro.push({
        id: String(hit.game_id || ''),
        genre: (gameOf(hit) || {}).realm || '',
        badge: say.guess,
        named: true,
        title: hit.title,
        subtitle: say.guessHint
      });
    });

    hits.concat(locals).forEach(function (hit) {
      var game = gameOf(hit);
      var genre = game && GENRES.indexOf(String(game.realm || '')) >= 0 ? String(game.realm) : '';
      var title = String(hit.title || (game && game.name) || '');
      if (!title) return;
      var id = String(hit.game_id || '');
      if (id && ids.indexOf(id) < 0) ids.push(id);

      var layer = String(hit.layer || '').trim().toLowerCase();
      var mark = game ? words(game.realm) : words(layer);
      var line = String(hit.snippet || '');
      // A genre named twice is named once: "sports · sports" says nothing.
      line = (line ? line.split(' \u00b7 ') : [words(game && game.realm), words(game && game.genre)])
        .filter(function (one, at, all) {
          return one && all.indexOf(one) === at;
        })
        .join(' \u00b7 ');

      var card = { id: id, genre: genre, badge: mark, title: title, subtitle: line };
      if (layer === 'game' || layer === 'games') {
        // A game's card is the game's name, and it is never translated.
        card.named = true;
        out.intro.push(card);
        return;
      }
      out.tutorial.push(card);
    });

    var feed = feedHits(query, ids);
    out.social = feed.social;
    out.arena = feed.arena;
    return out;
  }

  function card(item, type, place) {
    var genre = item.genre && GENRES.indexOf(String(item.genre)) >= 0 ? String(item.genre) : '';
    var item_ = el('article', 'agc-card' + (genre ? ' agc-genre-' + genre : ''));
    if (genre) item_.setAttribute('data-genre', genre);
    item_.setAttribute('role', 'button');
    item_.setAttribute('tabindex', '0');
    item_.style.animationDelay = Math.min(place, 8) * 55 + 'ms';
    if (place % 2 === 1) item_.style.setProperty('--agc-side', '-1');
    if (item.badge) item_.appendChild(el('span', 'agc-badge', String(item.badge)));
    item_.appendChild(el('h4', 'agc-card-title', String(item.title || '')));
    if (item.subtitle) item_.appendChild(el('p', 'agc-card-sub', String(item.subtitle)));

    function open_() {
      if (typeof window.onAigameriaCardClick === 'function') {
        window.onAigameriaCardClick(item, type);
        return;
      }
      // A talk or a match belongs to the app it lives in.
      if (item.href) { location.href = item.href; return; }
      var game = gameOf(item);
      var id = String((game && game.game_id) || item.id || item.game_id || '');
      if (!id) return;
      var name = String((game && game.name) || item.title || id);
      // The room itself comes in from the right, the way the site's own menu
      // does, and it is handed the card's own words so it asks nothing twice.
      if (window.AigameriaRoom && window.AigameriaRoom.open) {
        window.AigameriaRoom.open(name, {
          game: name,
          // The room's own lessons arrive in the language the search was typed in.
          language: searched,
          text: String(item.subtitle || ''),
          structured: {
            summary: String(item.subtitle || ''),
            steps: [],
            loadout_or_settings: []
          }
        });
        return;
      }
      location.href =
        '/coach/?game=' +
        encodeURIComponent(id) +
        '&name=' +
        encodeURIComponent(name) +
        '&language=' +
        encodeURIComponent(searched);
    }

    item_.addEventListener('click', open_);
    item_.addEventListener('keydown', function (ev) {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      ev.preventDefault();
      open_();
    });
    return item_;
  }

  /* The renderer the API's answer is handed to: one section per look, the cards
     in the order the answer gave them. */
  function renderAigameriaCollection(answer, containerId) {
    var box = document.getElementById(containerId || 'aigameria-dynamic-collection');
    if (!box) return;
    box.replaceChildren();
    ORDER.forEach(function (type) {
      var items = (answer && answer[type]) || [];
      if (!items.length) return;
      var meta = SECTION_META[type];
      var section = el('section', 'agc-section ' + meta.className);
      var head = el('div', 'agc-section-header');
      head.appendChild(el('h3', 'agc-section-title', meta.title));
      head.appendChild(el('span', 'agc-section-count', say.count(items.length)));
      section.appendChild(head);
      var track = el('div', 'agc-scroll-track');
      items.forEach(function (item, place) { track.appendChild(card(item, type, place)); });
      section.appendChild(track);
      box.appendChild(section);
    });
    if (!box.childNodes.length) {
      box.appendChild(el('p', 'agc-empty', say.empty));
    }
  }

  /* The film behind the page: the two clips in media/ take turns, each one at
     half light under the same fog, and they play only while a search is under
     way. They leave with the sheet, so the hub is its own backdrop again. */
  var FILMS = ['/media/sport-bg.mp4', '/media/story-bg.mp4'];
  var FILM_TURN_MS = 12000;
  var filmBox = null;
  var filmClips = [];
  var filmShown = -1;
  var filmTimer = null;

  function filmReady() {
    if (filmBox) return filmBox;
    filmBox = document.getElementById('film');
    if (!filmBox) return null;
    filmClips = Array.prototype.slice.call(filmBox.querySelectorAll('.film-clip'));
    filmClips.forEach(function (clip, place) {
      // iOS plays a film in the page only while it is muted and inline, and
      // nothing is downloaded before a search asks for it.
      clip.muted = true;
      clip.loop = true;
      clip.playsInline = true;
      clip.setAttribute('playsinline', '');
      clip.src = FILMS[place] || '';
    });
    return filmBox;
  }

  function filmPlay(place) {
    var clip = filmClips[place];
    if (!clip) return;
    filmShown = place;
    filmClips.forEach(function (other, index) {
      if (index === place) return;
      other.classList.remove('is-shown');
      if (!other.paused) other.pause();
    });
    var started = clip.play();
    // A browser may hold the film until it is tapped; the next search or turn
    // asks again rather than the page waiting for it.
    if (started && started.catch) started.catch(function () {});
    clip.classList.add('is-shown');
  }

  function filmOn() {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!filmReady()) return;
    filmBox.classList.add('is-on');
    if (filmShown < 0) filmPlay(0);
    else if (filmClips[filmShown] && filmClips[filmShown].paused) filmPlay(filmShown);
    if (filmTimer) return;
    filmTimer = setInterval(function () {
      if (filmClips.length) filmPlay((filmShown + 1) % filmClips.length);
    }, FILM_TURN_MS);
  }

  function filmOff() {
    if (filmBox) filmBox.classList.remove('is-on');
    if (filmTimer) {
      clearInterval(filmTimer);
      filmTimer = null;
    }
    filmShown = -1;
    filmClips.forEach(function (clip) {
      clip.classList.remove('is-shown');
      if (!clip.paused) clip.pause();
    });
  }

  function thinking() {
    look().classList.add('is-open');
    root.replaceChildren(el('p', 'agc-empty', say.thinking));
    filmOn();
  }

  function find(query) {
    var mine = ++ask;
    thinking();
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
      var text = String(query || '').toLowerCase();
      var locals = [];
      Object.keys(games).forEach(function (id) {
        var game = games[id];
        var line = [game.name, game.realm, game.genre].filter(Boolean).join(' ').toLowerCase();
        if (line.indexOf(text) < 0) return;
        locals.push({ game_id: id, layer: 'game', title: game.name || id });
      });
      var answer = toCollection(query, hits, locals);
      var total = ORDER.reduce(function (sum, type) { return sum + answer[type].length; }, 0);
      if (!total) { hide(); return; }
      var language = languageOf(query);
      // The room a card opens is filled in the language the search was typed in.
      searched = language;
      // The cards are the answer's own words: a search in any language reads
      // them in that same language.
      var ready = language === 'en'
        ? Promise.resolve(answer)
        : translated(answer, language).catch(function () { return answer; });
      ready.then(function (collection) {
        if (mine !== ask) return;
        renderAigameriaCollection(collection);
        opened = query;
        show();
      });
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
    input.addEventListener('focus', typed);

    if (form) {
      form.addEventListener('submit', function (ev) {
        if (root && root.querySelector('.agc-card')) return;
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

  window.renderAigameriaCollection = renderAigameriaCollection;
  window.agc = { find: find, hide: hide, render: renderAigameriaCollection };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

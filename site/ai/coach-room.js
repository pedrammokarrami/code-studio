/*
 * Aigameria — the coach room behind the AI core.
 *
 * The core is its own body of light until a game is named. Then it takes that
 * game's company mark, the web's picture of the game lies behind it, and the
 * room itself can slide in from the right: the projector, the controls and the
 * whiteboard, all filled with the answer the coach just gave.
 *
 * Nothing here guesses: the game is the one the answer names, the picture is the
 * one the web serves for it, and the room is a page the site already has.
 */
(function () {
  'use strict';

  var ROOM = '/coach/';
  var WIKI = 'https://en.wikipedia.org/api/rest_v1/page/summary/';
  var WIKI_API = 'https://en.wikipedia.org/w/api.php?action=query&format=json&origin=*';
  var STATE_KEY = 'aigameria.room';

  /* The room's own door in the page it is drawn in: an English site says
     "Coach room", never a Persian word among its English. */
  var SPEECH = {
    en: { room: 'Coach room', close: 'Close the coach room' },
    fa: { room: 'اتاق مربی', close: 'بستن اتاق مربی' },
  };
  var pageLanguage = String(document.documentElement.lang || '').trim().toLowerCase();
  var say = SPEECH[pageLanguage.slice(0, 2)] || SPEECH.en;

  var drawer = null;
  var frame = null;
  var scrim = null;
  var opener = null;
  var backdrop = null;
  var game = '';
  var language = 'fa';
  var info = null;
  var ready = false;
  var asked = 0;

  function el(tag, className, words) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (words != null) node.textContent = words;
    return node;
  }

  function text(value) {
    return String(value == null ? '' : value).trim();
  }

  /* the picture the web gives for a game, dimmed behind the core */
  function paintBackdrop(url) {
    if (!url) return;
    if (!backdrop) {
      backdrop = el('div', 'coach-backdrop');
      backdrop.setAttribute('aria-hidden', 'true');
      document.body.appendChild(backdrop);
    }
    backdrop.style.backgroundImage = 'url("' + url + '")';
    backdrop.classList.add('is-on');
  }

  /* A cover or the game's own art is what the room wants behind the core, and
     not a diagram or a screenshot of a menu. */
  function score(file) {
    var line = String(file || '').toLowerCase();
    if (/cover|box|key art|pack|poster/.test(line)) return 3;
    if (/art|screenshot|gameplay/.test(line)) return 2;
    return 1;
  }

  /* the game's own art, not its logo: the article's pictures, best first */
  function artOf(name) {
    var titles = [name, name + ' (video game)'];
    var chain = null;
    titles.forEach(function (title) {
      chain = (chain || Promise.reject(new Error('no article'))).catch(function () {
        return fetch(WIKI_API + '&prop=images&imlimit=60&titles=' + encodeURIComponent(title))
          .then(function (answer) {
            return answer.ok ? answer.json() : null;
          })
          .then(function (body) {
            var pages = (body && body.query && body.query.pages) || {};
            var page = pages[Object.keys(pages)[0]] || {};
            var files = (page.images || [])
              .map(function (one) {
                return String(one.title || '');
              })
              .filter(function (file) {
                return (
                  /\.(jpe?g|png)$/i.test(file) &&
                  !/logo|icon|wordmark|symbol|emblem|font|map of/i.test(file)
                );
              })
              .sort(function (a, b) {
                return score(b) - score(a);
              })
              .slice(0, 6);
            if (!files.length) throw new Error('no picture');
            return fetch(
              WIKI_API +
                '&prop=imageinfo&iiprop=url&iiurlwidth=1400&titles=' +
                encodeURIComponent(files.join('|'))
            )
              .then(function (info) {
                return info.ok ? info.json() : null;
              })
              .then(function (info) {
                var list = (info && info.query && info.query.pages) || {};
                var urls = Object.keys(list)
                  .map(function (key) {
                    var one = list[key] && list[key].imageinfo && list[key].imageinfo[0];
                    return one ? one.thumburl || one.url || '' : '';
                  })
                  .filter(Boolean);
                if (!urls.length) throw new Error('no picture');
                return urls[0];
              });
          });
      });
    });
    return chain;
  }

  /* The article Wikipedia finds for a name: a game that is asked about as
     "FC 27" is a page, and the room needs the article behind the name. */
  function searchTitle(name) {
    return fetch(WIKI_API + '&list=search&srlimit=3&srsearch=' + encodeURIComponent(name))
      .then(function (answer) {
        return answer.ok ? answer.json() : null;
      })
      .then(function (body) {
        var hits = (body && body.query && body.query.search) || [];
        for (var i = 0; i < hits.length; i++) {
          var title = text(hits[i] && hits[i].title);
          if (title) return title;
        }
        return '';
      })
      .catch(function () {
        return '';
      });
  }

  /* A logo is not the picture the room wants: the game's own art is asked for
     first, and the article's lead picture only stands in when there is none. */
  function isLogo(url) {
    var line = String(url || '').toLowerCase();
    return !line || /\.svg|logo|wordmark|icon|symbol|emblem/.test(line);
  }

  function findPicture(name) {
    if (!name) return;
    var lead = '';
    fetch(WIKI + encodeURIComponent(name.replace(/ /g, '_')))
      .then(function (answer) {
        return answer.ok ? answer.json() : null;
      })
      .then(function (body) {
        lead =
          (body && body.thumbnail && body.thumbnail.source) ||
          (body && body.originalimage && body.originalimage.source) ||
          '';
        if (isLogo(lead)) return artOf(name);
        return lead;
      })
      .catch(function () {
        return artOf(name);
      })
      .then(function (url) {
        if (url && !isLogo(url)) return url;
        // The article of the game's own name gave no picture: the one
        // Wikipedia finds for it is asked, so "FC 27" still has its art.
        return searchTitle(name).then(function (title) {
          return title ? artOf(title) : '';
        });
      })
      .then(function (url) {
        if (!url) return;
        paintBackdrop(url);
        if (info) info.image = url;
      })
      .catch(function () {
        /* a colour is better than a wrong picture */
      });
  }

  function ensure() {
    if (drawer) return;
    scrim = el('div', 'coach-scrim');
    scrim.addEventListener('click', close);

    drawer = el('aside', 'coach-drawer');
    drawer.id = 'coach-drawer';
    drawer.setAttribute('role', 'dialog');
    drawer.setAttribute('aria-label', say.room);
    var head = el('div', 'coach-drawer-head');
    var title = el('span', 'coach-drawer-title', say.room);
    var shut = el('button', 'coach-drawer-close', '✕');
    shut.type = 'button';
    shut.setAttribute('aria-label', say.close);
    shut.addEventListener('click', close);
    head.appendChild(title);
    head.appendChild(shut);

    frame = document.createElement('iframe');
    frame.className = 'coach-frame';
    frame.title = say.room;
    frame.loading = 'lazy';

    drawer.appendChild(head);
    drawer.appendChild(frame);
    document.body.appendChild(scrim);
    document.body.appendChild(drawer);

    window.addEventListener('message', function (event) {
      if (event.origin !== location.origin) return;
      var data = event.data || {};
      if (data.type === 'coach-room-ready') {
        ready = true;
        send();
      }
      if (data.type === 'coach-room-close') close();
    });
  }

  function send() {
    if (!info || !ready || !frame || !frame.contentWindow) return;
    frame.contentWindow.postMessage(
      Object.assign({ type: 'coach-info' }, info),
      location.origin
    );
  }

  function open(withGame, answer) {
    if (withGame) game = text(withGame);
    info = answer || info;
    // The room is filled in the language the search was typed in.
    var said = text(info && info.language);
    if (said) language = said;
    ensure();
    ready = false;
    var url =
      location.origin +
      ROOM +
      '?embed=1&game=' +
      encodeURIComponent(game) +
      '&name=' +
      encodeURIComponent(game) +
      '&language=' +
      encodeURIComponent(language);
    if (frame.getAttribute('src') !== url) frame.setAttribute('src', url);
    scrim.classList.add('is-on');
    drawer.classList.add('is-open');
    document.body.classList.add('coach-room-on');
    if (!opener) {
      opener = el('button', 'coach-open', say.room);
      opener.type = 'button';
      opener.addEventListener('click', function () {
        open();
      });
      document.body.appendChild(opener);
    }
    opener.textContent = game ? say.room + ': ' + game : say.room;
  }

  function close() {
    if (!drawer) return;
    scrim.classList.remove('is-on');
    drawer.classList.remove('is-open');
    document.body.classList.remove('coach-room-on');
  }

  /* the answer names the game: the mark, the picture and the room follow it */
  function sawGame(detail) {
    var name = text(detail && (detail.game || detail.name));
    if (!name) return;
    game = name;
    language = text(detail.language) || language;
    info = {
      game: name,
      language: language,
      text: text(detail.text),
      structured: detail.structured || null,
      sources: detail.sources || null
    };
    window.AigameriaLogo?.showGame?.(name);
    findPicture(name);
    open(name, info);
  }

  document.addEventListener('aigameria:game', function (event) {
    sawGame(event.detail);
  });

  /* a card may name the game itself: /ai/?game=Valorant */
  var params = new URLSearchParams(location.search);
  var named = text(params.get('game') || params.get('name'));
  if (named) {
    sawGame({ game: named });
    asked += 1;
  }

  window.AigameriaRoom = {
    open: open,
    close: close,
    game: function () {
      return game;
    }
  };
}());

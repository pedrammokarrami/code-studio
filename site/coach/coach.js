/*
 * Aigameria — the coach room.
 *
 * One page, three parts: the projector plays a tutorial film, the controls part
 * holds the mapping the coach found, and the whiteboard keeps the analysis and
 * its pictures. The room is opened on its own (/coach/?game=…) from a card, or
 * as the drawer the AI core slides in from the right (/coach/?embed=1&game=…).
 *
 * Nothing here is written by hand: the words are the coach's answer, the images
 * and their addresses come from the web, and a part that is missing says so.
 */
(function () {
  'use strict';

  var ASK = '/aigameria-ask/api/v1/ask';
  var WIKI = 'https://en.wikipedia.org/api/rest_v1/page/summary/';
  var FAVICON = 'https://www.google.com/s2/favicons?sz=128&domain=';
  var TIMEOUT = 120000;

  var params = new URLSearchParams(location.search);
  var game = (params.get('name') || params.get('game') || '').trim();
  var embedded = params.get('embed') === '1';
  var handoff = null;

  var els = {
    room: document.getElementById('room'),
    game: document.getElementById('game'),
    sub: document.getElementById('sub'),
    mark: document.getElementById('mark'),
    hero: document.getElementById('hero'),
    summary: document.getElementById('summary'),
    steps: document.getElementById('steps'),
    controlList: document.getElementById('controlList'),
    shards: document.getElementById('shards'),
    sources: document.getElementById('sources'),
    screenIdle: document.getElementById('screenIdle'),
    screenFrame: document.getElementById('screenFrame'),
    videoUrl: document.getElementById('videoUrl'),
    loadVideo: document.getElementById('loadVideo'),
    findVideo: document.getElementById('findVideo'),
    close: document.getElementById('close')
  };

  if (embedded) document.body.dataset.mode = 'embed';
  if (game) els.game.textContent = game;
  if (els.close) {
    els.close.addEventListener('click', function () {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage({ type: 'coach-room-close' }, location.origin);
        return;
      }
      if (history.length > 1) history.back();
      else location.href = '/';
    });
  }

  document.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape') return;
    if (window.parent && window.parent !== window) {
      window.parent.postMessage({ type: 'coach-room-close' }, location.origin);
    }
  });

  /* the host page hands the answer it already has, so nothing is asked twice */
  window.addEventListener('message', function (event) {
    if (event.origin !== location.origin) return;
    var data = event.data || {};
    if (data.type !== 'coach-info') return;
    handoff = data;
    paint(data);
  });
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'coach-room-ready' }, location.origin);
  }

  function text(value) {
    return String(value == null ? '' : value).trim();
  }

  function el(tag, className, words) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (words != null) node.textContent = words;
    return node;
  }

  function fetchJson(url, options) {
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, TIMEOUT);
    return fetch(url, Object.assign({ signal: controller.signal }, options || {}))
      .then(function (answer) {
        if (!answer.ok) throw new Error('the answer was ' + answer.status);
        return answer.json();
      })
      .finally(function () {
        clearTimeout(timer);
      });
  }

  /* the company behind the game, as the room shows it in its corner */
  var MARKS = [
    ['valorant', 'Riot Games'], ['league of legends', 'Riot Games'], ['riot', 'Riot Games'],
    ['counter-strike', 'Steam'], ['cs2', 'Steam'], ['dota', 'Steam'],
    ['call of duty', 'Activision'], ['warzone', 'Activision'], ['overwatch', 'Activision'],
    ['ea sports', 'EA'], ['fc 2', 'EA'], ['fifa', 'EA'], ['apex', 'EA'],
    ['fortnite', 'Epic Games'], ['rocket league', 'Epic Games'],
    ['nba 2k', '2K'], ['gta', 'Rockstar'], ['minecraft', 'Xbox'], ['halo', 'Xbox'],
    ['mario', 'Nintendo'], ['zelda', 'Nintendo'], ['pokemon', 'Nintendo'],
    ['god of war', 'PlayStation'], ['gran turismo', 'PlayStation'],
    ['assassin', 'Ubisoft'], ['rainbow six', 'Ubisoft'], ['far cry', 'Ubisoft'],
    ['roblox', 'Roblox'], ['final fantasy', 'Square Enix'], ['sonic', 'SEGA']
  ];

  function publisher(name) {
    var low = name.toLowerCase();
    for (var i = 0; i < MARKS.length; i++) {
      if (low.indexOf(MARKS[i][0]) >= 0) return MARKS[i][1];
    }
    return '';
  }

  function paintMark(name) {
    var who = publisher(name);
    if (!who) {
      els.mark.textContent = '';
      els.mark.style.backgroundImage = '';
      return;
    }
    var host = 'www.google.com/s2/favicons?sz=128&domain=';
    els.mark.style.backgroundImage =
      'url("https://' + host + encodeURIComponent(who.toLowerCase().replace(/ /g, '') + '.com') + '")';
    els.mark.title = who;
  }

  /* the picture the web gives for the game, put behind the room */
  function paintHero(name, given) {
    if (given) {
      els.hero.style.backgroundImage = 'url("' + given + '")';
      els.hero.classList.add('is-on');
      return;
    }
    if (!name) return;
    fetchJson(WIKI + encodeURIComponent(name.replace(/ /g, '_')))
      .then(function (body) {
        var image =
          (body && body.thumbnail && body.thumbnail.source) ||
          (body && body.originalimage && body.originalimage.source) ||
          '';
        if (!image) return;
        els.hero.style.backgroundImage = 'url("' + image + '")';
        els.hero.classList.add('is-on');
        window.__coachImage = image;
        if (window.parent && window.parent !== window) {
          window.parent.postMessage({ type: 'coach-image', url: image }, location.origin);
        }
      })
      .catch(function () {
        /* no picture is better than a wrong one */
      });
  }

  /* the keys the coach's words carry, so the controls part is its answer */
  var KEY = /\b(L1|L2|R1|R2|LB|RB|LT|RT|L3|R3|D-?Pad|Dpad|Shift|Ctrl|Space|Tab|Esc|Enter|Mouse|DPI|eDPI|ADS|FOV|Hotkeys?|Keybinds?|Bindings?|Controls?|Q|E|F|G|R|X|Y|A|B|C|V|Z)\b/i;

  function controls(lines) {
    var out = [];
    var seen = {};
    lines.forEach(function (line) {
      var words = text(line);
      if (!words) return;
      var hit = words.match(KEY);
      if (!hit) return;
      var key = hit[1];
      var low = words.toLowerCase();
      if (seen[low]) return;
      seen[low] = true;
      out.push({ key: key, words: words });
    });
    return out.slice(0, 10);
  }

  function renderControls(rows) {
    els.controlList.replaceChildren();
    if (!rows.length) {
      els.controlList.appendChild(
        el('li', 'list-empty', 'کلید و دکمه‌ای در جواب مربی نبود؛ همان پاسخ بالا را بخوان.')
      );
      return;
    }
    rows.forEach(function (row) {
      var item = el('li');
      item.appendChild(el('span', 'key', row.key));
      item.appendChild(el('span', 'words', row.words));
      els.controlList.appendChild(item);
    });
  }

  function renderSteps(lines) {
    els.steps.replaceChildren();
    lines.slice(0, 12).forEach(function (line) {
      var words = text(line);
      if (!words) return;
      els.steps.appendChild(el('li', null, words));
    });
    if (!els.steps.childNodes.length) {
      els.steps.appendChild(el('li', null, 'مرحله‌ای در جواب نبود.'));
    }
  }

  function renderSources(list) {
    els.sources.replaceChildren();
    (list || []).slice(0, 8).forEach(function (source) {
      var url = text(source && source.url);
      if (!url) return;
      var link = el('a', null, text(source.title) || url.replace(/^https?:\/\//, ''));
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener';
      els.sources.appendChild(link);
    });
  }

  /* the film: a link the user gives, or the coach's own search for one */
  function playVideo(url) {
    var raw = text(url);
    if (!raw) return;
    var frame = els.screenFrame;
    frame.replaceChildren();
    var youtube = raw.match(/(?:youtube\.com\/watch\?v=|youtu\.be\/)([\w-]{6,})/);
    if (youtube) {
      var iframe = document.createElement('iframe');
      iframe.src = 'https://www.youtube-nocookie.com/embed/' + youtube[1];
      iframe.allow = 'accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture';
      iframe.allowFullscreen = true;
      iframe.title = game || 'Tutorial';
      frame.appendChild(iframe);
    } else {
      var video = document.createElement('video');
      video.src = raw;
      video.controls = true;
      video.playsInline = true;
      video.autoplay = true;
      frame.appendChild(video);
    }
    frame.hidden = false;
    els.screenIdle.hidden = true;
  }

  function paint(body) {
    var data = body || {};
    var structured = data.structured || data;
    var name = text(data.game || structured.game || game);
    if (name) {
      els.game.textContent = name;
      game = name;
    }
    paintMark(game);
    paintHero(game, data.image);

    var steps = (structured.steps || data.steps || []).map(text).filter(Boolean);
    var settings = (structured.loadout_or_settings || []).map(text).filter(Boolean);
    var tips = (structured.pro_tips || []).map(text).filter(Boolean);
    var summary = text(structured.summary || data.summary);

    els.summary.textContent = summary || 'جمع‌بندی‌ای در جواب نبود.';
    renderSteps(steps.length ? steps : settings);
    renderControls(controls(steps.concat(settings, tips, summary ? [summary] : [])));
    renderSources(structured.sources || data.sources || []);

    var host = name || game || 'this game';
    els.sub.textContent = publisher(host)
      ? publisher(host) + ' · ' + host
      : host;
    els.findVideo.href =
      'https://www.youtube.com/results?search_query=' + encodeURIComponent(host + ' tutorial');

    var pictures = [];
    (structured.sources || data.sources || []).slice(0, 8).forEach(function (source) {
      var url = text(source && source.url);
      if (!url) return;
      try {
        var parsed = new URL(url);
        pictures.push({
          url: 'https://' + FAVICON + parsed.hostname,
          href: url,
          title: text(source.title) || parsed.hostname
        });
      } catch (error) {
        /* a source without a host is not a picture */
      }
    });
    if (window.__coachImage) {
      pictures.unshift({ url: window.__coachImage, href: window.__coachImage, title: host });
    }
    els.shards.replaceChildren();
    pictures.forEach(function (picture) {
      var link = el('a');
      link.href = picture.href;
      link.target = '_blank';
      link.rel = 'noopener';
      link.title = picture.title;
      link.style.backgroundImage = 'url("' + picture.url + '")';
      els.shards.appendChild(link);
    });
  }

  function load() {
    if (!game) {
      els.sub.textContent = 'بازی‌ای داده نشد';
      els.summary.textContent = 'از یک کارت بازی یا از صفحهٔ مربی وارد شو تا اتاق پر شود.';
      return;
    }
    paintMark(game);
    paintHero(game, '');
    els.sub.textContent = 'در حال خواندن منابع…';
    els.room.classList.add('is-loading');

    var question = game + ' best settings, controls and pro tips';
    fetchJson(ASK, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: question, game: game, use_cache: true, include_sources: true })
    })
      .then(function (body) {
        if (handoff) return;
        paint(body);
      })
      .catch(function (error) {
        if (handoff) return;
        els.sub.textContent = 'مربی جواب نداد';
        els.summary.textContent =
          'خواندن منابع نشد (' + String(error.message || error) + '). یک بار دیگر باز کن.';
      })
      .finally(function () {
        els.room.classList.remove('is-loading');
      });
  }

  els.loadVideo.addEventListener('click', function () {
    playVideo(els.videoUrl.value);
  });
  els.videoUrl.addEventListener('keydown', function (event) {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    playVideo(els.videoUrl.value);
  });

  load();
}());

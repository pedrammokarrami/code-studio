/*
 * Aigameria — the coach fills the room.
 *
 * The room is the coaching project's own page, and it only knows the lessons its
 * own API lists (one game, on most days). This asks the Aigameria coach the site
 * runs instead: the game the room was opened for, or anything the player types in
 * the room, and puts the answer into the room itself — the summary, the steps, the
 * settings, the pro tips and the sources they came from.
 *
 * Nothing is invented here. The words are the coach's, the sources are the pages
 * it read, and when it has no answer the panel says so instead of filling itself.
 */
(function () {
  'use strict';

  var ASK = '/aigameria-ask/api/v1/ask';
  var TIMEOUT = 150000;
  var CSS_ID = 'coach-fill-style';

  var params = new URLSearchParams(location.search);
  var game = String(params.get('game') || params.get('name') || '').trim();

  /* The room is filled in the language the search was typed in: the hub hands
     that language over with the game, the coach is asked in it, and the room's
     own words are in it too, so nothing here is in another language. */
  var SPEECH = {
    fa: {
      dir: 'rtl',
      lessons: 'درس و نکات',
      panelLabel: 'درس و نکات مربی',
      closeLabel: 'بستن درس‌ها',
      placeholder: 'بازی یا نکته‌ای که می‌خواهی…',
      field: 'بازی یا نکته',
      go: 'بخوان',
      reading: 'در حال خواندن درس‌ها از مربی…',
      failed: 'مربی الان جواب نداد',
      retry: 'یک بار دیگر بخواه.',
      empty: 'مربی برای این بازی چیزی نفرستاد. یک بار دیگر بخواه.',
      steps: 'قدم به قدم',
      settings: 'تنظیمات و لوداوت',
      tips: 'نکته‌های حرفه‌ای',
      sources: 'منابع',
      source: 'منبع',
    },
    en: {
      dir: 'ltr',
      lessons: 'Lessons and tips',
      panelLabel: 'Coach lessons and tips',
      closeLabel: 'Close the lessons',
      placeholder: 'A game or a tip you want…',
      field: 'A game or a tip',
      go: 'Read',
      reading: 'Reading the lessons from the coach…',
      failed: 'The coach did not answer',
      retry: 'Ask again.',
      empty: 'The coach sent nothing for this game. Ask once more.',
      steps: 'Step by step',
      settings: 'Settings and loadout',
      tips: 'Pro tips',
      sources: 'Sources',
      source: 'Source',
    },
    ar: {
      dir: 'rtl',
      lessons: 'الدروس والنصائح',
      panelLabel: 'دروس المدرّب ونصائحه',
      closeLabel: 'إغلاق الدروس',
      placeholder: 'لعبة أو نصيحة تريدها…',
      field: 'لعبة أو نصيحة',
      go: 'اقرأ',
      reading: 'جارٍ قراءة الدروس من المدرّب…',
      failed: 'لم يجب المدرّب',
      retry: 'اطلب مرة أخرى.',
      empty: 'لم يرسل المدرّب شيئًا لهذه اللعبة. اطلب مرة أخرى.',
      steps: 'خطوة بخطوة',
      settings: 'الإعدادات والتجهيزات',
      tips: 'نصائح احترافية',
      sources: 'المصادر',
      source: 'مصدر',
    },
  };
  var language = String(params.get('language') || '').trim().toLowerCase();
  if (!SPEECH[language]) language = 'fa';
  var say = SPEECH[language];
  var panel = null;
  var body = null;
  var input = null;
  var title = null;
  var asked = 0;
  var picked = false;

  var DISCIPLINES = [
    ['shooter', ['valorant', 'counter-strike', 'cs2', 'csgo', 'cs:go', 'call of duty', 'warzone',
      'modern warfare', 'apex', 'overwatch', 'battlefield', 'pubg', 'tarkov', 'rainbow six', 'halo',
      'destiny', 'marvel rivals', 'the finals', 'fragpunk', 'delta force']],
    ['sport', ['fc', 'fifa', 'nba', 'madden', 'ufc', 'efootball', 'pes', 'nhl', 'mlb', 'tennis',
      'cricket', 'volley']],
    ['racing', ['gran turismo', 'forza', 'f1', 'formula', 'need for speed', 'assetto', 'dirt',
      'rally', 'motogp', 'iracing']],
    ['story', ['god of war', 'elden ring', 'cyberpunk', 'baldur', 'witcher', 'last of us', 'uncharted',
      'zelda', 'assassin', 'red dead', 'gta', 'final fantasy', 'persona', 'sekiro', 'bloodborne',
      'dark souls', 'horizon', 'ghost of tsushima', 'minecraft', 'hollow knight']],
    ['strategy', ['civilization', 'total war', 'age of empires', 'starcraft', 'xcom', 'clash',
      'hearts of iron', 'company of heroes', 'frostpunk']],
  ];

  function disciplineOf(name) {
    var low = ' ' + String(name || '').toLowerCase() + ' ';
    var best = '';
    var size = 0;
    DISCIPLINES.forEach(function (row) {
      row[1].forEach(function (one) {
        if (low.indexOf(one) < 0 || one.length <= size) return;
        best = row[0];
        size = one.length;
      });
    });
    return best;
  }

  function el(tag, className, words) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (words != null) node.textContent = words;
    return node;
  }

  function text(value) {
    return String(value == null ? '' : value).trim();
  }

  /* The coach answers in English (its own search is English), so the room
     translates what it gets into the language the search was typed in, and keeps
     each line on the device, so a line is translated once and never again. */
  var TRANSLATE = '/translate/translate_a/single?client=gtx&dt=t';
  var CACHE = 'aigameria.room.';
  var CHUNK = 700;

  function stamp(line, to) {
    var value = to + '|' + line;
    var hash = 5381;
    for (var i = 0; i < value.length; i++) {
      hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
    }
    return CACHE + (hash >>> 0).toString(36) + '.' + value.length.toString(36);
  }

  function read(key) {
    try {
      return window.localStorage.getItem(key) || '';
    } catch (error) {
      return '';
    }
  }

  function write(key, line) {
    try {
      window.localStorage.setItem(key, line);
    } catch (error) {
      /* a full device keeps nothing; the line is translated again */
    }
  }

  /* A game's name is a name, not a word to translate: the brackets keep it
     whole, so "Valorant" never comes back as something else. */
  function masked(line) {
    var out = String(line || '');
    var name = String(game || '').trim();
    if (!name) return out;
    var pattern = new RegExp('\\b' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'gi');
    return out.replace(pattern, function (found) {
      return '[[' + found + ']]';
    });
  }

  function plain(line) {
    return String(line).replace(/\[\[\s*([^[\]]+?)\s*\]\]/g, '$1');
  }

  /* A piece the translator can take whole, cut where a word ends. */
  function pieces(line) {
    var out = [];
    var rest = String(line);
    while (rest.length > CHUNK) {
      var cut = rest.lastIndexOf(' ', CHUNK);
      if (cut < CHUNK / 2) cut = CHUNK;
      out.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    if (rest) out.push(rest);
    return out;
  }

  function translate(line, to) {
    var wanted = String(line || '').trim();
    if (!wanted) return Promise.resolve('');
    var key = stamp(wanted, to);
    var kept = read(key);
    if (kept) return Promise.resolve(kept);
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, 12000);
    var url =
      TRANSLATE +
      '&sl=auto&tl=' +
      encodeURIComponent(to) +
      '&q=' +
      encodeURIComponent(wanted);
    return fetch(url, { signal: controller.signal })
      .then(function (answer) {
        return answer.ok ? answer.json() : null;
      })
      .then(function (body) {
        return ((body && body[0]) || [])
          .map(function (part) {
            return (part && part[0]) || '';
          })
          .join('')
          .trim();
      })
      .catch(function () {
        return '';
      })
      .finally(function () {
        clearTimeout(timer);
      })
      .then(function (words) {
        if (words) write(key, words);
        // A line the translator did not answer stays as the coach wrote it.
        return words || wanted;
      });
  }

  function translateLine(line, to) {
    return Promise.all(
      pieces(line).map(function (piece) {
        return translate(piece, to);
      })
    ).then(function (parts) {
      return parts.join(' ');
    });
  }

  function translateAll(list, to) {
    return Promise.all(
      list.map(function (line) {
        return translateLine(masked(line), to);
      })
    ).then(function (parts) {
      return parts.map(plain);
    });
  }

  /* The answer in the room's language: its summary, its steps, its settings and
     its tips, with every game name kept as the coach wrote it. */
  function translated(data) {
    if (!language || language === 'en') return Promise.resolve(data);
    var structured = (data && data.structured) || data || {};
    var summary = text(structured.summary);
    var steps = lines(structured.steps);
    var settings = lines(structured.loadout_or_settings);
    var tips = lines(structured.pro_tips);
    if (!summary && !steps.length && !settings.length && !tips.length) {
      return Promise.resolve(data);
    }
    return Promise.all([
      summary ? translateLine(masked(summary), language) : Promise.resolve(''),
      translateAll(steps, language),
      translateAll(settings, language),
      translateAll(tips, language),
    ])
      .then(function (out) {
        if (out[0]) structured.summary = plain(out[0]);
        if (steps.length) structured.steps = out[1];
        if (settings.length) structured.loadout_or_settings = out[2];
        if (tips.length) structured.pro_tips = out[3];
        return data;
      })
      .catch(function () {
        return data;
      });
  }

  function style() {
    if (document.getElementById(CSS_ID)) return;
    var css = document.createElement('style');
    css.id = CSS_ID;
    css.textContent = [
      '.cf-panel{position:fixed;left:12px;right:12px;bottom:12px;z-index:60;max-height:54vh;',
      'display:flex;flex-direction:column;border-radius:18px;overflow:hidden;',
      'background:rgba(6,14,24,.96);border:1px solid rgba(126,194,255,.22);',
      'box-shadow:0 24px 70px rgba(0,0,0,.6);font-family:Vazirmatn,system-ui,sans-serif;',
      'direction:rtl;color:#dceaff;backdrop-filter:blur(14px)}',
      '.cf-head{display:flex;align-items:center;gap:8px;padding:10px 12px;',
      'border-bottom:1px solid rgba(126,194,255,.14)}',
      '.cf-title{flex:1 1 auto;font-size:13px;font-weight:700}',
      '.cf-shut{width:30px;height:30px;border-radius:999px;border:1px solid rgba(126,194,255,.24);',
      'background:rgba(12,24,38,.9);color:#dceaff;cursor:pointer}',
      '.cf-body{overflow:auto;padding:10px 12px 14px;font-size:13px;line-height:1.75}',
      '.cf-body p{margin:0 0 6px}',
      '.cf-body h4{margin:10px 0 4px;font-size:12px;letter-spacing:.4px;color:#7ec2ff}',
      '.cf-body ol,.cf-body ul{margin:0;padding-inline-start:18px}',
      '.cf-body li{margin:2px 0}',
      '.cf-src{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
      '.cf-src a{font-size:11px;padding:3px 8px;border-radius:999px;text-decoration:none;',
      'color:#bfe0ff;border:1px solid rgba(126,194,255,.24);background:rgba(12,24,38,.7)}',
      '.cf-form{display:flex;gap:6px;padding:8px 12px;border-top:1px solid rgba(126,194,255,.14)}',
      '.cf-input{flex:1 1 auto;padding:8px 10px;border-radius:10px;font-size:12px;',
      'border:1px solid rgba(126,194,255,.24);background:rgba(8,18,30,.9);color:#dceaff}',
      '.cf-go{padding:8px 12px;border-radius:10px;border:1px solid rgba(79,216,255,.4);',
      'background:rgba(14,40,60,.9);color:#dceaff;font-size:12px;font-weight:700;cursor:pointer}',
      '.cf-tag{position:fixed;left:12px;bottom:12px;z-index:59;padding:8px 12px;border-radius:999px;',
      'border:1px solid rgba(79,216,255,.34);background:rgba(8,20,32,.88);color:#dceaff;',
      'font-size:12px;font-weight:600;cursor:pointer;font-family:Vazirmatn,system-ui,sans-serif}',
      '.cf-gone{display:none!important}',
      '@media (min-width:820px){.cf-panel{left:auto;width:420px;max-height:62vh}}',
    ].join('');
    document.head.appendChild(css);
  }

  function ensure() {
    style();
    if (panel) return panel;
    panel = el('section', 'cf-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', say.panelLabel);
    panel.style.direction = say.dir;
    var head = el('div', 'cf-head');
    title = el('span', 'cf-title', game ? say.lessons + ' — ' + game : say.lessons);
    var shut = el('button', 'cf-shut', '✕');
    shut.type = 'button';
    shut.setAttribute('aria-label', say.closeLabel);
    shut.addEventListener('click', function () {
      if (panel) panel.remove();
      panel = null;
      var tag = el('button', 'cf-tag', say.lessons);
      tag.type = 'button';
      tag.style.direction = say.dir;
      tag.addEventListener('click', function () {
        tag.remove();
        ensure();
        if (body && !body.childNodes.length && game) ask(game);
      });
      document.body.appendChild(tag);
    });
    head.appendChild(title);
    head.appendChild(shut);
    body = el('div', 'cf-body', say.reading);
    var form = el('form', 'cf-form');
    input = document.createElement('input');
    input.className = 'cf-input';
    input.type = 'search';
    input.placeholder = say.placeholder;
    input.style.direction = say.dir;
    input.setAttribute('aria-label', say.field);
    var go = el('button', 'cf-go', say.go);
    go.type = 'submit';
    form.appendChild(input);
    form.appendChild(go);
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var value = text(input.value);
      if (!value) return;
      game = value;
      if (title) title.textContent = say.lessons + ' — ' + value;
      ask(value);
    });
    panel.appendChild(head);
    panel.appendChild(body);
    panel.appendChild(form);
    document.body.appendChild(panel);
    return panel;
  }

  function askCoach(question, name) {
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, TIMEOUT);
    return fetch(ASK, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        question: question,
        game: name || '',
        include_sources: true,
        use_cache: true,
      }),
      signal: controller.signal,
    })
      .then(function (answer) {
        if (!answer.ok) throw new Error('the coach answered ' + answer.status);
        return answer.json();
      })
      .finally(function () {
        clearTimeout(timer);
      });
  }

  function lines(list) {
    return (list || []).map(text).filter(Boolean);
  }

  /* The answer, laid out in the room: what to do, with what, and where from. */
  function paint(data) {
    ensure();
    var structured = (data && data.structured) || data || {};
    var name = text(structured.game || (data && data.game) || game);
    if (name && title) title.textContent = say.lessons + ' — ' + name;
    body.replaceChildren();

    var summary = text(structured.summary);
    if (summary) body.appendChild(el('p', null, summary));

    var steps = lines(structured.steps);
    if (steps.length) {
      body.appendChild(el('h4', null, say.steps));
      var ordered = document.createElement('ol');
      steps.slice(0, 14).forEach(function (line) {
        ordered.appendChild(el('li', null, line));
      });
      body.appendChild(ordered);
    }

    var settings = lines(structured.loadout_or_settings);
    if (settings.length) {
      body.appendChild(el('h4', null, say.settings));
      var listed = document.createElement('ul');
      settings.slice(0, 14).forEach(function (line) {
        listed.appendChild(el('li', null, line));
      });
      body.appendChild(listed);
    }

    var tips = lines(structured.pro_tips);
    if (tips.length) {
      body.appendChild(el('h4', null, say.tips));
      var tipsList = document.createElement('ul');
      tips.slice(0, 10).forEach(function (line) {
        tipsList.appendChild(el('li', null, line));
      });
      body.appendChild(tipsList);
    }

    var sources = (structured.sources || (data && data.sources) || []).filter(function (one) {
      return one && String(one.url || '').indexOf('http') === 0;
    });
    if (sources.length) {
      body.appendChild(el('h4', null, say.sources));
      var row = el('div', 'cf-src');
      sources.slice(0, 8).forEach(function (one) {
        var link = el('a', null, text(one.title) || say.source);
        link.href = String(one.url);
        link.target = '_blank';
        link.rel = 'noopener';
        row.appendChild(link);
      });
      body.appendChild(row);
    }

    if (!body.childNodes.length) {
      body.appendChild(el('p', null, say.empty));
    }
  }

  function ask(question) {
    var name = text(question) || game;
    if (!name) return;
    asked += 1;
    var mine = asked;
    // A new game is a new room: its style, its lesson and its words follow it.
    picked = false;
    disciplined = false;
    ensure();
    if (body) body.replaceChildren(el('p', null, say.reading));
    pick();
    // The coach searches in English, so it is asked in English, and what it
    // answers is read in the room's own language.
    askCoach(name + ' — lessons, best settings, controls and pro tips', name)
      .then(function (data) {
        // The coach answers in English: its words are read in the search's own
        // language before they reach the room.
        return translated(data).then(function (ready) {
          if (mine !== asked) return;
          paint(ready);
        });
      })
      .catch(function (error) {
        if (mine !== asked || !body) return;
        body.replaceChildren(
          el('p', null, say.failed + ' (' + String(error.message || error) + '). ' + say.retry)
        );
      });
  }

  /* The AI page and the hub hand the answer they already have. */
  window.addEventListener('message', function (event) {
    if (event.origin !== location.origin) return;
    var data = event.data || {};
    if (data.type !== 'coach-info') return;
    var name = text(data.game || (data.structured && data.structured.game));
    if (name) game = name;
    ensure();
    if (data.structured || data.text) translated(data).then(paint);
    else if (game) ask(game);
  });

  /* The room's own list is used when it has the game; the panel covers the rest. */
  function words() {
    if (!game) return [];
    return game.toLowerCase().split(/[\s:·-]+/).filter(function (one) {
      return one.length >= 3;
    });
  }

  function match(one) {
    var low = String(one || '').toLowerCase();
    if (!low || !game) return 0;
    if (low.indexOf(game.toLowerCase()) >= 0) return 3;
    return words().filter(function (word) {
      return low.indexOf(word) >= 0;
    }).length;
  }

  /* The lesson the game is about is chosen here, so the room asks nothing of
     the player: its own picker is put away once the lesson is up. */
  function gone(node) {
    if (!node) return;
    var box = node;
    var height = node.getBoundingClientRect().height || 0;
    var parent = node.parentElement;
    // The field's own frame goes with it, and a box that is more than the field
    // (a row of buttons under it) is left where it is.
    for (var i = 0; i < 3 && parent && parent !== document.body; i++) {
      var rect = parent.getBoundingClientRect();
      if (!height || !rect.height || Math.abs(rect.height - height) > 10) break;
      box = parent;
      height = rect.height;
      parent = parent.parentElement;
    }
    box.classList.add('cf-gone');
    box.style.display = 'none';
  }

  function pickLesson() {
    var select = document.querySelector('select');
    if (!select || select.options.length < 2 || !game) return false;
    var best = null;
    var score = 0;
    Array.prototype.forEach.call(select.options, function (option) {
      if (!option.value) return;
      var own = match(option.textContent);
      if (own > score) {
        best = option;
        score = own;
      }
    });
    if (best && select.value !== best.value) {
      select.value = best.value;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    // The room's own list may have no lesson for this game: its picker is put
    // away all the same, because the game's lessons are the panel's own.
    gone(select);
    return true;
  }

  /* The game's own style is the room's style: the discipline it belongs to is
     pressed for it, so the room changes by itself. */
  function disciplineButtons() {
    var rows = [];
    Array.prototype.forEach.call(document.querySelectorAll('button'), function (node) {
      var name = String(node.textContent || '').trim().toLowerCase();
      var known = DISCIPLINES.some(function (row) {
        return row[0] === name;
      });
      if (known) rows.push(node);
    });
    return rows;
  }

  function hideDisciplineRow() {
    var rows = disciplineButtons();
    if (rows.length < 4) return false;
    var row = rows[0].parentElement;
    if (!row || row === document.body) return false;
    var together = rows.every(function (node) {
      return node.parentElement === row;
    });
    if (!together) return false;
    gone(row);
    return true;
  }

  function pickDiscipline() {
    var wanted = disciplineOf(game);
    if (!wanted) return false;
    var button = disciplineButtons().filter(function (node) {
      return String(node.textContent || '').trim().toLowerCase() === wanted;
    })[0];
    if (!button) return false;
    if (button.getAttribute('aria-pressed') !== 'true') button.click();
    hideDisciplineRow();
    return true;
  }

  var tries = 0;
  var disciplined = false;
  var timer = null;

  /* The room is asked which lesson and which style it is, until it answers. */
  function pick() {
    tries = 0;
    clearInterval(timer);
    if (!game) return;
    timer = setInterval(function () {
      tries += 1;
      var found = false;
      try {
        found = pickLesson();
      } catch (error) {
        found = false;
      }
      if (!found && !disciplined) {
        try {
          disciplined = pickDiscipline();
        } catch (error) {
          disciplined = false;
        }
      }
      if (found || tries > 160) {
        picked = found;
        clearInterval(timer);
      }
    }, 250);
  }

  /* The room redraws itself when a lesson comes in: the picker and the styles
     it was asked no more are put away again each time they come back. */
  setInterval(function () {
    if (!picked && !disciplined) return;
    try {
      if (picked) {
        var select = document.querySelector('select');
        if (select && select.offsetParent !== null) gone(select);
      }
      if (disciplined) hideDisciplineRow();
    } catch (error) {
      /* the room is not there yet */
    }
  }, 1200);

  if (game) ask(game);
}());

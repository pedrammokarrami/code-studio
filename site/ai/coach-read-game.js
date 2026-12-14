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
      '@media (min-width:820px){.cf-panel{left:auto;width:420px;max-height:62vh}}',
    ].join('');
    document.head.appendChild(css);
  }

  function ensure() {
    style();
    if (panel) return panel;
    panel = el('section', 'cf-panel');
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-label', 'درس و نکات مربی');
    var head = el('div', 'cf-head');
    title = el('span', 'cf-title', game ? 'درس و نکات — ' + game : 'درس و نکات');
    var shut = el('button', 'cf-shut', '✕');
    shut.type = 'button';
    shut.setAttribute('aria-label', 'بستن درس‌ها');
    shut.addEventListener('click', function () {
      if (panel) panel.remove();
      panel = null;
      var tag = el('button', 'cf-tag', 'درس و نکات');
      tag.type = 'button';
      tag.addEventListener('click', function () {
        tag.remove();
        ensure();
        if (body && !body.childNodes.length && game) ask(game);
      });
      document.body.appendChild(tag);
    });
    head.appendChild(title);
    head.appendChild(shut);
    body = el('div', 'cf-body', 'در حال خواندن درس‌ها از مربی…');
    var form = el('form', 'cf-form');
    input = document.createElement('input');
    input.className = 'cf-input';
    input.type = 'search';
    input.placeholder = 'بازی یا نکته‌ای که می‌خواهی…';
    input.setAttribute('aria-label', 'بازی یا نکته');
    var go = el('button', 'cf-go', 'بخوان');
    go.type = 'submit';
    form.appendChild(input);
    form.appendChild(go);
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var value = text(input.value);
      if (!value) return;
      game = value;
      if (title) title.textContent = 'درس و نکات — ' + value;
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
    if (name && title) title.textContent = 'درس و نکات — ' + name;
    body.replaceChildren();

    var summary = text(structured.summary);
    if (summary) body.appendChild(el('p', null, summary));

    var steps = lines(structured.steps);
    if (steps.length) {
      body.appendChild(el('h4', null, 'قدم به قدم'));
      var ordered = document.createElement('ol');
      steps.slice(0, 14).forEach(function (line) {
        ordered.appendChild(el('li', null, line));
      });
      body.appendChild(ordered);
    }

    var settings = lines(structured.loadout_or_settings);
    if (settings.length) {
      body.appendChild(el('h4', null, 'تنظیمات و لوداوت'));
      var listed = document.createElement('ul');
      settings.slice(0, 14).forEach(function (line) {
        listed.appendChild(el('li', null, line));
      });
      body.appendChild(listed);
    }

    var tips = lines(structured.pro_tips);
    if (tips.length) {
      body.appendChild(el('h4', null, 'نکته‌های حرفه‌ای'));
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
      body.appendChild(el('h4', null, 'منابع'));
      var row = el('div', 'cf-src');
      sources.slice(0, 8).forEach(function (one) {
        var link = el('a', null, text(one.title) || 'منبع');
        link.href = String(one.url);
        link.target = '_blank';
        link.rel = 'noopener';
        row.appendChild(link);
      });
      body.appendChild(row);
    }

    if (!body.childNodes.length) {
      body.appendChild(el('p', null, 'مربی برای این بازی چیزی نفرستاد. یک بار دیگر بخواه.'));
    }
  }

  function ask(question) {
    var name = text(question) || game;
    if (!name) return;
    asked += 1;
    var mine = asked;
    ensure();
    if (body) body.replaceChildren(el('p', null, 'در حال خواندن درس‌ها از مربی…'));
    askCoach(name + ' — lessons, best settings, controls and pro tips', name)
      .then(function (data) {
        if (mine !== asked) return;
        paint(data);
      })
      .catch(function (error) {
        if (mine !== asked || !body) return;
        body.replaceChildren(
          el('p', null, 'مربی الان جواب نداد (' + String(error.message || error) + '). یک بار دیگر بخواه.')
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
    if (data.structured || data.text) paint(data);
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
    if (!best) return false;
    if (select.value !== best.value) {
      select.value = best.value;
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
    return true;
  }

  function pickDiscipline() {
    var wanted = disciplineOf(game);
    if (!wanted) return false;
    var button = Array.prototype.filter.call(document.querySelectorAll('button'), function (node) {
      return String(node.textContent || '').trim().toLowerCase() === wanted;
    })[0];
    if (!button) return false;
    if (button.getAttribute('aria-pressed') === 'true') return true;
    button.click();
    return true;
  }

  var tries = 0;
  var disciplined = false;
  var timer = setInterval(function () {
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

  if (game) ask(game);
}());

/*
 * Aigameria — the game the room was opened for.
 *
 * The room is the coaching project's own page, and it has no idea why it was
 * opened. This reads the address it was opened at: `/coach/?game=Valorant`, the
 * one the AI core and the hub's cards use, and picks that game's lesson in the
 * room's own list. When the list has no lesson for it, the discipline that fits
 * the game is chosen instead, so the room is never left on an empty screen.
 *
 * Nothing is invented: the lesson chosen is one the room itself lists, and a game
 * the room does not list only chooses a discipline, never a lesson.
 */
(function () {
  'use strict';

  var params = new URLSearchParams(location.search);
  var game = String(params.get('game') || params.get('name') || '').trim();
  if (!game) return;

  var words = game.toLowerCase().split(/[\s:·-]+/).filter(function (word) {
    return word.length >= 3;
  });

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
    var low = ' ' + name.toLowerCase() + ' ';
    var best = '';
    var size = 0;
    DISCIPLINES.forEach(function (row) {
      row[1].forEach(function (title) {
        if (low.indexOf(title) < 0 || title.length <= size) return;
        best = row[0];
        size = title.length;
      });
    });
    return best;
  }

  function match(text) {
    var low = String(text || '').toLowerCase();
    if (!low) return 0;
    if (low.indexOf(game.toLowerCase()) >= 0) return 3;
    var hits = words.filter(function (word) {
      return low.indexOf(word) >= 0;
    }).length;
    return hits;
  }

  function pickLesson() {
    var select = document.querySelector('select');
    if (!select || select.options.length < 2) return false;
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
    if (select.value === best.value) return true;
    select.value = best.value;
    select.dispatchEvent(new Event('input', { bubbles: true }));
    select.dispatchEvent(new Event('change', { bubbles: true }));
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
    var picked = false;
    try {
      picked = pickLesson();
    } catch (error) {
      picked = false;
    }
    // The lesson list fills after the page opens, so the discipline is only a
    // first guess: the loop keeps looking for the game's own lesson after it.
    if (!picked && !disciplined) {
      try {
        disciplined = pickDiscipline();
      } catch (error) {
        disciplined = false;
      }
    }
    if (picked || tries > 160) clearInterval(timer);
  }, 250);

  document.addEventListener('DOMContentLoaded', function () {
    pickLesson();
  });
}());

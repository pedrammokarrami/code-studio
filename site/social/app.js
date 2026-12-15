/* AIGAMERIA social — every word on this page comes from the API.
 *
 * Nothing is written here but the label of a control: the games are
 * /api/v1/games, the lounges are /api/v1/social/rooms, a lounge's history is
 * its own messages, the clubs are /api/v1/clubs, the arena is
 * /api/v1/arena/matches and the store is /api/v1/storefront/items. A room
 * speaks over /ws/social/:room, and the player is the hub's own session.
 */
(function () {
  'use strict';

  var API = '/api/v1';
  var TOKEN_KEY = 'aigameria.token';
  var SVG = 'http://www.w3.org/2000/svg';

  var view = document.getElementById('view');
  var dock = document.getElementById('dock');
  var menuBtn = document.getElementById('menuBtn');
  var soundBtn = document.getElementById('soundBtn');
  var installBtn = document.getElementById('installBtn');
  var meBtn = document.getElementById('meBtn');
  var meFace = document.getElementById('meFace');
  var sheet = document.getElementById('sheet');
  var sheetTitle = document.getElementById('sheetTitle');
  var sheetBody = document.getElementById('sheetBody');
  var sheetClose = document.getElementById('sheetClose');
  var toast = document.getElementById('toast');
  var toastText = document.getElementById('toastText');
  var toastClose = document.getElementById('toastClose');
  var socialBadge = document.getElementById('socialBadge');
  var alertBadge = document.getElementById('alertBadge');

  var state = {
    token: '',
    me: null,
    tab: 'home',
    room: null,
    socket: null,
    hint: null,
    games: {},
    rooms: [],
    clubs: [],
    matches: [],
    items: [],
    followers: [],
    sound: true,
    invited: '',
  };

  var TABS = ['home', 'explore', 'find', 'social', 'alerts'];
  var REACTIONS = ['\u{1F44D}', '\u{1F525}', '\u{1F602}', '\u{1F3AF}'];

  /* ---- the pieces every screen is built from ---------------------------- */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function icon(name, size) {
    var svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', size ? 'ic ' + size : 'ic');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(SVG, 'use');
    use.setAttribute('href', '#' + name);
    svg.appendChild(use);
    return svg;
  }

  function say(text) {
    if (!text) { toast.hidden = true; return; }
    toastText.textContent = text;
    toast.hidden = false;
  }

  toastClose.addEventListener('click', function () { say(''); });

  function initials(text) {
    var words = String(text || '').replace(/[^0-9A-Za-z\u00C0-\u024F ]/g, ' ').trim().split(/\s+/);
    var mark = '';
    for (var i = 0; i < words.length && mark.length < 2; i++) {
      if (words[i]) mark += words[i].charAt(0);
    }
    return (mark || '\u00B7').toUpperCase();
  }

  function time(iso) {
    if (!iso) return '';
    var at = new Date(iso);
    if (isNaN(at.getTime())) return '';
    var clock = at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return at.toDateString() === new Date().toDateString()
      ? clock
      : at.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + clock;
  }

  function count(value) {
    var n = Number(value);
    return isFinite(n) ? n : 0;
  }

  function pill(text, tone) {
    return el('span', tone ? 'pill ' + tone : 'pill', text);
  }

  function livePill(text) {
    var node = pill('', 'live');
    node.appendChild(el('i', 'dot'));
    node.appendChild(el('span', null, text));
    return node;
  }

  function ask(path, body, method) {
    var options = { headers: { 'content-type': 'application/json' } };
    if (body !== undefined && body !== null) {
      options.method = method || 'POST';
      options.body = JSON.stringify(body);
    }
    return fetch(API + path, options)
      .then(function (answer) {
        return answer.json()
          .then(function (payload) {
            return { ok: answer.ok, data: (payload && payload.data) || null, detail: (payload && payload.detail) || '' };
          })
          .catch(function () { return { ok: answer.ok, data: null, detail: '' }; });
      })
      .catch(function () { return { ok: false, data: null, detail: '' }; });
  }

  function opening(text, sub, mark) {
    var card = el('button', 'card');
    card.type = 'button';
    var head = el('div', 'card-head');
    head.appendChild(el('span', 'mark', mark));
    var titles = el('div', 'card-titles');
    titles.appendChild(el('h3', null, text));
    if (sub) titles.appendChild(el('span', 'sub', sub));
    head.appendChild(titles);
    card.appendChild(head);
    return { card: card, head: head, titles: titles };
  }

  function title(text, tail) {
    var head = el('h2', 'section-title');
    head.appendChild(el('span', null, text));
    if (tail) head.appendChild(el('span', null, tail));
    view.appendChild(head);
  }

  /* ---- the page while a section is being read --------------------------- */

  function loading(rows) {
    var box = document.createDocumentFragment();
    for (var i = 0; i < (rows || 3); i++) {
      var card = el('div', 'card skeleton');
      card.appendChild(el('span', 'sk sk-title'));
      card.appendChild(el('span', 'sk sk-line'));
      var row = el('div', 'sk-row');
      row.appendChild(el('span', 'sk sk-pill'));
      row.appendChild(el('span', 'sk sk-pill'));
      card.appendChild(row);
      box.appendChild(card);
    }
    view.replaceChildren(box);
  }

  function empty(text, link) {
    var box = el('div', 'empty');
    var mark = el('span', 'mark');
    mark.appendChild(icon('i-social'));
    box.appendChild(mark);
    box.appendChild(el('p', null, text));
    if (link) {
      var go = el('a', 'btn ghost small', 'Sign in at the hub');
      go.href = '/';
      box.appendChild(go);
    }
    return box;
  }

  /* ---- the player the hub signed in ------------------------------------ */

  function readMe() {
    var token = '';
    try { token = localStorage.getItem(TOKEN_KEY) || ''; } catch (error) { token = ''; }
    state.token = token;
    if (!token) { meFace.textContent = '?'; return Promise.resolve(null); }
    return ask('/users/session?token=' + encodeURIComponent(token)).then(function (out) {
      if (out.ok && out.data) {
        state.me = out.data;
        var profile = out.data.profile || {};
        var name = String(profile.display_name || profile.username || '');
        meFace.textContent = initials(name || out.data.user_id);
        return out.data;
      }
      state.me = null;
      meFace.textContent = '?';
      return null;
    });
  }

  /* ---- the invite: once for each player, and it never stands in the way --- */

  var INVITE_KEY = 'aigameria.invite';

  function inviteName() {
    if (!state.me) return '';
    var profile = state.me.profile || {};
    return String(profile.display_name || profile.username || '');
  }

  function inviteSeen(who) {
    if (!who || state.invited === who) return true;
    try { return localStorage.getItem(INVITE_KEY + '.' + who) === 'seen'; } catch (error) { return false; }
  }

  function inviteKept(who) {
    state.invited = who;
    try { localStorage.setItem(INVITE_KEY + '.' + who, 'seen'); } catch (error) { /* storage off */ }
  }

  function invitedBy() {
    var name = '';
    try { name = String(new URLSearchParams(location.search).get('invite') || '').trim(); } catch (error) { name = ''; }
    return name.slice(0, 80);
  }

  function inviteCard(from) {
    var box = el('section', 'invite');
    var head = el('div', 'invite-head');
    var mark = el('span', 'mark');
    mark.appendChild(icon('i-users'));
    head.appendChild(mark);
    head.appendChild(el('h2', null, from ? 'You are invited' : 'Invite a player'));
    var close = el('button', 'icon-btn');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close the invite');
    close.appendChild(icon('i-close'));
    close.addEventListener('click', function () { box.remove(); });
    head.appendChild(close);
    box.appendChild(head);

    if (from) {
      box.appendChild(el('p', null, from + ' asks you beside them in the lounge: this is the page, and there is no code to enter.'));
      var here = el('button', 'btn primary small');
      here.type = 'button';
      here.appendChild(el('span', null, 'Start here'));
      here.addEventListener('click', function () { box.remove(); });
      box.appendChild(here);
      return box;
    }

    box.appendChild(el('p', null, 'Send this to a player you want beside you in the lounge: it opens the page as it is, with no code to enter.'));
    var link = location.origin + '/social/?invite=' + encodeURIComponent(inviteName());
    box.appendChild(el('span', 'invite-link', link));
    var row = el('div', 'row');
    var copy = el('button', 'btn primary small');
    copy.type = 'button';
    copy.appendChild(el('span', null, 'Copy the invite'));
    copy.addEventListener('click', function () {
      if (!navigator.clipboard || !navigator.clipboard.writeText) {
        say('The invite is the address above: copy it by hand.');
        return;
      }
      navigator.clipboard.writeText(link).then(function () {
        say('The invite is copied: send it to a player.');
      }, function () {
        say('The invite is the address above: copy it by hand.');
      });
    });
    var later = el('button', 'btn ghost small');
    later.type = 'button';
    later.appendChild(el('span', null, 'Not now'));
    later.addEventListener('click', function () { box.remove(); });
    row.appendChild(copy);
    row.appendChild(later);
    box.appendChild(row);
    return box;
  }

  /* It is put above the first section, and it is kept for the player as soon
     as it is drawn, so no visit after this one shows it again. The player an
     invite brought here is shown it once on the device, signed in or not. */
  function paintInvite() {
    var from = invitedBy();
    var who = from ? 'invited.' + from : (state.me ? state.me.user_id : '');
    if (!who || inviteSeen(who)) return;
    inviteKept(who);
    view.insertBefore(inviteCard(from), view.firstChild);
  }

  /* ---- the five sections ----------------------------------------------- */

  function paintDock() {
    Array.prototype.forEach.call(dock.querySelectorAll('button'), function (button) {
      if (button.getAttribute('data-tab') === state.tab) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    });
    var unread = state.clubs.reduce(function (sum, club) { return sum + count(club.unread_count); }, 0);
    socialBadge.hidden = unread === 0;
    socialBadge.textContent = unread > 99 ? '99+' : String(unread);
    alertBadge.hidden = state.followers.length === 0;
    alertBadge.textContent = state.followers.length > 99 ? '99+' : String(state.followers.length);
  }

  function open(tab) {
    closeSocket();
    state.room = null;
    state.tab = tab;
    paintDock();
    if (tab === 'home') return paintHome();
    if (tab === 'explore') return paintExplore();
    if (tab === 'find') return paintFind();
    if (tab === 'social') return paintSocial();
    return paintAlerts();
  }

  dock.addEventListener('click', function (event) {
    var button = event.target.closest('button[data-tab]');
    if (button) open(button.getAttribute('data-tab'));
  });

  /* ---- home: the lounges, last spoken first ---------------------------- */

  function gamesByName(games) {
    var byId = {};
    games.forEach(function (game) { byId[String(game.game_id || '').toLowerCase()] = game; });
    return byId;
  }

  function roomCard(room) {
    var name = String(room.room_name || room.room_id || '');
    var game = state.games[String(room.game_id || '').toLowerCase()] || null;
    var gameName = game && game.name ? String(game.name) : String(room.game_id || '');
    var card = opening(name, gameName, initials(gameName || name));
    card.card.appendChild(el('p', 'line', String(room.last_message || '') || 'No message in this lounge yet: say the first one.'));
    var meta = el('div', 'meta');
    var live = count(room.occupants);
    if (live) meta.appendChild(livePill(live + ' online'));
    var messages = count(room.message_count);
    meta.appendChild(pill(messages + (messages === 1 ? ' message' : ' messages')));
    if (room.last_message_at) meta.appendChild(pill(time(room.last_message_at)));
    card.card.appendChild(meta);
    card.card.addEventListener('click', function () { openRoom(room); });
    return card;
  }

  function paintHome() {
    loading();
    return Promise.all([ask('/games'), ask('/social/rooms')]).then(function (out) {
      var games = (out[0].data && out[0].data.games) || [];
      var rooms = (out[1].data && out[1].data.rooms) || [];
      state.games = gamesByName(games);
      state.rooms = rooms;
      view.replaceChildren();
      if (!out[1].ok) { view.appendChild(empty('The lounges did not answer: try again in a moment.')); return; }
      title('Lounges', count(rooms.length) ? rooms.length + ' open' : '');
      if (!rooms.length) {
        view.appendChild(empty('The hub has opened no lounge yet: it makes one from every game it learns.'));
        return;
      }
      rooms.sort(function (a, b) {
        return String(b.last_message_at || '').localeCompare(String(a.last_message_at || ''));
      });
      var list = el('div', 'rooms');
      rooms.forEach(function (room) { list.appendChild(roomCard(room).card); });
      view.appendChild(list);
    });
  }

  /* ---- explore: the games the hub knows, and their lounges --------------- */

  function paintExplore() {
    loading();
    return Promise.all([ask('/games'), ask('/social/rooms')]).then(function (out) {
      var games = (out[0].data && out[0].data.games) || [];
      var rooms = (out[1].data && out[1].data.rooms) || [];
      state.games = gamesByName(games);
      state.rooms = rooms;
      view.replaceChildren();
      if (!out[0].ok) { view.appendChild(empty('The games did not answer: try again in a moment.')); return; }
      title('Explore', count(games.length) + ' games');
      if (!games.length) { view.appendChild(empty('The hub has learned no game yet.')); return; }
      var list = el('div', 'rooms');
      games.forEach(function (game) {
        var name = String(game.name || game.game_id || '');
        var card = opening(name, String(game.game_id || ''), initials(name));
        var about = String(game.genre || game.realm || '');
        if (about) card.card.appendChild(el('p', 'line', about));
        var meta = el('div', 'meta');
        var lounge = rooms.filter(function (room) {
          return String(room.game_id || '').toLowerCase() === String(game.game_id || '').toLowerCase();
        })[0];
        if (lounge) {
          meta.appendChild(pill(count(lounge.message_count) + ' messages'));
          card.card.addEventListener('click', function () { openRoom(lounge); });
        } else {
          meta.appendChild(pill('No lounge yet'));
        }
        card.card.appendChild(meta);
        list.appendChild(card.card);
      });
      view.appendChild(list);
    });
  }

  /* ---- find: the matches the arena has opened --------------------------- */

  function paintFind() {
    loading();
    return ask('/arena/matches').then(function (out) {
      view.replaceChildren();
      if (!out.ok) { view.appendChild(empty('The arena did not answer: try again in a moment.')); return; }
      var matches = (out.data && out.data.matches) || [];
      state.matches = matches;
      title('Find a match', count(matches.length) ? matches.length + ' open' : '');
      if (!matches.length) {
        view.appendChild(empty('No match is open: the arena opens one from a challenge.'));
        return;
      }
      var list = el('div', 'rooms');
      matches.forEach(function (match) {
        var name = String(match.title || match.challenge_id || '');
        var card = opening(name, String(match.mode || ''), initials(name));
        var about = String(match.description || '');
        if (about) card.card.appendChild(el('p', 'line', about));
        var meta = el('div', 'meta');
        if (match.status) meta.appendChild(pill(String(match.status), String(match.status) === 'live' ? 'live' : null));
        if (match.capacity) {
          meta.appendChild(pill(count(match.squad_size) + ' / ' + count(match.capacity) + ' players'));
        }
        var wager = match.wager_amount != null ? match.wager_amount : match.wager_coins;
        if (wager != null) meta.appendChild(pill(wager + ' ' + String(match.currency || 'coins'), 'gold'));
        card.card.appendChild(meta);
        list.appendChild(card.card);
      });
      view.appendChild(list);
    });
  }

  /* ---- social: the clubs the hub has, and the lounges to speak in -------- */

  function paintSocial() {
    loading();
    return ask('/clubs').then(function (out) {
      var body = (out.data || {});
      var clubs = body.clubs || body.items || [];
      state.clubs = clubs;
      view.replaceChildren();
      paintDock();
      title('Clubs', count(clubs.length) ? count(clubs.length) + ' open' : '');
      if (!out.ok) { view.appendChild(empty('The clubs did not answer: try again in a moment.')); return; }
      var row = el('div', 'row');
      var make = el('button', 'btn primary small');
      make.type = 'button';
      make.appendChild(icon('i-plus', 'ic--sm'));
      make.appendChild(el('span', null, 'New club'));
      make.addEventListener('click', paintCreateClub);
      row.appendChild(make);
      view.appendChild(row);
      if (!clubs.length) {
        view.appendChild(empty('No club exists yet: the first one is yours to make.', !state.me));
      } else {
        var list = el('div', 'rooms');
        clubs.forEach(function (club) { list.appendChild(clubCard(club)); });
        view.appendChild(list);
      }
      var lounges = el('div', 'row');
      var go = el('button', 'btn small');
      go.type = 'button';
      go.appendChild(icon('i-social', 'ic--sm'));
      go.appendChild(el('span', null, 'Lounges'));
      go.addEventListener('click', function () { open('home'); });
      lounges.appendChild(go);
      var explore = el('button', 'btn small');
      explore.type = 'button';
      explore.addEventListener('click', function () { open('explore'); });
      explore.appendChild(icon('i-explore', 'ic--sm'));
      explore.appendChild(el('span', null, 'Games'));
      lounges.appendChild(explore);
      view.appendChild(lounges);
    });
  }

  function memberClub(club) {
    return Boolean(club.joined);
  }

  function clubCard(club) {
    var name = String(club.name || club.club_id || '');
    var card = opening(name, String(club.game_title || club.game_slug || ''), initials(name));
    var about = String(club.description || '');
    if (about) card.card.appendChild(el('p', 'line', about));
    var meta = el('div', 'meta');
    if (club.tag) meta.appendChild(pill(String(club.tag)));
    if (club.member_count != null) {
      var n = count(club.member_count);
      meta.appendChild(pill(n + (n === 1 ? ' member' : ' members')));
    }
    card.card.appendChild(meta);
    card.card.addEventListener('click', function () { openClub(club); });
    return card.card;
  }

  function openClub(club) {
    state.room = null;
    loading(1);
    var id = String(club.club_id || club.id || '');
    Promise.all([
      ask('/clubs/' + encodeURIComponent(id)),
      ask('/clubs/' + encodeURIComponent(id) + '/members'),
    ]).then(function (out) {
      view.replaceChildren();
      if (!out[0].ok) { view.appendChild(empty('The club did not answer: try again in a moment.')); return; }
      var detail = (out[0].data && out[0].data.club) || club;
      var members = (out[1].data && out[1].data.members) || [];
      var name = String(detail.name || id);
      var bar = el('div', 'room-head');
      var back = el('button', 'icon-btn');
      back.type = 'button';
      back.setAttribute('aria-label', 'Back to the clubs');
      back.appendChild(icon('i-back'));
      back.addEventListener('click', paintSocial);
      bar.appendChild(back);
      var head = el('div', 'room-id');
      head.appendChild(el('h2', null, name));
      var game = String(detail.game_title || detail.game_slug || '');
      if (game) head.appendChild(el('span', 'sub', game));
      bar.appendChild(head);
      view.appendChild(bar);

      var card = el('div', 'card');
      var about = String(detail.description || '');
      if (about) card.appendChild(el('p', 'line', about));
      var meta = el('div', 'meta');
      if (detail.tag) meta.appendChild(pill(String(detail.tag)));
      if (detail.member_count != null) meta.appendChild(pill(count(detail.member_count) + ' members'));
      var joined = memberClub(detail) || members.some(function (one) {
        return String(one.user_id || one.id || '') === String(state.me && state.me.user_id);
      });
      if (state.me) {
        var act = el('button', joined ? 'btn ghost small' : 'btn primary small');
        act.type = 'button';
        act.appendChild(el('span', null, joined ? 'Leave this club' : 'Join this club'));
        act.addEventListener('click', function () {
          act.disabled = true;
          ask('/clubs/' + encodeURIComponent(id) + (joined ? '/leave' : '/join'), { user_id: state.me.user_id })
            .then(function (answer) {
              if (!answer.ok) { act.disabled = false; say(answer.detail || 'The club did not answer.'); return; }
              openClub(detail);
            });
        });
        meta.appendChild(act);
      }
      card.appendChild(meta);
      view.appendChild(card);

      if (members.length) {
        var total = count(detail.member_count) || members.length;
        title('Members', String(total));
        var roster = el('div', 'card');
        var rosterHead = el('div', 'card-head');
        rosterHead.appendChild(el('span', 'mark', initials(name)));
        var rosterTitles = el('div', 'card-titles');
        rosterTitles.appendChild(el('h3', null, total + (total === 1 ? ' player' : ' players')));
        if (members.length > 30) rosterTitles.appendChild(el('span', 'sub', 'the first 30'));
        rosterHead.appendChild(rosterTitles);
        roster.appendChild(rosterHead);
        roster.appendChild(el('p', 'line', members.slice(0, 30).map(function (one) {
          return String(one.display_name || one.username || one.user_id || '');
        }).join(' \u00B7 ')));
        view.appendChild(roster);
      }
      if (!state.me) view.appendChild(empty('Sign in at the hub to join this club.', true));
    });
  }

  function paintCreateClub() {
    view.replaceChildren();
    if (!state.me) { view.appendChild(empty('Sign in at the hub to make a club.', true)); return; }
    var bar = el('div', 'room-head');
    var back = el('button', 'icon-btn');
    back.type = 'button';
    back.setAttribute('aria-label', 'Back to the clubs');
    back.appendChild(icon('i-back'));
    back.addEventListener('click', paintSocial);
    bar.appendChild(back);
    var head = el('div', 'room-id');
    head.appendChild(el('h2', null, 'New club'));
    bar.appendChild(head);
    view.appendChild(bar);

    var form = el('form', 'card');
    function field(text, name, placeholder) {
      var line = el('label', 'field');
      line.appendChild(el('span', null, text));
      var input = el('input');
      input.name = name;
      input.placeholder = placeholder || '';
      input.maxLength = 160;
      line.appendChild(input);
      form.appendChild(line);
      return input;
    }
    var name = field('Club name', 'name');
    var tag = field('Tag', 'tag');
    var game = field('Game', 'game_slug');
    var about = field('About', 'description');
    var send = el('button', 'btn primary');
    send.type = 'submit';
    send.appendChild(el('span', null, 'Create the club'));
    form.appendChild(send);
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var text = String(name.value || '').trim();
      if (!text) { say('The club needs a name.'); return; }
      send.disabled = true;
      ask('/clubs', {
        user_id: state.me.user_id,
        name: text,
        tag: String(tag.value || '').trim(),
        game_slug: String(game.value || '').trim(),
        description: String(about.value || '').trim(),
      }).then(function (answer) {
        send.disabled = false;
        if (!answer.ok) { say(answer.detail || 'The club was not made.'); return; }
        var made = (answer.data && answer.data.club) || null;
        if (made) openClub(made);
        else paintSocial();
      });
    });
    view.appendChild(form);
  }

  /* ---- alerts: the players who followed this one ------------------------ */

  function paintAlerts() {
    if (!state.me) {
      view.replaceChildren(empty('Sign in at the hub to keep your followers here.', true));
      state.followers = [];
      paintDock();
      return Promise.resolve(null);
    }
    loading();
    return ask('/users/' + encodeURIComponent(state.me.user_id) + '/followers').then(function (out) {
      view.replaceChildren();
      var followers = (out.data && (out.data.followers || out.data.users)) || [];
      state.followers = followers;
      paintDock();
      if (!out.ok) { view.appendChild(empty('The followers did not answer: try again in a moment.')); return; }
      title('Alerts', count(followers.length) ? followers.length + ' players' : '');
      if (!followers.length) {
        view.appendChild(empty('Nobody follows you yet: speak in a lounge and they will.'));
        return;
      }
      var list = el('div', 'rooms');
      followers.forEach(function (one) {
        var name = String(one.display_name || one.username || one.user_id || '');
        list.appendChild(opening(name, String(one.username || 'player'), initials(name)).card);
      });
      view.appendChild(list);
    });
  }

  /* ---- one lounge, opened: its history, its socket and its composer ------ */

  function messageNode(message) {
    var mine = Boolean(state.me && String(message.user_id) === String(state.me.user_id));
    var who = String(message.display_name || message.username || message.user_id || '');
    var box = el('div', mine ? 'msg mine' : 'msg');
    box.setAttribute('data-message', String(message.message_id || ''));
    var head = el('div', 'from');
    head.appendChild(el('span', 'name', who));
    head.appendChild(el('span', 'at', time(message.created_at)));
    box.appendChild(head);
    box.appendChild(el('p', 'body', String(message.content || '')));
    var bar = el('div', 'meta');
    (message.reactions || []).forEach(function (one) {
      var emoji = String(one.emoji || '');
      var mark = pill(emoji + ' ' + count(one.count));
      mark.setAttribute('data-emoji', emoji);
      mark.setAttribute('data-count', String(count(one.count)));
      bar.appendChild(mark);
    });
    if (state.me) {
      var add = el('button', 'react-add');
      add.type = 'button';
      add.setAttribute('aria-label', 'React to this message');
      add.appendChild(icon('i-plus', 'ic--sm'));
      var pick = el('div', 'react');
      REACTIONS.forEach(function (emoji) {
        var one = el('button', 'react-one', emoji);
        one.type = 'button';
        one.setAttribute('aria-label', 'React');
        one.addEventListener('click', function (event) {
          event.stopPropagation();
          react(message.message_id, emoji);
        });
        pick.appendChild(one);
      });
      add.addEventListener('click', function (event) {
        event.stopPropagation();
        pick.classList.toggle('open');
      });
      bar.appendChild(add);
      bar.appendChild(pick);
    }
    if (bar.childNodes.length) box.appendChild(bar);
    return box;
  }

  function append(message) {
    var list = document.getElementById('messages');
    if (!list || !message || !String(message.content || '').trim()) return;
    var id = String(message.message_id || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (id && list.querySelector('.msg[data-message="' + id + '"]')) return;
    var holder = list.querySelector('.empty');
    if (holder) holder.remove();
    list.appendChild(messageNode(message));
    toBottom();
  }

  /* the page does the scrolling here: the list of messages is as tall as the
     room it stands in, so the last one is brought up above the composer. */
  function toBottom() {
    var list = document.getElementById('messages');
    var last = list && list.lastElementChild;
    if (!last || typeof last.scrollIntoView !== 'function') return;
    last.scrollIntoView({ block: 'end' });
  }

  function react(messageId, emoji) {
    if (!state.socket || state.socket.readyState !== 1) { say('The lounge is not connected: open it again.'); return; }
    state.socket.send(JSON.stringify({ type: 'reaction', message_id: messageId, emoji: emoji }));
  }

  function markReaction(messageId, emoji) {
    var id = String(messageId || '').replace(/[^A-Za-z0-9_-]/g, '');
    var node = id ? document.querySelector('.msg[data-message="' + id + '"]') : null;
    if (!node) return;
    var bar = node.querySelector('.meta');
    if (!bar) { bar = el('div', 'meta'); node.appendChild(bar); }
    var held = null;
    Array.prototype.forEach.call(bar.querySelectorAll('.pill[data-emoji]'), function (one) {
      if (one.getAttribute('data-emoji') === emoji) held = one;
    });
    if (held) {
      var n = count(held.getAttribute('data-count')) + 1;
      held.setAttribute('data-count', String(n));
      held.textContent = emoji + ' ' + n;
      return;
    }
    var fresh = pill(emoji + ' 1');
    fresh.setAttribute('data-emoji', emoji);
    fresh.setAttribute('data-count', '1');
    bar.insertBefore(fresh, bar.firstChild);
  }

  function closeSocket() {
    if (state.socket) {
      try { state.socket.close(); } catch (error) { /* it is gone */ }
      state.socket = null;
    }
    state.hint = null;
  }

  function openRoom(room) {
    closeSocket();
    state.room = room;
    state.tab = 'home';
    paintDock();
    loading(2);
    var name = String(room.room_name || room.room_id || '');
    var game = state.games[String(room.game_id || '').toLowerCase()] || null;
    var gameName = game && game.name ? String(game.name) : String(room.game_id || '');
    ask('/social/rooms/' + encodeURIComponent(room.room_id) + '/messages').then(function (out) {
      view.replaceChildren();
      var bar = el('div', 'room-head');
      var back = el('button', 'icon-btn');
      back.type = 'button';
      back.setAttribute('aria-label', 'Back to the lounges');
      back.appendChild(icon('i-back'));
      back.addEventListener('click', function () { open('home'); });
      bar.appendChild(back);
      var head = el('div', 'room-id');
      head.appendChild(el('h2', null, name));
      if (gameName) head.appendChild(el('span', 'sub', gameName));
      bar.appendChild(head);
      var people = livePill(count(room.occupants) + ' in the lounge');
      people.hidden = !count(room.occupants);
      bar.appendChild(people);
      view.appendChild(bar);
      if (!out.ok) { view.appendChild(empty('The lounge did not answer: try again in a moment.')); return; }

      var messages = (out.data && out.data.messages) || [];
      var list = el('div', 'messages');
      list.id = 'messages';
      if (!messages.length) list.appendChild(empty('No message in this lounge yet: say the first one.'));
      else messages.forEach(function (message) { list.appendChild(messageNode(message)); });
      view.appendChild(list);

      var typing = el('p', 'typing', '');
      view.appendChild(typing);
      state.hint = { people: people, typing: typing };

      if (state.me) {
        var composer = el('form', 'composer');
        var input = el('input');
        input.type = 'text';
        input.placeholder = 'Write to the lounge';
        input.setAttribute('aria-label', 'Your message');
        input.maxLength = 800;
        var send = el('button', 'send');
        send.type = 'submit';
        send.setAttribute('aria-label', 'Send the message');
        send.appendChild(icon('i-send'));
        composer.appendChild(input);
        composer.appendChild(send);
        composer.addEventListener('submit', function (event) {
          event.preventDefault();
          var text = String(input.value || '').trim();
          if (!text) return;
          send.disabled = true;
          ask('/social/rooms/' + encodeURIComponent(room.room_id) + '/messages', {
            user_id: state.me.user_id,
            content: text,
          }).then(function (answer) {
            send.disabled = false;
            if (!answer.ok) { say(answer.detail || 'The lounge did not take the message.'); return; }
            input.value = '';
            if (answer.data) append(answer.data);
          });
        });
        input.addEventListener('input', function () {
          if (!state.socket || state.socket.readyState !== 1) return;
          state.socket.send(JSON.stringify({ type: 'typing', is_typing: Boolean(input.value) }));
        });
        view.appendChild(composer);
        openSocket(room);
      } else {
        view.appendChild(empty('Sign in at the hub to write in this lounge.', true));
      }
      list.scrollTop = 0;
      if (messages.length) toBottom();
    });
  }

  function setPeople(live) {
    if (!state.hint || !state.hint.people) return;
    var node = state.hint.people;
    node.hidden = !live;
    var word = node.querySelector('span');
    if (word) word.textContent = live + ' in the lounge';
  }

  function openSocket(room) {
    closeSocket();
    var scheme = location.protocol === 'https:' ? 'wss://' : 'ws://';
    var url = scheme + location.host + '/ws/social/' + encodeURIComponent(room.room_id) +
      '?user_id=' + encodeURIComponent(state.me.user_id);
    var socket;
    try { socket = new WebSocket(url); } catch (error) { return; }
    state.socket = socket;

    socket.addEventListener('message', function (event) {
      var data;
      try { data = JSON.parse(event.data); } catch (error) { return; }
      if (!data || typeof data !== 'object') return;
      if (data.type === 'ready') {
        var known = {};
        Array.prototype.forEach.call(document.querySelectorAll('.msg[data-message]'), function (node) {
          known[node.getAttribute('data-message')] = true;
        });
        (data.messages || []).forEach(function (message) {
          if (known[String(message.message_id || '')]) return;
          append(message);
        });
        setPeople(count(data.occupants));
        return;
      }
      if (data.type === 'message') {
        append(data.message && typeof data.message === 'object' ? data.message : data);
        return;
      }
      if (data.type === 'reaction') { markReaction(data.message_id, String(data.emoji || '')); return; }
      if (data.type === 'typing') {
        if (!state.hint || !state.hint.typing) return;
        if (String(data.user_id) === String(state.me.user_id)) return;
        state.hint.typing.textContent = data.is_typing ? String(data.display_name || '') + ' is typing' : '';
        return;
      }
      if (data.type === 'presence' || data.type === 'occupants') setPeople(count(data.occupants));
    });

    socket.addEventListener('close', function () {
      if (state.socket === socket) state.socket = null;
    });
  }

  /* ---- the menu: the player the hub signed in, and the way out ----------- */

  function openSheet(heading, build) {
    sheetTitle.textContent = heading;
    sheetBody.replaceChildren();
    build(sheetBody);
    sheet.hidden = false;
  }

  function closeSheet() { sheet.hidden = true; }

  sheetClose.addEventListener('click', closeSheet);
  sheet.addEventListener('click', function (event) {
    if (event.target === sheet || event.target.classList.contains('sheet-card')) return;
    if (!event.target.closest('.sheet-card')) closeSheet();
  });

  function paintMenu() {
    openSheet('Menu', function (body) {
      [[ 'home', 'Home', 'i-home' ], [ 'explore', 'Explore', 'i-explore' ], [ 'find', 'Find a match', 'i-find' ],
       [ 'social', 'Clubs and lounges', 'i-social' ], [ 'alerts', 'Alerts', 'i-alerts' ]]
        .forEach(function (entry) {
          var card = opening(entry[1], null, '');
          card.head.firstChild.replaceWith(icon(entry[2]));
          card.card.addEventListener('click', function () { closeSheet(); open(entry[0]); });
          body.appendChild(card.card);
        });
      var store = opening('Store', null, '');
      store.head.firstChild.replaceWith(icon('i-store'));
      store.card.addEventListener('click', function () { closeSheet(); paintStore(store.card); });
      body.appendChild(store.card);
    });
  }

  function paintStore(card) {
    loading(1);
    ask('/storefront/items').then(function (out) {
      view.replaceChildren();
      var bar = el('div', 'room-head');
      var back = el('button', 'icon-btn');
      back.type = 'button';
      back.setAttribute('aria-label', 'Back');
      back.appendChild(icon('i-back'));
      back.addEventListener('click', function () { open('home'); });
      bar.appendChild(back);
      var head = el('div', 'room-id');
      head.appendChild(el('h2', null, 'Store'));
      bar.appendChild(head);
      view.appendChild(bar);
      if (!out.ok) { view.appendChild(empty('The store did not answer: try again in a moment.')); return; }
      var items = (out.data && out.data.items) || [];
      state.items = items;
      if (!items.length) { view.appendChild(empty('The store has no item yet.')); return; }
      var list = el('div', 'rooms');
      items.forEach(function (item) {
        var name = String(item.title || item.item_id || '');
        var node = opening(name, String(item.subtitle || ''), initials(name));
        var meta = el('div', 'meta');
        if (item.price_coins != null) meta.appendChild(pill(count(item.price_coins) + ' coins', 'gold'));
        if (item.category) meta.appendChild(pill(String(item.category)));
        node.card.appendChild(meta);
        list.appendChild(node.card);
      });
      view.appendChild(list);
    });
  }

  meBtn.addEventListener('click', function () {
    if (!state.token) { paintMenu(); return; }
    readMe().then(function (me) {
      if (!me) { say('The hub did not know this session: sign in again from the hub.'); return; }
      openSheetProfile();
    });
  });

  function openSheetProfile() {
    if (!state.me) { paintMenu(); return; }
    var profile = state.me.profile || {};
    var name = String(profile.display_name || profile.username || state.me.user_id || '');
    openSheet(name, function (body) {
      var card = el('div', 'card');
      var about = String(profile.bio || '');
      if (about) card.appendChild(el('p', 'line', about));
      var meta = el('div', 'meta');
      if (profile.rank_tier) meta.appendChild(pill(String(profile.rank_tier)));
      meta.appendChild(pill(String(state.me.user_id || '')));
      card.appendChild(meta);
      body.appendChild(card);
      var out = el('button', 'btn ghost');
      out.type = 'button';
      out.appendChild(el('span', null, 'Sign out of this device'));
      out.addEventListener('click', function () {
        try { localStorage.removeItem(TOKEN_KEY); } catch (error) { /* storage off */ }
        state.me = null;
        state.token = '';
        meFace.textContent = '?';
        closeSheet();
        open('home');
      });
      body.appendChild(out);
    });
  }

  menuBtn.addEventListener('click', paintMenu);

  /* ---- the install button, and the one sound ---------------------------- */

  var installPrompt = null;
  window.addEventListener('beforeinstallprompt', function (event) {
    event.preventDefault();
    installPrompt = event;
    installBtn.hidden = false;
  });
  installBtn.addEventListener('click', function () {
    if (!installPrompt) return;
    installPrompt.prompt();
    installPrompt = null;
    installBtn.hidden = true;
  });

  var ticker = null;
  function tick() {
    if (!state.sound) return;
    try {
      var Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      if (!ticker) ticker = new Audio();
      if (ticker.state === 'suspended') ticker.resume();
      var at = ticker.currentTime;
      var osc = ticker.createOscillator();
      var gain = ticker.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(760, at);
      osc.frequency.exponentialRampToValueAtTime(1080, at + 0.05);
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.linearRampToValueAtTime(0.04, at + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.07);
      osc.connect(gain);
      gain.connect(ticker.destination);
      osc.start(at);
      osc.stop(at + 0.09);
    } catch (error) { /* a browser that blocks audio still works */ }
  }

  soundBtn.addEventListener('click', function () {
    state.sound = !state.sound;
    soundBtn.setAttribute('aria-pressed', state.sound ? 'false' : 'true');
    soundBtn.querySelector('use').setAttribute('href', state.sound ? '#i-sound' : '#i-mute');
    soundBtn.setAttribute('aria-label', state.sound ? 'Mute the sounds' : 'Unmute the sounds');
    if (state.sound) tick();
  });

  document.addEventListener('click', function (event) {
    if (event.target.closest('.dock button, .avatar, .btn')) tick();
  }, true);

  window.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') { if (!sheet.hidden) closeSheet(); else if (state.room) open('home'); }
    if (event.altKey && event.key >= '1' && event.key <= '5') {
      event.preventDefault();
      open(TABS[Number(event.key) - 1]);
    }
  });

  /* ---- start ----------------------------------------------------------- */

  readMe().then(function () {
    var requested = new URLSearchParams(location.search).get('tab');
    return open(requested && TABS.indexOf(requested) !== -1 ? requested : 'home');
  }).then(paintInvite);
})();

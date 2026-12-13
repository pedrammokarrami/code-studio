/* AIGAMERIA social — every word on this page comes from the API.
 *
 * There is no sample post, no invented name and no demo club here: the lounges
 * are /api/v1/social/rooms, the messages are the room's own history, the clubs
 * are /api/v1/clubs, the arena is /api/v1/arena/matches and the store is
 * /api/v1/storefront/items. The only text written in this file is the label of
 * a control.
 *
 * The hub signs a player in and keeps the token in `aigameria.token`; a player
 * without one reads the public lists and is asked to sign in to speak.
 */
(function () {
  'use strict';

  var TOKEN_KEY = 'aigameria.token';
  var API = '';

  var view = document.getElementById('view');
  var viewName = document.getElementById('viewName');
  var tabs = document.getElementById('tabs');
  var whoBtn = document.getElementById('whoBtn');
  var whoFace = document.getElementById('whoFace');
  var note = document.getElementById('note');
  var noteText = document.getElementById('noteText');
  var noteClose = document.getElementById('noteClose');

  var state = { me: null, token: '', tab: 'lounges', room: null, socket: null, typing: null };

  var LABELS = {
    lounges: 'Lounges',
    clubs: 'Clubs',
    arena: 'Arena',
    store: 'Store',
    me: 'Me'
  };

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function say(text) {
    if (!text) { note.hidden = true; return; }
    noteText.textContent = text;
    note.hidden = false;
  }

  noteClose.addEventListener('click', function () { say(''); });

  function ask(path, body) {
    var options = { headers: { 'content-type': 'application/json' } };
    if (body) {
      options.method = 'POST';
      options.body = JSON.stringify(body);
    }
    return fetch(API + path, options)
      .then(function (answer) {
        return answer.json()
          .then(function (payload) {
            return {
              ok: answer.ok,
              data: (payload && payload.data) || null,
              detail: (payload && payload.detail) || ''
            };
          })
          .catch(function () { return { ok: answer.ok, data: null, detail: '' }; });
      })
      .catch(function () { return { ok: false, data: null, detail: '' }; });
  }

  function time(iso) {
    if (!iso) return '';
    var at = new Date(iso);
    if (isNaN(at.getTime())) return '';
    var now = new Date();
    var clock = at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    if (at.toDateString() === now.toDateString()) return clock;
    return at.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + clock;
  }

  function count(value) {
    var number = Number(value);
    return isFinite(number) ? number : 0;
  }

  function pill(text, tone) {
    return el('span', tone ? 'pill ' + tone : 'pill', text);
  }

  function loading() {
    view.replaceChildren(el('p', 'loading', 'Reading the API'));
  }

  function empty(text, link) {
    var box = el('div', 'empty', text);
    if (link) {
      box.appendChild(document.createElement('br'));
      var go = el('a', null, 'Open the hub');
      go.href = '/';
      box.appendChild(go);
    }
    return box;
  }

  /* ---- who is reading: the hub's own session ---------------------------- */

  function loadMe() {
    var token = '';
    try { token = localStorage.getItem(TOKEN_KEY) || ''; } catch (error) { token = ''; }
    state.token = token;
    if (!token) { whoFace.textContent = '?'; return Promise.resolve(null); }
    return ask('/api/v1/users/session?token=' + encodeURIComponent(token)).then(function (out) {
      if (out.ok && out.data) {
        state.me = out.data;
        var profile = out.data.profile || {};
        var name = String(profile.display_name || profile.username || out.data.user_id || '');
        whoFace.textContent = name.slice(0, 2).toUpperCase();
        return out.data;
      }
      state.me = null;
      whoFace.textContent = '?';
      return null;
    });
  }

  /* ---- the sections ---------------------------------------------------- */

  function paintTabs() {
    Array.prototype.forEach.call(tabs.querySelectorAll('button'), function (button) {
      var tab = button.getAttribute('data-tab');
      if (tab === state.tab) button.setAttribute('aria-current', 'true');
      else button.removeAttribute('aria-current');
    });
    viewName.textContent = state.room ? String(state.room.room_name || state.room.room_id || '') : LABELS[state.tab];
  }

  function openTab(tab) {
    state.tab = tab;
    closeSocket();
    state.room = null;
    paintTabs();
    if (tab === 'lounges') return paintLounges();
    if (tab === 'clubs') return paintClubs();
    if (tab === 'arena') return paintArena();
    if (tab === 'store') return paintStore();
    return paintMe();
  }

  tabs.addEventListener('click', function (event) {
    var button = event.target.closest('button[data-tab]');
    if (!button) return;
    openTab(button.getAttribute('data-tab'));
  });

  whoBtn.addEventListener('click', function () { openTab('me'); });

  /* ---- lounges: the rooms of the hub, and each room's own history -------- */

  function paintLounges() {
    loading();
    var query = state.token ? ask('/api/v1/users/session?token=' + encodeURIComponent(state.token)) : Promise.resolve(null);
    return Promise.all([ask('/api/v1/games'), ask('/api/v1/social/rooms'), query]).then(function (out) {
      var games = {};
      ((out[0].data && out[0].data.games) || []).forEach(function (game) {
        games[String(game.game_id || '').toLowerCase()] = game;
      });
      var rooms = (out[1].data && out[1].data.rooms) || [];
      view.replaceChildren();
      if (!rooms.length) {
        view.appendChild(empty('The hub has not opened a lounge yet: it creates them from the games it has learned.'));
        return;
      }
      rooms.sort(function (a, b) {
        return String(b.last_message_at || '').localeCompare(String(a.last_message_at || '')) ||
          String(a.room_name || '').localeCompare(String(b.room_name || ''));
      });
      rooms.forEach(function (room) {
        var card = el('button', 'card');
        card.type = 'button';
        card.appendChild(el('h3', null, String(room.room_name || room.room_id || '')));
        var line = String(room.last_message || '');
        card.appendChild(el('p', null, line || 'No message in this lounge yet.'));
        var meta = el('div', 'meta');
        var live = count(room.occupants);
        if (live) meta.appendChild(pill(live + ' online', 'live'));
        var messages = count(room.message_count);
        meta.appendChild(pill(messages + (messages === 1 ? ' message' : ' messages')));
        var game = games[String(room.game_id || '').toLowerCase()];
        if (game && game.name) meta.appendChild(pill(String(game.name)));
        if (room.last_message_at) meta.appendChild(pill(time(room.last_message_at)));
        card.appendChild(meta);
        card.addEventListener('click', function () { openRoom(room); });
        view.appendChild(card);
      });
    });
  }

  function closeSocket() {
    if (state.socket) {
      try { state.socket.close(); } catch (error) { /* it is gone */ }
      state.socket = null;
    }
    state.typing = null;
  }

  function openRoom(room) {
    state.room = room;
    paintTabs();
    view.replaceChildren(el('p', 'loading', 'Reading the lounge'));
    ask('/api/v1/social/rooms/' + encodeURIComponent(room.room_id) + '/messages').then(function (out) {
      if (!out.ok) {
        view.replaceChildren(empty('The lounge did not answer. Try again in a moment.'));
        return;
      }
      var body = out.data || {};
      var messages = body.messages || [];
      view.replaceChildren();

      var bar = el('div', 'room-bar');
      var back = el('button', 'back', '\u2039');
      back.type = 'button';
      back.setAttribute('aria-label', 'Back to the lounges');
      back.addEventListener('click', function () { openTab('lounges'); });
      bar.appendChild(back);
      var meta = el('div', 'meta');
      var line = count(room.occupants);
      if (line) meta.appendChild(pill(line + ' online', 'live'));
      meta.appendChild(pill(String((room.room_name || room.room_id || ''))));
      bar.appendChild(meta);
      view.appendChild(bar);

      var list = el('div', 'messages');
      list.id = 'messages';
      view.appendChild(list);

      var hint = el('p', 'typing', '');
      view.appendChild(hint);

      if (!messages.length) {
        list.appendChild(empty('No message in this lounge yet: say the first one.'));
      } else {
        messages.forEach(function (message) { list.appendChild(messageNode(message)); });
      }

      if (state.me) {
        var composer = el('form', 'composer');
        var input = el('input');
        input.type = 'text';
        input.placeholder = 'Write to the lounge';
        input.setAttribute('aria-label', 'Your message');
        input.maxLength = 800;
        var send = el('button', null, 'Send');
        send.type = 'submit';
        composer.appendChild(input);
        composer.appendChild(send);
        composer.addEventListener('submit', function (event) {
          event.preventDefault();
          var text = String(input.value || '').trim();
          if (!text) return;
          send.disabled = true;
          ask('/api/v1/social/rooms/' + encodeURIComponent(room.room_id) + '/messages', {
            user_id: state.me.user_id,
            content: text
          }).then(function (answer) {
            send.disabled = false;
            if (!answer.ok) {
              say(answer.detail || 'The message was not accepted.');
              return;
            }
            input.value = '';
            if (answer.data) append(messageNode(answer.data));
          });
        });
        input.addEventListener('input', function () {
          if (!state.socket || state.socket.readyState !== 1) return;
          state.socket.send(JSON.stringify({ type: 'typing', is_typing: Boolean(input.value) }));
        });
        view.appendChild(composer);
        openSocket(room, hint);
      } else {
        view.appendChild(empty('Sign in at the hub to write in this lounge.', true));
      }
    });
  }

  function messageNode(message) {
    var mine = Boolean(state.me && String(message.user_id) === String(state.me.user_id));
    var box = el('div', 'msg' + (mine ? ' mine' : ''));
    box.setAttribute('data-message', String(message.message_id || ''));
    var head = el('div', 'from');
    var who = String(message.display_name || message.username || message.user_id || '');
    head.appendChild(el('span', null, who));
    head.appendChild(el('span', 'at', time(message.created_at)));
    box.appendChild(head);
    box.appendChild(el('p', 'body', String(message.content || '')));
    var reactions = message.reactions || [];
    if (reactions.length) {
      var meta = el('div', 'meta');
      reactions.forEach(function (one) {
        meta.appendChild(pill(String(one.emoji || '') + ' ' + count(one.count)));
      });
      box.appendChild(meta);
    }
    return box;
  }

  function append(message) {
    var list = document.getElementById('messages');
    if (!list || !message) return;
    // A frame without a word is not a message: nothing is drawn for it.
    if (!String(message.content || '').trim()) return;
    // The answer of a post and the room's own broadcast carry the same
    // message: it is drawn once.
    var id = String(message.message_id || '').replace(/[^A-Za-z0-9_-]/g, '');
    if (id && list.querySelector('.msg[data-message="' + id + '"]')) return;
    var holder = list.querySelector('.empty');
    if (holder) holder.remove();
    list.appendChild(messageNode(message));
    list.scrollTop = list.scrollHeight;
  }

  /* the room's own socket: history, presence, typing and every new message */
  function openSocket(room, hint) {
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
        if (data.occupants) hint.textContent = count(data.occupants) + ' in the lounge';
        return;
      }
      if (data.type === 'message') {
        append(data.message && typeof data.message === 'object' ? data.message : data);
        return;
      }
      if (data.type === 'typing') {
        if (String(data.user_id) === String(state.me.user_id)) return;
        hint.textContent = data.is_typing ? String(data.display_name || '') + ' is typing' : '';
        return;
      }
      if (data.type === 'presence' || data.type === 'occupants') {
        var live = count(data.occupants);
        if (live) hint.textContent = live + ' in the lounge';
      }
    });

    socket.addEventListener('close', function () {
      if (state.socket === socket) state.socket = null;
    });
  }

  /* ---- clubs ----------------------------------------------------------- */

  function paintClubs() {
    loading();
    return ask('/api/v1/clubs').then(function (out) {
      view.replaceChildren();
      var body = out.data || {};
      var clubs = body.clubs || body.items || [];
      if (!clubs.length) {
        view.appendChild(empty('No club has been created yet: the first one is made in the arena.'));
        return;
      }
      clubs.forEach(function (club) {
        var card = el('div', 'card plain');
        card.appendChild(el('h3', null, String(club.name || club.club_id || '')));
        var about = String(club.description || '');
        if (about) card.appendChild(el('p', null, about));
        var meta = el('div', 'meta');
        if (club.tag) meta.appendChild(pill(String(club.tag)));
        if (club.member_count != null) meta.appendChild(pill(count(club.member_count) + ' members'));
        if (club.game_slug || club.game_title) meta.appendChild(pill(String(club.game_slug || club.game_title)));
        card.appendChild(meta);
        if (state.me) {
          var join = el('button', 'pill', 'Join this club');
          join.type = 'button';
          join.addEventListener('click', function () {
            ask('/api/v1/clubs/' + encodeURIComponent(club.club_id) + '/join', { user_id: state.me.user_id })
              .then(function (answer) {
                if (!answer.ok) say(answer.detail || 'The club did not accept the join.');
                else paintClubs();
              });
          });
          meta.appendChild(join);
        }
        view.appendChild(card);
      });
    });
  }

  /* ---- arena ----------------------------------------------------------- */

  function paintArena() {
    loading();
    return ask('/api/v1/arena/matches').then(function (out) {
      view.replaceChildren();
      var matches = (out.data && out.data.matches) || [];
      if (!matches.length) {
        view.appendChild(empty('No match is scheduled: the arena opens one from a challenge.'));
        return;
      }
      matches.forEach(function (match) {
        var card = el('div', 'card plain');
        card.appendChild(el('h3', null, String(match.title || match.challenge_id || '')));
        var about = String(match.description || '');
        if (about) card.appendChild(el('p', null, about));
        var meta = el('div', 'meta');
        meta.appendChild(pill(String(match.status || '')));
        if (match.capacity) meta.appendChild(pill(count(match.squad_size) + '/' + count(match.capacity)));
        var wager = match.wager_amount != null ? match.wager_amount : match.wager_coins;
        if (wager != null) meta.appendChild(pill(wager + ' ' + String(match.currency || 'coins'), 'coins'));
        if (match.mode) meta.appendChild(pill(String(match.mode)));
        card.appendChild(meta);
        view.appendChild(card);
      });
    });
  }

  /* ---- store ----------------------------------------------------------- */

  function paintStore() {
    loading();
    return ask('/api/v1/storefront/items').then(function (out) {
      view.replaceChildren();
      var items = (out.data && out.data.items) || [];
      if (!items.length) {
        view.appendChild(empty('The store has no item yet.'));
        return;
      }
      items.forEach(function (item) {
        var card = el('div', 'card plain');
        card.appendChild(el('h3', null, String(item.title || item.item_id || '')));
        var about = String(item.subtitle || '');
        if (about) card.appendChild(el('p', null, about));
        var meta = el('div', 'meta');
        if (item.price_coins != null) meta.appendChild(pill(count(item.price_coins) + ' coins', 'coins'));
        if (item.category) meta.appendChild(pill(String(item.category)));
        card.appendChild(meta);
        view.appendChild(card);
      });
    });
  }

  /* ---- me: the player the hub signed in --------------------------------- */

  function paintMe() {
    if (!state.token) {
      view.replaceChildren(empty('You are reading as a guest. Sign in at the hub to speak, join a club or keep a profile.', true));
      return Promise.resolve(null);
    }
    loading();
    return loadMe().then(function (me) {
      view.replaceChildren();
      if (!me) {
        view.appendChild(empty('The hub did not recognise this session. Sign in again from the hub.', true));
        return null;
      }
      var profile = me.profile || {};
      var wallet = me.wallet || {};
      var card = el('div', 'card plain');
      card.appendChild(el('h3', null, String(profile.display_name || profile.username || me.user_id || '')));
      var bio = String(profile.bio || '');
      if (bio) card.appendChild(el('p', null, bio));
      var meta = el('div', 'meta');
      if (profile.rank_tier) meta.appendChild(pill(String(profile.rank_tier)));
      if (wallet.coins != null) meta.appendChild(pill(count(wallet.coins) + ' coins', 'coins'));
      meta.appendChild(pill(String(me.user_id || '')));
      card.appendChild(meta);
      view.appendChild(card);

      var games_ = profile.favorite_games || [];
      if (games_.length) {
        var list = el('div', 'card plain');
        list.appendChild(el('h3', null, 'Favorite games'));
        var rows = el('div', 'meta');
        games_.forEach(function (one) { rows.appendChild(pill(String(one))); });
        list.appendChild(rows);
        view.appendChild(list);
      }

      return ask('/api/v1/users/' + encodeURIComponent(me.user_id) + '/followers').then(function (out) {
        var followers = (out.data && (out.data.followers || out.data.users)) || [];
        var box = el('div', 'card plain');
        box.appendChild(el('h3', null, 'Followers'));
        box.appendChild(el('p', null, followers.length
          ? followers.length + (followers.length === 1 ? ' player follows you' : ' players follow you')
          : 'Nobody follows you yet.'));
        var rows = el('div', 'meta');
        followers.slice(0, 12).forEach(function (one) {
          rows.appendChild(pill(String(one.display_name || one.username || one.user_id || '')));
        });
        if (rows.childNodes.length) box.appendChild(rows);
        view.appendChild(box);
        return null;
      });
    });
  }

  /* ---- start ----------------------------------------------------------- */

  paintTabs();
  loadMe().then(function () { openTab('lounges'); });
})();

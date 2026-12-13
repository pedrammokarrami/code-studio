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

  // The four a player can put on a message; the room decides what it keeps.
  var REACTIONS = ['\u{1F44D}', '\u{1F525}', '\u{1F602}', '\u{1F3AF}'];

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
      if (!out[1].ok) {
        view.appendChild(empty('Could not load lounges. Please try again.'));
        return;
      }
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

    // The reactions the message already has, and the one-tap set to add ours:
    // the socket carries both, so nothing is kept on this device.
    var bar = el('div', 'meta');
    (message.reactions || []).forEach(function (one) {
      var emoji = String(one.emoji || '');
      var n = count(one.count);
      var mark = pill(emoji + ' ' + n);
      mark.setAttribute('data-emoji', emoji);
      mark.setAttribute('data-count', String(n));
      bar.appendChild(mark);
    });
    if (state.me) {
      var add = el('button', 'react-add', '\uFF0B');
      add.type = 'button';
      add.setAttribute('aria-label', 'React to this message');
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

  function react(messageId, emoji) {
    if (!state.socket || state.socket.readyState !== 1) {
      say('The lounge is not connected: open it again to react.');
      return;
    }
    state.socket.send(JSON.stringify({ type: 'reaction', message_id: messageId, emoji: emoji }));
  }

  /* A reaction the room reports: the message it belongs to gains one. */
  function markReaction(messageId, emoji) {
    var id = String(messageId || '').replace(/[^A-Za-z0-9_-]/g, '');
    var node = id ? document.querySelector('.msg[data-message="' + id + '"]') : null;
    if (!node) return;
    var bar = node.querySelector('.meta');
    if (!bar) {
      bar = el('div', 'meta');
      node.appendChild(bar);
    }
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
      if (data.type === 'reaction') {
        markReaction(data.message_id, String(data.emoji || ''));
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

  /* ---- clubs: /api/v1/clubs, its members and the join the hub knows ----- */

  function paintClubs() {
    loading();
    return ask('/api/v1/clubs').then(function (out) {
      view.replaceChildren();
      if (!out.ok) {
        view.appendChild(empty('Could not load clubs. Please try again.'));
        return;
      }
      var body = out.data || {};
      var clubs = body.clubs || body.items || [];

      var bar = el('div', 'room-bar');
      var make = el('button', 'pill', 'Create a club');
      make.type = 'button';
      make.addEventListener('click', paintCreateClub);
      bar.appendChild(make);
      view.appendChild(bar);

      if (!clubs.length) {
        view.appendChild(empty('No club has been created yet: make the first one here.'));
        return;
      }
      clubs.forEach(function (club) {
        var card = el('button', 'card');
        card.type = 'button';
        card.appendChild(el('h3', null, String(club.name || club.club_id || '')));
        var about = String(club.description || '');
        if (about) card.appendChild(el('p', null, about));
        var meta = el('div', 'meta');
        if (club.tag) meta.appendChild(pill(String(club.tag)));
        if (club.member_count != null) meta.appendChild(pill(count(club.member_count) + ' members'));
        var game = String(club.game_title || club.game_slug || '');
        if (game) meta.appendChild(pill(game));
        card.appendChild(meta);
        card.addEventListener('click', function () { openClub(club); });
        view.appendChild(card);
      });
    });
  }

  function paintCreateClub() {
    if (!state.me) {
      view.replaceChildren(empty('Sign in at the hub to create a club.', true));
      return;
    }
    view.replaceChildren();

    var bar = el('div', 'room-bar');
    var back = el('button', 'back', '\u2039');
    back.type = 'button';
    back.setAttribute('aria-label', 'Back to the clubs');
    back.addEventListener('click', paintClubs);
    bar.appendChild(back);
    bar.appendChild(el('h3', null, 'Create a club'));
    view.appendChild(bar);

    var form = el('form', 'card plain');
    function field(label, name, placeholder) {
      var line = el('label', 'field');
      line.appendChild(el('span', null, label));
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
    var game = field('Game', 'game_slug', 'A game of the hub');
    var about = field('Description', 'description');
    var send = el('button', 'pill', 'Create');
    send.type = 'submit';
    form.appendChild(send);

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var text = String(name.value || '').trim();
      if (!text) { say('The club needs a name.'); return; }
      send.disabled = true;
      ask('/api/v1/clubs', {
        user_id: state.me.user_id,
        name: text,
        tag: String(tag.value || '').trim(),
        game_slug: String(game.value || '').trim(),
        description: String(about.value || '').trim()
      }).then(function (answer) {
        send.disabled = false;
        if (!answer.ok) { say(answer.detail || 'The club was not created.'); return; }
        var made = (answer.data && answer.data.club) || null;
        if (made) openClub(made);
        else paintClubs();
      });
    });
    view.appendChild(form);
  }

  function openClub(club) {
    state.tab = 'clubs';
    state.room = null;
    paintTabs();
    view.replaceChildren(el('p', 'loading', 'Reading the club'));
    var id = String(club.club_id || club.id || '');
    Promise.all([
      ask('/api/v1/clubs/' + encodeURIComponent(id)),
      ask('/api/v1/clubs/' + encodeURIComponent(id) + '/members')
    ]).then(function (out) {
      if (!out[0].ok || !out[1].ok) {
        view.replaceChildren(empty('Could not load the club and its members. Please try again.'));
        return;
      }
      var detail = (out[0].data && out[0].data.club) || club;
      var members = (out[1].data && out[1].data.members) || [];
      var title = String(detail.name || id);
      viewName.textContent = title;
      view.replaceChildren();

      var bar = el('div', 'room-bar');
      var back = el('button', 'back', '\u2039');
      back.type = 'button';
      back.setAttribute('aria-label', 'Back to the clubs');
      back.addEventListener('click', function () {
        state.room = null;
        paintClubs();
      });
      bar.appendChild(back);
      bar.appendChild(el('h3', null, title));
      view.appendChild(bar);

      var card = el('div', 'card plain');
      var about = String(detail.description || '');
      if (about) card.appendChild(el('p', null, about));
      var meta = el('div', 'meta');
      if (detail.tag) meta.appendChild(pill(String(detail.tag)));
      if (detail.member_count != null) meta.appendChild(pill(count(detail.member_count) + ' members'));
      var game = String(detail.game_title || detail.game_slug || '');
      if (game) meta.appendChild(pill(game));
      if (detail.region) meta.appendChild(pill(String(detail.region)));

      var joined = members.some(function (one) {
        return String(one.user_id || one.id || '') === String(state.me && state.me.user_id);
      });
      if (state.me) {
        var act = el('button', 'pill', joined ? 'Leave this club' : 'Join this club');
        act.type = 'button';
        act.addEventListener('click', function (event) {
          event.stopPropagation();
          act.disabled = true;
          ask('/api/v1/clubs/' + encodeURIComponent(id) + (joined ? '/leave' : '/join'), {
            user_id: state.me.user_id
          }).then(function (answer) {
            if (!answer.ok) {
              act.disabled = false;
              say(answer.detail || 'The club did not answer.');
              return;
            }
            openClub(detail);
          });
        });
        meta.appendChild(act);
      }
      card.appendChild(meta);
      view.appendChild(card);

      var roster = el('div', 'card plain');
      roster.appendChild(el('h3', null, 'Members'));
      if (!members.length) {
        roster.appendChild(el('p', null, 'Nobody has joined this club yet.'));
      } else {
        var rows = el('div', 'meta');
        members.slice(0, 40).forEach(function (one) {
          rows.appendChild(pill(String(one.display_name || one.username || one.user_id || one.id || '')));
        });
        roster.appendChild(rows);
      }
      view.appendChild(roster);

      if (!state.me) view.appendChild(empty('Sign in at the hub to join this club.', true));
    });
  }

  /* ---- arena ----------------------------------------------------------- */

  function paintArena() {
    loading();
    return ask('/api/v1/arena/matches').then(function (out) {
      view.replaceChildren();
      if (!out.ok) {
        view.appendChild(empty('Could not load matches. Please try again.'));
        return;
      }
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
      if (!out.ok) {
        view.appendChild(empty('Could not load the store. Please try again.'));
        return;
      }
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
        if (!out.ok) {
          view.appendChild(empty('Could not load followers. Please try again.'));
          return null;
        }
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
  var requestedTab = new URLSearchParams(location.search).get('tab');
  loadMe().then(function () {
    openTab(Object.prototype.hasOwnProperty.call(LABELS, requestedTab) ? requestedTab : 'lounges');
  });
})();

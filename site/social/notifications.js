/*
 * AIGAMERIA — the notification centre.
 *
 * One record per event, and only for an event the product really produced: a new
 * follower, a new message in a lounge the player is in, a club that has unread
 * messages. Nothing is written when nothing happened, so an empty centre is the
 * honest answer and not a demo list.
 *
 * Every record belongs to the signed-in player alone (localStorage under their
 * own user id), is deduplicated by its key, keeps the time it happened in the
 * device's own time zone, and keeps its read state until it is marked read or
 * dismissed. A record's link opens the room it came from.
 *
 * It is the same file the hub reads for the bell's count, so a badge on the
 * bell is always a number the Alerts view can back with its own list.
 */
(function (global) {
  'use strict';

  var STORE = 'aigameria.notifications.v1.';
  var PREFS = 'aigameria.notifications.prefs.';
  var TOKEN_KEY = 'aigameria.token';
  var USER_KEY = 'aigameria.user';
  var KEEP = 80;
  var CHANNEL = 'aigameria-notifications';

  var KINDS = {
    follow: { label: 'New followers', text: 'started following you' },
    message: { label: 'Lounge messages', text: 'wrote in' },
    club: { label: 'Clubs', text: 'has unread messages' },
    arena: { label: 'Arena', text: 'has a match for you' },
  };

  var listeners = [];
  var channel = null;
  try {
    if (typeof BroadcastChannel === 'function') channel = new BroadcastChannel(CHANNEL);
  } catch (error) {
    channel = null;
  }

  function me() {
    try {
      var token = localStorage.getItem(TOKEN_KEY) || '';
      var user = JSON.parse(localStorage.getItem(USER_KEY) || 'null');
      if (token && user && user.user_id) return { token: token, userId: String(user.user_id) };
    } catch (error) {
      /* a private page has no player: no notifications are shown or kept */
    }
    return null;
  }

  function prefsKey(userId) {
    return PREFS + userId;
  }

  function storeKey(userId) {
    return STORE + userId;
  }

  function readStore(userId) {
    try {
      var raw = JSON.parse(localStorage.getItem(storeKey(userId)) || 'null');
      if (raw && Array.isArray(raw.items)) return raw.items;
    } catch (error) {
      /* a broken record is dropped, never a crash */
    }
    return [];
  }

  function writeStore(userId, items) {
    var kept = items.slice(0, KEEP);
    try {
      localStorage.setItem(storeKey(userId), JSON.stringify({ at: Date.now(), items: kept }));
    } catch (error) {
      /* a full store keeps the page alive: the list is still what is in memory */
    }
    return kept;
  }

  function readPrefs(userId) {
    var out = {};
    Object.keys(KINDS).forEach(function (kind) { out[kind] = true; });
    try {
      var raw = JSON.parse(localStorage.getItem(prefsKey(userId)) || 'null');
      if (raw && typeof raw === 'object') {
        Object.keys(KINDS).forEach(function (kind) {
          if (raw[kind] !== undefined) out[kind] = Boolean(raw[kind]);
        });
      }
    } catch (error) {
      /* the defaults stand */
    }
    return out;
  }

  function writePrefs(userId, prefs) {
    try {
      localStorage.setItem(prefsKey(userId), JSON.stringify(prefs));
    } catch (error) {
      /* the choice stays for this visit only */
    }
    return prefs;
  }

  function announce() {
    if (channel) {
      try { channel.postMessage({ type: 'changed' }); } catch (error) { /* nothing to tell */ }
    }
  }

  function tell() {
    listeners.forEach(function (one) {
      try { one(); } catch (error) { /* one listener never stops the rest */ }
    });
  }

  /* The list the Alerts view draws, newest first. A record whose kind the
     player switched off is not shown, but it is not deleted either, so turning
     the kind back on brings its history with it. */
  function list(options) {
    var who = me();
    if (!who) return [];
    var prefs = readPrefs(who.userId);
    var items = readStore(who.userId).filter(function (item) {
      return item && item.key && prefs[item.kind] !== false;
    });
    if (options && options.kind) {
      items = items.filter(function (item) { return item.kind === options.kind; });
    }
    return items.slice().sort(function (a, b) { return Number(b.at) - Number(a.at); });
  }

  function unread() {
    return list().filter(function (item) { return !item.read; }).length;
  }

  /* One event, one record: the same key is never recorded twice, so a page
     that reads its followers on every visit does not ring the bell twice. */
  function record(events) {
    var who = me();
    if (!who) return 0;
    var given = Array.isArray(events) ? events : [events];
    var items = readStore(who.userId);
    var known = {};
    items.forEach(function (item) { known[item.key] = true; });
    var added = 0;
    given.forEach(function (event) {
      if (!event || !event.key || !event.kind || !KINDS[event.kind]) return;
      var key = String(event.kind) + ':' + String(event.key);
      if (known[key]) return;
      known[key] = true;
      items.unshift({
        key: key,
        kind: String(event.kind),
        title: String(event.title || KINDS[event.kind].label),
        text: String(event.text || ''),
        href: String(event.href || ''),
        room: event.room ? String(event.room) : '',
        actor: String(event.actor || ''),
        at: Number(event.at) || Date.parse(event.at) || Date.now(),
        read: false,
      });
      added += 1;
    });
    if (!added) return 0;
    writeStore(who.userId, items);
    announce();
    tell();
    return added;
  }

  function markRead(key) {
    var who = me();
    if (!who) return [];
    var items = readStore(who.userId);
    var changed = false;
    items.forEach(function (item) {
      if (item.key !== key || item.read) return;
      item.read = true;
      changed = true;
    });
    if (!changed) return items;
    items = writeStore(who.userId, items);
    announce();
    tell();
    return items;
  }

  function markAllRead() {
    var who = me();
    if (!who) return [];
    var items = readStore(who.userId);
    var changed = false;
    items.forEach(function (item) {
      if (item.read) return;
      item.read = true;
      changed = true;
    });
    if (!changed) return items;
    items = writeStore(who.userId, items);
    announce();
    tell();
    return items;
  }

  function dismiss(key) {
    var who = me();
    if (!who) return [];
    var items = readStore(who.userId).filter(function (item) { return item.key !== key; });
    items = writeStore(who.userId, items);
    announce();
    tell();
    return items;
  }

  function clearAll() {
    var who = me();
    if (!who) return [];
    writeStore(who.userId, []);
    announce();
    tell();
    return [];
  }

  function prefs() {
    var who = me();
    if (!who) return null;
    return readPrefs(who.userId);
  }

  function setPref(kind, on) {
    var who = me();
    if (!who || !KINDS[kind]) return null;
    var next = readPrefs(who.userId);
    next[kind] = Boolean(on);
    writePrefs(who.userId, next);
    announce();
    tell();
    return next;
  }

  /* What the records are made of: the kinds, their labels and their wording. */
  function kinds() {
    return Object.keys(KINDS).map(function (kind) {
      return { id: kind, label: KINDS[kind].label };
    });
  }

  /* The time in the visitor's own zone, near and far. A time from the server
     without a zone is read as UTC, so a lounge's stamp and the hub's clock on
     the same device never disagree. */
  function when(at) {
    var moment = new Date(at);
    if (isNaN(moment.getTime())) return '';
    var clock = moment.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    return moment.toDateString() === new Date().toDateString()
      ? clock
      : moment.toLocaleDateString([], { day: 'numeric', month: 'short' }) + ' ' + clock;
  }

  function sameZone(iso) {
    var text = String(iso || '').trim();
    if (!text) return text;
    if (/([zZ]|[+-]\d{2}:?\d{2})$/.test(text)) return text;
    return text + 'Z';
  }

  /* Every visitor of this page is told: another tab that changed the store, and
     the same store changed in another tab's page. */
  function subscribe(listener) {
    if (typeof listener !== 'function') return function () {};
    listeners.push(listener);
    return function () {
      listeners = listeners.filter(function (one) { return one !== listener; });
    };
  }

  window.addEventListener('storage', function (event) {
    if (!event.key || event.key.indexOf(STORE) === 0 || event.key.indexOf(PREFS) === 0) tell();
  });
  if (channel) {
    channel.addEventListener('message', function () { tell(); });
  }

  /* ---- browser push ----------------------------------------------------
     A push reaches a closed page only when three things exist: the browser's
     permission, a subscription the browser keeps, and a server that sends to
     it. Permission is never reported as delivery. The server's part is a key at
     /api/v1/notifications/push/key and a subscription at
     /api/v1/notifications/push/subscriptions — where the server has neither,
     the state says so instead of pretending a push was sent. */
  var PUSH = '/api/v1/notifications/push';

  function pushSupported() {
    return (
      typeof navigator !== 'undefined' &&
      'serviceWorker' in navigator &&
      'PushManager' in window &&
      typeof Notification !== 'undefined'
    );
  }

  function bytesOf(base64) {
    var padded = (String(base64) + '===='.slice(0, (4 - (String(base64).length % 4)) % 4))
      .replace(/-/g, '+')
      .replace(/_/g, '/');
    var raw = atob(padded);
    var out = new Uint8Array(raw.length);
    for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
    return out;
  }

  function registerWorker() {
    if (!('serviceWorker' in navigator)) return Promise.resolve(null);
    return navigator.serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then(function (registration) { return registration; })
      .catch(function () { return navigator.serviceWorker.ready.catch(function () { return null; }); });
  }

  function pushKey() {
    return fetch(PUSH + '/key', { headers: { accept: 'application/json' } })
      .then(function (answer) { return answer.ok ? answer.json() : null; })
      .then(function (body) {
        return body && body.data && body.data.public_key ? String(body.data.public_key) : '';
      })
      .catch(function () { return ''; });
  }

  function pushState() {
    var out = {
      supported: pushSupported(),
      permission: typeof Notification !== 'undefined' ? String(Notification.permission) : 'default',
      subscribed: false,
      endpoint: '',
    };
    if (!out.supported) return Promise.resolve(out);
    return registerWorker()
      .then(function (registration) {
        if (!registration || !registration.pushManager) return out;
        return registration.pushManager.getSubscription().then(function (found) {
          out.subscribed = !!found;
          out.endpoint = found ? String(found.endpoint || '') : '';
          return out;
        });
      })
      .catch(function () { return out; });
  }

  /* Asking is only ever done from a click: the browser's own prompt. A refusal
     or a missing server key is reported with its own sentence. */
  function enablePush() {
    if (!pushSupported()) {
      return Promise.resolve({ ok: false, reason: 'This browser has no push notifications.' });
    }
    var asked = typeof Notification.requestPermission === 'function'
      ? Notification.requestPermission()
      : Promise.resolve(Notification.permission);
    return Promise.resolve(asked)
      .then(function (permission) {
        if (permission !== 'granted') {
          return { ok: false, reason: 'The browser did not allow notifications (' + permission + ').' };
        }
        return registerWorker().then(function (registration) {
          if (!registration || !registration.pushManager) {
            return { ok: false, reason: 'The service worker is not registered here.' };
          }
          return pushKey().then(function (key) {
            if (!key) {
              return { ok: false, reason: 'The server has no push key yet: notifications stay on this device.' };
            }
            return registration.pushManager
              .getSubscription()
              .then(function (found) {
                if (found) return found;
                return registration.pushManager.subscribe({
                  userVisibleOnly: true,
                  applicationServerKey: bytesOf(key),
                });
              })
              .then(function (subscription) {
                var who = me();
                if (!who) {
                  return { ok: true, subscribed: true, reason: 'Kept in this browser: no signed-in player to keep it for.' };
                }
                return fetch(PUSH + '/subscriptions', {
                  method: 'POST',
                  headers: {
                    'content-type': 'application/json',
                    accept: 'application/json',
                    authorization: 'Bearer ' + who.token,
                  },
                  body: JSON.stringify({ user_id: who.userId, subscription: subscription.toJSON ? subscription.toJSON() : {} }),
                })
                  .then(function (answer) {
                    return {
                      ok: answer.ok,
                      subscribed: true,
                      reason: answer.ok ? '' : 'The server did not keep the subscription (' + answer.status + ').',
                    };
                  })
                  .catch(function () {
                    return { ok: false, subscribed: true, reason: 'The server did not answer: the subscription is only in this browser.' };
                  });
              });
          });
        });
      })
      .catch(function (error) {
        return { ok: false, reason: String((error && error.message) || error || 'the browser refused push').slice(0, 160) };
      });
  }

  function disablePush() {
    if (!pushSupported()) return Promise.resolve({ ok: true, reason: 'There is no push to turn off.' });
    return registerWorker()
      .then(function (registration) {
        if (!registration || !registration.pushManager) return null;
        return registration.pushManager.getSubscription();
      })
      .then(function (subscription) {
        if (!subscription) return { ok: true, reason: '' };
        var who = me();
        var endpoint = String(subscription.endpoint || '');
        return subscription.unsubscribe().then(function () {
          if (!who) return { ok: true, reason: '' };
          return fetch(PUSH + '/subscriptions', {
            method: 'DELETE',
            headers: { 'content-type': 'application/json', accept: 'application/json', authorization: 'Bearer ' + who.token },
            body: JSON.stringify({ user_id: who.userId, endpoint: endpoint }),
          })
            .then(function () { return { ok: true, reason: '' }; })
            .catch(function () { return { ok: false, reason: 'The browser unsubscribed; the server could not be told.' }; });
        });
      })
      .catch(function (error) {
        return { ok: false, reason: String((error && error.message) || error || 'the browser refused').slice(0, 160) };
      });
  }

  global.AIGAMERIA_NOTIFY = {
    list: list,
    unread: unread,
    record: record,
    markRead: markRead,
    markAllRead: markAllRead,
    dismiss: dismiss,
    clearAll: clearAll,
    prefs: prefs,
    setPref: setPref,
    kinds: kinds,
    when: when,
    sameZone: sameZone,
    subscribe: subscribe,
    pushState: pushState,
    enablePush: enablePush,
    disablePush: disablePush,
    pushSupported: pushSupported,
    registerWorker: registerWorker,
  };
})(window);

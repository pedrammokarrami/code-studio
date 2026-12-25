/* AIGAMERIA Social — NOVA TIDE.
 *
 * Every word on this page comes from the AIGAMERIA API: the games are
 * /api/v1/games, the lounges are /api/v1/social/rooms, a lounge's history is
 * its own messages, the clubs are /api/v1/clubs, the arena is
 * /api/v1/arena/matches, the store is /api/v1/storefront/items, the followers
 * are /api/v1/users/:id/followers and the player is the hub's own session
 * (/api/v1/users/session?token= from aigameria.token). A room speaks over
 * /ws/social/:room, and its reactions travel over the same socket.
 *
 * A few private preferences live on this device only (saved posts, pinned and
 * muted lounges, a lounge's last read, blocked players, the sound switch and
 * the seen alerts) and the page says so where it shows them.
 */
(function () {
  'use strict';

  var API = '/api/v1';
  var TOKEN_KEY = 'aigameria.token';
  var PREF_KEY = 'aigameria.social.tide';
  var INVITE_KEY = 'aigameria.invite';
  var SVG = 'http://www.w3.org/2000/svg';
  var TABS = ['feed', 'explore', 'lounges', 'social', 'alerts'];
  var EMOJI = ['\u2764\uFE0F', '\u{1F525}', '\u{1F3AF}', '\u{1F44F}', '\u{1F602}', '\u{1F91D}'];

  var view = document.getElementById('view');
  var dock = document.getElementById('dock');
  var menuBtn = document.getElementById('menuBtn');
  var soundBtn = document.getElementById('soundBtn');
  var meBtn = document.getElementById('meBtn');
  var meFace = document.getElementById('meFace');
  var sheet = document.getElementById('sheet');
  var sheetTitle = document.getElementById('sheetTitle');
  var sheetBody = document.getElementById('sheetBody');
  var sheetClose = document.getElementById('sheetClose');
  var lightbox = document.getElementById('lightbox');
  var lightboxImg = document.getElementById('lightboxImg');
  var lightboxCap = document.getElementById('lightboxCap');
  var lightboxClose = document.getElementById('lightboxClose');
  var toast = document.getElementById('toast');
  var toastText = document.getElementById('toastText');
  var toastClose = document.getElementById('toastClose');
  var loungeBadge = document.getElementById('loungeBadge');
  var alertBadge = document.getElementById('alertBadge');
  var stageCanvas = document.getElementById('stage');

  var state = {
    token: '',
    me: null,
    tab: 'feed',
    sound: true,
    invited: '',
    rooms: [],
    roomsAt: 0,
    clubs: [],
    clubsAt: 0,
    games: [],
    gamesAt: 0,
    matches: [],
    matchesAt: 0,
    items: [],
    itemsAt: 0,
    followers: [],
    followersAt: 0,
    feed: [],
    feedPosts: [],
    feedPg: 0,
    feedDone: false,
    feedBusy: false,
    room: null,
    messages: [],
    socket: null,
    socketState: 'off',
    occupants: 0,
    typing: {},
    typingSentAt: 0,
    replyTo: null,
    roomQuery: '',
    search: { explore: '', lounges: '', social: '', feed: '' },
    filter: { explore: 'all', lounges: 'all', social: 'clubs' },
    people: {},
    followersOf: {},
    following: [],
    saved: [],
    pinned: [],
    muted: [],
    blocked: [],
    read: {},
    seenAlerts: [],
    alertSeenAt: {},
    accent: 'cyan',
    errors: {},
    loading: {},
    club: null,
    clubMembers: [],
    profile: null,
  };

  /* ---- small helpers --------------------------------------------------- */

  function el(tag, className, text) {
    var node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function clear(node) { while (node.firstChild) node.removeChild(node.firstChild); }

  function icon(name, cls) {
    var svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('class', cls ? 'ic ' + cls : 'ic');
    svg.setAttribute('aria-hidden', 'true');
    var use = document.createElementNS(SVG, 'use');
    use.setAttribute('href', '#' + name);
    svg.appendChild(use);
    return svg;
  }

  function keyButton(name, label, onClick) {
    var b = el('button', 'key');
    b.type = 'button';
    b.setAttribute('aria-label', label);
    b.title = label;
    b.appendChild(icon(name));
    b.addEventListener('click', onClick);
    return b;
  }

  function count(value) { var n = Number(value); return isFinite(n) ? n : 0; }

  function initials(text) {
    var words = String(text || '').replace(/[^0-9A-Za-z\u00C0-\u024F\u0600-\u06FF ]/g, ' ').trim().split(/\s+/);
    var mark = '';
    for (var i = 0; i < words.length && mark.length < 2; i++) {
      if (words[i]) mark += words[i].charAt(0);
    }
    return (mark || '\u00B7').toUpperCase();
  }

  function nameOf(person) {
    if (!person) return 'Player';
    return String(person.display_name || person.username || person.user_id || 'Player');
  }

  function handleOf(person) {
    if (!person) return '';
    var at = String(person.username || '');
    if (!at) return String(person.user_id || '');
    if (at.indexOf('@') > 0 || at.charAt(0) === '@') return at;
    return '@' + at;
  }

  function when(iso) {
    if (!iso) return '';
    var at = new Date(iso);
    if (isNaN(at.getTime())) return '';
    return at.toLocaleDateString([], { day: 'numeric', month: 'short' });
  }

  function clock(iso) {
    if (!iso) return '';
    var at = new Date(iso);
    if (isNaN(at.getTime())) return '';
    return at.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  function ago(iso) {
    if (!iso) return '';
    var at = new Date(iso);
    if (isNaN(at.getTime())) return '';
    var secs = Math.max(0, Math.round((Date.now() - at.getTime()) / 1000));
    if (secs < 45) return 'now';
    if (secs < 3600) return Math.max(1, Math.round(secs / 60)) + 'm';
    if (secs < 86400) return Math.round(secs / 3600) + 'h';
    if (secs < 86400 * 7) return Math.round(secs / 86400) + 'd';
    return when(iso);
  }

  function fullTime(iso) {
    if (!iso) return '';
    var at = new Date(iso);
    if (isNaN(at.getTime())) return '';
    return at.toLocaleString([], { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }

  function dayLine(iso) {
    if (!iso) return '';
    var at = new Date(iso);
    if (isNaN(at.getTime())) return '';
    var today = new Date();
    var yesterday = new Date(Date.now() - 86400000);
    if (at.toDateString() === today.toDateString()) return 'Today';
    if (at.toDateString() === yesterday.toDateString()) return 'Yesterday';
    return at.toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' });
  }

  function toneOf(id) {
    var text = String(id || 'x');
    var sum = 0;
    for (var i = 0; i < text.length; i++) sum = (sum + text.charCodeAt(i)) % 4;
    return ['', 'gold', 'mint', 'rose'][sum] || '';
  }

  function avatarEl(person, size) {
    var box = el('span', 'ava' + (size ? ' ' + size : '') + (toneOf(person && (person.user_id || person.username) || '') ? ' ' + toneOf(person && (person.user_id || person.username) || '') : ''));
    box.setAttribute('aria-hidden', 'true');
    box.appendChild(el('span', null, initials(nameOf(person))));
    var url = person && (person.avatar_url || person.avatar) ? String(person.avatar_url || person.avatar) : '';
    if (url) {
      var img = el('img');
      img.alt = '';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.src = url;
      img.addEventListener('error', function () { img.remove(); });
      box.appendChild(img);
    }
    return box;
  }

  var URL_PATTERN = /(https?:\/\/[^\s<]+[^\s<.,:;"')\]}])/g;
  function textWithLinks(node, text) {
    var raw = String(text || '');
    var last = 0;
    var match;
    URL_PATTERN.lastIndex = 0;
    while ((match = URL_PATTERN.exec(raw)) !== null) {
      if (match.index > last) node.appendChild(document.createTextNode(raw.slice(last, match.index)));
      var a = el('a', null, match[0]);
      a.href = match[0];
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      node.appendChild(a);
      last = match.index + match[0].length;
    }
    if (last < raw.length) node.appendChild(document.createTextNode(raw.slice(last)));
    return node;
  }

  function mediaIn(text) {
    var raw = String(text || '');
    URL_PATTERN.lastIndex = 0;
    var match;
    while ((match = URL_PATTERN.exec(raw)) !== null) {
      if (/\.(?:png|jpe?g|webp|gif)(?:[?#].*)?$/i.test(match[0])) return match[0];
    }
    return '';
  }

  function say(text) {
    if (!text) { toast.hidden = true; return; }
    toastText.textContent = text;
    toast.hidden = false;
    play('click');
  }

  toastClose.addEventListener('click', function () { say(''); });

  /* ---- preferences kept on this device ---------------------------------- */

  function readPrefs() {
    try {
      var raw = JSON.parse(window.localStorage.getItem(PREF_KEY) || '{}') || {};
      state.saved = Array.isArray(raw.saved) ? raw.saved.slice(-60) : [];
      state.pinned = Array.isArray(raw.pinned) ? raw.pinned.slice(-40) : [];
      state.muted = Array.isArray(raw.muted) ? raw.muted.slice(-40) : [];
      state.blocked = Array.isArray(raw.blocked) ? raw.blocked.slice(-60) : [];
      state.read = raw.read && typeof raw.read === 'object' ? raw.read : {};
      state.seenAlerts = Array.isArray(raw.seenAlerts) ? raw.seenAlerts.slice(-80) : [];
      state.following = Array.isArray(raw.following) ? raw.following.slice(-100) : [];
      state.accent = ['cyan', 'ember', 'violet', 'mint'].indexOf(raw.accent) >= 0 ? raw.accent : 'cyan';
      state.sound = raw.sound !== false;
    } catch (error) {
      state.sound = true;
    }
  }

  function savePrefs() {
    try {
      window.localStorage.setItem(PREF_KEY, JSON.stringify({
        saved: state.saved,
        pinned: state.pinned,
        muted: state.muted,
        blocked: state.blocked,
        read: state.read,
        seenAlerts: state.seenAlerts,
        following: state.following,
        accent: state.accent,
        sound: state.sound,
      }));
    } catch (error) { /* storage off: the page still works */ }
  }

  function hasWatched(list, value) { return list.indexOf(String(value)) >= 0; }

  function toggleWatched(key, value, max) {
    var list = state[key] || [];
    var id = String(value);
    var at = list.indexOf(id);
    if (at >= 0) list.splice(at, 1);
    else list.push(id);
    if (list.length > max) list.splice(0, list.length - max);
    state[key] = list;
    savePrefs();
    return at < 0;
  }

  function mutedRoom(id) { return hasWatched(state.muted, id); }
  function pinnedRoom(id) { return hasWatched(state.pinned, id); }
  function blockedUser(id) { return hasWatched(state.blocked, id); }
  function savedKey(kind, id) { return kind + ':' + id; }
  function isSaved(kind, id) { return hasWatched(state.saved.map(function (one) { return one && one.key; }), savedKey(kind, id)); }

  function toggleSaved(entry) {
    var key = entry.key;
    var at = -1;
    for (var i = 0; i < state.saved.length; i++) {
      if (state.saved[i] && state.saved[i].key === key) { at = i; break; }
    }
    if (at >= 0) state.saved.splice(at, 1);
    else {
      state.saved.push(entry);
      if (state.saved.length > 60) state.saved.shift();
    }
    savePrefs();
    return at < 0;
  }

  function markRead(roomId, iso) {
    var id = String(roomId);
    var stamp = String(iso || new Date().toISOString());
    if (!state.read[id] || String(state.read[id]) < stamp) {
      state.read[id] = stamp;
      savePrefs();
    }
  }

  function unreadRoom(room) {
    if (!room || !room.last_message_at) return false;
    if (state.room && String(state.room.room_id) === String(room.room_id)) return false;
    var seen = state.read[String(room.room_id)];
    if (!seen) return false;
    return String(room.last_message_at) > String(seen);
  }

  /* ---- the living sky: a bespoke WebGL shader, no library ---------------- */

  var Stage = (function () {
    var gl = null;
    var uniforms = {};
    var raf = 0;
    var startedAt = 0;
    var scale = 1;
    var frameAvg = 16;
    var last = 0;
    var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var pointer = { x: 0.5, y: 0.5 };
    var seen = { x: 0.5, y: 0.5 };
    var scroll = 0.5;

    var VERT =
      'attribute vec2 p;' +
      'void main(){ gl_Position = vec4(p, 0.0, 1.0); }';

    var FRAG = [
      'precision highp float;',
      'uniform vec2 u_res;',
      'uniform float u_time;',
      'uniform vec2 u_mouse;',
      'uniform float u_scroll;',
      'float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
      'float noise(vec2 p){ vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);',
      '  float a = hash(i); float b = hash(i + vec2(1.0, 0.0)); float c = hash(i + vec2(0.0, 1.0)); float d = hash(i + vec2(1.0, 1.0));',
      '  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y); }',
      'void main(){',
      '  vec2 uv = gl_FragCoord.xy / u_res;',
      '  float aspect = u_res.x / u_res.y;',
      '  vec2 p = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);',
      '  float t = u_time;',
      '  float horizon = 0.44 - (u_scroll - 0.5) * 0.08;',
      '  vec3 ember = vec3(1.0, 0.18, 0.58);',
      '  vec3 gold = vec3(1.0, 0.72, 0.36);',
      '  vec3 cyan = vec3(0.16, 0.9, 1.0);',
      '  vec3 violet = vec3(0.58, 0.3, 1.0);',
      '  vec3 col = mix(vec3(0.043, 0.016, 0.125), vec3(0.145, 0.045, 0.29), uv.y);',
      '  float sx = (0.5 + (u_mouse.x - 0.5) * 0.1 - 0.5) * aspect;',
      '  vec2 sunPos = vec2(sx, horizon - 0.18);',
      '  float sun = exp(-6.0 * length(p - sunPos));',
      '  float core = exp(-32.0 * length(p - sunPos));',
      '  float cut = step(0.42, fract((p.y - sunPos.y) * 34.0 + t * 0.04));',
      '  sun *= mix(1.0, cut, 1.0 - smoothstep(sunPos.y - 0.02, sunPos.y + 0.075, p.y));',
      '  col += mix(ember, gold, 0.32) * sun * 0.55;',
      '  col += gold * core * 0.34;',
      '  col += mix(gold, ember, uv.x) * exp(-5.5 * abs(uv.y - horizon)) * 0.2;',
      '  float rib = noise(vec2(uv.x * 2.3 + t * 0.02, uv.y * 2.7 - t * 0.012)) * 0.62;',
      '  rib += noise(vec2(uv.x * 4.8 - t * 0.03, uv.y * 4.3 + t * 0.022)) * 0.38;',
      '  float band = smoothstep(0.16, 0.02, abs(uv.y - (horizon + 0.17 + (u_mouse.y - 0.5) * 0.06))) ',
      '    + 0.55 * smoothstep(0.12, 0.015, abs(uv.y - (horizon + 0.3 + (u_mouse.y - 0.5) * 0.09)));',
      '  col += mix(cyan, ember, uv.x) * band * smoothstep(0.45, 0.95, rib) * 0.32;',
      '  float water = smoothstep(horizon, horizon - 0.015, uv.y);',
      '  float ripple = noise(vec2(uv.x * 14.0 + sin(t * 0.22) * 0.5, uv.y * 90.0 + t * 0.07));',
      '  col += mix(ember, cyan, uv.x) * water * smoothstep(0.62, 1.0, ripple) * 0.14 * exp(-3.4 * abs(uv.y - horizon));',
      '  float coast = exp(-190.0 * abs(uv.y - horizon));',
      '  col += mix(gold, cyan, uv.x) * coast * 0.55;',
      '  float star = step(0.9974, hash(floor(gl_FragCoord.xy / 2.0))) * smoothstep(horizon + 0.02, horizon + 0.3, uv.y);',
      '  col += vec3(1.0, 0.82, 0.96) * star * 0.5;',
      '  float drift = noise(vec2(uv.x * 3.1 + t * 0.014, uv.y * 3.1 - t * 0.018));',
      '  col += vec3(1.0, 0.55, 0.88) * smoothstep(0.76, 1.0, drift) * 0.06;',
      '  col *= 1.0 - 0.46 * smoothstep(0.28, 1.2, length(p * vec2(0.85, 1.12)));',
      '  col += (hash(gl_FragCoord.xy + t * 0.7) - 0.5) * 0.012;',
      '  gl_FragColor = vec4(col, 1.0);',
      '}'
    ].join('\n');

    function shader(type, source) {
      var sh = gl.createShader(type);
      gl.shaderSource(sh, source);
      gl.compileShader(sh);
      return gl.getShaderParameter(sh, gl.COMPILE_STATUS) ? sh : null;
    }

    function setup() {
      if (!stageCanvas || !window.WebGLRenderingContext) return false;
      try {
        gl = stageCanvas.getContext('webgl', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'low-power' })
          || stageCanvas.getContext('experimental-webgl');
      } catch (error) { gl = null; }
      if (!gl) return false;
      var vs = shader(gl.VERTEX_SHADER, VERT);
      var fs = shader(gl.FRAGMENT_SHADER, FRAG);
      if (!vs || !fs) return false;
      var program = gl.createProgram();
      gl.attachShader(program, vs);
      gl.attachShader(program, fs);
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return false;
      gl.useProgram(program);
      var buffer = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      var loc = gl.getAttribLocation(program, 'p');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      uniforms = {
        res: gl.getUniformLocation(program, 'u_res'),
        time: gl.getUniformLocation(program, 'u_time'),
        mouse: gl.getUniformLocation(program, 'u_mouse'),
        scroll: gl.getUniformLocation(program, 'u_scroll'),
      };
      document.body.classList.add('webgl');
      return true;
    }

    function fit() {
      if (!gl) return;
      var dpr = Math.min(window.devicePixelRatio || 1, 1.5) * scale;
      var w = Math.max(1, Math.round(stageCanvas.clientWidth * dpr));
      var h = Math.max(1, Math.round(stageCanvas.clientHeight * dpr));
      if (stageCanvas.width !== w || stageCanvas.height !== h) {
        stageCanvas.width = w;
        stageCanvas.height = h;
      }
      gl.viewport(0, 0, w, h);
    }

    function draw(time) {
      if (!gl) return;
      gl.uniform2f(uniforms.res, stageCanvas.width, stageCanvas.height);
      gl.uniform1f(uniforms.time, reduced ? 0 : time);
      gl.uniform2f(uniforms.mouse, seen.x, seen.y);
      gl.uniform1f(uniforms.scroll, scroll);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function step(now) {
      raf = 0;
      if (!gl || document.hidden) return;
      fit();
      if (last) {
        var dt = now - last;
        frameAvg = frameAvg * 0.9 + dt * 0.1;
        if (frameAvg > 26 && scale > 0.5) {
          scale = Math.max(0.5, scale - 0.15);
          frameAvg = 16;
          fit();
        }
      }
      last = now;
      pointer.x += (seen.x - pointer.x) * 0.05;
      pointer.y += (seen.y - pointer.y) * 0.05;
      draw(reduced ? 0 : (now - startedAt) / 1000);
      var settled = Math.abs(seen.x - pointer.x) < 0.001 && Math.abs(seen.y - pointer.y) < 0.001;
      if (reduced && settled) return;
      raf = window.requestAnimationFrame(step);
    }

    function wake() {
      if (!gl || raf || document.hidden) return;
      last = 0;
      raf = window.requestAnimationFrame(step);
    }

    return {
      start: function () {
        if (!setup()) return;
        startedAt = window.performance && performance.now ? performance.now() : Date.now();
        fit();
        draw(0);
        wake();
        window.addEventListener('resize', function () { fit(); wake(); }, { passive: true });
        window.addEventListener('pointermove', function (event) {
          seen.x = Math.min(1, Math.max(0, event.clientX / Math.max(1, window.innerWidth)));
          seen.y = Math.min(1, Math.max(0, 1 - event.clientY / Math.max(1, window.innerHeight)));
          if (reduced) wake();
        }, { passive: true });
        window.addEventListener('scroll', function () {
          var room = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
          scroll = Math.min(1, Math.max(0.05, window.scrollY / room + 0.05));
          if (reduced) draw(0);
        }, { passive: true });
        document.addEventListener('visibilitychange', function () { if (!document.hidden) wake(); });
      },
    };
  })();

  /* ---- sound: every tone is synthesised here, never a downloaded file ---- */

  var Sound = (function () {
    var box = null;
    var reduced = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    var defs = {
      hover: [{ w: 'sine', from: 900, to: 1180, d: 0.05, g: 0.016 }],
      click: [{ w: 'triangle', from: 520, to: 320, d: 0.08, g: 0.05 }, { w: 'sine', from: 110, to: 76, d: 0.11, g: 0.045 }],
      tab: [{ w: 'sawtooth', from: 360, to: 720, d: 0.09, g: 0.032 }, { w: 'sine', from: 980, to: 1320, d: 0.08, g: 0.024 }],
      open: [{ w: 'sine', from: 420, to: 840, d: 0.14, g: 0.04 }, { w: 'triangle', from: 1260, to: 1680, d: 0.12, g: 0.02 }],
      send: [{ w: 'sine', from: 620, to: 1240, d: 0.1, g: 0.045 }, { w: 'triangle', from: 1480, to: 1860, d: 0.09, g: 0.022 }],
      receive: [{ w: 'sine', from: 860, to: 640, d: 0.09, g: 0.034 }, { w: 'sine', from: 1280, to: 1520, d: 0.08, g: 0.02 }],
      react: [{ w: 'sine', from: 1320, to: 1600, d: 0.08, g: 0.032 }, { w: 'sine', from: 1760, to: 2100, d: 0.1, g: 0.024 }],
      follow: [{ w: 'sine', from: 740, to: 990, d: 0.09, g: 0.036 }, { w: 'sine', from: 990, to: 1320, d: 0.1, g: 0.03 }],
      error: [{ w: 'square', from: 250, to: 150, d: 0.16, g: 0.04 }],
    };

    function context() {
      var Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return null;
      if (!box) box = new Audio();
      if (box.state === 'suspended') box.resume();
      return box;
    }

    function play(name) {
      if (!state.sound || reduced) return;
      try {
        var ctx = context();
        if (!ctx) return;
        var notes = defs[name] || defs.click;
        var start = ctx.currentTime;
        for (var i = 0; i < notes.length; i++) {
          var note = notes[i];
          var at = start + i * 0.05;
          var osc = ctx.createOscillator();
          var gain = ctx.createGain();
          osc.type = note.w || 'sine';
          osc.frequency.setValueAtTime(note.from, at);
          osc.frequency.exponentialRampToValueAtTime(Math.max(20, note.to), at + note.d);
          gain.gain.setValueAtTime(0.0001, at);
          gain.gain.linearRampToValueAtTime(note.g || 0.04, at + 0.008);
          gain.gain.exponentialRampToValueAtTime(0.0001, at + note.d);
          osc.connect(gain);
          gain.connect(ctx.destination);
          osc.start(at);
          osc.stop(at + note.d + 0.02);
        }
      } catch (error) { /* a browser that blocks audio still works */ }
    }

    return { play: play };
  })();

  function play(name) { Sound.play(name); }

  /* ---- the API ---------------------------------------------------------- */

  function ask(path, body, method, timeoutMs) {
    var options = { headers: { accept: 'application/json' }, credentials: 'same-origin' };
    // The hub's session token is sent as a bearer of the request: the server
    // answers a write as the player who signed in, not as the id in the body.
    var token = '';
    try { token = window.localStorage.getItem(TOKEN_KEY) || ''; } catch (error) { token = ''; }
    if (token) options.headers.authorization = 'Bearer ' + token;
    if (body !== undefined && body !== null) {
      options.method = method || 'POST';
      options.headers['content-type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    var url = String(path || '').indexOf('/api/') === 0 ? path : API + path;
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? window.setTimeout(function () { controller.abort(); }, timeoutMs || 12000) : 0;
    if (controller) options.signal = controller.signal;
    return fetch(url, options).then(function (answer) {
      return answer.text().then(function (text) {
        var payload = null;
        try { payload = JSON.parse(text); } catch (error) { payload = null; }
        var detail = '';
        if (!answer.ok) {
          var raw = payload && (payload.detail || payload.error || payload.message);
          detail = typeof raw === 'string' ? raw : raw ? JSON.stringify(raw) : 'HTTP ' + answer.status;
        }
        return { ok: answer.ok, status: answer.status, data: (payload && payload.data) || null, body: payload, detail: detail };
      });
    }).catch(function (error) {
      return {
        ok: false,
        status: 0,
        data: null,
        body: null,
        detail: error && error.name === 'AbortError' ? 'the request timed out' : 'the network did not answer',
      };
    }).then(function (out) {
      if (timer) window.clearTimeout(timer);
      return out;
    });
  }

  function signInNote(text) {
    var box = el('div', 'signin-note');
    box.appendChild(el('span', null, text || 'Sign in at the hub to write, react and follow.'));
    var go = el('a', 'btn small primary', 'Sign in');
    go.href = '/';
    box.appendChild(go);
    return box;
  }

  function readMe() {
    var token = '';
    try { token = window.localStorage.getItem(TOKEN_KEY) || ''; } catch (error) { token = ''; }
    state.token = token;
    if (!token) { state.me = null; paintMe(); return Promise.resolve(null); }
    return ask('/api/v1/users/session?token=' + encodeURIComponent(token)).then(function (out) {
      if (out.ok && out.data) {
        var profile = out.data.profile || {};
        state.me = {
          user_id: String(out.data.user_id || ''),
          display_name: String(profile.display_name || profile.username || out.data.user_id || 'Player'),
          username: String(profile.username || ''),
          avatar_url: String(profile.avatar_url || ''),
          rank_tier: String(profile.rank_tier || ''),
          bio: String(profile.bio || ''),
        };
        notePerson(state.me);
      } else {
        state.me = null;
      }
      paintMe();
      return state.me;
    });
  }

  function paintMe() {
    if (state.me) {
      meFace.textContent = initials(state.me.display_name);
      meBtn.setAttribute('aria-label', 'Your profile: ' + state.me.display_name);
      meBtn.setAttribute('data-accent', state.accent);
    } else {
      meFace.textContent = '?';
      meBtn.setAttribute('aria-label', 'Your profile');
    }
  }

  /* ---- data, read from the API and kept for a minute -------------------- */

  function fresh(list, at, ms) {
    return Boolean(at) && Date.now() - at < (ms || 60000) && Array.isArray(list) && list.length > 0;
  }

  function ensureGames(force) {
    if (!force && fresh(state.games, state.gamesAt, 300000)) return Promise.resolve(state.games);
    return ask('/games').then(function (out) {
      if (out.ok && out.data) {
        state.games = Array.isArray(out.data.games) ? out.data.games : [];
        state.gamesAt = Date.now();
        state.errors.games = '';
      } else {
        state.errors.games = out.detail || 'The games did not answer';
      }
      return state.games;
    });
  }

  function ensureRooms(force) {
    if (!force && fresh(state.rooms, state.roomsAt, 45000)) return Promise.resolve(state.rooms);
    return ask('/social/rooms').then(function (out) {
      if (out.ok && out.data) {
        state.rooms = Array.isArray(out.data.rooms) ? out.data.rooms : [];
        state.roomsAt = Date.now();
        state.errors.rooms = '';
        notePeopleFrom(state.rooms);
      } else {
        state.errors.rooms = out.detail || 'The lounges did not answer';
      }
      paintDock();
      return state.rooms;
    });
  }

  function ensureClubs(force) {
    if (!force && fresh(state.clubs, state.clubsAt, 60000)) return Promise.resolve(state.clubs);
    return ask('/clubs').then(function (out) {
      if (out.ok && out.data) {
        state.clubs = Array.isArray(out.data.clubs) ? out.data.clubs : [];
        state.clubsAt = Date.now();
        state.errors.clubs = '';
        notePeopleFrom(state.clubs);
      } else {
        state.errors.clubs = out.detail || 'The clubs did not answer';
      }
      return state.clubs;
    });
  }

  function ensureMatches(force) {
    if (!force && fresh(state.matches, state.matchesAt, 60000)) return Promise.resolve(state.matches);
    return ask('/arena/matches').then(function (out) {
      if (out.ok && out.data) {
        state.matches = Array.isArray(out.data.matches) ? out.data.matches : [];
        state.matchesAt = Date.now();
        state.errors.matches = '';
        notePeopleFrom(state.matches);
      } else {
        state.errors.matches = out.detail || 'The arena did not answer';
      }
      return state.matches;
    });
  }

  function ensureItems(force) {
    if (!force && fresh(state.items, state.itemsAt, 120000)) return Promise.resolve(state.items);
    return ask('/storefront/items').then(function (out) {
      if (out.ok && out.data) {
        state.items = Array.isArray(out.data.items) ? out.data.items : [];
        state.itemsAt = Date.now();
        state.errors.items = '';
      } else {
        state.errors.items = out.detail || 'The store did not answer';
      }
      return state.items;
    });
  }

  function ensureFollowers(force) {
    if (!state.me) return Promise.resolve([]);
    if (!force && fresh(state.followers, state.followersAt, 60000)) return Promise.resolve(state.followers);
    return ask('/users/' + encodeURIComponent(state.me.user_id) + '/followers').then(function (out) {
      if (out.ok && out.data) {
        state.followers = Array.isArray(out.data.followers) ? out.data.followers : (Array.isArray(out.data.users) ? out.data.users : []);
        state.errors.followers = '';
        notePeopleFrom(state.followers);
      } else {
        state.errors.followers = out.detail || 'The followers did not answer';
      }
      state.followersAt = Date.now();
      paintDock();
      return state.followers;
    });
  }

  function roomMessages(roomId, limit) {
    return ask('/social/rooms/' + encodeURIComponent(roomId) + '/messages', undefined, undefined, 9000).then(function (out) {
      if (out.ok && out.data) {
        var list = Array.isArray(out.data.messages) ? out.data.messages : [];
        notePeopleFrom(list);
        return { ok: true, room: out.data.room || null, messages: limit ? list.slice(-limit) : list };
      }
      return { ok: false, room: null, messages: [], detail: out.detail || 'The lounge did not answer' };
    });
  }

  function clubMembers(clubId) {
    return ask('/clubs/' + encodeURIComponent(clubId) + '/members').then(function (out) {
      var list = out.ok && out.data ? (Array.isArray(out.data.members) ? out.data.members : []) : [];
      notePeopleFrom(list);
      return { ok: out.ok, members: list, detail: out.detail || '' };
    });
  }

  /* ---- people, gathered from the real records the API gives -------------- */

  function notePerson(person) {
    if (!person || !person.user_id) return;
    var id = String(person.user_id);
    var before = state.people[id] || {};
    var name = nameOf(person);
    var next = {
      user_id: id,
      display_name: before.display_name && name === id ? before.display_name : name,
      username: String(person.username || before.username || ''),
      avatar_url: String(person.avatar_url || before.avatar_url || ''),
      rank_tier: String(person.rank_tier || before.rank_tier || ''),
      seen: before.seen || 0,
    };
    state.people[id] = next;
  }

  function notePeopleFrom(list) {
    if (!Array.isArray(list)) return;
    for (var i = 0; i < list.length; i++) {
      var one = list[i];
      if (!one || typeof one !== 'object') continue;
      if (one.user_id && (one.display_name || one.username || one.rank_tier)) notePerson(one);
      if (one.creator_id && !one.display_name) {
        var exists = state.people[String(one.creator_id)];
        if (!exists) {
          state.people[String(one.creator_id)] = {
            user_id: String(one.creator_id),
            display_name: 'Player ' + String(one.creator_id).slice(-4),
            username: '',
            avatar_url: '',
            rank_tier: '',
            seen: 0,
          };
        }
      }
      if (one.owner && one.owner.username) notePerson({
        user_id: one.owner_id || '',
        display_name: one.owner.display_name || one.owner.username,
        username: one.owner.username,
        avatar_url: one.owner.avatar_url || '',
        rank_tier: '',
      });
      if (Array.isArray(one.squad)) notePeopleFrom(one.squad);
    }
  }

  function peopleList() {
    var ids = Object.keys(state.people);
    var list = [];
    for (var i = 0; i < ids.length; i++) {
      var one = state.people[ids[i]];
      if (one && one.user_id && !blockedUser(one.user_id)) list.push(one);
    }
    list.sort(function (a, b) {
      return String(a.display_name || '').localeCompare(String(b.display_name || ''));
    });
    return list;
  }

  /* ---- shared components ------------------------------------------------ */

  function head(eyebrow, title, sub, tail) {
    var box = el('header', 'head');
    var left = el('div');
    if (eyebrow) left.appendChild(el('span', 'eyebrow', eyebrow));
    left.appendChild(el('h1', null, title));
    if (sub) left.appendChild(el('span', 'sub', sub));
    box.appendChild(left);
    if (tail) {
      var right = el('div', 'tail');
      for (var i = 0; i < tail.length; i++) right.appendChild(tail[i]);
      box.appendChild(right);
    }
    return box;
  }

  function pill(text, tone, withDot) {
    var node = el('span', 'pill' + (tone ? ' ' + tone : ''));
    if (withDot) node.appendChild(el('i'));
    node.appendChild(el('span', null, text));
    return node;
  }

  function emptyBox(iconName, title, text, actionLabel, action) {
    var box = el('div', 'empty');
    var mark = el('span', 'mark');
    mark.appendChild(icon(iconName || 'i-spark'));
    box.appendChild(mark);
    if (title) box.appendChild(el('h3', null, title));
    if (text) box.appendChild(el('p', null, text));
    if (actionLabel && action) {
      var b = el('button', 'btn small primary');
      b.type = 'button';
      b.appendChild(el('span', null, actionLabel));
      b.addEventListener('click', action);
      box.appendChild(b);
    }
    return box;
  }

  function errorBox(text, retry) {
    var box = el('div', 'error-box');
    var mark = el('span', 'mark');
    mark.appendChild(icon('i-alerts'));
    box.appendChild(mark);
    box.appendChild(el('p', null, text || 'The API did not answer.'));
    if (retry) {
      var b = el('button', 'btn small');
      b.type = 'button';
      b.appendChild(el('span', null, 'Try again'));
      b.addEventListener('click', function () { play('click'); retry(); });
      box.appendChild(b);
    }
    return box;
  }

  function skeletons(rows, withAvatar) {
    var box = el('div', 'list');
    for (var i = 0; i < (rows || 4); i++) {
      var card = el('div', 'card skeleton');
      if (withAvatar) {
        var body = el('div', 'sk-body');
        body.appendChild(el('span', 'sk sk-ava'));
        var col = el('div', 'sk-body');
        col.style.flex = '1';
        col.style.display = 'block';
        col.appendChild(el('span', 'sk sk-title'));
        col.appendChild(el('span', 'sk sk-line'));
        col.appendChild(el('span', 'sk sk-line short'));
        body.appendChild(col);
        card.appendChild(body);
      } else {
        card.appendChild(el('span', 'sk sk-title'));
        card.appendChild(el('span', 'sk sk-line'));
        card.appendChild(el('span', 'sk sk-line short'));
      }
      var row = el('div', 'sk-row');
      row.appendChild(el('span', 'sk sk-pill'));
      row.appendChild(el('span', 'sk sk-pill'));
      card.appendChild(row);
      box.appendChild(card);
    }
    return box;
  }

  function searchBox(placeholder, value, onInput, label) {
    var box = el('label', 'search');
    box.appendChild(icon('i-search'));
    var input = el('input');
    input.type = 'search';
    input.placeholder = placeholder;
    input.value = value || '';
    input.setAttribute('aria-label', label || placeholder);
    input.autocomplete = 'off';
    input.addEventListener('input', function () { onInput(input.value); });
    box.appendChild(input);
    var clearBtn = el('button');
    clearBtn.type = 'button';
    clearBtn.setAttribute('aria-label', 'Clear the search');
    clearBtn.appendChild(icon('i-close', 'ic--sm'));
    clearBtn.addEventListener('click', function () {
      input.value = '';
      onInput('');
      input.focus();
    });
    box.appendChild(clearBtn);
    box.focusInput = function () { input.focus(); };
    return box;
  }

  function chips(options, current, onPick, label) {
    var row = el('div', 'chips');
    row.setAttribute('role', 'group');
    if (label) row.setAttribute('aria-label', label);
    for (var i = 0; i < options.length; i++) {
      (function (option) {
        var chip = el('button', 'chip');
        chip.type = 'button';
        chip.setAttribute('aria-pressed', option.id === current ? 'true' : 'false');
        chip.appendChild(el('span', null, option.label));
        chip.addEventListener('click', function () { play('tab'); onPick(option.id); });
        row.appendChild(chip);
      })(options[i]);
    }
    return row;
  }

  /* ---- the dock and the router ----------------------------------------- */

  function alertsFor() {
    var list = [];
    if (state.me) {
      for (var i = 0; i < state.followers.length; i++) {
        var one = state.followers[i];
        if (!one || !one.user_id) continue;
        if (blockedUser(one.user_id)) continue;
        list.push({
          id: 'follow:' + one.user_id,
          kind: 'follow',
          person: one,
          at: '',
          text: nameOf(one) + ' started following you.',
        });
      }
    }
    for (var j = 0; j < state.rooms.length; j++) {
      var room = state.rooms[j];
      if (!room || !unreadRoom(room)) continue;
      if (mutedRoom(room.room_id)) continue;
      list.push({
        id: 'room:' + room.room_id,
        kind: 'room',
        room: room,
        at: room.last_message_at || '',
        text: (room.room_name || 'A lounge') + ': ' + String(room.last_message || 'a new message'),
      });
    }
    list.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
    return list;
  }

  function unseenAlerts() {
    var list = alertsFor();
    var out = 0;
    for (var i = 0; i < list.length; i++) {
      if (!hasWatched(state.seenAlerts, list[i].id)) out++;
    }
    return out;
  }

  function paintDock() {
    var buttons = dock.querySelectorAll('button[data-tab]');
    for (var i = 0; i < buttons.length; i++) {
      var tab = buttons[i].getAttribute('data-tab');
      if (tab === state.tab) buttons[i].setAttribute('aria-current', 'true');
      else buttons[i].removeAttribute('aria-current');
    }
    var unread = 0;
    for (var r = 0; r < state.rooms.length; r++) {
      if (unreadRoom(state.rooms[r]) && !mutedRoom(state.rooms[r].room_id)) unread++;
    }
    loungeBadge.hidden = unread === 0;
    loungeBadge.textContent = unread > 99 ? '99+' : String(unread);
    var unseen = unseenAlerts();
    alertBadge.hidden = unseen === 0;
    alertBadge.textContent = unseen > 99 ? '99+' : String(unseen);
  }

  function open(tab) {
    if (TABS.indexOf(tab) < 0) tab = 'feed';
    if (tab !== 'lounges' && state.room) closeSocket();
    if (tab !== 'lounges') { state.room = null; state.messages = []; state.replyTo = null; }
    state.tab = tab;
    paintDock();
    try { window.history.replaceState(null, '', '#' + tab); } catch (error) { /* a frame may refuse */ }
    play('tab');
    if (tab === 'feed') return paintFeed();
    if (tab === 'explore') return paintExplore();
    if (tab === 'lounges') return paintLounges();
    if (tab === 'social') return paintSocial();
    return paintAlerts();
  }

  dock.addEventListener('click', function (event) {
    var button = event.target.closest('button[data-tab]');
    if (button) open(button.getAttribute('data-tab'));
  });

  /* ---- sheets, lightbox, profile --------------------------------------- */

  var lastFocus = null;
  var sheetCloser = null;

  function openSheet(titleText, build, onClose) {
    lastFocus = document.activeElement;
    sheetTitle.textContent = titleText;
    clear(sheetBody);
    sheetCloser = onClose || null;
    build(sheetBody);
    sheet.hidden = false;
    play('open');
    sheetClose.focus();
  }

  function closeSheet() {
    if (sheet.hidden) return;
    sheet.hidden = true;
    sheetCloser = null;
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  sheetClose.addEventListener('click', closeSheet);
  sheet.addEventListener('click', function (event) {
    if (event.target === sheet) closeSheet();
  });

  function openLightbox(url, caption) {
    lightboxImg.src = url;
    lightboxImg.alt = caption || '';
    lightboxCap.textContent = caption || '';
    lightbox.hidden = false;
    play('open');
    lightboxClose.focus();
  }

  function closeLightbox() {
    if (lightbox.hidden) return;
    lightbox.hidden = true;
    lightboxImg.removeAttribute('src');
  }

  lightboxClose.addEventListener('click', closeLightbox);
  lightbox.addEventListener('click', function (event) {
    if (event.target === lightbox || event.target === lightboxImg) closeLightbox();
  });

  function openProfile(person) {
    if (!person) return;
    notePerson(person);
    var who = state.people[String(person.user_id)] || person;
    var mine = state.me && String(state.me.user_id) === String(who.user_id);
    // Your own followers come from the API: read them before the sheet shows none.
    if (mine && !state.followersAt) {
      ensureFollowers(false).then(function () { openProfile(who); });
      return;
    }
    openSheet(nameOf(who), function (body) {
      var hero = el('div', 'card profile-hero');
      hero.appendChild(el('div', 'cover'));
      var row = el('div', 'who');
      row.appendChild(avatarEl(who, 'lg'));
      var titles = el('div');
      titles.appendChild(el('h2', null, nameOf(who)));
      titles.appendChild(el('span', 'handle', handleOf(who)));
      row.appendChild(titles);
      hero.appendChild(row);
      var facts = el('div', 'factrow');
      if (who.rank_tier) facts.appendChild(pill(String(who.rank_tier), 'gold'));
      if (who.user_id) facts.appendChild(pill(String(who.user_id), 'violet'));
      if (blockedUser(who.user_id)) facts.appendChild(pill('Blocked on this device', 'ember'));
      hero.appendChild(facts);
      body.appendChild(hero);

      if (!mine && state.me) {
        var actions = el('div', 'row');
        var following = hasWatched(state.following, who.user_id);
        var followBtn = el('button', following ? 'btn' : 'btn primary');
        followBtn.type = 'button';
        followBtn.appendChild(icon('i-plus', 'ic--sm'));
        followBtn.appendChild(el('span', null, following ? 'Following' : 'Follow'));
        followBtn.addEventListener('click', function () {
          if (hasWatched(state.following, who.user_id)) {
            say('Following is kept on this device.');
            return;
          }
          followBtn.disabled = true;
          ask('/users/' + encodeURIComponent(who.user_id) + '/follow', { user_id: state.me.user_id }).then(function (out) {
            followBtn.disabled = false;
            if (!out.ok) { say(out.detail || 'The follow did not answer.'); play('error'); return; }
            if (!hasWatched(state.following, who.user_id)) state.following.push(String(who.user_id));
            savePrefs();
            play('follow');
            say('You follow ' + nameOf(who) + '.');
            openProfile(who);
          });
        });
        actions.appendChild(followBtn);
        var blockBtn = el('button', 'btn small quiet');
        blockBtn.type = 'button';
        blockBtn.appendChild(el('span', null, 'Block on this device'));
        blockBtn.addEventListener('click', function () {
          toggleWatched('blocked', who.user_id, 60);
          say(blockedUser(who.user_id) ? nameOf(who) + ' is hidden on this device.' : nameOf(who) + ' is visible again.');
          openProfile(who);
        });
        actions.appendChild(blockBtn);
        body.appendChild(actions);
      }

      if (mine) {
        var customize = el('div', 'card');
        customize.appendChild(el('h3', null, 'Profile accent on this device'));
        customize.appendChild(el('p', 'line', 'The colour of your own avatar here is kept on this device only. It never changes your account.'));
        var tones = el('div', 'row');
        ['cyan', 'ember', 'violet', 'mint'].forEach(function (tone) {
          var b = el('button', 'chip' + (state.accent === tone ? ' on' : ''));
          b.type = 'button';
          b.setAttribute('aria-pressed', state.accent === tone ? 'true' : 'false');
          b.appendChild(el('span', null, tone));
          b.addEventListener('click', function () {
            state.accent = tone;
            savePrefs();
            paintMe();
            say('Your accent is ' + tone + ' on this device.');
            openProfile(who);
          });
          tones.appendChild(b);
        });
        customize.appendChild(tones);
        body.appendChild(customize);
      }

      var followingCount = mine && state.followers.length ? state.followers.length : 0;
      if (mine) {
        var followerCard = el('div', 'card');
        followerCard.appendChild(el('h3', null, 'Followers'));
        followerCard.appendChild(el('p', 'line', followingCount ? followingCount + ' player' + (followingCount === 1 ? '' : 's') + ' follow you.' : 'Nobody follows you yet.'));
        if (state.followers.length) {
          var strip = el('div', 'row');
          state.followers.slice(0, 12).forEach(function (one) {
            var chip = el('button', 'chip');
            chip.type = 'button';
            chip.appendChild(avatarEl(one, 'sm'));
            chip.appendChild(el('span', null, nameOf(one)));
            chip.addEventListener('click', function () { openProfile(one); });
            strip.appendChild(chip);
          });
          followerCard.appendChild(strip);
        }
        body.appendChild(followerCard);
      }

      var mineClubs = state.clubs.filter(function (club) {
        return String(club.owner_id || '') === String(who.user_id);
      });
      if (mineClubs.length) {
        var clubCard = el('div', 'card');
        clubCard.appendChild(el('h3', null, 'Clubs owned'));
        mineClubs.forEach(function (club) {
          var rowBtn = el('button', 'sheet-item');
          rowBtn.type = 'button';
          rowBtn.appendChild(avatarEl({ display_name: club.name, user_id: club.club_id }, 'sm'));
          var col = el('span');
          col.appendChild(document.createTextNode(String(club.name || 'Club')));
          col.appendChild(el('small', null, String(club.game_title || club.game_slug || '') + ' · ' + count(club.member_count) + ' members'));
          rowBtn.appendChild(col);
          rowBtn.addEventListener('click', function () { closeSheet(); openClub(club); });
          clubCard.appendChild(rowBtn);
        });
        body.appendChild(clubCard);
      }

      if (!state.me) body.appendChild(signInNote('Sign in at the hub to follow players and join clubs.'));
    });
  }

  function openNotificationSettings() {
    openSheet('Notifications', function (body) {
      var note = el('div', 'card');
      note.appendChild(el('h3', null, 'How this page tells you'));
      note.appendChild(el('p', 'line', 'The API has no notification feed yet, so alerts here are the real followers, the unread lounges and the invitation, tracked on this device.'));
      body.appendChild(note);

      var soundRow = el('button', 'sheet-item');
      soundRow.type = 'button';
      soundRow.appendChild(icon(state.sound ? 'i-sound' : 'i-mute'));
      var col = el('span');
      col.appendChild(document.createTextNode('Sounds'));
      col.appendChild(el('small', null, state.sound ? 'On — synthesised by this page' : 'Muted'));
      soundRow.appendChild(col);
      soundRow.appendChild(el('span', 'tail', state.sound ? 'ON' : 'OFF'));
      soundRow.addEventListener('click', function () {
        toggleSound();
        play('tab');
        openNotificationSettings();
      });
      body.appendChild(soundRow);

      var badges = alertsFor();
      if (badges.length) {
        var clearBtn = el('button', 'sheet-item');
        clearBtn.type = 'button';
        clearBtn.appendChild(icon('i-check'));
        var col2 = el('span');
        col2.appendChild(document.createTextNode('Mark every alert as read'));
        col2.appendChild(el('small', null, badges.length + ' alert' + (badges.length === 1 ? '' : 's') + ' now'));
        clearBtn.appendChild(col2);
        clearBtn.addEventListener('click', function () {
          for (var i = 0; i < badges.length; i++) if (!hasWatched(state.seenAlerts, badges[i].id)) state.seenAlerts.push(badges[i].id);
          if (state.seenAlerts.length > 80) state.seenAlerts = state.seenAlerts.slice(-80);
          savePrefs();
          paintDock();
          play('follow');
          openNotificationSettings();
        });
        body.appendChild(clearBtn);
      }
      body.appendChild(el('p', 'line muted', 'Badges on the dock count the unread lounges and the alerts you have not opened yet.'));
    });
  }

  /* ---- feed ------------------------------------------------------------- */

  function feedRoomList() {
    var rooms = state.rooms.slice().filter(function (room) { return room && room.room_id && !mutedRoom(room.room_id); });
    rooms.sort(function (a, b) {
      return String(b.last_message_at || b.created_at || '').localeCompare(String(a.last_message_at || a.created_at || ''));
    });
    return rooms;
  }

  function loadFeedPage(force) {
    if (state.feedBusy) return Promise.resolve();
    if (state.feedDone && !force) return Promise.resolve();
    if (!force && state.feedPosts.length > 0 && state.feedPg > 0) return Promise.resolve();
    state.feedBusy = true;
    var first = state.feedPosts.length === 0;
    if (first) state.feedPg = 0;
    var rooms = feedRoomList();
    var batch = rooms.slice(state.feedPg, state.feedPg + 5);
    state.feedPg += batch.length;
    if (!batch.length) { state.feedDone = true; state.feedBusy = false; return Promise.resolve(); }
    var kept = [];
    var chain = Promise.resolve();
    batch.forEach(function (room) {
      chain = chain.then(function () {
        return roomMessages(room.room_id, 6).then(function (out) {
          if (!out.ok) return;
          var list = out.messages.slice().reverse();
          for (var i = 0; i < list.length; i++) {
            var message = list[i];
            if (!message || !message.message_id) continue;
            if (blockedUser(message.user_id)) continue;
            kept.push({ kind: 'message', room: room, message: message, at: message.created_at || room.last_message_at || '', id: room.room_id + ':' + message.message_id });
          }
        });
      });
    });
    return chain.then(function () {
      for (var i = 0; i < kept.length; i++) state.feedPosts.push(kept[i]);
      state.feedPosts.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
      state.feedBusy = false;
      return state.feedPosts;
    });
  }

  function feedItems() {
    var query = String(state.search.feed || '').trim().toLowerCase();
    var items = [];
    for (var i = 0; i < state.feedPosts.length; i++) {
      var post = state.feedPosts[i];
      var text = String(post.message && post.message.content || '');
      if (query && (text + ' ' + nameOf(post.message) + ' ' + String(post.room.room_name || '')).toLowerCase().indexOf(query) < 0) continue;
      items.push(post);
    }
    if (!query) {
      var clubs = state.clubs.slice().sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); }).slice(0, 3);
      for (var c = 0; c < clubs.length; c++) {
        items.push({ kind: 'club', club: clubs[c], at: clubs[c].created_at || '', id: 'club:' + clubs[c].club_id });
      }
      var matches = state.matches.slice().sort(function (a, b) { return String(b.created_at || '').localeCompare(String(a.created_at || '')); }).slice(0, 3);
      for (var m = 0; m < matches.length; m++) {
        items.push({ kind: 'match', match: matches[m], at: matches[m].created_at || '', id: 'match:' + matches[m].challenge_id });
      }
    }
    items.sort(function (a, b) { return String(b.at || '').localeCompare(String(a.at || '')); });
    return items;
  }

  function feedCounts() {
    return {
      lounges: feedRoomList().length,
      clubs: state.clubs.length,
      matches: state.matches.length,
      posts: state.feedPosts.length,
    };
  }

  function composerBar() {
    var bar = el('div', 'compose');
    if (state.me) bar.appendChild(avatarEl(state.me));
    else {
      var mark = el('span', 'ava');
      mark.appendChild(el('span', null, '?'));
      bar.appendChild(mark);
    }
    var open = el('button');
    open.type = 'button';
    open.appendChild(el('span', null, state.me ? 'Share something in a lounge…' : 'Sign in to share in a lounge…'));
    open.addEventListener('click', function () {
      if (!state.me) { say('Sign in at the hub to share in a lounge.'); return; }
      openComposeSheet();
    });
    bar.appendChild(open);
    return bar;
  }

  function openComposeSheet(roomId) {
    if (!state.me) { say('Sign in at the hub to share in a lounge.'); return; }
    ensureRooms(true).then(function (rooms) {
      openSheet('Share in a lounge', function (body) {
        if (!rooms.length) { body.appendChild(emptyBox('i-lounges', 'No lounge yet', 'The hub opens a lounge from every game it learns.')); return; }
        var form = el('form', 'card');
        var field = el('label', 'field');
        field.appendChild(el('span', null, 'Lounge'));
        var select = el('select');
        select.name = 'room';
        rooms.forEach(function (room) {
          var option = el('option');
          option.value = String(room.room_id || '');
          option.textContent = String(room.room_name || room.room_id || 'Lounge') + ' · ' + String(room.game_id || '');
          if (roomId && String(room.room_id) === String(roomId)) option.selected = true;
          select.appendChild(option);
        });
        field.appendChild(select);
        form.appendChild(field);
        var textField = el('label', 'field');
        textField.appendChild(el('span', null, 'Your message'));
        var area = el('textarea');
        area.name = 'content';
        area.maxLength = 800;
        area.placeholder = 'Say something to the lounge…';
        textField.appendChild(area);
        form.appendChild(textField);
        var send = el('button', 'btn primary block');
        send.type = 'submit';
        send.appendChild(icon('i-send', 'ic--sm'));
        send.appendChild(el('span', null, 'Share it'));
        form.appendChild(send);
        form.addEventListener('submit', function (event) {
          event.preventDefault();
          var id = select.value;
          var content = String(area.value || '').trim();
          if (!id) { say('Choose a lounge.'); return; }
          if (!content) { say('Write the message first.'); area.focus(); return; }
          send.disabled = true;
          ask('/social/rooms/' + encodeURIComponent(id) + '/messages', {
            user_id: state.me.user_id,
            content: content,
          }).then(function (out) {
            send.disabled = false;
            if (!out.ok) { say(out.detail || 'The lounge did not take the message.'); play('error'); return; }
            play('send');
            closeSheet();
            state.feedPg = 0;
            state.feedDone = false;
            state.feedPosts = [];
            state.roomsAt = 0;
            say('Shared in the lounge.');
            open('feed');
          });
        });
        body.appendChild(form);
      });
    });
  }

  function renderPost(item) {
    if (item.kind === 'post' && item.post) {
      var savedEntry = {
        key: savedKey('post', item.post.post_id),
        kind: 'post',
        text: String(item.post.content || ''),
        name: nameOf(item.post),
        room: item.room ? String(item.room.room_name || '') : '',
        at: item.post.created_at || '',
      };
      var post = el('article', 'post');
      var top = el('div', 'post-top');
      top.appendChild(avatarEl(item.post));
      var who = el('div', 'post-who');
      who.appendChild(el('strong', null, nameOf(item.post)));
      var meta = el('span');
      if (item.room) {
        var roomLink = el('a', null, String(item.room.room_name || 'Lounge'));
        roomLink.href = 'javascript:void(0)';
        roomLink.addEventListener('click', function (event) {
          event.preventDefault();
          openRoom(item.room);
        });
        meta.appendChild(roomLink);
        meta.appendChild(document.createTextNode(' · ' + ago(item.post.created_at)));
      } else {
        meta.textContent = ago(item.post.created_at);
      }
      who.appendChild(meta);
      top.appendChild(who);
      post.appendChild(top);
      var text = el('p', 'post-text');
      textWithLinks(text, item.post.content || '');
      post.appendChild(text);
      var image = mediaIn(item.post.content);
      if (image) {
        var media = el('div', 'post-media');
        var img = el('img');
        img.loading = 'lazy';
        img.decoding = 'async';
        img.alt = 'Attached picture';
        img.src = image;
        img.addEventListener('error', function () { media.remove(); });
        media.appendChild(img);
        media.addEventListener('click', function () { openLightbox(image, nameOf(item.post)); });
        post.appendChild(media);
      }
      var actions = el('div', 'acts');
      var saved = isSaved('post', item.post.post_id);
      var saveBtn = el('button', 'act' + (saved ? ' saved' : ''));
      saveBtn.type = 'button';
      saveBtn.setAttribute('aria-pressed', saved ? 'true' : 'false');
      saveBtn.appendChild(icon('i-bookmark'));
      saveBtn.appendChild(el('span', null, saved ? 'Saved' : 'Save'));
      saveBtn.addEventListener('click', function () {
        var on = toggleSaved(savedEntry);
        play('click');
        say(on ? 'Saved on this device.' : 'Removed from your saved posts.');
        open('feed');
      });
      actions.appendChild(saveBtn);
      if (item.room) {
        var replyBtn = el('button', 'act');
        replyBtn.type = 'button';
        replyBtn.appendChild(icon('i-reply'));
        replyBtn.appendChild(el('span', null, 'Reply'));
        replyBtn.addEventListener('click', function () { openRoom(item.room, item.post); });
        actions.appendChild(replyBtn);
      }
      var shareBtn = el('button', 'act');
      shareBtn.type = 'button';
      shareBtn.appendChild(icon('i-link'));
      shareBtn.appendChild(el('span', null, 'Share'));
      shareBtn.addEventListener('click', function () { shareText(item.post.content || '', nameOf(item.post)); });
      actions.appendChild(shareBtn);
      post.appendChild(actions);
      return post;
    }
    if (item.kind === 'club') {
      var club = item.club;
      var clubCard = el('article', 'post');
      var clubTop = el('div', 'post-top');
      clubTop.appendChild(avatarEl({ display_name: club.name, user_id: club.club_id }, ''));
      var clubWho = el('div', 'post-who');
      clubWho.appendChild(el('strong', null, 'New club · ' + String(club.name || 'Club')));
      clubWho.appendChild(el('span', null, when(club.created_at) + ' · ' + String(club.game_title || club.game_slug || '')));
      clubTop.appendChild(clubWho);
      clubCard.appendChild(clubTop);
      if (club.description) clubCard.appendChild(el('p', 'post-text', String(club.description)));
      var clubMeta = el('div', 'meta');
      if (club.tag) clubMeta.appendChild(pill(String(club.tag), 'violet'));
      clubMeta.appendChild(pill(count(club.member_count) + ' members'));
      clubCard.appendChild(clubMeta);
      var clubActs = el('div', 'acts');
      var openBtn = el('button', 'act');
      openBtn.type = 'button';
      openBtn.appendChild(icon('i-users'));
      openBtn.appendChild(el('span', null, 'Open the club'));
      openBtn.addEventListener('click', function () { openClub(club); });
      clubActs.appendChild(openBtn);
      clubCard.appendChild(clubActs);
      return clubCard;
    }
    if (item.kind === 'match') {
      var match = item.match;
      var matchCard = el('article', 'post');
      var matchTop = el('div', 'post-top');
      matchTop.appendChild(avatarEl({ display_name: match.title, user_id: match.challenge_id }, ''));
      var matchWho = el('div', 'post-who');
      matchWho.appendChild(el('strong', null, 'Arena match · ' + String(match.title || match.challenge_id || 'Match')));
      matchWho.appendChild(el('span', null, when(match.created_at) + ' · ' + String(match.game_id || '')));
      matchTop.appendChild(matchWho);
      matchCard.appendChild(matchTop);
      var matchMeta = el('div', 'meta');
      if (match.status) matchMeta.appendChild(pill(String(match.status), String(match.status) === 'live' ? 'live' : ''));
      var wager = match.wager_amount != null ? match.wager_amount : match.wager_coins;
      if (wager != null) matchMeta.appendChild(pill(count(wager) + ' ' + String(match.currency || 'coins'), 'gold'));
      if (match.squad_size) matchMeta.appendChild(pill(count(match.squad_size) + ' players'));
      matchCard.appendChild(matchMeta);
      var matchActs = el('div', 'acts');
      var detailBtn = el('button', 'act');
      detailBtn.type = 'button';
      detailBtn.appendChild(icon('i-trophy'));
      detailBtn.appendChild(el('span', null, 'Match details'));
      detailBtn.addEventListener('click', function () { openMatch(match); });
      matchActs.appendChild(detailBtn);
      matchCard.appendChild(matchActs);
      return matchCard;
    }
    return null;
  }

  function feedPost(item) {
    if (!item || !item.room || !item.message) return null;
    var message = item.message;
    var room = item.room;
    var key = savedKey('message', item.id);
    var savedRecord = { key: key, kind: 'message', text: String(message.content || ''), name: nameOf(message), room: String(room.room_name || ''), at: message.created_at || '' };
    var post = el('article', 'post');
    var top = el('div', 'post-top');
    top.appendChild(avatarEl(message));
    var who = el('div', 'post-who');
    var nameBtn = el('a', null, nameOf(message));
    nameBtn.href = 'javascript:void(0)';
    nameBtn.addEventListener('click', function (event) { event.preventDefault(); openProfile(message); });
    who.appendChild(nameBtn);
    var meta = el('span');
    var roomLink = el('a', null, String(room.room_name || 'Lounge'));
    roomLink.href = 'javascript:void(0)';
    roomLink.addEventListener('click', function (event) { event.preventDefault(); openRoom(room); });
    meta.appendChild(roomLink);
    meta.appendChild(document.createTextNode(' · ' + ago(message.created_at)));
    who.appendChild(meta);
    top.appendChild(who);
    post.appendChild(top);
    var text = el('p', 'post-text');
    textWithLinks(text, message.content || '');
    post.appendChild(text);
    var image = mediaIn(message.content);
    if (image) {
      var media = el('div', 'post-media');
      var img = el('img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = 'Attached picture';
      img.src = image;
      img.addEventListener('error', function () { media.remove(); });
      media.appendChild(img);
      media.addEventListener('click', function () { openLightbox(image, nameOf(message)); });
      post.appendChild(media);
    }
    var reactions = Array.isArray(message.reactions) ? message.reactions : [];
    if (reactions.length) {
      var strip = el('div', 'reactions');
      reactions.forEach(function (one) {
        var emoji = String(one.emoji || '');
        var chip = el('button', 'reaction');
        chip.type = 'button';
        chip.appendChild(el('span', null, emoji + ' ' + count(one.count)));
        chip.addEventListener('click', function () { reactTo(room, message, emoji, post); });
        strip.appendChild(chip);
      });
      post.appendChild(strip);
    }
    var actions = el('div', 'acts');
    var like = el('button', 'act');
    like.type = 'button';
    like.appendChild(icon('i-heart'));
    like.appendChild(el('span', null, 'Like'));
    like.addEventListener('click', function () { reactTo(room, message, EMOJI[0], post); });
    actions.appendChild(like);
    var save = el('button', 'act' + (isSaved('message', item.id) ? ' saved' : ''));
    save.type = 'button';
    save.setAttribute('aria-pressed', isSaved('message', item.id) ? 'true' : 'false');
    save.appendChild(icon('i-bookmark'));
    save.appendChild(el('span', null, isSaved('message', item.id) ? 'Saved' : 'Save'));
    save.addEventListener('click', function () {
      var on = toggleSaved(savedRecord);
      play('click');
      say(on ? 'Saved on this device.' : 'Removed from your saved posts.');
      open('feed');
    });
    actions.appendChild(save);
    var reply = el('button', 'act');
    reply.type = 'button';
    reply.appendChild(icon('i-reply'));
    reply.appendChild(el('span', null, 'Reply'));
    reply.addEventListener('click', function () { openRoom(room, message); });
    actions.appendChild(reply);
    post.appendChild(actions);
    return post;
  }

  function shareText(text, who) {
    var body = String(text || '');
    if (navigator.share) {
      navigator.share({ title: 'AIGAMERIA', text: body }).catch(function () { /* cancelled */ });
      return;
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(body).then(function () {
        say('Copied the words of ' + (who || 'the post') + '.');
      }, function () {
        say('Copy it by hand: ' + body.slice(0, 80));
      });
      return;
    }
    say('Copy it by hand: ' + body.slice(0, 80));
  }

  function paintFeed() {
    closeSocket();
    state.room = null;
    var col = document.getElementById('feedCol');
    if (!col || view.getAttribute('data-tab') !== 'feed') {
      clear(view);
      col = el('div', 'feed-col');
      col.id = 'feedCol';
      view.appendChild(col);
    }
    view.setAttribute('data-tab', 'feed');
    clear(col);
    col.appendChild(head('AIGAMERIA Social', 'The feed', 'Live words, clubs and arena matches from the AIGAMERIA API.', [
      keyButton('i-sync', 'Refresh the feed', function () {
        state.feedPg = 0;
        state.feedDone = false;
        state.feedPosts = [];
        state.roomsAt = 0;
        state.clubsAt = 0;
        state.matchesAt = 0;
        paintFeed();
      }),
    ]));
    col.appendChild(composerBar());
    var search = searchBox('Search the feed', state.search.feed, function (value) {
      state.search.feed = value;
      var list = document.getElementById('feedList');
      if (list) fillFeed(list);
    }, 'Search the feed');
    col.appendChild(search);
    var list = el('div', 'list');
    list.id = 'feedList';
    col.appendChild(list);
    var loading = skeletons(3, true);
    loading.id = 'feedLoading';
    col.appendChild(loading);

    Promise.all([ensureRooms(false), ensureClubs(false), ensureMatches(false), ensureGames(false)]).then(function () {
      return loadFeedPage(false);
    }).then(function () {
      var old = document.getElementById('feedLoading');
      if (old) old.remove();
      fillFeed(list);
      col.appendChild(feedSentinel());
    });
    return Promise.resolve();
  }

  function feedSentinel() {
    var box = el('div', 'row');
    box.id = 'feedMore';
    var btn = el('button', 'btn block quiet');
    btn.type = 'button';
    btn.appendChild(el('span', null, state.feedDone ? 'That is every lounge the API has for now' : 'Load more from the lounges'));
    btn.addEventListener('click', function () {
      if (state.feedDone) return;
      btn.disabled = true;
      loadFeedPage(false).then(function () {
        var list = document.getElementById('feedList');
        if (list) fillFeed(list);
        btn.disabled = false;
        btn.firstChild.textContent = state.feedDone ? 'That is every lounge the API has for now' : 'Load more from the lounges';
      });
    });
    box.appendChild(btn);
    return box;
  }

  function fillFeed(list) {
    clear(list);
    var items = feedItems();
    var posts = [];
    for (var i = 0; i < items.length; i++) {
      var item = items[i];
      var node = null;
      if (item.kind === 'message') node = feedPost(item);
      else node = renderPost(item);
      if (node) posts.push(node);
    }
    if (!posts.length) {
      if (state.search.feed) {
        list.appendChild(emptyBox('i-search', 'Nothing matches that search', 'Try another word, or clear the search.', 'Clear the search', function () {
          state.search.feed = '';
          open('feed');
        }));
      } else if (state.errors.rooms && !state.rooms.length) {
        list.appendChild(errorBox(state.errors.rooms, function () { state.roomsAt = 0; paintFeed(); }));
      } else {
        list.appendChild(emptyBox('i-lounges', 'The feed is quiet', 'No lounge has a message yet. Open a lounge and be the first to speak.', 'Open the lounges', function () { open('lounges'); }));
      }
      return;
    }
    var shown = state.search.feed ? posts : posts.slice(0, 24);
    for (var p = 0; p < shown.length; p++) list.appendChild(shown[p]);
    if (!state.search.feed && posts.length > shown.length) {
      var more = el('button', 'btn block quiet');
      more.type = 'button';
      more.appendChild(el('span', null, 'Show ' + Math.min(12, posts.length - shown.length) + ' more'));
      more.addEventListener('click', function () {
        var from = list.querySelectorAll('.post').length;
        for (var k = from; k < Math.min(from + 12, posts.length); k++) list.insertBefore(posts[k], more);
        if (from + 12 >= posts.length) more.remove();
      });
      list.appendChild(more);
    }
  }

  /* ---- explore ---------------------------------------------------------- */

  function paintExplore() {
    closeSocket();
    clear(view);
    var counts = feedCounts();
    view.appendChild(head('Discover', 'Explore', 'Games, clubs, lounges and the arena — searched from the live API.', [
      keyButton('i-sync', 'Refresh', function () { paintExplore(); }),
    ]));
    var search = searchBox('Search games, clubs, lounges, players…', state.search.explore, function (value) {
      state.search.explore = value;
      fillExplore();
    }, 'Search everything');
    view.appendChild(search);
    view.appendChild(chips([
      { id: 'all', label: 'All' },
      { id: 'games', label: 'Games' },
      { id: 'lounges', label: 'Lounges' },
      { id: 'clubs', label: 'Clubs' },
      { id: 'players', label: 'Players' },
      { id: 'store', label: 'Store' },
      { id: 'arena', label: 'Arena' },
    ], state.filter.explore, function (id) { state.filter.explore = id; paintExplore(); }, 'What to show'));
    var mood = el('div', 'row');
    mood.appendChild(pill(counts.lounges + ' lounges'));
    mood.appendChild(pill(counts.clubs + ' clubs', 'violet'));
    mood.appendChild(pill(counts.matches + ' matches', 'gold'));
    view.appendChild(mood);
    var holder = el('div');
    holder.id = 'exploreHolder';
    view.appendChild(holder);
    holder.appendChild(skeletons(3, true));
    Promise.all([ensureGames(false), ensureRooms(false), ensureClubs(false), ensureMatches(false), ensureItems(false)]).then(function () {
      fillExplore();
    });
  }

  function fillExplore() {
    var holder = document.getElementById('exploreHolder');
    if (!holder) return;
    clear(holder);
    var query = String(state.search.explore || '').trim().toLowerCase();
    var only = state.filter.explore;
    var hits = 0;
    function matches(text) { return !query || String(text || '').toLowerCase().indexOf(query) >= 0; }

    if (only === 'all' && !query) {
      var featured = state.games.slice().sort(function (a, b) { return count(b.rating_value) - count(a.rating_value); }).slice(0, 6);
      if (featured.length) {
        holder.appendChild(el('h2', 'eyebrow', 'Highest rated games'));
        var grid = el('div', 'grid');
        featured.forEach(function (game) { grid.appendChild(gameCard(game)); });
        holder.appendChild(grid);
      }
    }

    if (only === 'all' || only === 'games') {
      var games = state.games.filter(function (game) {
        return matches(game.name + ' ' + game.genre + ' ' + game.realm + ' ' + game.game_id);
      });
      if (games.length) {
        holder.appendChild(el('h2', 'eyebrow', 'Games · ' + games.length));
        var gameGrid = el('div', 'grid');
        games.slice(0, 30).forEach(function (game) { gameGrid.appendChild(gameCard(game)); });
        holder.appendChild(gameGrid);
        hits += games.length;
      }
    }

    if (only === 'all' || only === 'lounges') {
      var rooms = state.rooms.filter(function (room) { return matches(room.room_name + ' ' + room.game_id + ' ' + (room.last_message || '')); });
      rooms.sort(function (a, b) { return count(b.message_count) - count(a.message_count); });
      if (rooms.length) {
        holder.appendChild(el('h2', 'eyebrow', 'Trending lounges'));
        var roomList = el('div', 'list');
        rooms.slice(0, 12).forEach(function (room) { roomList.appendChild(roomRow(room)); });
        holder.appendChild(roomList);
        hits += rooms.length;
      }
    }

    if (only === 'all' || only === 'clubs') {
      var clubs = state.clubs.filter(function (club) { return matches(club.name + ' ' + club.description + ' ' + club.tag + ' ' + club.game_title); });
      clubs.sort(function (a, b) { return count(b.member_count) - count(a.member_count); });
      if (clubs.length) {
        holder.appendChild(el('h2', 'eyebrow', 'Clubs'));
        var clubGrid = el('div', 'grid');
        clubs.slice(0, 18).forEach(function (club) { clubGrid.appendChild(clubCard(club)); });
        holder.appendChild(clubGrid);
        hits += clubs.length;
      }
    }

    if (only === 'all' || only === 'players') {
      var people = peopleList().filter(function (person) { return matches(nameOf(person) + ' ' + handleOf(person) + ' ' + person.user_id); });
      if (people.length) {
        holder.appendChild(el('h2', 'eyebrow', 'Players'));
        var peopleGrid = el('div', 'grid');
        people.slice(0, 24).forEach(function (person) { peopleGrid.appendChild(personCard(person)); });
        holder.appendChild(peopleGrid);
        hits += people.length;
      }
    }

    if (only === 'all' || only === 'arena') {
      var matchesList = state.matches.filter(function (match) { return matches(match.title + ' ' + match.game_id + ' ' + (match.description || '')); });
      if (matchesList.length) {
        holder.appendChild(el('h2', 'eyebrow', 'Arena matches'));
        var matchList = el('div', 'list');
        matchesList.slice(0, 12).forEach(function (match) { matchList.appendChild(matchCard(match)); });
        holder.appendChild(matchList);
        hits += matchesList.length;
      }
    }

    if (only === 'all' || only === 'store') {
      var items = state.items.filter(function (item) { return matches(item.title + ' ' + item.subtitle + ' ' + item.category + ' ' + item.game_title); });
      if (items.length) {
        holder.appendChild(el('h2', 'eyebrow', 'Store'));
        var itemGrid = el('div', 'grid');
        items.slice(0, 18).forEach(function (item) { itemGrid.appendChild(itemCard(item)); });
        holder.appendChild(itemGrid);
        hits += items.length;
      }
    }

    if (!hits) {
      if ((state.errors.games || state.errors.rooms || state.errors.clubs) && !state.games.length && !state.rooms.length) {
        holder.appendChild(errorBox(state.errors.games || state.errors.rooms || state.errors.clubs, function () {
          state.gamesAt = 0; state.roomsAt = 0; state.clubsAt = 0; state.matchesAt = 0; state.itemsAt = 0;
          paintExplore();
        }));
      } else {
        holder.appendChild(emptyBox('i-search', 'Nothing found', query ? 'No game, club, lounge or player matches “' + state.search.explore + '”.' : 'The API has nothing to show yet.', query ? 'Clear the search' : '', query ? function () { state.search.explore = ''; paintExplore(); } : null));
      }
    }
  }

  function gameCard(game) {
    var lounge = state.rooms.filter(function (room) { return String(room.game_id || '').toLowerCase() === String(game.game_id || '').toLowerCase(); })[0];
    var card = el('article', 'card');
    var top = el('div', 'card-head');
    top.appendChild(avatarEl({ display_name: game.name, user_id: game.game_id }, 'gold'));
    var titles = el('div', 'card-titles');
    titles.appendChild(el('h3', null, String(game.name || game.game_id || 'Game')));
    titles.appendChild(el('span', 'sub', String(game.genre || game.realm || 'game')));
    top.appendChild(titles);
    card.appendChild(top);
    var meta = el('div', 'meta');
    if (game.realm) meta.appendChild(pill(String(game.realm), 'violet'));
    if (Array.isArray(game.platforms) && game.platforms.length) meta.appendChild(pill(game.platforms.slice(0, 3).join(' · ')));
    if (game.rating_value != null) meta.appendChild(pill(String(game.rating_label || 'Rating') + ' ' + game.rating_value, 'gold'));
    card.appendChild(meta);
    if (lounge) {
      var open = el('button', 'btn small');
      open.type = 'button';
      open.appendChild(icon('i-lounges', 'ic--sm'));
      open.appendChild(el('span', null, 'Open its lounge'));
      open.addEventListener('click', function () { openRoom(lounge); });
      card.appendChild(open);
    }
    return card;
  }

  function itemCard(item) {
    var card = el('article', 'card');
    if (item.preview_url) {
      var media = el('div', 'post-media');
      var img = el('img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = String(item.title || 'Store item');
      img.src = String(item.preview_url);
      img.addEventListener('error', function () { media.remove(); });
      media.appendChild(img);
      media.addEventListener('click', function () { openLightbox(String(item.preview_url), String(item.title || '')); });
      card.appendChild(media);
    }
    var titles = el('div', 'card-titles');
    titles.appendChild(el('h3', null, String(item.title || item.item_id || 'Item')));
    if (item.subtitle) titles.appendChild(el('span', 'sub', String(item.subtitle)));
    card.appendChild(titles);
    var meta = el('div', 'meta');
    if (item.category) meta.appendChild(pill(String(item.category), 'violet'));
    if (item.price_coins != null) meta.appendChild(pill(count(item.price_coins) + ' coins', 'gold'));
    if (item.game_title) meta.appendChild(pill(String(item.game_title)));
    card.appendChild(meta);
    return card;
  }

  function matchCard(match) {
    var card = el('article', 'card');
    var top = el('div', 'card-head');
    top.appendChild(avatarEl({ display_name: match.title, user_id: match.challenge_id }, ''));
    var titles = el('div', 'card-titles');
    titles.appendChild(el('h3', null, String(match.title || match.challenge_id || 'Match')));
    titles.appendChild(el('span', 'sub', String(match.game_id || '') + ' · ' + when(match.created_at)));
    top.appendChild(titles);
    card.appendChild(top);
    var meta = el('div', 'meta');
    if (match.status) meta.appendChild(pill(String(match.status), String(match.status) === 'live' ? 'live' : ''));
    var wager = match.wager_amount != null ? match.wager_amount : match.wager_coins;
    if (wager != null) meta.appendChild(pill(count(wager) + ' ' + String(match.currency || 'coins'), 'gold'));
    if (match.capacity) meta.appendChild(pill(count(match.squad_size) + ' / ' + count(match.capacity)));
    card.appendChild(meta);
    var open = el('button', 'btn small');
    open.type = 'button';
    open.appendChild(el('span', null, 'Match details'));
    open.addEventListener('click', function () { openMatch(match); });
    card.appendChild(open);
    return card;
  }

  function openMatch(match) {
    openSheet('Arena match', function (body) {
      var card = el('div', 'card');
      card.appendChild(el('h3', null, String(match.title || match.challenge_id || 'Match')));
      if (match.description) card.appendChild(el('p', 'line', String(match.description)));
      var facts = el('div', 'factrow');
      if (match.status) facts.appendChild(pill(String(match.status)));
      if (match.game_id) facts.appendChild(pill(String(match.game_id), 'violet'));
      var wager = match.wager_amount != null ? match.wager_amount : match.wager_coins;
      if (wager != null) facts.appendChild(pill(count(wager) + ' ' + String(match.currency || 'coins'), 'gold'));
      if (match.created_at) facts.appendChild(pill(when(match.created_at)));
      card.appendChild(facts);
      body.appendChild(card);
      if (Array.isArray(match.squad) && match.squad.length) {
        var roster = el('div', 'card');
        roster.appendChild(el('h3', null, 'Players'));
        match.squad.forEach(function (one) {
          var row = el('button', 'sheet-item');
          row.type = 'button';
          row.appendChild(avatarEl(one, 'sm'));
          var col = el('span');
          col.appendChild(document.createTextNode(nameOf(one)));
          col.appendChild(el('small', null, String(one.rank_tier || one.slot_role || 'player')));
          row.appendChild(col);
          row.addEventListener('click', function () { openProfile(one); });
          roster.appendChild(row);
        });
        body.appendChild(roster);
      }
      body.appendChild(el('p', 'line muted', 'The arena itself is served by the hub; this page reads its matches and its roster from the API.'));
    });
  }

  /* ---- lounges and the room --------------------------------------------- */

  function paintLounges() {
    clear(view);
    view.appendChild(head('Live', 'Lounges', 'Real-time rooms from the AIGAMERIA API. Open one to speak, react and see who is here.', [
      keyButton('i-spark', 'Refresh the lounges', function () {
        state.roomsAt = 0;
        paintLounges();
      }),
    ]));
    view.appendChild(searchBox('Search the lounges', state.search.lounges, function (value) {
      state.search.lounges = value;
      fillLounges();
    }, 'Search the lounges'));
    view.appendChild(chips([
      { id: 'all', label: 'All' },
      { id: 'unread', label: 'Unread' },
      { id: 'pinned', label: 'Pinned' },
      { id: 'muted', label: 'Muted' },
    ], state.filter.lounges, function (id) { state.filter.lounges = id; paintLounges(); }, 'Which lounges'));
    var holder = el('div');
    holder.id = 'loungeHolder';
    holder.appendChild(skeletons(4, true));
    view.appendChild(holder);
    ensureRooms(false).then(function () { fillLounges(); });
    return Promise.resolve();
  }

  function roomRow(room) {
    var name = String(room.room_name || room.room_id || 'Lounge');
    var game = state.games.filter(function (one) {
      return String(one.game_id || '').toLowerCase() === String(room.game_id || '').toLowerCase();
    })[0];
    var gameName = game ? String(game.name || room.game_id) : String(room.game_id || '');
    var unread = unreadRoom(room);
    var pinned = pinnedRoom(room.room_id);
    var muted = mutedRoom(room.room_id);
    var card = el('button', 'room' + (unread ? ' unread' : ''));
    card.type = 'button';
    card.setAttribute('aria-label', name + ', ' + count(room.message_count) + ' messages');
    card.appendChild(avatarEl({ display_name: name, user_id: room.room_id }, ''));
    var mid = el('span');
    mid.style.display = 'flex';
    mid.style.flexDirection = 'column';
    mid.style.gap = '3px';
    mid.style.minWidth = '0';
    var line = el('span', 'card-titles');
    var title = el('h3', null, name);
    line.appendChild(title);
    line.appendChild(el('span', 'sub', gameName + (room.occupants ? ' · ' + count(room.occupants) + ' online' : '')));
    mid.appendChild(line);
    if (room.last_message) {
      var preview = el('span', 'line', String(room.last_message).slice(0, 110));
      mid.appendChild(preview);
    }
    card.appendChild(mid);
    var right = el('span');
    right.style.display = 'flex';
    right.style.flexDirection = 'column';
    right.style.alignItems = 'flex-end';
    right.style.gap = '6px';
    if (unread) right.appendChild(el('span', 'unread-dot'));
    if (pinned) {
      var pin = icon('i-pin', 'ic--sm');
      pin.style.color = 'var(--gold)';
      right.appendChild(pin);
    }
    var stamp = el('span', 'pill');
    stamp.textContent = count(room.message_count) + ' · ' + ago(room.last_message_at || room.created_at);
    right.appendChild(stamp);
    if (muted) right.appendChild(el('span', 'esc', 'muted'));
    card.appendChild(right);
    card.addEventListener('click', function () { openRoom(room); });
    return card;
  }

  function fillLounges() {
    var holder = document.getElementById('loungeHolder');
    if (!holder) return;
    clear(holder);
    var query = String(state.search.lounges || '').trim().toLowerCase();
    var only = state.filter.lounges;
    var rooms = state.rooms.filter(function (room) {
      if (only === 'unread' && !unreadRoom(room)) return false;
      if (only === 'pinned' && !pinnedRoom(room.room_id)) return false;
      if (only === 'muted' && !mutedRoom(room.room_id)) return false;
      if (!query) return true;
      var game = state.games.filter(function (one) { return String(one.game_id || '').toLowerCase() === String(room.game_id || '').toLowerCase(); })[0];
      return (String(room.room_name || '') + ' ' + String(room.game_id || '') + ' ' + (game ? game.name : '') + ' ' + String(room.last_message || '')).toLowerCase().indexOf(query) >= 0;
    });
    rooms.sort(function (a, b) {
      var ap = pinnedRoom(a.room_id) ? 0 : 1;
      var bp = pinnedRoom(b.room_id) ? 0 : 1;
      if (ap !== bp) return ap - bp;
      return String(b.last_message_at || b.created_at || '').localeCompare(String(a.last_message_at || a.created_at || ''));
    });
    if (!rooms.length) {
      if (state.errors.rooms && !state.rooms.length) {
        holder.appendChild(errorBox(state.errors.rooms, function () { state.roomsAt = 0; paintLounges(); }));
      } else if (query) {
        holder.appendChild(emptyBox('i-search', 'No lounge matches', 'Try another word, or clear the search.', 'Clear the search', function () {
          state.search.lounges = '';
          paintLounges();
        }));
      } else {
        holder.appendChild(emptyBox('i-lounges', 'No lounge to show', 'The hub opens a lounge from every game it learns.', 'Explore the games', function () { open('explore'); }));
      }
      return;
    }
    var list = el('div', 'list');
    rooms.forEach(function (room) { list.appendChild(roomRow(room)); });
    holder.appendChild(list);
    if (!state.me) holder.appendChild(signInNote('Sign in at the hub to speak in a lounge.'));
  }

  function wsUrl(roomId) {
    var scheme = window.location.protocol === 'https:' ? 'wss://' : 'ws://';
    // The session token travels with the socket too, so the server knows which
    // player the seat belongs to and an invented user id is never believed.
    var token = '';
    try { token = window.localStorage.getItem(TOKEN_KEY) || ''; } catch (error) { token = ''; }
    return scheme + window.location.host + '/ws/social/' + encodeURIComponent(roomId) + '?user_id=' + encodeURIComponent(state.me ? state.me.user_id : '') + (token ? '&token=' + encodeURIComponent(token) : '');
  }

  function closeSocket() {
    if (state.socket) {
      var socket = state.socket;
      state.socket = null;
      try { socket.close(); } catch (error) { /* gone */ }
    }
    state.socketState = 'off';
    state.typing = {};
  }

  function setSocketState(next) {
    state.socketState = next;
    var node = document.getElementById('roomLive');
    if (!node) return;
    clear(node);
    if (next === 'live') {
      node.appendChild(pill(count(state.occupants) + ' here', 'live', true));
    } else if (next === 'connecting') {
      node.appendChild(pill('connecting', 'gold'));
    } else if (next === 'down') {
      node.appendChild(pill('offline', 'ember'));
    }
  }

  function openRoom(room, replyMessage) {
    if (!room || !room.room_id) return;
    state.tab = 'lounges';
    paintDock();
    closeSocket();
    state.room = room;
    state.messages = [];
    state.roomQuery = '';
    state.replyTo = null;
    state.occupants = 0;
    play('open');
    paintRoom(replyMessage);
  }

  function paintRoom(replyMessage) {
    var room = state.room;
    if (!room) return paintLounges();
    clear(view);
    var game = state.games.filter(function (one) {
      return String(one.game_id || '').toLowerCase() === String(room.game_id || '').toLowerCase();
    })[0];
    var gameName = game ? String(game.name || '') : String(room.game_id || '');
    var bar = el('header', 'room-head');
    var back = keyButton('i-back', 'Back to the lounges', function () {
      closeSocket();
      state.room = null;
      state.replyTo = null;
      paintLounges();
    });
    bar.appendChild(back);
    var who = el('div', 'who');
    who.appendChild(el('h2', null, String(room.room_name || room.room_id || 'Lounge')));
    who.appendChild(el('span', 'sub', gameName || 'Lounge'));
    bar.appendChild(who);
    var live = el('span');
    live.id = 'roomLive';
    live.className = 'row';
    bar.appendChild(live);
    bar.appendChild(keyButton('i-search', 'Search this lounge', function () {      var box = document.getElementById('roomSearch');
      if (box) box.hidden = !box.hidden;
      if (!box.hidden) box.focusInput();
    }));
    bar.appendChild(keyButton(pinnedRoom(room.room_id) ? 'i-pin' : 'i-pin', pinnedRoom(room.room_id) ? 'Unpin this lounge' : 'Pin this lounge', function () {
      var on = toggleWatched('pinned', room.room_id, 40);
      say(on ? 'Pinned on this device.' : 'Unpinned.');
      paintRoom();
    }));
    bar.appendChild(keyButton(mutedRoom(room.room_id) ? 'i-mute' : 'i-sound', mutedRoom(room.room_id) ? 'Unmute this lounge' : 'Mute this lounge', function () {
      var on = toggleWatched('muted', room.room_id, 40);
      say(on ? 'Muted on this device.' : 'Unmuted.');
      paintRoom();
    }));
    view.appendChild(bar);
    setSocketState('connecting');

    var search = searchBox('Search the messages', '', function (value) {
      state.roomQuery = value;
      fillMessages();
    }, 'Search the messages');
    search.id = 'roomSearch';
    search.hidden = true;
    view.appendChild(search);

    var holder = el('div', 'messages');
    holder.id = 'messages';
    view.appendChild(holder);
    holder.appendChild(skeletons(3, true));

    var wrap = el('div', 'composer-wrap');
    wrap.id = 'composerWrap';
    view.appendChild(wrap);
    fillComposer();

    roomMessages(room.room_id).then(function (out) {
      if (!state.room || String(state.room.room_id) !== String(room.room_id)) return;
      if (!out.ok) {
        clear(holder);
        holder.appendChild(errorBox(out.detail || 'The lounge did not answer.', function () { paintRoom(); }));
        return;
      }
      state.messages = out.messages;
      if (out.room) {
        state.room = Object.assign({}, room, out.room);
      }
      notePeopleFrom(state.messages);
      if (state.messages.length) {
        var last = state.messages[state.messages.length - 1];
        markRead(room.room_id, last.created_at);
      }
      paintDock();
      fillMessages();
      if (state.me) openSocket(room);
      if (replyMessage) {
        state.replyTo = replyMessage;
        fillComposer();
        focusComposer();
      }
    });
  }

  function messageNode(message) {
    var mine = Boolean(state.me && String(message.user_id) === String(state.me.user_id));
    if (blockedUser(message.user_id) && !mine) return null;
    var bubble = el('article', 'bubble' + (mine ? ' mine' : ''));
    bubble.setAttribute('data-message', String(message.message_id || ''));
    var from = el('div', 'from');
    var name = el('button', 'name', nameOf(message));
    name.type = 'button';
    name.style.border = '0';
    name.style.background = 'none';
    name.style.padding = '0';
    name.style.cursor = 'pointer';
    name.style.font = 'inherit';
    name.addEventListener('click', function () { openProfile(message); });
    from.appendChild(name);
    var stamp = el('time', null, clock(message.created_at));
    stamp.title = fullTime(message.created_at);
    from.appendChild(stamp);
    bubble.appendChild(from);
    var body = el('p', 'body');
    textWithLinks(body, message.content || '');
    bubble.appendChild(body);
    var image = mediaIn(message.content);
    if (image) {
      var media = el('div', 'post-media');
      var img = el('img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = 'Attached picture';
      img.src = image;
      img.addEventListener('error', function () { media.remove(); });
      media.appendChild(img);
      media.addEventListener('click', function () { openLightbox(image, nameOf(message)); });
      bubble.appendChild(media);
    }
    var reactions = Array.isArray(message.reactions) ? message.reactions : [];
    var strip = el('div', 'reactions');
    reactions.forEach(function (one) {
      var emoji = String(one.emoji || '');
      var chip = el('button', 'reaction' + (one.mine ? ' mine' : ''));
      chip.type = 'button';
      chip.appendChild(el('span', null, emoji + ' ' + count(one.count)));
      chip.addEventListener('click', function () { reactInRoom(message, emoji); });
      strip.appendChild(chip);
    });
    if (strip.childNodes.length) bubble.appendChild(strip);
    var acts = el('div', 'b-acts');
    EMOJI.slice(0, 4).forEach(function (emoji) {
      var b = el('button', 'act');
      b.type = 'button';
      b.setAttribute('aria-label', 'React with ' + emoji);
      b.textContent = emoji;
      b.addEventListener('click', function () { reactInRoom(message, emoji); });
      acts.appendChild(b);
    });
    if (state.me && state.room) {
      var replyBtn = el('button', 'act');
      replyBtn.type = 'button';
      replyBtn.setAttribute('aria-label', 'Reply to ' + nameOf(message));
      replyBtn.appendChild(icon('i-reply'));
      replyBtn.addEventListener('click', function () {
        state.replyTo = message;
        fillComposer();
        focusComposer();
      });
      acts.appendChild(replyBtn);
    }
    if (mine && message._pending) bubble.className += ' pending';
    bubble.appendChild(acts);
    if (message._failed) {
      bubble.className += ' failed';
      var retry = el('button', 'btn small');
      retry.type = 'button';
      retry.appendChild(el('span', null, 'Send it again'));
      retry.addEventListener('click', function () { retryMessage(message); });
      bubble.appendChild(retry);
    }
    return bubble;
  }

  function fillMessages() {
    var holder = document.getElementById('messages');
    if (!holder) return;
    clear(holder);
    var query = String(state.roomQuery || '').trim().toLowerCase();
    var list = state.messages.filter(function (message) {
      if (blockedUser(message.user_id) && !(state.me && String(message.user_id) === String(state.me.user_id))) return false;
      if (!query) return true;
      return (String(message.content || '') + ' ' + nameOf(message)).toLowerCase().indexOf(query) >= 0;
    });
    if (!list.length) {
      if (query) {
        holder.appendChild(emptyBox('i-search', 'No message matches', 'Try another word in this lounge.', 'Clear the search', function () {
          state.roomQuery = '';
          var box = document.getElementById('roomSearch');
          if (box && box.focusInput) box.focusInput();
          if (box) box.querySelector('input').value = '';
          fillMessages();
        }));
      } else {
        holder.appendChild(emptyBox('i-lounges', 'No message here yet', 'Say the first one in this lounge.', '', null));
      }
      return;
    }
    var lastDay = '';
    list.forEach(function (message) {
      var day = dayLine(message.created_at);
      if (day && day !== lastDay) {
        lastDay = day;
        holder.appendChild(el('div', 'dayline', day));
      }
      var node = messageNode(message);
      if (node) holder.appendChild(node);
    });
    var end = holder.lastElementChild;
    if (end && end.scrollIntoView) end.scrollIntoView({ block: 'end' });
  }

  function fillComposer() {
    var wrap = document.getElementById('composerWrap');
    if (!wrap) return;
    clear(wrap);
    if (!state.me) {
      wrap.appendChild(signInNote('Sign in at the hub to write in this lounge.'));
      return;
    }
    if (!state.room) return;
    if (state.replyTo) {
      var quote = el('div', 'reply-line');
      quote.appendChild(icon('i-reply', 'ic--sm'));
      var text = el('span', null, 'Replying to ' + nameOf(state.replyTo) + ': ' + String(state.replyTo.content || '').slice(0, 80));
      quote.appendChild(text);
      var drop = el('button', 'key');
      drop.type = 'button';
      drop.style.width = '32px';
      drop.style.height = '32px';
      drop.setAttribute('aria-label', 'Cancel the reply');
      drop.appendChild(icon('i-close', 'ic--sm'));
      drop.addEventListener('click', function () { state.replyTo = null; fillComposer(); focusComposer(); });
      quote.appendChild(drop);
      wrap.appendChild(quote);
    }
    var form = el('form', 'composer');
    var area = el('textarea');
    area.placeholder = state.replyTo ? 'Reply to ' + nameOf(state.replyTo) + '…' : 'Write to ' + String(state.room.room_name || 'the lounge') + '…';
    area.setAttribute('aria-label', 'Your message');
    area.maxLength = 800;
    area.rows = 1;
    area.addEventListener('input', function () {
      area.style.height = 'auto';
      area.style.height = Math.min(120, Math.max(40, area.scrollHeight)) + 'px';
      if (state.socket && state.socket.readyState === 1) {
        var now = Date.now();
        if (now - state.typingSentAt > 1800) {
          state.typingSentAt = now;
          try { state.socket.send(JSON.stringify({ type: 'typing', is_typing: Boolean(area.value) })); } catch (error) { /* closed */ }
        }
      }
    });
    area.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        form.requestSubmit ? form.requestSubmit() : form.dispatchEvent(new Event('submit', { cancelable: true }));
      }
    });
    var draft = el('button', 'key ai-draft');
    draft.type = 'button';
    draft.setAttribute('aria-label', 'Draft or improve this message with Petros AI');
    draft.title = 'Draft with Petros AI';
    draft.appendChild(icon('i-spark', 'ic--sm'));
    draft.style.width = '44px';
    draft.style.height = '44px';
    draft.style.flex = 'none';
    draft.addEventListener('click', function () {
      if (!window.AigameriaAI || typeof window.AigameriaAI.ask !== 'function') {
        say('Petros AI is not loaded on this page yet.');
        return;
      }
      var roomName = String(state.room.room_name || 'the lounge');
      var existing = String(area.value || '').trim();
      var ask = existing
        ? 'Rewrite this lounge message so it is clearer and friendlier, keep its meaning, and reply with only the rewritten message:\n' + existing
        : 'Write one short, friendly message for the "' + roomName + '" lounge on AIGAMERIA. Reply with only the message text.';
      draft.disabled = true;
      var previous = area.placeholder;
      area.placeholder = 'Petros AI is drafting…';
      window.AigameriaAI.ask({
        feature: 'social',
        message: ask,
        context: {
          page: 'social',
          tab: 'lounge',
          room: roomName,
          current_text: existing.slice(0, 500),
          locale: document.documentElement.lang || 'en'
        }
      }).then(function (result) {
        var text = String((result && result.answer) || '').trim();
        text = text.replace(/^```[a-z]*\n?/i, '').replace(/```$/,'').replace(/^["“]|["”]$/g, '').trim();
        if (!text) {
          say('Petros AI returned no draft.');
          return;
        }
        area.value = text.slice(0, 800);
        area.dispatchEvent(new Event('input'));
        area.focus();
      }).catch(function (error) {
        say((error && error.message) || 'Petros AI could not draft a message.');
      }).then(function () {
        draft.disabled = false;
        area.placeholder = previous;
      });
    });
    var send = el('button', 'send');
    send.type = 'submit';
    send.setAttribute('aria-label', 'Send the message');
    send.appendChild(icon('i-send'));
    form.appendChild(area);
    form.appendChild(draft);
    form.appendChild(send);
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      var content = String(area.value || '').trim();
      if (!content) { area.focus(); return; }
      var reply = state.replyTo;
      var outgoing = reply ? '@' + nameOf(reply).split(/\s+/)[0] + ' ' + content : content;
      area.value = '';
      area.style.height = '40px';
      state.replyTo = null;
      fillComposer();
      sendMessage(outgoing, reply ? String(reply.message_id || '') : '');
    });
    wrap.appendChild(form);
  }

  function focusComposer() {
    var wrap = document.getElementById('composerWrap');
    if (!wrap) return;
    var area = wrap.querySelector('textarea');
    if (area) area.focus();
  }

  function sendMessage(content, replyId) {
    if (!state.me || !state.room) return;
    var roomId = state.room.room_id;
    var tmpId = 'tmp_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    var local = {
      message_id: tmpId,
      user_id: state.me.user_id,
      display_name: state.me.display_name,
      username: state.me.username,
      avatar_url: state.me.avatar_url,
      rank_tier: state.me.rank_tier,
      content: content,
      created_at: new Date().toISOString(),
      reactions: [],
      _pending: true,
    };
    state.messages.push(local);
    fillMessages();
    play('send');
    ask('/social/rooms/' + encodeURIComponent(roomId) + '/messages', {
      user_id: state.me.user_id,
      content: content,
    }).then(function (out) {
      local._pending = false;
      if (!out.ok) {
        local._failed = true;
        local._replyId = replyId || '';
        play('error');
        say(out.detail || 'The lounge did not take the message.');
        fillMessages();
        return;
      }
      var saved = out.data || {};
      var savedId = String(saved.message_id || '');
      if (savedId) {
        for (var i = 0; i < state.messages.length; i++) {
          if (String(state.messages[i].message_id) === tmpId) {
            state.messages[i] = Object.assign({}, saved, { _pending: false });
            break;
          }
        }
      }
      markRead(roomId, saved.created_at || new Date().toISOString());
      fillMessages();
      state.roomsAt = 0;
    });
  }

  function retryMessage(message) {
    for (var i = 0; i < state.messages.length; i++) {
      if (state.messages[i] === message) { state.messages.splice(i, 1); break; }
    }
    fillMessages();
    sendMessage(String(message.content || ''), message._replyId || '');
  }

  function appendMessage(message) {
    if (!message || !message.message_id) return;
    for (var i = 0; i < state.messages.length; i++) {
      if (String(state.messages[i].message_id) === String(message.message_id)) return;
    }
    var mine = state.me && String(message.user_id) === String(state.me.user_id);
    if (mine) {
      for (var j = 0; j < state.messages.length; j++) {
        var one = state.messages[j];
        if (one._pending && String(one.content) === String(message.content)) {
          state.messages[j] = Object.assign({}, message, { _pending: false });
          fillMessages();
          return;
        }
      }
    }
    state.messages.push(message);
    notePeopleFrom([message]);
    if (state.room) markRead(state.room.room_id, message.created_at);
    if (!mine) play('receive');
    fillMessages();
    if (state.typing[message.user_id]) delete state.typing[message.user_id];
  }

  function reactInRoom(message, emoji) {
    if (!state.me) { say('Sign in at the hub to react.'); return; }
    if (state.room && String(state.room.room_id) === String(message._roomId || state.room.room_id) && state.socket && state.socket.readyState === 1) {
      try {
        state.socket.send(JSON.stringify({ type: 'reaction', message_id: message.message_id, emoji: emoji }));
        play('react');
      } catch (error) { say('The lounge did not take the reaction.'); }
      return;
    }
    reactRemote(state.room ? state.room.room_id : '', message, emoji);
  }

  function reactTo(room, message, emoji, postNode) {
    if (!state.me) { say('Sign in at the hub to react.'); return; }
    if (!room || !room.room_id) return;
    if (state.room && String(state.room.room_id) === String(room.room_id) && state.socket && state.socket.readyState === 1) {
      reactInRoom(message, emoji);
      return;
    }
    reactRemote(room.room_id, message, emoji).then(function (ok) {
      if (!ok) return;
      applyReaction(message, emoji);
      if (postNode && postNode.parentNode) {
        var fresh = feedPost({ kind: 'message', room: room, message: message, id: room.room_id + ':' + message.message_id, at: message.created_at });
        if (fresh) postNode.parentNode.replaceChild(fresh, postNode);
      }
    });
  }

  function applyReaction(message, emoji) {
    var list = Array.isArray(message.reactions) ? message.reactions.slice() : [];
    var found = null;
    for (var i = 0; i < list.length; i++) {
      if (String(list[i].emoji) === String(emoji)) { found = list[i]; break; }
    }
    if (found) {
      if (found.mine) {
        found.count = Math.max(0, count(found.count) - 1);
        found.mine = false;
      } else {
        found.count = count(found.count) + 1;
        found.mine = true;
      }
      if (!count(found.count)) list.splice(list.indexOf(found), 1);
    } else {
      list.push({ emoji: emoji, count: 1, mine: true });
    }
    message.reactions = list;
  }

  function reactRemote(roomId, message, emoji) {
    return new Promise(function (resolve) {
      var socket;
      try { socket = new WebSocket(wsUrl(roomId)); } catch (error) { say('The lounge did not connect.'); resolve(false); return; }
      var done = false;
      var finish = function (ok) {
        if (done) return;
        done = true;
        try { socket.close(); } catch (error) { /* gone */ }
        resolve(ok);
      };
      var timer = window.setTimeout(function () { finish(true); }, 1800);
      socket.addEventListener('open', function () {
        try {
          socket.send(JSON.stringify({ type: 'reaction', message_id: message.message_id, emoji: emoji }));
          play('react');
        } catch (error) { window.clearTimeout(timer); finish(false); }
      });
      socket.addEventListener('message', function (event) {
        var data = null;
        try { data = JSON.parse(event.data); } catch (error) { data = null; }
        if (data && data.type === 'reaction') { window.clearTimeout(timer); finish(true); }
      });
      socket.addEventListener('error', function () { window.clearTimeout(timer); finish(false); });
    });
  }

  function markReaction(messageId, emoji) {
    for (var i = 0; i < state.messages.length; i++) {
      var message = state.messages[i];
      if (String(message.message_id) !== String(messageId)) continue;
      applyReaction(message, emoji);
    }
    fillMessages();
  }

  function openSocket(room) {
    if (!state.me || !room) return;
    closeSocket();
    var socket;
    try { socket = new WebSocket(wsUrl(room.room_id)); } catch (error) { setSocketState('down'); return; }
    state.socket = socket;
    state.socketState = 'connecting';
    setSocketState('connecting');
    var attempt = 0;

    socket.addEventListener('open', function () {
      attempt = 0;
      setSocketState('live');
    });

    socket.addEventListener('message', function (event) {
      var data = null;
      try { data = JSON.parse(event.data); } catch (error) { data = null; }
      if (!data || typeof data !== 'object') return;
      if (data.type === 'ready') {
        state.occupants = count(data.occupants);
        setSocketState('live');
        if (Array.isArray(data.messages)) {
          data.messages.forEach(function (message) {
            var exists = false;
            for (var i = 0; i < state.messages.length; i++) {
              if (String(state.messages[i].message_id) === String(message.message_id)) { exists = true; break; }
            }
            if (!exists) state.messages.push(message);
          });
          state.messages.sort(function (a, b) { return String(a.created_at || '').localeCompare(String(b.created_at || '')); });
          fillMessages();
        }
        return;
      }
      if (data.type === 'message') {
        appendMessage(data.message && typeof data.message === 'object' ? data.message : data);
        return;
      }
      if (data.type === 'reaction') {
        play('react');
        markReaction(data.message_id, String(data.emoji || ''));
        return;
      }
      if (data.type === 'typing') {
        if (!state.me || String(data.user_id) === String(state.me.user_id)) return;
        if (data.is_typing) state.typing[String(data.user_id || 'someone')] = nameOf(data);
        else delete state.typing[String(data.user_id || 'someone')];
        paintTyping();
        return;
      }
      if (data.type === 'presence' || data.type === 'occupants') {
        state.occupants = count(data.occupants);
        setSocketState('live');
      }
    });

    socket.addEventListener('close', function () {
      if (state.socket !== socket) return;
      state.socket = null;
      setSocketState('down');
      if (!state.room || !state.me) return;
      if (attempt < 3) {
        attempt++;
        setSocketState('connecting');
        window.setTimeout(function () {
          if (state.room && state.me && !state.socket) openSocket(state.room);
        }, 1200 * attempt);
      }
    });

    socket.addEventListener('error', function () {
      setSocketState('down');
    });
  }

  function paintTyping() {
    var holder = document.getElementById('typingLine');
    if (!holder) {
      var wrap = document.getElementById('composerWrap');
      if (!wrap) return;
      holder = el('p', 'row mono faint');
      holder.id = 'typingLine';
      wrap.parentNode.insertBefore(holder, wrap);
    }
    var names = Object.keys(state.typing).map(function (id) { return state.typing[id]; });
    holder.textContent = names.length ? names.slice(0, 2).join(', ') + (names.length > 2 ? ' and ' + (names.length - 2) + ' more' : '') + ' typing…' : '';
  }

  /* ---- social: clubs and players ---------------------------------------- */

  function clubCard(club) {
    var card = el('article', 'card club');
    var top = el('div', 'card-head');
    top.appendChild(avatarEl({ display_name: club.name, user_id: club.club_id }, 'gold'));
    var titles = el('div', 'card-titles');
    var head = el('h3');
    head.appendChild(document.createTextNode(String(club.name || club.club_id || 'Club')));
    if (club.tag) {
      head.appendChild(document.createTextNode(' '));
      var tag = el('span', 'club-tag', String(club.tag));
      head.appendChild(tag);
    }
    titles.appendChild(head);
    titles.appendChild(el('span', 'sub', String(club.game_title || club.game_slug || '') + ' · ' + count(club.member_count) + ' members'));
    top.appendChild(titles);
    card.appendChild(top);
    if (club.description) card.appendChild(el('p', 'line', String(club.description)));
    var facts = el('div', 'meta');
    if (club.reputation_points != null) facts.appendChild(pill(count(club.reputation_points) + ' rep', 'gold'));
    if (club.owner && club.owner.display_name) facts.appendChild(pill('led by ' + String(club.owner.display_name), 'violet'));
    card.appendChild(facts);
    var row = el('div', 'row');
    var open = el('button', 'btn small');
    open.type = 'button';
    open.appendChild(el('span', null, 'Open the club'));
    open.addEventListener('click', function () { openClub(club); });
    row.appendChild(open);
    if (club.room_id) {
      var lounge = el('button', 'btn small quiet');
      lounge.type = 'button';
      lounge.appendChild(icon('i-lounges', 'ic--sm'));
      lounge.appendChild(el('span', null, 'Its lounge'));
      lounge.addEventListener('click', function () {
        var found = state.rooms.filter(function (room) { return String(room.room_id) === String(club.room_id); })[0];
        openRoom(found || { room_id: club.room_id, room_name: club.name, game_id: club.game_slug || '' });
      });
      row.appendChild(lounge);
    }
    card.appendChild(row);
    return card;
  }

  function personCard(person) {
    var card = el('article', 'card');
    var top = el('div', 'card-head');
    top.appendChild(avatarEl(person));
    var titles = el('div', 'card-titles');
    titles.appendChild(el('h3', null, nameOf(person)));
    titles.appendChild(el('span', 'sub', handleOf(person)));
    top.appendChild(titles);
    card.appendChild(top);
    var meta = el('div', 'meta');
    if (person.rank_tier) meta.appendChild(pill(String(person.rank_tier), 'gold'));
    if (hasWatched(state.following, person.user_id)) meta.appendChild(pill('Following', 'mint'));
    card.appendChild(meta);
    var row = el('div', 'row');
    var viewBtn = el('button', 'btn small');
    viewBtn.type = 'button';
    viewBtn.appendChild(el('span', null, 'Profile'));
    viewBtn.addEventListener('click', function () { openProfile(person); });
    row.appendChild(viewBtn);
    card.appendChild(row);
    return card;
  }

  function paintSocial() {
    closeSocket();
    clear(view);
    view.appendChild(head('People and clubs', 'Social', 'The clubs, the players and the groups the API knows — and the way to create your own club.', [
      keyButton('i-plus', 'New club', function () { openCreateClub(); }),
    ]));
    view.appendChild(searchBox('Search clubs and players', state.search.social, function (value) {
      state.search.social = value;
      fillSocial();
    }, 'Search clubs and players'));
    view.appendChild(chips([
      { id: 'clubs', label: 'Clubs' },
      { id: 'players', label: 'Players' },
      { id: 'mine', label: 'My clubs' },
    ], state.filter.social, function (id) { state.filter.social = id; fillSocial(); }, 'What to show'));
    var holder = el('div');
    holder.id = 'socialHolder';
    holder.appendChild(skeletons(3, true));
    view.appendChild(holder);
    Promise.all([ensureClubs(false), ensureGames(false), ensureRooms(false)]).then(function () {
      ensureFollowers(false).then(function () { fillSocial(); });
    });
    fillSocial();
    return Promise.resolve();
  }

  function fillSocial() {
    var holder = document.getElementById('socialHolder');
    if (!holder) return;
    clear(holder);
    var query = String(state.search.social || '').trim().toLowerCase();
    var only = state.filter.social;
    var clubs = state.clubs.filter(function (club) {
      if (only === 'players') return false;
      if (only === 'mine' && !(state.me && String(club.owner_id || '') === String(state.me.user_id))) return false;
      if (!query) return true;
      return (String(club.name || '') + ' ' + String(club.description || '') + ' ' + String(club.tag || '') + ' ' + String(club.game_title || '')).toLowerCase().indexOf(query) >= 0;
    });
    var people = only === 'clubs' || only === 'mine' ? [] : peopleList().filter(function (person) {
      if (state.me && String(person.user_id) === String(state.me.user_id) && only !== 'players') return false;
      if (!query) return true;
      return (nameOf(person) + ' ' + handleOf(person) + ' ' + String(person.rank_tier || '')).toLowerCase().indexOf(query) >= 0;
    });
    if (only === 'players' || query) {
      holder.appendChild(el('h2', 'eyebrow', 'Players' + (people.length ? ' · ' + people.length : '')));
      if (people.length) {
        var peopleGrid = el('div', 'grid');
        people.slice(0, 30).forEach(function (person) { peopleGrid.appendChild(personCard(person)); });
        holder.appendChild(peopleGrid);
      } else {
        holder.appendChild(el('p', 'line muted', state.me ? 'No player matches.' : 'Sign in at the hub to see your followers here, or open a lounge to find the players who speak there.'));
      }
    }
    if (only !== 'players') {
      holder.appendChild(el('h2', 'eyebrow', 'Clubs' + (clubs.length ? ' · ' + clubs.length : '')));
      if (clubs.length) {
        var clubGrid = el('div', 'grid');
        clubs.slice(0, 30).forEach(function (club) { clubGrid.appendChild(clubCard(club)); });
        holder.appendChild(clubGrid);
      } else if (state.errors.clubs && !state.clubs.length) {
        holder.appendChild(errorBox(state.errors.clubs, function () { state.clubsAt = 0; paintSocial(); }));
      } else {
        holder.appendChild(emptyBox('i-social', 'No club yet', only === 'mine' ? 'You lead no club yet. Create the first one.' : 'The hub has no club yet — yours can be the first.', 'Create a club', function () {
          openCreateClub();
        }));
      }
    }
    var mine = state.me && only === 'players' && state.followers.length;
    if (mine) {
      holder.appendChild(el('h2', 'eyebrow', 'Your followers'));
      var followersGrid = el('div', 'grid');
      state.followers.slice(0, 18).forEach(function (one) { followersGrid.appendChild(personCard(one)); });
      holder.appendChild(followersGrid);
    }
    if (!state.me) holder.appendChild(signInNote('Sign in at the hub to create a club, join one and follow players.'));
  }

  function openClub(club) {
    if (!club) return;
    state.club = club;
    state.clubMembers = [];
    openSheet(String(club.name || 'Club'), function (body) {
      var card = el('div', 'card club');
      var top = el('div', 'card-head');
      top.appendChild(avatarEl({ display_name: club.name, user_id: club.club_id }, 'gold'));
      var titles = el('div', 'card-titles');
      titles.appendChild(el('h3', null, String(club.name || club.club_id || 'Club')));
      titles.appendChild(el('span', 'sub', String(club.game_title || club.game_slug || '') + ' · ' + count(club.member_count) + ' members'));
      top.appendChild(titles);
      card.appendChild(top);
      if (club.description) card.appendChild(el('p', 'line', String(club.description)));
      var facts = el('div', 'meta');
      if (club.tag) facts.appendChild(pill(String(club.tag), 'violet'));
      if (club.reputation_points != null) facts.appendChild(pill(count(club.reputation_points) + ' rep', 'gold'));
      if (club.capacity) facts.appendChild(pill('capacity ' + count(club.capacity)));
      card.appendChild(facts);
      body.appendChild(card);

      var actions = el('div', 'row');
      if (club.room_id) {
        var lounge = el('button', 'btn primary');
        lounge.type = 'button';
        lounge.appendChild(icon('i-lounges', 'ic--sm'));
        lounge.appendChild(el('span', null, 'Open its lounge'));
        lounge.addEventListener('click', function () {
          closeSheet();
          var found = state.rooms.filter(function (room) { return String(room.room_id) === String(club.room_id); })[0];
          openRoom(found || { room_id: club.room_id, room_name: club.name, game_id: club.game_slug || '' });
        });
        actions.appendChild(lounge);
      }
      if (state.me) {
        var joined = state.clubs.some(function (one) {
          return String(one.club_id) === String(club.club_id) && one.joined;
        });
        var act = el('button', joined ? 'btn' : 'btn primary');
        act.type = 'button';
        act.appendChild(el('span', null, joined ? 'Leave this club' : 'Join this club'));
        act.addEventListener('click', function () {
          act.disabled = true;
          ask('/clubs/' + encodeURIComponent(club.club_id) + (joined ? '/leave' : '/join'), { user_id: state.me.user_id }).then(function (out) {
            act.disabled = false;
            if (!out.ok) { say(out.detail || 'The club did not answer.'); play('error'); return; }
            play('follow');
            say(joined ? 'You left the club.' : 'You joined the club.');
            state.clubsAt = 0;
            ensureClubs(true).then(function () {
              var fresh = state.clubs.filter(function (one) { return String(one.club_id) === String(club.club_id); })[0] || club;
              closeSheet();
              openClub(fresh);
              if (state.tab === 'social') fillSocial();
            });
          });
        });
        actions.appendChild(act);
      }
      body.appendChild(actions);
      if (!state.me) body.appendChild(signInNote('Sign in at the hub to join this club.'));

      if (club.owner) {
        var ownerCard = el('div', 'card');
        ownerCard.appendChild(el('h3', null, 'Owner'));
        var ownerRow = el('button', 'sheet-item');
        ownerRow.type = 'button';
        ownerRow.appendChild(avatarEl({
          user_id: club.owner_id || '',
          display_name: club.owner.display_name || club.owner.username,
          username: club.owner.username,
          avatar_url: club.owner.avatar_url,
        }, 'sm'));
        var col = el('span');
        col.appendChild(document.createTextNode(String(club.owner.display_name || club.owner.username || 'Owner')));
        col.appendChild(el('small', null, String(club.owner.username || '')));
        ownerRow.appendChild(col);
        ownerRow.addEventListener('click', function () {
          openProfile({
            user_id: club.owner_id || '',
            display_name: club.owner.display_name || club.owner.username,
            username: club.owner.username,
            avatar_url: club.owner.avatar_url,
          });
        });
        ownerCard.appendChild(ownerRow);
        body.appendChild(ownerCard);
      }

      var roster = el('div', 'card');
      roster.appendChild(el('h3', null, 'Members'));
      var rosterHolder = el('div');
      rosterHolder.appendChild(skeletons(1, true));
      roster.appendChild(rosterHolder);
      body.appendChild(roster);
      clubMembers(club.club_id).then(function (out) {
        clear(rosterHolder);
        if (!out.ok) { rosterHolder.appendChild(el('p', 'line muted', out.detail || 'The members did not answer.')); return; }
        if (!out.members.length) { rosterHolder.appendChild(el('p', 'line muted', 'No member in this club yet.')); return; }
        out.members.slice(0, 30).forEach(function (one) {
          var row = el('button', 'sheet-item');
          row.type = 'button';
          row.appendChild(avatarEl(one, 'sm'));
          var col = el('span');
          col.appendChild(document.createTextNode(nameOf(one)));
          col.appendChild(el('small', null, String(one.rank_tier || one.role || 'member')));
          row.appendChild(col);
          row.addEventListener('click', function () { openProfile(one); });
          rosterHolder.appendChild(row);
        });
      });
    });
  }

  function openCreateClub() {
    if (!state.me) { say('Sign in at the hub to make a club.'); return; }
    ensureGames(false).then(function (games) {
      openSheet('New club', function (body) {
        var form = el('form', 'card');
        function field(label, name, placeholder, max) {
          var line = el('label', 'field');
          line.appendChild(el('span', null, label));
          var input = el('input');
          input.name = name;
          input.placeholder = placeholder || '';
          input.maxLength = max || 160;
          line.appendChild(input);
          form.appendChild(line);
          return input;
        }
        var name = field('Club name', 'name', 'Late-night squad');
        var tag = field('Tag', 'tag', 'NIGHT', 12);
        var gameField = el('label', 'field');
        gameField.appendChild(el('span', null, 'Game'));
        var select = el('select');
        select.name = 'game_slug';
        if (games.length) {
          games.slice(0, 120).forEach(function (game) {
            var option = el('option');
            option.value = String(game.game_id || '');
            option.textContent = String(game.name || game.game_id || '');
            select.appendChild(option);
          });
        } else {
          var none = el('option');
          none.value = '';
          none.textContent = 'No game list from the API';
          select.appendChild(none);
        }
        gameField.appendChild(select);
        form.appendChild(gameField);
        var aboutField = el('label', 'field');
        aboutField.appendChild(el('span', null, 'About'));
        var about = el('textarea');
        about.name = 'description';
        about.maxLength = 280;
        about.placeholder = 'What is this club for?';
        aboutField.appendChild(about);
        form.appendChild(aboutField);
        var send = el('button', 'btn primary block');
        send.type = 'submit';
        send.appendChild(el('span', null, 'Create the club'));
        form.appendChild(send);
        form.addEventListener('submit', function (event) {
          event.preventDefault();
          var text = String(name.value || '').trim();
          if (!text) { say('The club needs a name.'); name.focus(); return; }
          send.disabled = true;
          ask('/api/v1/clubs', {
            user_id: state.me.user_id,
            name: text,
            tag: String(tag.value || '').trim(),
            game_slug: String(select.value || '').trim(),
            description: String(about.value || '').trim(),
          }).then(function (out) {
            send.disabled = false;
            if (!out.ok) { say(out.detail || 'The club was not made.'); play('error'); return; }
            play('follow');
            var made = (out.data && out.data.club) || null;
            state.clubsAt = 0;
            ensureClubs(true).then(function () {
              closeSheet();
              say('The club is open.');
              if (made) openClub(made);
              else { open('social'); }
            });
          });
        });
        body.appendChild(form);
      });
    });
  }

  /* ---- alerts ----------------------------------------------------------- */

  function paintAlerts() {
    closeSocket();
    clear(view);
    view.appendChild(head('Alerts', 'Notifications', 'Followers, unread lounges and what you saved — no invented activity.', [
      keyButton('i-alerts', 'Notification settings', function () { openNotificationSettings(); }),
    ]));
    var holder = el('div');
    holder.id = 'alertHolder';
    view.appendChild(holder);
    holder.appendChild(skeletons(3, true));
    Promise.all([ensureFollowers(false), ensureRooms(false), ensureGames(false)]).then(function () {
      fillAlerts();
    });
  }

  function fillAlerts() {
    var holder = document.getElementById('alertHolder');
    if (!holder) return;
    clear(holder);
    var list = alertsFor();
    var unseen = 0;
    for (var i = 0; i < list.length; i++) if (!hasWatched(state.seenAlerts, list[i].id)) unseen++;

    if (!state.me) {
      holder.appendChild(signInNote('Sign in at the hub to keep your followers and unread lounges here.'));
    }
    var top = el('div', 'row');
    top.appendChild(pill(list.length + (list.length === 1 ? ' alert' : ' alerts') + (unseen ? ' · ' + unseen + ' new' : ''), unseen ? 'gold' : ''));
    var mark = el('button', 'btn small quiet');
    mark.type = 'button';
    mark.appendChild(el('span', null, 'Mark everything read'));
    mark.disabled = !unseen;
    mark.addEventListener('click', function () {
      for (var k = 0; k < list.length; k++) if (!hasWatched(state.seenAlerts, list[k].id)) state.seenAlerts.push(list[k].id);
      if (state.seenAlerts.length > 80) state.seenAlerts = state.seenAlerts.slice(-80);
      savePrefs();
      paintDock();
      play('follow');
      fillAlerts();
    });
    top.appendChild(mark);
    holder.appendChild(top);

    if (!list.length && (state.errors.followers || state.errors.rooms)) {
      holder.appendChild(errorBox(state.errors.followers || state.errors.rooms, function () {
        state.followersAt = 0;
        state.roomsAt = 0;
        paintAlerts();
      }));
    } else if (!list.length) {
      holder.appendChild(emptyBox('i-alerts', 'Nothing new', state.me ? 'No follower yet and every lounge is read. Speak in a lounge and players will follow.' : 'Sign in at the hub to see your alerts.', 'Open the lounges', function () { open('lounges'); }));
    } else {
      var rows = el('div', 'list');
      list.forEach(function (one) {
        var item = el('button', 'sheet-item');
        item.type = 'button';
        item.style.alignItems = 'center';
        var isNew = !hasWatched(state.seenAlerts, one.id);
        if (isNew) item.style.borderColor = 'rgba(255, 179, 71, 0.4)';
        if (one.kind === 'follow') {
          item.appendChild(avatarEl(one.person, 'sm'));
          var col = el('span');
          col.appendChild(document.createTextNode(nameOf(one.person) + ' started following you.'));
          col.appendChild(el('small', null, handleOf(one.person) + ' · follower'));
          item.appendChild(col);
          item.addEventListener('click', function () {
            if (!hasWatched(state.seenAlerts, one.id)) state.seenAlerts.push(one.id);
            savePrefs();
            paintDock();
            openProfile(one.person);
          });
        } else {
          item.appendChild(avatarEl({ display_name: one.room.room_name, user_id: one.room.room_id }, 'sm'));
          var col2 = el('span');
          col2.appendChild(document.createTextNode(String(one.text || '').slice(0, 90)));
          col2.appendChild(el('small', null, 'Unread lounge · ' + ago(one.at)));
          item.appendChild(col2);
          item.addEventListener('click', function () {
            if (!hasWatched(state.seenAlerts, one.id)) state.seenAlerts.push(one.id);
            savePrefs();
            paintDock();
            openRoom(one.room);
          });
        }
        if (isNew) item.appendChild(el('span', 'tail', 'NEW'));
        rows.appendChild(item);
      });
      holder.appendChild(rows);
    }

    var saved = state.saved.slice().reverse();
    holder.appendChild(el('h2', 'eyebrow', 'Saved on this device'));
    if (!saved.length) {
      holder.appendChild(emptyBox('i-bookmark', 'Nothing saved yet', 'Tap Save on a post or a message and it is kept here on this device.', 'Open the feed', function () { open('feed'); }));
    } else {
      var savedList = el('div', 'list');
      saved.forEach(function (one) {
        var card = el('article', 'card');
        var top2 = el('div', 'row');
        top2.appendChild(pill(String(one.kind || 'post'), 'violet'));
        if (one.room) top2.appendChild(pill(String(one.room)));
        if (one.at) top2.appendChild(pill(when(one.at)));
        card.appendChild(top2);
        var text = el('p', 'line');
        textWithLinks(text, String(one.text || ''));
        card.appendChild(text);
        var row = el('div', 'row');
        row.appendChild(el('span', 'faint mono', nameOf({ display_name: one.name })));
        var remove = el('button', 'btn small quiet');
        remove.type = 'button';
        remove.appendChild(icon('i-trash', 'ic--sm'));
        remove.appendChild(el('span', null, 'Remove'));
        remove.addEventListener('click', function () {
          for (var s = 0; s < state.saved.length; s++) {
            if (state.saved[s] && state.saved[s].key === one.key) { state.saved.splice(s, 1); break; }
          }
          savePrefs();
          play('click');
          fillAlerts();
        });
        row.appendChild(remove);
        card.appendChild(row);
        savedList.appendChild(card);
      });
      holder.appendChild(savedList);
    }
    holder.appendChild(el('p', 'line muted', 'Saved posts, pinned lounges, muted lounges and blocked players are kept on this device only.'));
  }

  /* ---- menu and invitation ---------------------------------------------- */

  function inviteName() {
    return state.me ? String(state.me.display_name || state.me.username || '') : '';
  }

  function invitedBy() {
    try {
      var from = String(new URLSearchParams(window.location.search).get('invite') || '').trim();
      if (from) return from.slice(0, 80);
      var hash = String(window.location.hash || '');
      var at = hash.indexOf('invite=');
      return at >= 0 ? decodeURIComponent(hash.slice(at + 7)).slice(0, 80) : '';
    } catch (error) { return ''; }
  }

  function inviteSeen(who) {
    try { return window.localStorage.getItem(INVITE_KEY + '.' + who) === 'seen'; } catch (error) { return false; }
  }

  function inviteKept(who) {
    try { window.localStorage.setItem(INVITE_KEY + '.' + who, 'seen'); } catch (error) { /* off */ }
  }

  function inviteCard(from) {
    var card = el('section', 'card');
    card.style.borderColor = 'rgba(255, 179, 71, 0.35)';
    var top = el('div', 'card-head');
    top.appendChild(icon('i-users'));
    var titles = el('div', 'card-titles');
    titles.appendChild(el('h3', null, from ? 'You are invited' : 'Invite a player'));
    titles.appendChild(el('span', 'sub', from ? 'From ' + from : 'A link with nothing to type'));
    top.appendChild(titles);
    var close = el('button', 'key');
    close.type = 'button';
    close.setAttribute('aria-label', 'Close the invitation');
    close.appendChild(icon('i-close', 'ic--sm'));
    close.addEventListener('click', function () { card.remove(); });
    top.appendChild(close);
    card.appendChild(top);
    if (from) {
      card.appendChild(el('p', 'line', from + ' asks you beside them in the lounges: this is the page, and there is no code to enter.'));
      var here = el('button', 'btn primary small');
      here.type = 'button';
      here.appendChild(el('span', null, 'Open the lounges'));
      here.addEventListener('click', function () { card.remove(); open('lounges'); });
      card.appendChild(here);
      return card;
    }
    var link = window.location.origin + '/social/?invite=' + encodeURIComponent(inviteName());
    var box = el('span', 'pill');
    box.style.whiteSpace = 'normal';
    box.style.wordBreak = 'break-all';
    box.style.display = 'block';
    box.textContent = link;
    card.appendChild(box);
    var row = el('div', 'row');
    var copy = el('button', 'btn primary small');
    copy.type = 'button';
    copy.appendChild(icon('i-copy', 'ic--sm'));
    copy.appendChild(el('span', null, 'Copy the invite'));
    copy.addEventListener('click', function () {
      if (!navigator.clipboard || !navigator.clipboard.writeText) { say('Copy the address above by hand.'); return; }
      navigator.clipboard.writeText(link).then(function () { say('The invite is copied.'); }, function () { say('Copy the address above by hand.'); });
    });
    row.appendChild(copy);
    card.appendChild(row);
    return card;
  }

  function paintInvite() {
    var from = invitedBy();
    var who = from ? 'invited.' + from : (state.me ? String(state.me.user_id) : '');
    if (!who || inviteSeen(who)) return;
    inviteKept(who);
    var col = document.querySelector('.feed-col') || view;
    col.insertBefore(inviteCard(from), col.firstChild ? col.firstChild.nextSibling : col.firstChild);
  }

  function toggleSound() {
    state.sound = !state.sound;
    savePrefs();
    soundBtn.setAttribute('aria-pressed', state.sound ? 'false' : 'true');
    var use = soundBtn.querySelector('use');
    if (use) use.setAttribute('href', state.sound ? '#i-sound' : '#i-mute');
    soundBtn.setAttribute('aria-label', state.sound ? 'Mute the sounds' : 'Unmute the sounds');
  }

  function paintMenu() {
    openSheet('Menu', function (body) {
      var rows = [
        ['i-feed', 'The feed', 'Live words from the lounges', function () { closeSheet(); open('feed'); }],
        ['i-explore', 'Explore', 'Games, lounges, clubs and the arena', function () { closeSheet(); open('explore'); }],
        ['i-lounges', 'Lounges', 'Real-time rooms and reactions', function () { closeSheet(); open('lounges'); }],
        ['i-social', 'Social', 'Clubs and players', function () { closeSheet(); open('social'); }],
        ['i-alerts', 'Notifications', 'Followers, unread lounges and saved', function () { closeSheet(); open('alerts'); }],
      ];
      rows.forEach(function (row) {
        var item = el('button', 'sheet-item');
        item.type = 'button';
        item.appendChild(icon(row[0]));
        var col = el('span');
        col.appendChild(document.createTextNode(row[1]));
        col.appendChild(el('small', null, row[2]));
        item.appendChild(col);
        item.addEventListener('click', row[3]);
        body.appendChild(item);
      });
      var invite = el('button', 'sheet-item');
      invite.type = 'button';
      invite.appendChild(icon('i-link'));
      var col = el('span');
      col.appendChild(document.createTextNode('Invite a player'));
      col.appendChild(el('small', null, 'A link that opens the lounges'));
      invite.appendChild(col);
      invite.addEventListener('click', function () {
        closeSheet();
        open('feed');
        var from = invitedBy();
        var card = inviteCard(from);
        var feed = document.querySelector('.feed-col') || view;
        feed.insertBefore(card, feed.firstChild);
      });
      body.appendChild(invite);
      var sound = el('button', 'sheet-item');
      sound.type = 'button';
      sound.appendChild(icon(state.sound ? 'i-sound' : 'i-mute'));
      var col2 = el('span');
      col2.appendChild(document.createTextNode('Sounds'));
      col2.appendChild(el('small', null, state.sound ? 'On — synthesised by this page' : 'Muted'));
      sound.appendChild(col2);
      sound.appendChild(el('span', 'tail', state.sound ? 'ON' : 'OFF'));
      sound.addEventListener('click', function () { toggleSound(); play('tab'); closeSheet(); paintMenu(); });
      body.appendChild(sound);
      if (state.me) {
        var profile = el('button', 'sheet-item');
        profile.type = 'button';
        profile.appendChild(avatarEl(state.me, 'sm'));
        var col3 = el('span');
        col3.appendChild(document.createTextNode(nameOf(state.me)));
        col3.appendChild(el('small', null, 'Open your profile'));
        profile.appendChild(col3);
        profile.addEventListener('click', function () { closeSheet(); openProfile(state.me); });
        body.appendChild(profile);
      } else {
        body.appendChild(signInNote('Sign in at the hub to share, react, follow and create a club.'));
      }
    });
  }

  /* ---- the top bar and the keyboard ------------------------------------- */

  menuBtn.addEventListener('click', paintMenu);

  soundBtn.addEventListener('click', function () {
    toggleSound();
    play('tab');
  });

  meBtn.addEventListener('click', function () {
    // The token may have been written by the hub in another tab since this page loaded.
    try { state.token = window.localStorage.getItem(TOKEN_KEY) || ''; } catch (error) { /* storage off */ }
    if (!state.token) { paintMenu(); return; }
    readMe().then(function (me) {
      if (!me) { paintMenu(); return; }
      openProfile(me);
    });
  });

  window.addEventListener('keydown', function (event) {
    if (event.key === 'Escape') {
      if (!lightbox.hidden) { closeLightbox(); return; }
      if (!sheet.hidden) { closeSheet(); return; }
      if (state.room) { closeSocket(); state.room = null; paintLounges(); return; }
    }
    if (event.altKey && event.key >= '1' && event.key <= '5') {
      event.preventDefault();
      open(TABS[Number(event.key) - 1]);
    }
  });

  /* ---- 3D tilt on the keys and the cards (pointer only) ----------------- */

  var TILT = '.key, .avatar, .btn, .dock button, .chip, .post, .card, .room, .sheet-item';
  var reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
  var lastHover = 0;

  document.addEventListener('pointermove', function (event) {
    if (event.pointerType === 'touch' || reduceMotion) return;
    var target = event.target && event.target.closest ? event.target.closest(TILT) : null;
    if (!target || (target.closest && target.closest('.composer'))) return;
    var box = target.getBoundingClientRect();
    if (!box.width || !box.height) return;
    var px = (event.clientX - box.left) / box.width - 0.5;
    var py = (event.clientY - box.top) / box.height - 0.5;
    target.style.setProperty('--ry', (px * 7).toFixed(2) + 'deg');
    target.style.setProperty('--rx', (-py * 6).toFixed(2) + 'deg');
  }, { passive: true });

  document.addEventListener('pointerout', function (event) {
    var target = event.target && event.target.closest ? event.target.closest(TILT) : null;
    if (!target) return;
    target.style.removeProperty('--rx');
    target.style.removeProperty('--ry');
  }, true);

  document.addEventListener('pointerover', function (event) {
    if (event.pointerType === 'touch' || reduceMotion) return;
    var target = event.target && event.target.closest ? event.target.closest('.key, .avatar, .btn, .dock button, .chip, .sheet-item, .act') : null;
    if (!target) return;
    var now = Date.now();
    if (now - lastHover < 100) return;
    lastHover = now;
    play('hover');
  }, true);

  document.addEventListener('click', function (event) {
    var target = event.target && event.target.closest ? event.target.closest('.key, .avatar, .btn, .dock button, .chip, .act, .send, .sheet-item') : null;
    if (target && !(target.closest && target.closest('.dock'))) play('click');
  }, true);

  /* ---- the page starts here ---------------------------------------------- */

  readPrefs();
  paintMe();
  soundBtn.setAttribute('aria-pressed', state.sound ? 'false' : 'true');
  if (soundBtn.querySelector('use')) soundBtn.querySelector('use').setAttribute('href', state.sound ? '#i-sound' : '#i-mute');
  Stage.start();

  var startTab = 'feed';
  try {
    var fromHash = String(window.location.hash || '').replace(/^#/, '').split('?')[0];
    if (TABS.indexOf(fromHash) >= 0) startTab = fromHash;
  } catch (error) { startTab = 'feed'; }

  readMe().then(function () {
    return open(startTab);
  }).then(function () {
    paintInvite();
    window.setTimeout(paintInvite, 400);
  });
})();

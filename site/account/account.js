/* code-studio: player authentication - the arcade sign in and register of Aigameria */
(function () {
  'use strict';
  var K = 'aigameria.token', U = 'aigameria.user', API = '/api/v1/users/';
  var token = '', user = null, sheet = null, mode = 'in', opened = false, profileKeys = null;
  var C = {
    sky: '#5c94fc', skyDark: '#2f6fb8', yellow: '#ffd400', yellowDark: '#b8860b',
    black: '#0b0b0b', white: '#f7f7f7', orange: '#e2570e', red: '#d21f1f',
    ground: '#c8641a', groundDark: '#8a3f0c', green: '#3aa03a', greenDark: '#1d6b1d',
    panel: '#101a30', panelLine: '#1d2a45', steel: '#c9ced8',
    gold: '#fbd000', goldDark: '#b8860b', brick: '#203040', night: '#16222f',
    arcade: '#e52521', arcadeDark: '#8f0d0a', arcadeLight: '#ff7b78', coin: '#e45c10',
    dim: '#8d96a3', skin: '#ffb27a', shoe: '#6b3a12', overalls: '#2b4bd0',
  };
  var RECORD_KEY = 'aigameria.record';
  var MONO = 'ui-monospace,"Courier New",monospace';

  function load() {
    try {
      token = localStorage.getItem(K) || '';
      user = JSON.parse(localStorage.getItem(U) || 'null');
    } catch (e) { token = ''; user = null; }
  }

  function save(d) {
    try {
      if (!d) {
        token = ''; user = null;
        localStorage.removeItem(K); localStorage.removeItem(U);
      } else {
        token = d.token || token;
        user = d.profile || user;
        localStorage.setItem(K, token);
        localStorage.setItem(U, JSON.stringify(user));
      }
    } catch (e) { /* a browser with storage off still signs in for this page */ }
  }

  function signedIn() { return !!(user && user.username); }
  function pad(n, size) { var s = String(n); while (s.length < size) s = '0' + s; return s; }

  // The record is the furthest the player has ever got in the level, in metres,
  // and it stays on the device so the next visit starts from it.
  function best() {
    try { return Math.max(0, Math.round(Number(localStorage.getItem(RECORD_KEY) || 0) || 0)); } catch (e) { return 0; }
  }

  function keep(metres) {
    try { localStorage.setItem(RECORD_KEY, String(metres)); } catch (e) { /* a browser with storage off still plays */ }
  }

  // ---- The plumber: sixteen rows of fourteen pixels, the hero of the level. ----
  // r cap and shirt, s skin, b hair and boots, l overalls, k eyes. The same grid
  // is drawn in the game and built into the icon the tab wears.
  var PLUMBER = [
    '....rrrrrr....',
    '...rrrrrrrr...',
    '...bbbsskk....',
    '..bsbsssskk...',
    '..bsbbsssssk..',
    '..bbsssssss...',
    '....ssssss....',
    '...rrrrrrr....',
    '..rrlrrrrlr...',
    '.rrrllrrllrr..',
    '.ssrllllllrss.',
    '.ss.llllll.ss',
    '....llllll....',
    '....ll..ll....',
    '...bbb..bbb...',
    '..bbbb..bbbb..',
  ];

  function tint(ch) {
    if (ch === 'r') return C.arcade;
    if (ch === 's') return C.skin;
    if (ch === 'b') return C.shoe;
    if (ch === 'l') return C.overalls;
    return C.black;
  }

  function plumber(paint, x, y, w, h) {
    var cols = PLUMBER[0].length;
    var px = w / cols, py = h / PLUMBER.length;
    for (var row = 0; row < PLUMBER.length; row += 1) {
      var line = PLUMBER[row];
      for (var col = 0; col < cols; col += 1) {
        var ch = line.charAt(col);
        if (ch === '.') continue;
        paint.fillStyle = tint(ch);
        paint.fillRect(Math.round(x + col * px), Math.round(y + row * py), Math.ceil(px), Math.ceil(py));
      }
    }
  }

  // The tab wears the same plumber: an icon made of the same pixels.
  function favicon() {
    if (document.getElementById('ag-icon')) return;
    var rects = '';
    for (var row = 0; row < PLUMBER.length; row += 1) {
      for (var col = 0; col < PLUMBER[row].length; col += 1) {
        var ch = PLUMBER[row].charAt(col);
        if (ch === '.') continue;
        rects += '<rect x="' + col + '" y="' + row + '" width="1" height="1" fill="' + tint(ch) + '"/>';
      }
    }
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 16" shape-rendering="crispEdges">' +
      '<rect width="14" height="16" fill="' + C.sky + '"/>' + rects + '</svg>';
    var link = document.createElement('link');
    link.id = 'ag-icon';
    link.rel = 'icon';
    link.type = 'image/svg+xml';
    link.href = 'data:image/svg+xml,' + encodeURIComponent(svg);
    document.head.appendChild(link);
  }

  // ---- The sounds: the arcade ones, built from square waves. ----
  // The jump rises, the coin is two notes, the fall goes down: the same sounds a
  // player expects from the level, made here instead of loaded from a file.
  var sound = null;

  function note(freq, start, length, end, level) {
    if (!sound) return;
    var t0 = sound.currentTime + start;
    var osc = sound.createOscillator();
    var gain = sound.createGain();
    var amp = level || 0.14;
    osc.type = 'square';
    osc.frequency.setValueAtTime(freq, t0);
    if (end) osc.frequency.linearRampToValueAtTime(end, t0 + length);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(amp, t0 + 0.01);
    gain.gain.setValueAtTime(amp, t0 + Math.max(0.01, length - 0.04));
    gain.gain.linearRampToValueAtTime(0.0001, t0 + length);
    osc.connect(gain);
    gain.connect(sound.destination);
    osc.start(t0);
    osc.stop(t0 + length + 0.02);
  }

  function play(name) {
    try {
      var Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      if (!sound) sound = new Audio();
      if (sound.state === 'suspended') sound.resume();
    } catch (e) { return; }
    if (name === 'jump') {
      note(320, 0, 0.18, 720);
    } else if (name === 'coin') {
      note(988, 0, 0.07);
      note(1319, 0.07, 0.32);
    } else if (name === 'hurt') {
      note(660, 0, 0.09);
      note(554, 0.10, 0.09);
      note(440, 0.20, 0.12);
      note(330, 0.33, 0.42, 150);
    } else if (name === 'oneup') {
      note(659, 0, 0.09);
      note(784, 0.10, 0.09);
      note(1047, 0.20, 0.09);
      note(1319, 0.30, 0.22);
    } else if (name === 'start') {
      note(659, 0, 0.11);
      note(659, 0.13, 0.11);
      note(659, 0.26, 0.11);
      note(523, 0.39, 0.11);
      note(659, 0.52, 0.11);
      note(784, 0.65, 0.34);
    }
  }

  function css() {
    if (document.getElementById('ag-style')) return;
    var s = document.createElement('style');
    s.id = 'ag-style';
    s.textContent = [
      '#ag-chip{position:fixed;z-index:70;top:12px;right:12px;border:3px solid ' + C.black + ';background:' + C.yellow + ';color:' + C.black + ';padding:8px 12px;font:700 12px/1 ui-monospace,"Courier New",monospace;letter-spacing:.12em;text-transform:uppercase;box-shadow:0 4px 0 ' + C.black + ';cursor:pointer}',
      '#ag-chip.on{background:' + C.black + ';color:' + C.yellow + ';border-color:' + C.yellow + '}',
      // The hub's own avatar is the one account button; a signed-in player sees it ring.
      '[data-ag-profile][data-signed="1"]{box-shadow:0 0 0 3px ' + C.gold + ',0 0 0 5px ' + C.black + '}',
      '#ag-wrap{position:fixed;left:0;right:0;top:0;bottom:200px;z-index:95;overflow:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:56px 10px 14px;background:' + C.sky + ';background-image:repeating-linear-gradient(0deg,rgba(0,0,0,.16) 0 2px,rgba(0,0,0,0) 2px 4px);color:' + C.white + ';font-family:ui-monospace,"Courier New",monospace;-webkit-font-smoothing:none}',
      '#ag-wrap::before{content:"";position:fixed;inset:0;pointer-events:none;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 60%,rgba(0,0,0,.3) 100%)}',
      '#ag-hud{position:fixed;top:10px;left:10px;right:10px;display:flex;justify-content:space-between;gap:6px;flex-wrap:wrap;font:700 10px/1 ui-monospace,"Courier New",monospace;letter-spacing:.1em;color:' + C.yellow + '}',
      '#ag-hud>div{display:flex;gap:6px}',
      '#ag-hud b,#ag-record{border:2px solid ' + C.black + ';background:' + C.black + ';color:' + C.yellow + ';padding:7px 7px;font:700 10px/1 inherit;letter-spacing:.08em;box-shadow:0 3px 0 rgba(0,0,0,.45)}',
      '#ag-card{width:100%;max-width:430px;margin:0 auto;text-align:center}',
      '#ag-card .title{margin:0;color:' + C.yellow + ';font:700 21px/1.25 inherit;letter-spacing:.1em;text-transform:uppercase;text-shadow:3px 3px 0 ' + C.black + ';word-break:break-word}',
      '#ag-card .status{display:flex;justify-content:center;align-items:center;gap:12px;margin:8px 0 12px;color:' + C.yellow + ';font:700 11px/1 inherit;letter-spacing:.1em;text-shadow:2px 2px 0 ' + C.black + '}',
      '#ag-card .status i{display:inline-block;width:9px;height:14px;margin-right:4px;background:' + C.yellow + ';border:2px solid ' + C.black + ';vertical-align:-2px}',
      '#ag-card .tabs{display:flex;align-items:flex-end;gap:6px;max-width:400px;margin:0 auto -4px;padding:0 8px}',
      '#ag-tab-in,#ag-tab-up{flex:1;padding:11px 6px;border:3px solid ' + C.black + ';border-bottom:0;background:' + C.black + ';color:' + C.yellow + ';font:700 12px/1 inherit;letter-spacing:.14em;text-transform:uppercase;cursor:pointer}',
      '#ag-tab-in.on,#ag-tab-up.on{background:' + C.yellow + ';color:' + C.black + '}',
      '#ag-card .tabs .star{width:34px;padding-bottom:2px;color:' + C.yellow + ';font:700 22px/1 inherit;text-shadow:2px 2px 0 ' + C.black + '}',
      '#ag-panel{position:relative;border:4px solid ' + C.yellow + ';background:' + C.panel + ';background-image:linear-gradient(rgba(255,255,255,.03) 1px,transparent 1px),linear-gradient(90deg,rgba(255,255,255,.03) 1px,transparent 1px);background-size:26px 26px;padding:14px 14px 16px;box-shadow:0 8px 0 rgba(0,0,0,.35);text-align:left}',
      '#ag-panel .field{display:block;margin:0 0 12px}',
      '#ag-panel .name{display:block;margin:0 0 6px;color:' + C.yellow + ';font:700 11px/1 inherit;letter-spacing:.14em;text-transform:uppercase}',
      '#ag-panel .name em{margin-left:6px;font-style:normal;color:' + C.white + '}',
      '#ag-panel input{display:block;width:100%;box-sizing:border-box;padding:12px;border:3px solid ' + C.black + ';background:' + C.black + ';color:' + C.white + ';font:700 13px/1.2 inherit;letter-spacing:.1em}',
      '#ag-panel input::placeholder{color:#7d8798;text-transform:uppercase;letter-spacing:.08em}',
      '#ag-panel input:focus{outline:none;border-color:' + C.yellow + ';box-shadow:0 0 0 2px ' + C.yellow + '}',
      '#ag-panel input.bad{border-color:' + C.red + ';box-shadow:0 0 0 2px ' + C.red + '}',
      '#ag-panel .err{min-height:0;margin:0;color:' + C.red + ';font:700 10px/1.4 inherit;letter-spacing:.06em;text-transform:uppercase}',
      '#ag-panel .err.on{margin:0 0 10px;padding:9px;background:' + C.red + ';color:' + C.white + ';border:3px solid ' + C.black + '}',
      '#ag-panel .actions{display:flex;gap:10px;margin:4px 0 0}',
      '#ag-panel .submit{flex:1;padding:15px 10px;border:3px solid ' + C.black + ';background:' + C.red + ';color:' + C.white + ';font:700 15px/1.1 inherit;letter-spacing:.1em;text-transform:uppercase;cursor:pointer;box-shadow:0 5px 0 #7d0f0f}',
      '#ag-panel .submit:hover{background:#f03030}',
      '#ag-panel .submit:active{transform:translateY(3px);box-shadow:0 2px 0 #7d0f0f}',
      '#ag-panel .submit[disabled]{opacity:.6;cursor:default;transform:none}',
      '#ag-panel .submit small{display:block;font:700 10px/1.6 inherit;letter-spacing:.08em}',
      '#ag-panel .help{width:64px;border:3px solid ' + C.black + ';background:' + C.yellow + ';color:' + C.black + ';font:700 22px/1 inherit;cursor:pointer;box-shadow:0 5px 0 ' + C.yellowDark + '}',
      '#ag-panel .help:active{transform:translateY(3px);box-shadow:0 2px 0 ' + C.yellowDark + '}',
      '#ag-panel .or{display:flex;align-items:center;gap:10px;margin:16px 0;color:' + C.steel + ';font:700 11px/1 inherit;letter-spacing:.2em}',
      '#ag-panel .or::before,#ag-panel .or::after{content:"";flex:1;height:3px;background:' + C.black + '}',
      '#ag-panel .google{display:flex;align-items:center;justify-content:center;gap:10px;width:100%;padding:13px;border:3px solid ' + C.black + ';background:' + C.white + ';color:' + C.black + ';font:700 12px/1 inherit;letter-spacing:.1em;text-transform:uppercase;cursor:pointer;box-shadow:0 4px 0 rgba(0,0,0,.45)}',
      '#ag-panel .google:active{transform:translateY(3px);box-shadow:0 1px 0 rgba(0,0,0,.45)}',
      '#ag-panel .google span{display:inline-block;width:16px;height:16px;background:conic-gradient(' + C.red + ' 0 25%,' + C.yellow + ' 0 50%,' + C.green + ' 0 75%,' + C.sky + ' 0);border:2px solid ' + C.black + '}',
      '#ag-panel .keys{display:none;margin:12px 0 0;padding:10px;border:3px solid ' + C.yellow + ';background:' + C.black + ';color:' + C.white + ';font:700 10px/1.7 inherit;letter-spacing:.06em;text-transform:uppercase;white-space:pre-line}',
      '#ag-panel .keys.on{display:block}',
      '#ag-card .guest{display:block;margin:14px auto 0;width:100%;padding:10px;border:3px solid ' + C.black + ';background:' + C.black + ';color:' + C.white + ';font:700 10px/1 inherit;letter-spacing:.14em;text-transform:uppercase;cursor:pointer}',
      '#ag-game{position:fixed;left:0;right:0;bottom:0;z-index:96;display:block;width:100%;height:200px;image-rendering:pixelated;touch-action:manipulation}',
      '#ag-scene{position:fixed;left:0;right:0;bottom:0;z-index:97;height:200px;pointer-events:none}',
      '#ag-scene .hint{position:absolute;left:50%;top:44px;transform:translateX(-50%);color:' + C.white + ';font:700 9px/1.4 inherit;letter-spacing:.08em;text-align:center;text-shadow:2px 2px 0 ' + C.black + '}',
      '#ag-scene .foot{position:absolute;left:50%;top:8px;transform:translateX(-50%);white-space:nowrap;padding:4px 8px;background:' + C.black + ';color:' + C.yellow + ';font:700 9px/1.4 inherit;letter-spacing:.1em}',
      '#ag-left,#ag-right,#ag-jump{position:fixed;z-index:97;bottom:34px;pointer-events:auto;width:56px;height:56px;border:3px solid ' + C.black + ';background:#1b2438;color:' + C.yellow + ';font:700 20px/1 ui-monospace,monospace;box-shadow:0 4px 0 ' + C.black + ';cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none}',
      '#ag-left{left:14px}',
      '#ag-right{left:80px}',
      '#ag-jump{right:14px;width:112px;background:' + C.yellow + ';color:' + C.black + ';font-size:14px;letter-spacing:.08em}',
      '#ag-left:active,#ag-right:active,#ag-jump:active{transform:translateY(3px);box-shadow:0 1px 0 ' + C.black + '}',
      '[data-locked="1"]::after{content:" [LOCKED]";font-size:11px;font-weight:700}',
      '@media (max-width:380px){#ag-card .title{font-size:18px}}',
    // A font shorthand cannot say `inherit` for the family: the browser drops the
    // whole size with it. The family is written out, so every size takes effect.
    ].join('\n').replace(/ inherit(?=[;}])/g, ' ' + MONO);
    document.head.appendChild(s);
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ---- The look: the arcade screen, drawn over the level as the whole page. ----
  // Its own stylesheet, added once on the first open and after the base one, so
  // the hub's pages keep their design and only this card wears the arcade look.
  function look() {
    if (document.getElementById('ag-look')) return;
    if (!document.getElementById('ag-font')) {
      var font = document.createElement('link');
      font.id = 'ag-font';
      font.rel = 'stylesheet';
      font.href = 'https://fonts.googleapis.com/css2?family=Press+Start+2P&display=swap';
      document.head.appendChild(font);
    }
    var PIX = '"Press Start 2P",ui-monospace,"Courier New",monospace';
    var s = document.createElement('style');
    s.id = 'ag-look';
    s.textContent = [
      // While the card is open the level and the card are the page; the hub is
      // still there, invisible behind them, so nothing of it shows through.
      'body.ag-open>*{visibility:hidden}',
      'body.ag-open>#ag-wrap,body.ag-open>#ag-game,body.ag-open>#ag-scene,body.ag-open>#ag-crt,body.ag-open>#ag-left,body.ag-open>#ag-right,body.ag-open>#ag-jump{visibility:visible}',
      '#ag-game{position:fixed;left:0;top:0;right:0;bottom:0;z-index:1;width:100%;height:100%}',
      '#ag-crt{position:fixed;inset:0;z-index:98;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(0,0,0,.13) 0 1px,rgba(0,0,0,0) 1px 4px),radial-gradient(ellipse at center,rgba(0,0,0,0) 58%,rgba(0,0,0,.52) 100%)}',
      '#ag-wrap{bottom:0;justify-content:flex-start;background:transparent;padding:52px 12px 110px;-webkit-font-smoothing:none}',
      '#ag-wrap::before{display:none}',
      '#ag-scene{inset:0;height:auto}',
      // The card's own footer carries the arcade lines, so the band's pill is gone.
      '#ag-scene .hint,#ag-scene .foot{display:none}',
      '#ag-hud{top:12px;left:0;right:0;justify-content:center;font:700 8px/1.4 ' + PIX + ';letter-spacing:0}',
      '#ag-hud b,#ag-record{border:3px solid ' + C.black + ';background:rgba(0,0,0,.78);color:' + C.gold + ';padding:10px 14px;font:700 10px/1 ' + PIX + ';letter-spacing:0;box-shadow:0 4px 0 ' + C.black + ';text-shadow:2px 2px 0 ' + C.black + '}',
      '#ag-card{max-width:420px}',
      '#ag-card .title{color:' + C.gold + ';font:700 13px/1.6 ' + PIX + ';letter-spacing:0;text-shadow:-3px 0 ' + C.black + ',0 -3px ' + C.black + ',3px 0 ' + C.black + ',0 3px ' + C.black + ',4px 4px 0 #b81d13,0 0 16px rgba(0,0,0,.65)}',
      '#ag-card .status{justify-content:space-between;margin:8px 2px 12px;color:' + C.gold + ';font:700 8px/1 ' + PIX + ';letter-spacing:0;text-shadow:2px 2px 0 ' + C.black + '}',
      '#ag-coins i{width:12px;height:12px;margin-right:5px;background:' + C.gold + ';border:2px solid ' + C.black + ';box-shadow:inset -3px 0 0 ' + C.coin + ';vertical-align:-2px}',
      '#ag-card .tabs{gap:4px;padding:0 6px;margin:0 auto -4px}',
      '#ag-tab-in,#ag-tab-up{padding:12px 4px;border:4px solid ' + C.black + ';border-bottom:0;background:rgba(0,0,0,.55);color:' + C.dim + ';font:700 10px/1 ' + PIX + ';letter-spacing:0}',
      '#ag-tab-in.on,#ag-tab-up.on{background:rgba(32,48,64,.94);color:' + C.gold + ';box-shadow:inset 0 4px 0 ' + C.gold + ',inset 4px 0 0 ' + C.gold + ',inset -4px 0 0 ' + C.gold + '}',
      '#ag-card .tabs .star{flex:0 0 18px;width:18px;padding:0 0 4px;text-align:center;color:' + C.gold + ';font:700 12px/1 ' + PIX + ';text-shadow:2px 2px 0 ' + C.black + '}',
      '#ag-panel{border:0;padding:14px 12px 12px;background-color:rgba(32,48,64,.9);background-image:linear-gradient(90deg,rgba(0,0,0,.4) 2px,rgba(0,0,0,0) 2px),linear-gradient(rgba(0,0,0,.4) 2px,rgba(0,0,0,0) 2px);background-size:58px 58px;box-shadow:inset 0 0 0 4px ' + C.gold + ',inset 0 0 0 8px ' + C.black + ',0 10px 0 rgba(0,0,0,.4)}',
      '#ag-panel .field{margin:0 0 10px}',
      '#ag-panel .name{margin:0 0 7px;color:' + C.gold + ';font:700 8px/1.6 ' + PIX + ';letter-spacing:0;text-shadow:2px 2px 0 ' + C.black + '}',
      '#ag-panel .name em{color:' + C.dim + ';font:700 8px/1 ' + PIX + '}',
      '#ag-panel input{padding:11px 10px;border:0;background:' + C.night + ';color:' + C.gold + ';font:700 10px/1.4 ' + PIX + ';letter-spacing:0;box-shadow:inset 4px 4px 0 #0b1118,inset -4px -4px 0 #3a536b}',
      '#ag-panel input::placeholder{color:#5d6b7d;letter-spacing:0}',
      '#ag-panel input:focus{border:0;outline:none;box-shadow:0 0 0 3px ' + C.gold + ',inset 4px 4px 0 #0b1118}',
      '#ag-panel input.bad{box-shadow:0 0 0 3px ' + C.arcade + ',inset 4px 4px 0 #0b1118}',
      '#ag-panel .err{font:700 8px/1.8 ' + PIX + ';letter-spacing:0}',
      '#ag-panel .err.on{border:3px solid ' + C.black + ';background:' + C.arcadeDark + ';color:' + C.white + '}',
      '#ag-panel .actions{gap:8px;margin:0}',
      '#ag-panel .submit{padding:14px 6px;border:0;background:' + C.arcade + ';color:' + C.white + ';font:700 10px/1.5 ' + PIX + ';letter-spacing:0;text-shadow:2px 2px 0 ' + C.arcadeDark + ';box-shadow:inset 0 4px 0 ' + C.arcadeLight + ',inset 0 -4px 0 ' + C.arcadeDark + ',0 5px 0 ' + C.black + '}',
      '#ag-panel .submit small{font:700 7px/1.9 ' + PIX + ';letter-spacing:0}',
      '#ag-panel .submit:hover{background:#f0392f}',
      '#ag-panel .submit:active{transform:translateY(3px);box-shadow:inset 0 4px 0 ' + C.arcadeLight + ',inset 0 -4px 0 ' + C.arcadeDark + ',0 2px 0 ' + C.black + '}',
      '#ag-panel .help{width:54px;border:0;background:' + C.gold + ';color:' + C.black + ';font:700 15px/1 ' + PIX + ';box-shadow:0 5px 0 ' + C.black + ';animation:agPulse 1.8s steps(2,end) infinite}',
      '@keyframes agPulse{50%{background:#fff2a6}}',
      '#ag-panel .keys{border:3px solid ' + C.gold + ';font:700 8px/1.9 ' + PIX + ';letter-spacing:0}',
      '#ag-panel .or{margin:12px 0;color:' + C.dim + ';font:700 7px/1 ' + PIX + ';letter-spacing:.1em}',
      '#ag-panel .or::before,#ag-panel .or::after{height:3px;background:' + C.black + '}',
      '#ag-panel .google{padding:13px 8px;border:0;background:#f8f9fa;color:#101010;font:700 7px/1.4 ' + PIX + ';letter-spacing:0;box-shadow:0 4px 0 ' + C.black + '}',
      '#ag-card .guest{margin:10px 0 0;padding:11px 8px;border:0;background:rgba(0,0,0,.62);color:' + C.dim + ';font:700 8px/1 ' + PIX + ';letter-spacing:0;box-shadow:0 4px 0 ' + C.black + '}',
      '#ag-card .foot{margin:10px 0 0;text-align:center;color:' + C.dim + ';font:700 7px/1.9 ' + PIX + ';letter-spacing:0;text-shadow:2px 2px 0 ' + C.black + '}',
      '#ag-left,#ag-right,#ag-jump{border:3px solid ' + C.black + ';background:rgba(0,0,0,.72);color:' + C.gold + ';font:700 11px/1 ' + PIX + ';box-shadow:0 4px 0 ' + C.black + '}',
      '#ag-jump{background:' + C.gold + ';color:' + C.black + ';font-size:9px}',
    ].join('\n');
    document.head.appendChild(s);
  }

  // The hub's bottom bar still says AIGAMERIA on its right-hand button. The site
  // calls it GAME SUB now, so the card renames it every time it is drawn.
  function renameHubButton() {
    var nodes = document.querySelectorAll('nav button, nav a, [role="tab"], footer button, footer a');
    var last = null;
    for (var i = 0; i < nodes.length; i += 1) {
      var node = nodes[i];
      if (node.closest('#ag-wrap, #ag-card')) continue;
      if (/^\s*aigameria\s*$/i.test(String(node.textContent || ''))) last = node;
    }
    if (!last) return;
    var label = last.querySelector('span') || last;
    if (label.textContent !== 'GAME SUB') label.textContent = 'GAME SUB';
    last.setAttribute('data-renamed', 'game-sub');
    // The hub's own bar truncates the longer name, so the label is tightened.
    last.style.letterSpacing = '0';
    last.style.fontSize = '0.82em';
    last.style.whiteSpace = 'nowrap';
    // Game sub is open to everyone, so the guest lock never marks it.
    if (last.hasAttribute('data-locked')) last.removeAttribute('data-locked');
    // The hub's own click does nothing useful there, so the button opens the
    // game subtitle panel instead, in the capture phase, before the hub's handler.
    if (!last.getAttribute('data-game-sub')) {
      last.setAttribute('data-game-sub', '1');
      last.addEventListener('click', function (ev) {
        ev.preventDefault();
        ev.stopPropagation();
        openSub();
      }, true);
    }
  }

  // The hub already has one account button at the top right: its avatar. The card
  // uses that button rather than adding a second one beside it, so the profile and
  // the sign in are never two controls drawn on top of each other.
  function hubProfile() {
    // The header is searched first: its avatar is the account button of the hub.
    var groups = [
      'header button, header a[role="button"], header .avatar',
      'button.avatar, [class*="avatar"]',
    ];
    for (var g = 0; g < groups.length; g += 1) {
      var nodes = document.querySelectorAll(groups[g]);
      for (var i = 0; i < nodes.length; i += 1) {
        var node = nodes[i];
        if (node.closest('#ag-wrap, #ag-card, #ag-sub, #ag-hud, #ag-scene, nav, footer')) continue;
        var label = ' ' + String(node.getAttribute('aria-label') || '') + ' ' +
          String(node.getAttribute('title') || '') + ' ' + String(node.id || '') + ' ' + String(node.className || '') + ' ';
        var text = String(node.textContent || '').trim().toLowerCase();
        if (/profile|sign in|sign-in|signin|log in|login|account/i.test(label)) return node;
        if (/^(sign in|log in|login|profile)$/.test(text)) return node;
      }
    }
    return null;
  }

  function chip() {
    var hub = hubProfile();
    var b = document.getElementById('ag-chip');
    if (hub) {
      if (b && b.parentElement) b.parentElement.removeChild(b);
      hub.setAttribute('data-ag-profile', '1');
      // The hub's own click would open its profile panel; the listener in start()
      // stops it on the way down and opens this card instead.
      hub.setAttribute('data-signed', signedIn() ? '1' : '0');
      hub.setAttribute('aria-label', signedIn()
        ? 'Your profile: @' + String(user.username).split('@')[0]
        : 'Sign in to Aigameria');
      var face = hub.querySelector('.av-face');
      if (face) {
        var display = signedIn() ? String(user.display_name || user.username || '').trim() : '';
        face.textContent = display ? display.slice(0, 2).toUpperCase() : '?';
      }
      var env = document.getElementById('envTag');
      var envName = document.getElementById('envName');
      if (env && envName) {
        envName.textContent = signedIn() ? String(user.rank_tier || '') : '';
        env.hidden = !envName.textContent;
      }
    } else {
      // A page without a profile control gets the small chip instead.
      if (!b) { b = document.createElement('button'); b.id = 'ag-chip'; b.type = 'button'; document.body.appendChild(b); }
      b.className = signedIn() ? 'on' : '';
      b.textContent = signedIn() ? '@' + String(user.username).split('@')[0] : 'Sign in';
      b.onclick = function () { open(signedIn() ? 'out' : 'in'); };
    }
    var t = document.querySelectorAll('[data-tab="social"],[data-tab="arena"],[href="/social/"],[href="/arena/"],[href="/social/chat/"]');
    for (var i = 0; i < t.length; i += 1) t[i].setAttribute('data-locked', signedIn() ? '0' : '1');
  }

  // One account button: the hub's own, and it opens the card on the way down, so
  // the hub's handler for the same button never runs and no panel opens behind it.
  function profileClick(ev) {
    if (!ev.target || !ev.target.closest) return;
    var hit = ev.target.closest('[data-ag-profile]');
    if (!hit) return;
    ev.preventDefault();
    ev.stopPropagation();
    open(signedIn() ? 'out' : 'in');
  }

  // The hub's SOCIAL button (and its Social Club tile) opened the small chat page
  // at /social/chat/, while the Social app itself is /social/. A signed-in player
  // goes to the app; a guest still meets the sign in first, through gate().
  function socialClick(ev) {
    if (!ev.target || !ev.target.closest) return;
    if (!signedIn()) return;
    var hit = ev.target.closest('[data-tab="social"], [href="/social/chat/"]');
    if (!hit) {
      var tile = ev.target.closest('#panelBody button');
      if (tile && /social club/i.test(String(tile.textContent || ''))) hit = tile;
    }
    if (!hit || hit.closest('#ag-wrap, #ag-card')) return;
    ev.preventDefault();
    ev.stopPropagation();
    window.location.href = '/social/';
  }

  // ---- The scene: a small platformer on a canvas band under the card. ----
  var gameApi = null;

  function stopGame() {
    if (gameApi && gameApi.stop) gameApi.stop();
    gameApi = null;
    var ids = ['ag-game', 'ag-scene', 'ag-left', 'ag-right', 'ag-jump'];
    for (var i = 0; i < ids.length; i += 1) {
      var node = document.getElementById(ids[i]);
      if (node && node.parentElement) node.parentElement.removeChild(node);
    }
  }

  function game() {
    if (document.getElementById('ag-game')) return;
    var canvas = el('canvas');
    canvas.id = 'ag-game';
    document.body.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    var W = 0, H = 0, groundY = 0;
    var width = 4200;
    var gaps = [[980, 1080], [2150, 2270], [3300, 3400]];
    var coins = [], pipes = [], hills = [];
    var hero = { x: 150, y: 0, vy: 0, w: 28, h: 32, face: 1, walk: 0 };
    var camera = 0, score = 0, coinCount = 0, lives = 3;
    var recordMetres = best();
    var keys = { left: false, right: false };
    var jumpPressed = false, onGround = true, hurtFor = 0, last = 0, loop = null;

    function build() {
      coins = []; pipes = []; hills = [];
      for (var x = 220; x < width - 300; x += 190) {
        var index = Math.round(x / 190);
        coins.push({ x: x, y: groundY - 96, taken: false });
        if (index % 4 === 2) pipes.push({ x: x + 90, w: 50, h: 88 });
        if (index % 3 === 0) hills.push({ x: x + 30, r: 64 });
      }
      // The first screen shows the whole scene: two hills, a pipe and a coin.
      hills.push({ x: 30, r: 46 });
      hills.push({ x: 130, r: 62 });
      pipes.push({ x: 268, w: 50, h: 88 });
    }

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth;
      // The level is the whole screen behind the card, so it follows the window.
      H = window.innerHeight;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = W + 'px';
      canvas.style.height = H + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      groundY = H - 40;
      build();
      if (!hero.y || hero.y + hero.h > groundY) hero.y = groundY - hero.h;
    }

    function read() {
      var pct = Math.min(100, Math.round((hero.x / (width - W)) * 100));
      // The hero starts fifteen metres in, so the first step is metre zero.
      var metres = Math.max(0, Math.round(hero.x / 10) - 15);
      return { x: Math.round(hero.x), y: Math.round(hero.y), coins: coinCount, score: score, lives: lives, metres: metres, dist: pct };
    }

    function update() {
      var record = document.getElementById('ag-record');
      var foot = document.getElementById('ag-level');
      var state = read();
      // The one number on the page is the player's record, in metres, and it is
      // kept as soon as the hero gets further than ever before.
      if (state.metres > recordMetres) {
        recordMetres = state.metres;
        keep(recordMetres);
      }
      if (record) record.textContent = 'RECORD ' + pad(recordMetres, 3) + ' m';
      if (foot) foot.textContent = 'LEVEL 1 · LIVES ×' + lives + ' · COINS ×' + pad(coinCount, 2);
      var coinsEl = document.getElementById('ag-coins');
      var scoreEl = document.getElementById('ag-score');
      if (coinsEl) coinsEl.textContent = 'COINS ×' + pad(coinCount, 2);
      if (scoreEl) scoreEl.textContent = 'SCORE ' + pad(score, 6);
    }

    function hurt() {
      lives -= 1;
      hero.x = Math.max(150, hero.x - 90);
      hero.y = groundY - hero.h;
      hero.vy = 0;
      hurtFor = 0.9;
      if (lives < 1) { lives = 3; coinCount = 0; score = 0; hero.x = 150; }
      play('hurt');
    }

    function step(dt) {
      var vx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      if (vx) { hero.face = vx; hero.walk += dt * 14; }
      hero.x = Math.max(0, Math.min(width - hero.w, hero.x + vx * 170 * dt));
      hero.vy = Math.min(900, hero.vy + 1500 * dt);
      hero.y += hero.vy * dt;
      if (hurtFor > 0) hurtFor -= dt;

      var overGap = false;
      for (var g = 0; g < gaps.length; g += 1) {
        if (hero.x + hero.w - 6 > gaps[g][0] && hero.x + 6 < gaps[g][1]) overGap = true;
      }
      if (!overGap && hero.y + hero.h >= groundY) {
        hero.y = groundY - hero.h;
        hero.vy = 0;
        onGround = true;
      } else {
        onGround = false;
      }
      if (jumpPressed && onGround) {
        hero.vy = -540;
        onGround = false;
        play('jump');
      }
      jumpPressed = false;
      if (hero.y > H + 120) hurt();

      for (var c = 0; c < coins.length; c += 1) {
        var coin = coins[c];
        if (coin.taken) continue;
        if (Math.abs(coin.x - (hero.x + hero.w / 2)) < 30 && Math.abs(coin.y - (hero.y + hero.h / 2)) < 34) {
          coin.taken = true;
          coinCount += 1;
          score += 100;
          play('coin');
        }
      }
      camera = Math.max(0, Math.min(width - W, hero.x - W * 0.6));
    }

    function draw() {
      // The sky is drawn here, so the level keeps it everywhere the card does
      // not reach; the scan lines come from the CRT layer over the whole page.
      ctx.fillStyle = C.sky;
      ctx.fillRect(0, 0, W, H);
      // hills first, behind the ground
      for (var h = 0; h < hills.length; h += 1) {
        var hill = hills[h];
        var hx = Math.round(hill.x - camera);
        if (hx > W + hill.r || hx < -hill.r) continue;
        ctx.fillStyle = C.greenDark;
        ctx.beginPath();
        ctx.arc(hx, groundY + 6, hill.r, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = C.green;
        ctx.beginPath();
        ctx.arc(hx, groundY + 10, hill.r - 10, Math.PI, 0);
        ctx.fill();
      }
      // pipes
      for (var p = 0; p < pipes.length; p += 1) {
        var pipe = pipes[p];
        var px = Math.round(pipe.x - camera);
        if (px > W || px + pipe.w < 0) continue;
        ctx.fillStyle = C.black;
        ctx.fillRect(px - 4, groundY - pipe.h - 4, pipe.w + 8, pipe.h + 4);
        ctx.fillStyle = C.green;
        ctx.fillRect(px, groundY - pipe.h, pipe.w, pipe.h);
        ctx.fillStyle = C.greenDark;
        ctx.fillRect(px + pipe.w - 12, groundY - pipe.h + 12, 12, pipe.h);
        ctx.fillStyle = C.black;
        ctx.fillRect(px - 8, groundY - pipe.h - 16, pipe.w + 16, 14);
        ctx.fillStyle = C.green;
        ctx.fillRect(px - 5, groundY - pipe.h - 13, pipe.w + 10, 8);
      }
      // coins
      for (var c = 0; c < coins.length; c += 1) {
        var coin = coins[c];
        if (coin.taken) continue;
        var cx = Math.round(coin.x - camera);
        if (cx > W || cx < -20) continue;
        ctx.fillStyle = C.black;
        ctx.fillRect(cx - 8, coin.y - 10, 16, 20);
        ctx.fillStyle = C.yellow;
        ctx.fillRect(cx - 6, coin.y - 8, 12, 16);
        ctx.fillStyle = C.yellowDark;
        ctx.fillRect(cx - 6, coin.y - 8, 6, 16);
      }
      // ground bricks
      ctx.fillStyle = C.black;
      ctx.fillRect(0, groundY - 3, W, H - groundY + 3);
      for (var bx = 0; bx < width; bx += 32) {
        var gx = Math.round(bx - camera);
        if (gx > W || gx < -32) continue;
        ctx.fillStyle = C.ground;
        ctx.fillRect(gx + 1, groundY + 1, 30, 12);
        ctx.fillStyle = C.groundDark;
        ctx.fillRect(gx + 1, groundY + 13, 30, 12);
        ctx.fillStyle = C.black;
        ctx.fillRect(gx + 1, groundY + 13, 30, 3);
      }
      for (var g = 0; g < gaps.length; g += 1) {
        var gap = gaps[g];
        ctx.fillStyle = C.sky;
        ctx.fillRect(Math.round(gap[0] - camera), groundY - 3, gap[1] - gap[0], H - groundY + 3);
      }
      // the hero: the plumber, drawn in pixels
      if (!(hurtFor > 0 && Math.floor(hurtFor * 12) % 2 === 0)) {
        plumber(ctx, Math.round(hero.x - camera), Math.round(hero.y), hero.w, hero.h);
      }
      ctx.fillStyle = 'rgba(0,0,0,.25)';
      ctx.fillRect(0, H - 3, W, 2);
    }

    function frame(now) {
      var dt = Math.min(0.034, Math.max(0.001, (now - last) / 1000 || 0.016));
      last = now;
      step(dt);
      draw();
      update();
      loop = window.requestAnimationFrame(frame);
    }

    function control(label, id, press, release) {
      var b = el('button', '', label);
      b.id = id;
      b.type = 'button';
      b.setAttribute('aria-label', id.replace('ag-', ''));
      b.addEventListener('pointerdown', function (ev) { ev.preventDefault(); press(); });
      b.addEventListener('pointerup', function () { release(); });
      b.addEventListener('pointercancel', function () { release(); });
      b.addEventListener('pointerleave', function () { release(); });
      document.body.appendChild(b);
      return b;
    }
    var scene = el('div');
    scene.id = 'ag-scene';
    scene.appendChild(el('div', 'hint', 'TAP BG TO CONTROL HERO'));
    var foot = el('div', 'foot');
    foot.id = 'ag-level';
    foot.textContent = 'LEVEL 1 · LIVES ×3 · COINS ×00';
    scene.appendChild(foot);
    document.body.appendChild(scene);

    control('◀', 'ag-left', function () { keys.left = true; }, function () { keys.left = false; });
    control('▶', 'ag-right', function () { keys.right = true; }, function () { keys.right = false; });
    control('JUMP ▲', 'ag-jump', function () { jumpPressed = true; }, function () {});

    function typing(ev) {
      var tag = ev.target && ev.target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    }
    function down(ev) {
      if (typing(ev)) return;
      if (ev.key === 'ArrowLeft' || ev.key === 'a' || ev.key === 'A') { keys.left = true; ev.preventDefault(); }
      if (ev.key === 'ArrowRight' || ev.key === 'd' || ev.key === 'D') { keys.right = true; ev.preventDefault(); }
      if (ev.key === 'ArrowUp' || ev.key === 'w' || ev.key === 'W' || ev.key === ' ') { jumpPressed = true; ev.preventDefault(); }
    }
    function up(ev) {
      if (ev.key === 'ArrowLeft' || ev.key === 'a' || ev.key === 'A') keys.left = false;
      if (ev.key === 'ArrowRight' || ev.key === 'd' || ev.key === 'D') keys.right = false;
    }
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('resize', resize);
    // The hint says tapping the band controls the hero, so a tap on it jumps.
    canvas.addEventListener('pointerdown', function (ev) { ev.preventDefault(); jumpPressed = true; });

    gameApi = {
      read: read,
      press: function (name) {
        if (name === 'jump') jumpPressed = true;
        else if (name === 'left') keys.left = true;
        else if (name === 'right') keys.right = true;
      },
      release: function (name) {
        if (name === 'left') keys.left = false;
        if (name === 'right') keys.right = false;
      },
      stop: function () { if (loop) window.cancelAnimationFrame(loop); loop = null; },
    };
    window.agGame = gameApi;
    resize();
    last = 0;
    frame(0);
  }

  // ---- The card: the two tabs, the form and the help. ----
  function close() {
    if (sheet && sheet.parentElement) sheet.parentElement.removeChild(sheet);
    sheet = null;
    if (profileKeys) { window.removeEventListener('keydown', profileKeys); profileKeys = null; }
    var crt = document.getElementById('ag-crt');
    if (crt && crt.parentElement) crt.parentElement.removeChild(crt);
    document.body.classList.remove('ag-open');
    stopGame();
  }

  // The one number on the page is the player's own record, and it is in metres.
  function hud(container) {
    var bar = el('div');
    bar.id = 'ag-hud';
    var record = el('b', '', 'RECORD ' + pad(best(), 3) + ' m');
    record.id = 'ag-record';
    bar.appendChild(record);
    container.appendChild(bar);
  }

  function field(name, icon, input) {
    var wrap = el('label', 'field');
    var label = el('span', 'name', name);
    if (icon) label.appendChild(el('em', '', icon));
    wrap.appendChild(label);
    wrap.appendChild(input);
    return wrap;
  }

  // ---- The profile page: the account's own settings, modern. ----
  // Two parts only. At the top the account the email signs in and the game
  // accounts linked to it; at the bottom the security of the account (its
  // password and its two-step verification) and the settings every app has. The
  // island menu, the 1:1 centre slot and the controls dock are gone, and every
  // box that carried them with them.
  var GAME_ACCOUNTS = [
    { id: 'warzone', name: 'Call of Duty: Warzone', by: 'Activision' },
    { id: 'fc27', name: 'EA SPORTS FC', by: 'EA' },
    { id: 'cs2', name: 'Counter-Strike 2', by: 'Steam' },
    { id: 'dota2', name: 'Dota 2', by: 'Steam' },
    { id: 'nba2k', name: 'NBA 2K', by: '2K Sports' },
  ];
  var LINK_KEY = 'aigameria.links', PREF_KEY = 'aigameria.settings';

  var ICONS = {
    Close: '<path d="m6 6 12 12"/><path d="m18 6-12 12"/>',
    ChevronRight: '<path d="m9 18 6-6-6-6"/>',
  };

  function icon(name, size) {
    return '<svg viewBox="0 0 24 24" width="' + (size || 16) + '" height="' + (size || 16) +
      '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      ICONS[name] + '</svg>';
  }

  // ---- The page's own settings: kept on the device they were chosen on. ----
  // The password and the two-step verification are the account's and go to the
  // users API; these are the page's and stay in the browser.
  function readJson(key) {
    try {
      var saved = JSON.parse(localStorage.getItem(key) || '{}');
      return saved && typeof saved === 'object' ? saved : {};
    } catch (e) { return {}; }
  }

  function writeJson(key, data) {
    try { localStorage.setItem(key, JSON.stringify(data)); } catch (e) { /* storage off still shows the page */ }
  }

  // The settings every app has: the look, the sound and the motion.
  function readPrefs() {
    var saved = readJson(PREF_KEY);
    return {
      look: saved.look === 'light' || saved.look === 'auto' ? saved.look : 'dark',
      sound: saved.sound !== false,
      motion: saved.motion !== false,
    };
  }

  // The game accounts are the player's own: two players on one device each keep
  // their own list.
  function linksKey() {
    var login = String((user && user.username) || '').toLowerCase();
    return LINK_KEY + (login ? '.' + login : '');
  }

  // The picture the player picks for themselves: kept on the device as a small
  // JPEG, so it is still the avatar on the next visit.
  var AVATAR_KEY = 'aigameria.avatar';

  // The picture belongs to the account, so two players on one device each keep
  // their own.
  function avatarKey() {
    var login = String((user && user.username) || '').toLowerCase();
    return AVATAR_KEY + (login ? '.' + login : '');
  }

  function avatarSaved() {
    try {
      var saved = localStorage.getItem(avatarKey()) || '';
      return /^data:image\//.test(saved) ? saved : '';
    } catch (e) { return ''; }
  }

  function avatarKeep(data) {
    try { localStorage.setItem(avatarKey(), data); } catch (e) { /* a browser with storage off still shows it */ }
  }

  // The chosen file is drawn once, square and 160 px, which is small enough to
  // keep on the device and sharp enough for the button.
  function avatarPick(file, done) {
    var reader = new FileReader();
    reader.onload = function () {
      var picture = new Image();
      picture.onload = function () {
        var size = 160;
        var canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        var paint = canvas.getContext('2d');
        var side = Math.min(picture.width, picture.height);
        paint.drawImage(
          picture,
          (picture.width - side) / 2, (picture.height - side) / 2, side, side,
          0, 0, size, size
        );
        var data = '';
        try { data = canvas.toDataURL('image/jpeg', 0.82); } catch (e) { data = ''; }
        done(data);
      };
      picture.onerror = function () { done(''); };
      picture.src = String(reader.result || '');
    };
    reader.onerror = function () { done(''); };
    reader.readAsDataURL(file);
  }

  function profileStyle() {
    if (document.getElementById('ag-profile-style')) return;
    var s = document.createElement('style');
    s.id = 'ag-profile-style';
    s.textContent = [
      // The page is the whole screen and scrolls on its own; the hub stays behind.
      '#ag-wrap.ag-profile{bottom:0;padding:0;display:block;overflow:auto;background:#050b16}',
      '.ps{--bg:#050b16;--card:#0d1626;--raise:#131f33;--line:#1c2a44;--text:#eaf1fb;--dim:#8d9cb6;--accent:#ffb81c;--ok:#39d98a;--bad:#ff6f6f;position:relative;min-height:100vh;padding-bottom:64px;background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}',
      '.ps.look-light{--bg:#f1f4f9;--card:#fff;--raise:#eceff5;--line:#e0e6ef;--text:#0f1a2b;--dim:#5f6d85;--accent:#b26a00;--ok:#0f9d58;--bad:#c73b3b}',
      '.ps.still *{transition:none!important;animation:none!important}',
      '.ps-bar{position:sticky;top:0;z-index:20;border-bottom:1px solid var(--line);background:var(--bg)}',
      '.ps-bar-in,.ps-main{width:100%;max-width:720px;margin:0 auto}',
      '.ps-bar-in{display:flex;align-items:center;gap:12px;padding:10px 16px}',
      '.ps-shut{display:flex;height:40px;width:40px;flex:none;align-items:center;justify-content:center;border:0;border-radius:12px;background:var(--raise);color:var(--text);cursor:pointer}',
      '.ps-shut:hover{opacity:.85}',
      '.ps-title{margin:0;flex:1;font-size:19px;font-weight:700;letter-spacing:-.01em}',
      '.ps-flag{flex:none;border-radius:999px;padding:5px 10px;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--ok);background:rgba(57,217,138,.14)}',
      '.ps.look-light .ps-flag{background:rgba(15,157,88,.12)}',
      '.ps-main{padding:16px 16px 8px}',
      '.ps-card{background:var(--card);border:1px solid var(--line);border-radius:18px;overflow:hidden}',
      '.ps-id{display:flex;align-items:center;gap:14px;padding:16px}',
      '.ps-face{display:flex;height:64px;width:64px;flex:none;align-items:center;justify-content:center;overflow:hidden;border:0;border-radius:50%;background:var(--raise);color:var(--text);font-size:24px;font-weight:700;cursor:pointer}',
      '.ps-face img{display:block;height:100%;width:100%;object-fit:cover}',
      '.ps-who{min-width:0;flex:1}',
      '.ps-name{margin:0;font-size:18px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ps-mail{margin:2px 0 0;font-size:13px;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ps-file{display:none}',
      '.ps-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin:22px 0 8px;padding:0 4px;font-size:12px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;color:var(--dim)}',
      '.ps-head b{font-weight:600;font-size:12px;letter-spacing:0;text-transform:none}',
      '.ps-row{display:flex;width:100%;align-items:center;gap:12px;min-height:58px;border:0;border-top:1px solid var(--line);padding:12px 16px;background:none;color:inherit;font:inherit;text-align:left}',
      '.ps-row:first-child{border-top:0}',
      'button.ps-row{cursor:pointer}',
      'button.ps-row:hover{background:var(--raise)}',
      '.ps-label{flex:1;min-width:0;font-size:15px;font-weight:600}',
      '.ps-sub{display:block;margin-top:3px;font-size:12px;font-weight:400;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ps-value{flex:none;max-width:46%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:var(--dim)}',
      '.ps-value.ps-linked{color:var(--ok)}',
      '.ps-danger .ps-label,.ps-danger .ps-go{color:var(--bad)}',
      '.ps-go{display:flex;flex:none;align-items:center;color:var(--dim);transition:transform .18s}',
      '.ps-go.ps-open{transform:rotate(90deg)}',
      '.ps-panel{border-top:1px solid var(--line);padding:14px 16px 16px;display:grid;gap:12px}',
      '.ps-panel[hidden]{display:none}',
      '.ps-field{display:grid;gap:6px}',
      '.ps-field span{font-size:12px;font-weight:600;letter-spacing:.03em;color:var(--dim)}',
      '.ps-input{min-height:48px;width:100%;border:1px solid var(--line);border-radius:12px;background:var(--bg);padding:0 14px;color:var(--text);font:inherit;font-size:15px}',
      '.ps.look-light .ps-input{background:var(--raise)}',
      '.ps-input:focus{outline:2px solid var(--accent);outline-offset:1px}',
      '.ps-btn{min-height:48px;border:0;border-radius:12px;background:var(--accent);padding:0 16px;color:#111;font:inherit;font-size:15px;font-weight:700;cursor:pointer}',
      '.ps-btn:disabled{opacity:.55;cursor:default}',
      '.ps-btn.ps-ghost{background:none;border:1px solid var(--line);color:var(--text)}',
      '.ps-pair{display:flex;gap:10px}',
      '.ps-pair>button{flex:1}',
      '.ps-msg{margin:0;font-size:13px;line-height:1.45;color:var(--dim)}',
      '.ps-msg:empty{display:none}',
      '.ps-msg.ps-ok{color:var(--ok)}',
      '.ps-msg.ps-bad{color:var(--bad)}',
      '.ps-switch{position:relative;display:flex;height:32px;width:52px;flex:none;align-items:center;border:0;border-radius:999px;background:var(--line);padding:0;cursor:pointer;transition:background .18s}',
      '.ps-switch::after{content:"";position:absolute;left:3px;height:26px;width:26px;border-radius:50%;background:#fff;box-shadow:0 1px 3px rgba(0,0,0,.35);transition:transform .18s}',
      '.ps-switch[aria-checked="true"]{background:var(--accent)}',
      '.ps-switch[aria-checked="true"]::after{transform:translateX(20px)}',
      '.ps-row.ps-wrap{flex-wrap:wrap}',
      '.ps-seg{display:flex;flex:1 1 100%;gap:4px;margin-top:10px;border-radius:12px;background:var(--bg);padding:4px}',
      '.ps.look-light .ps-seg{background:var(--raise)}',
      '.ps-seg button{flex:1;min-height:34px;border:0;border-radius:9px;background:none;padding:0 12px;color:var(--dim);font:inherit;font-size:13px;font-weight:600;cursor:pointer}',
      '.ps-seg button[aria-pressed="true"]{background:var(--raise);color:var(--text)}',
      '.ps.look-light .ps-seg button[aria-pressed="true"]{background:#fff;box-shadow:0 1px 3px rgba(15,26,43,.16)}',
      '.ps-line{margin:0;padding:10px 4px 0;font-size:12px;line-height:1.5;color:var(--dim)}',
      '.ps-foot{padding:26px 0 0}',
      '.ps-foot .ps-btn{width:100%}',
      '@media (prefers-reduced-motion:reduce){.ps *{transition:none!important;animation:none!important}}',
    ].join('\n');
    document.head.appendChild(s);
  }

  // The account's own changes go to the users API with the session token, since
  // the API keeps no cookie. A server without the route says so in the page
  // rather than the page pretending the change was made.
  function accountCall(path, body) {
    return fetch(API + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        return { ok: r.ok, status: r.status, body: j };
      });
    }).catch(function () { return { ok: false, status: 0, body: {} }; });
  }

  function failureText(res, fallback) {
    var body = res.body || {};
    var said = body.message || body.detail || (body.error && (body.error.message || body.error)) || '';
    if (typeof said !== 'string') said = '';
    if (said) return said;
    return res.status === 0 ? 'No connection to the server.' : fallback;
  }

  // The page itself: the account at the top (the email that signs in and the game
  // accounts linked to it), the security and the app's own settings under it, and
  // one way back to the game.
  function profileInto(sheet) {
    profileStyle();
    var state = { avatar: avatarSaved(), prefs: readPrefs(), links: readJson(linksKey()), two: false };
    var page = el('div', 'ps');
    page.id = 'ag-profile';

    // The look is the page's own: the dark one, the light one, or the device's.
    function paintLook() {
      var light = state.prefs.look === 'light';
      if (state.prefs.look === 'auto' && window.matchMedia) {
        light = !window.matchMedia('(prefers-color-scheme: dark)').matches;
      }
      page.className = 'ps' + (light ? ' look-light' : '') + (state.prefs.motion ? '' : ' still');
    }

    function keepPrefs() {
      writeJson(PREF_KEY, state.prefs);
      paintLook();
    }

    // The tick a switch makes, built here rather than loaded as a file, and
    // silent while the sound setting is off.
    var ticker = null;

    function tick() {
      if (!state.prefs.sound) return;
      try {
        var Audio = window.AudioContext || window.webkitAudioContext;
        if (!Audio) return;
        if (!ticker) ticker = new Audio();
        if (ticker.state === 'suspended') ticker.resume();
        var at = ticker.currentTime;
        var osc = ticker.createOscillator();
        var gain = ticker.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(720, at);
        osc.frequency.exponentialRampToValueAtTime(1040, at + 0.06);
        gain.gain.setValueAtTime(0.0001, at);
        gain.gain.linearRampToValueAtTime(0.05, at + 0.008);
        gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.08);
        osc.connect(gain);
        gain.connect(ticker.destination);
        osc.start(at);
        osc.stop(at + 0.1);
      } catch (e) { /* a browser that blocks audio still changes the setting */ }
    }

    // ---- The pieces every row of the page is built from. ----
    function heading(title, tail) {
      var head = el('h2', 'ps-head');
      head.appendChild(el('span', '', title));
      if (tail) head.appendChild(el('b', '', tail));
      main.appendChild(head);
      var card = el('section', 'ps-card');
      card.setAttribute('aria-label', title);
      main.appendChild(card);
      return card;
    }

    function label(text, sub) {
      var box = el('span', 'ps-label', text);
      if (sub) box.appendChild(el('span', 'ps-sub', sub));
      return box;
    }

    function plain(text, sub) {
      var row = el('button', 'ps-row');
      row.type = 'button';
      row.appendChild(label(text, sub));
      return row;
    }

    function valued(text, sub) {
      var row = el('div', 'ps-row');
      row.appendChild(label(text, sub));
      var value = el('span', 'ps-value');
      row.appendChild(value);
      return { node: row, value: value };
    }

    // A row that opens its own panel under itself; the chevron turns with it.
    function opening(text, sub) {
      var row = plain(text, sub);
      var go = el('span', 'ps-go');
      go.innerHTML = icon('ChevronRight', 18);
      row.appendChild(go);
      var panel = el('div', 'ps-panel');
      panel.hidden = true;
      row.setAttribute('aria-expanded', 'false');
      row.onclick = function () { show(panel.hidden); };
      function show(open) {
        panel.hidden = !open;
        row.setAttribute('aria-expanded', open ? 'true' : 'false');
        go.className = 'ps-go' + (open ? ' ps-open' : '');
      }
      return { row: row, panel: panel, show: show };
    }

    function field(text, type, autofill) {
      var wrap = el('label', 'ps-field');
      wrap.appendChild(el('span', '', text));
      var input = el('input', 'ps-input');
      input.type = type || 'text';
      if (autofill) input.autocomplete = autofill;
      wrap.appendChild(input);
      return { wrap: wrap, input: input };
    }

    function note(text) {
      return el('p', 'ps-msg', text || '');
    }

    function say(to, text, tone) {
      to.textContent = text;
      to.className = 'ps-msg' + (tone ? ' ' + tone : '');
    }

    function toggle(on, change) {
      var b = el('button', 'ps-switch');
      b.type = 'button';
      b.setAttribute('role', 'switch');
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.onclick = function () {
        var next = b.getAttribute('aria-checked') !== 'true';
        b.setAttribute('aria-checked', next ? 'true' : 'false');
        change(next);
      };
      return b;
    }

    function switchRow(text, sub, on, change) {
      var row = el('div', 'ps-row');
      row.appendChild(label(text, sub));
      row.appendChild(toggle(on, change));
      return row;
    }

    // ---- The bar: the way out, the name of the page and that it is signed in. ----
    var bar = el('header', 'ps-bar');
    var barIn = el('div', 'ps-bar-in');
    var shut = el('button', 'ps-shut');
    shut.type = 'button';
    shut.setAttribute('aria-label', 'Close settings');
    shut.innerHTML = icon('Close', 20);
    shut.onclick = close;
    barIn.appendChild(shut);
    barIn.appendChild(el('h1', 'ps-title', 'Settings'));
    barIn.appendChild(el('span', 'ps-flag', 'Signed in'));
    bar.appendChild(barIn);
    page.appendChild(bar);

    var main = el('main', 'ps-main');
    page.appendChild(main);

    // ---- The account: its picture, its name and the address that signs in. ----
    var identity = el('section', 'ps-card ps-id');
    identity.setAttribute('aria-label', 'Your account');
    var face = el('button', 'ps-face');
    face.type = 'button';
    face.setAttribute('aria-label', 'Choose your picture');
    face.onclick = function () { picker.click(); };
    identity.appendChild(face);
    var who = el('div', 'ps-who');
    var name = el('p', 'ps-name');
    var mail = el('p', 'ps-mail');
    who.appendChild(name);
    who.appendChild(mail);
    identity.appendChild(who);
    main.appendChild(identity);

    // The file picker stays hidden: the picture button opens it.
    var picker = el('input', 'ps-file');
    picker.type = 'file';
    picker.accept = 'image/*';
    picker.onchange = function () {
      var file = picker.files && picker.files[0];
      if (!file) return;
      avatarPick(file, function (data) {
        if (!data) return;
        state.avatar = data;
        avatarKeep(data);
        paint();
      });
      picker.value = '';
    };
    main.appendChild(picker);

    var account = heading('Account');
    var emailRow = valued('Email address', 'The address you sign in with');
    account.appendChild(emailRow.node);
    var nameRow = valued('Player name', 'Shown on the hub and in the arena');
    account.appendChild(nameRow.node);
    var pictureRow = plain('Profile picture', 'A picture from this device');
    var pictureValue = el('span', 'ps-value');
    pictureRow.appendChild(pictureValue);
    pictureRow.onclick = function () { picker.click(); };
    account.appendChild(pictureRow);
    var signOut = plain('Sign out', 'Leave this account on this device');
    signOut.className = 'ps-row ps-danger';
    signOut.onclick = function () { save(null); close(); chip(); };
    account.appendChild(signOut);

    // ---- The game accounts linked to this one: a row for each game. ----
    var games = heading('Linked game accounts', GAME_ACCOUNTS.length + ' games');
    var gameRows = GAME_ACCOUNTS.map(function (game) {
      var entry = opening(game.name, game.by);
      var value = el('span', 'ps-value');
      entry.row.insertBefore(value, entry.row.lastChild);
      var tag = field('Player tag in ' + game.name, 'text', 'off');
      var link = el('button', 'ps-btn', 'Link account');
      var cut = el('button', 'ps-btn ps-ghost', 'Unlink');
      var pair = el('div', 'ps-pair');
      var message = note('');
      pair.appendChild(link);
      pair.appendChild(cut);
      entry.panel.appendChild(tag.wrap);
      entry.panel.appendChild(pair);
      entry.panel.appendChild(message);
      games.appendChild(entry.row);
      games.appendChild(entry.panel);

      link.onclick = function () {
        var handle = String(tag.input.value || '').trim();
        if (!handle) return say(message, 'Enter your player tag in ' + game.name + '.', 'ps-bad');
        state.links[game.id] = handle;
        writeJson(linksKey(), state.links);
        say(message, game.name + ' is linked on this device.', 'ps-ok');
        tick();
        paint();
      };
      cut.onclick = function () {
        delete state.links[game.id];
        writeJson(linksKey(), state.links);
        tag.input.value = '';
        say(message, 'The tag is removed from this device.', '');
        tick();
        paint();
      };
      return { id: game.id, value: value, link: link, cut: cut, field: tag.input };
    });
    main.appendChild(el('p', 'ps-line',
      'The tags stay on this device: the users API carries no game accounts yet.'));

    // ---- The security: the password and the two-step verification. ----
    var safety = heading('Security');

    var password = opening('Change password', 'A new password for this email');
    var was = field('Current password', 'password', 'current-password');
    var fresh = field('New password', 'password', 'new-password');
    var twice = field('Confirm new password', 'password', 'new-password');
    var passwordSave = el('button', 'ps-btn', 'Change password');
    var passwordMsg = note('');
    safety.appendChild(password.row);
    safety.appendChild(password.panel);
    password.panel.appendChild(was.wrap);
    password.panel.appendChild(fresh.wrap);
    password.panel.appendChild(twice.wrap);
    password.panel.appendChild(passwordSave);
    password.panel.appendChild(passwordMsg);

    passwordSave.onclick = function () {
      var now = String(was.input.value || '');
      var next = String(fresh.input.value || '');
      var again = String(twice.input.value || '');
      if (!now) return say(passwordMsg, 'Enter your current password.', 'ps-bad');
      if (next.length < 8) return say(passwordMsg, 'The new password needs at least 8 characters.', 'ps-bad');
      if (next !== again) return say(passwordMsg, 'The two new passwords are not the same.', 'ps-bad');
      passwordSave.disabled = true;
      say(passwordMsg, 'Saving…', '');
      accountCall('password', { token: token, current_password: now, new_password: next })
        .then(function (res) {
          passwordSave.disabled = false;
          if (res.ok) {
            was.input.value = '';
            fresh.input.value = '';
            twice.input.value = '';
            tick();
            return say(passwordMsg, 'Your password is changed.', 'ps-ok');
          }
          if (res.status === 401 || res.status === 403) {
            return say(passwordMsg, 'Your session has ended. Sign in again.', 'ps-bad');
          }
          if (res.status === 404 || res.status === 405 || res.status === 501) {
            return say(passwordMsg, 'This server does not change passwords yet.', 'ps-bad');
          }
          say(passwordMsg, failureText(res, 'The password was not changed.'), 'ps-bad');
        });
    };

    // The two-step verification: the code from the authenticator app confirms it.
    var twoRow = el('div', 'ps-row');
    var twoLabel = el('span', 'ps-label', 'Two-step verification');
    var twoSub = el('span', 'ps-sub', 'Off');
    twoLabel.appendChild(twoSub);
    twoRow.appendChild(twoLabel);
    var twoSwitch = toggle(false, function (on) {
      if (on) {
        twoPanel.hidden = false;
        twoCode.input.focus();
        return;
      }
      // A switch turned off before the code was confirmed only closes the form.
      if (!state.two) { twoPanel.hidden = true; return; }
      saveTwo(false);
    });
    twoRow.appendChild(twoSwitch);
    safety.appendChild(twoRow);

    var twoPanel = el('div', 'ps-panel');
    twoPanel.hidden = true;
    var twoCode = field('6-digit code from your app', 'text', 'one-time-code');
    twoCode.input.inputMode = 'numeric';
    twoCode.input.maxLength = 6;
    var twoSave = el('button', 'ps-btn', 'Turn on');
    var twoMsg = note('Open your authenticator app and enter the six digits it shows for Aigameria.');
    twoPanel.appendChild(twoCode.wrap);
    twoPanel.appendChild(twoSave);
    twoPanel.appendChild(twoMsg);
    safety.appendChild(twoPanel);

    function twoState(on) {
      twoSwitch.setAttribute('aria-checked', on ? 'true' : 'false');
      twoSub.textContent = on ? 'On' : 'Off';
    }

    function saveTwo(on) {
      var code = String(twoCode.input.value || '').replace(/\D/g, '');
      if (on && code.length !== 6) {
        twoState(false);
        return say(twoMsg, 'Enter the six digits your app shows.', 'ps-bad');
      }
      twoSave.disabled = true;
      say(twoMsg, 'Checking the code…', '');
      accountCall('verification', { token: token, enabled: on, code: code })
        .then(function (res) {
          twoSave.disabled = false;
          if (res.ok) {
            state.two = on;
            twoState(on);
            twoPanel.hidden = true;
            twoCode.input.value = '';
            tick();
            return say(twoMsg, on
              ? 'Two-step verification is on. Keep the recovery codes somewhere safe.'
              : 'Two-step verification is off.', 'ps-ok');
          }
          twoState(!on);
          if (res.status === 401 || res.status === 403) {
            return say(twoMsg, 'Your session has ended. Sign in again.', 'ps-bad');
          }
          if (res.status === 404 || res.status === 405 || res.status === 501) {
            return say(twoMsg, 'This server does not offer two-step verification yet.', 'ps-bad');
          }
          say(twoMsg, failureText(res, 'The code was not accepted.'), 'ps-bad');
        });
    }
    twoSave.onclick = function () { saveTwo(true); };

    // ---- The settings every app has, kept on this device. ----
    var app = heading('App settings', 'On this device');
    var lookRow = el('div', 'ps-row ps-wrap');
    lookRow.appendChild(label('Appearance', 'Dark, light or like the device'));
    var seg = el('div', 'ps-seg');
    var lookButtons = [['auto', 'Auto'], ['dark', 'Dark'], ['light', 'Light']].map(function (choice) {
      var b = el('button', '', choice[1]);
      b.type = 'button';
      b.onclick = function () {
        state.prefs.look = choice[0];
        keepPrefs();
        tick();
        paint();
      };
      seg.appendChild(b);
      return { id: choice[0], node: b };
    });
    lookRow.appendChild(seg);
    app.appendChild(lookRow);
    app.appendChild(switchRow('Sound', 'A tick when you change a setting',
      state.prefs.sound, function (on) {
        state.prefs.sound = on;
        keepPrefs();
        tick();
      }));
    app.appendChild(switchRow('Reduce motion', 'Still cards, nothing slides',
      state.prefs.motion, function (on) {
        state.prefs.motion = on;
        keepPrefs();
      }));

    var foot = el('div', 'ps-foot');
    var back = el('button', 'ps-btn ps-ghost', 'Back to the game');
    back.type = 'button';
    back.onclick = close;
    foot.appendChild(back);
    main.appendChild(foot);

    // Escape is the way out of a settings page, as it is out of the room.
    function keys(ev) {
      if (ev.key === 'Escape') { ev.preventDefault(); close(); }
    }
    profileKeys = keys;
    window.addEventListener('keydown', keys);

    function paint() {
      var long = String((user && user.display_name) || '').trim();
      var login = String((user && user.username) || '').trim();
      var short = login.split('@')[0];
      // A display name that is only the email would fill the card with an address,
      // so the part before the @ is what the page shows.
      if (long.indexOf('@') !== -1) long = long.split('@')[0];
      name.textContent = long || short || 'Player';
      mail.textContent = login || 'No address';
      emailRow.value.textContent = login || '—';
      nameRow.value.textContent = long || short || 'Player';
      pictureValue.textContent = state.avatar ? 'Change' : 'Choose';

      if (state.avatar) {
        var picture = face.querySelector('img');
        if (!picture) {
          picture = el('img');
          picture.alt = '';
          face.textContent = '';
          face.appendChild(picture);
        }
        if (picture.getAttribute('src') !== state.avatar) picture.setAttribute('src', state.avatar);
      } else {
        face.textContent = String(name.textContent).charAt(0).toUpperCase();
      }

      gameRows.forEach(function (row) {
        var tag = String(state.links[row.id] || '');
        row.value.textContent = tag || 'Not linked';
        row.value.className = 'ps-value' + (tag ? ' ps-linked' : '');
        row.cut.hidden = !tag;
        row.link.textContent = tag ? 'Update tag' : 'Link account';
        if (tag && !row.field.value) row.field.value = tag;
      });

      lookButtons.forEach(function (choice) {
        choice.node.setAttribute('aria-pressed', state.prefs.look === choice.id ? 'true' : 'false');
      });
    }

    state.two = !!(user && (user.two_step || user.two_factor));
    twoState(state.two);
    paintLook();
    paint();
    sheet.appendChild(page);
  }

  // The two lines under the card, as the arcade screen of the reference has them.
  function signature() {
    var foot = el('p', 'foot');
    foot.innerHTML = 'PRESS START TO CONNECT<br>\u00a9 1985-2026 RETRO AUTH INC.';
    return foot;
  }

  function open(nextMode) {
    close();
    mode = nextMode || 'in';
    look();
    // The level and the card are the whole page while the card is open, so the
    // hub behind them is hidden instead of showing through the transparent sheet.
    document.body.classList.add('ag-open');
    var crt = el('div');
    crt.id = 'ag-crt';
    document.body.appendChild(crt);
    // The level's own start jingle, once, the first time the card is opened.
    if (!opened) { opened = true; play('start'); }
    sheet = el('div');
    sheet.id = 'ag-wrap';

    // A signed-in player gets the account's settings page, which is its own
    // screen: the level, its record and the CRT stay away from it.
    if (mode === 'out') {
      sheet.className = 'ag-profile';
      if (crt.parentElement) crt.parentElement.removeChild(crt);
      profileInto(sheet);
      document.body.appendChild(sheet);
      return;
    }

    hud(sheet);
    game();

    var card = el('div');
    card.id = 'ag-card';
    card.appendChild(el('h1', 'title', 'Player authentication'));

    var status = el('div', 'status');
    var coins = el('span');
    coins.id = 'ag-coins';
    coins.appendChild(el('i'));
    coins.appendChild(document.createTextNode('COINS ×00'));
    var score = el('span', '', 'SCORE 000000');
    score.id = 'ag-score';
    status.appendChild(coins);
    status.appendChild(score);
    card.appendChild(status);

    var tabs = el('div', 'tabs');
    var loginTab = el('button', mode === 'in' ? 'on' : '', 'Login');
    loginTab.id = 'ag-tab-in';
    loginTab.type = 'button';
    loginTab.onclick = function () { open('in'); };
    var registerTab = el('button', mode === 'up' ? 'on' : '', 'Register');
    registerTab.id = 'ag-tab-up';
    registerTab.type = 'button';
    registerTab.onclick = function () { open('up'); };
    tabs.appendChild(loginTab);
    tabs.appendChild(registerTab);
    tabs.appendChild(el('span', 'star', '✦'));
    card.appendChild(tabs);

    var login = mode === 'in';
    var panel = el('div');
    panel.id = 'ag-panel';

    var form = el('form');
    var nameInput = null;
    if (!login) {
      nameInput = el('input');
      nameInput.type = 'text';
      nameInput.placeholder = 'Player one';
      nameInput.autocomplete = 'name';
      form.appendChild(field('Player name', '★', nameInput));
    }
    var emailInput = el('input');
    emailInput.type = 'email';
    emailInput.placeholder = 'Mario@world1.com';
    emailInput.autocomplete = 'email';
    emailInput.required = true;
    form.appendChild(field('Email', '✉', emailInput));

    var passInput = el('input');
    passInput.type = 'password';
    passInput.placeholder = '••••••••';
    passInput.autocomplete = login ? 'current-password' : 'new-password';
    passInput.required = true;
    form.appendChild(field('Password', '⚿', passInput));

    var confirmInput = null;
    if (!login) {
      confirmInput = el('input');
      confirmInput.type = 'password';
      confirmInput.placeholder = '••••••••';
      confirmInput.autocomplete = 'new-password';
      form.appendChild(field('Confirm', '⚿', confirmInput));
    }

    var err = el('p', 'err', '');
    form.appendChild(err);

    var actions = el('div', 'actions');
    var submit = el('button', 'submit', login ? 'Start game' : 'Create player');
    submit.type = 'submit';
    if (login) submit.appendChild(el('small', '', '(login)'));
    var help = el('button', 'help', '?');
    help.type = 'button';
    help.setAttribute('aria-label', 'help');
    actions.appendChild(submit);
    actions.appendChild(help);
    form.appendChild(actions);

    var keys = el('div', 'keys', '');
    keys.textContent = [
      '← → or A D: run',
      'space or ↑: jump',
      'play to collect coins',
      'online: your account signs in',
    ].join('\n');
    form.appendChild(keys);
    help.onclick = function () { keys.className = keys.className === 'keys on' ? 'keys' : 'keys on'; };

    form.appendChild(el('div', 'or', 'OR'));
    var google = el('button', 'google');
    google.type = 'button';
    google.appendChild(el('span'));
    google.appendChild(document.createTextNode('Continue with Google'));
    google.onclick = function () {
      show(err, 'Google sign-in is not connected on this site yet; use your email and password.');
    };
    form.appendChild(google);

    form.onsubmit = function (ev) {
      ev.preventDefault();
      show(err, '');
      var list = [nameInput, emailInput, passInput, confirmInput];
      for (var i = 0; i < list.length; i += 1) { if (list[i]) list[i].className = ''; }
      var mail = String(emailInput.value || '').trim();
      var pass = String(passInput.value || '');
      var full = nameInput ? String(nameInput.value || '').trim() : '';
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mail)) { emailInput.className = 'bad'; return show(err, 'Enter a valid email address.'); }
      if (pass.length < 8) { passInput.className = 'bad'; return show(err, 'The password needs at least 8 characters.'); }
      if (!login && full.length < 2) { nameInput.className = 'bad'; return show(err, 'Enter your player name.'); }
      if (!login && String(confirmInput.value || '') !== pass) { confirmInput.className = 'bad'; return show(err, 'The passwords do not match.'); }
      submit.disabled = true;
      fetch(API + 'register-or-session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: mail, password: pass, display_name: full }),
      })
        .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); })
        .then(function (res) {
          submit.disabled = false;
          if (res.status === 200 && res.body && res.body.success) { save(res.body.data); close(); chip(); return; }
          if (res.status === 401) {
            return show(err, login ? 'Wrong password for this account.' : 'This account already has a password. Sign in instead.');
          }
          show(err, (res.body && (res.body.detail || res.body.error)) || 'The account could not be opened.');
        })
        .catch(function () { submit.disabled = false; show(err, 'The server did not answer. Try again.'); });
    };

    panel.appendChild(form);
    card.appendChild(panel);

    var guest = el('button', 'guest', 'Continue as guest');
    guest.type = 'button';
    guest.onclick = close;
    card.appendChild(guest);
    card.appendChild(signature());

    sheet.appendChild(card);
    // The background is the level, so a tap on it jumps instead of closing the card.
    sheet.addEventListener('pointerdown', function (ev) {
      if (ev.target !== sheet) return;
      ev.preventDefault();
      if (gameApi && gameApi.press) gameApi.press('jump');
    });
    document.body.appendChild(sheet);
    var first = sheet.querySelector('input');
    if (first) first.focus();
  }

  // ---- GAME SUB: the live subtitle panel of the hub's bottom-right button. ----
  var subSheet = null, subLive = false, subBusy = false;
  var SUB_LIBRE = ['https://libretranslate.de', 'https://translate.argosopentech.com'];
  var SUB_LINGVA = ['https://lingva.ml', 'https://lingva.lunar.icu'];

  // The open-source engines are tried first, the free public service last; the
  // line under the result always says which one answered.
  function translateLine(text) {
    var jobs = [];
    var libre = { q: text, source: 'en', target: 'fa', format: 'text' };
    SUB_LIBRE.forEach(function (base) {
      jobs.push(fetch(base + '/translate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(libre) })
        .then(function (r) { if (!r.ok) throw new Error('status'); return r.json(); })
        .then(function (j) { if (!j.translatedText) throw new Error('empty'); return { text: j.translatedText, via: 'LibreTranslate · ' + base.replace(/^https?:\/\//, '') }; }));
    });
    SUB_LINGVA.forEach(function (base) {
      jobs.push(fetch(base + '/api/v1/en/fa/' + encodeURIComponent(text))
        .then(function (r) { if (!r.ok) throw new Error('status'); return r.json(); })
        .then(function (j) { if (!j.translation) throw new Error('empty'); return { text: j.translation, via: 'Lingva · ' + base.replace(/^https?:\/\//, '') }; }));
    });
    jobs.push(fetch('https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text) + '&langpair=en|fa')
      .then(function (r) { if (!r.ok) throw new Error('status'); return r.json(); })
      .then(function (j) {
        var t = j.responseData && j.responseData.translatedText;
        if (!t) throw new Error('empty');
        return { text: t, via: 'MyMemory · a free service, not open source' };
      }));
    return new Promise(function (resolve, reject) {
      var failed = 0, done = false;
      jobs.forEach(function (job) {
        job.then(function (result) { if (!done) { done = true; resolve(result); } })
          .catch(function () { failed += 1; if (!done && failed === jobs.length) reject(new Error('none')); });
      });
    });
  }

  function speak(text) {
    if (!window.speechSynthesis || !text) return false;
    var voice = null;
    var voices = window.speechSynthesis.getVoices();
    for (var i = 0; i < voices.length; i += 1) {
      if (voices[i].lang && voices[i].lang.toLowerCase().indexOf('fa') === 0) { voice = voices[i]; break; }
    }
    if (!voice) return false;
    var said = new SpeechSynthesisUtterance(text);
    said.voice = voice;
    said.lang = voice.lang;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(said);
    return true;
  }

  function subStyle() {
    if (document.getElementById('ag-sub-style')) return;
    var s = document.createElement('style');
    s.id = 'ag-sub-style';
    // The game sub sheet is the petrosub page's own design: a glass popup with a
    // scan-line hologram, pill buttons, and a soft blurred backdrop.
    s.textContent = [
      '#ag-sub{position:fixed;inset:0;z-index:120;display:flex;align-items:center;justify-content:center;padding:16px;background:rgba(3,6,18,.5);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);font-family:system-ui,"Vazirmatn",Tahoma,sans-serif;font-size:16px;color:#eef6ff}',
      '#ag-sub .subsheet{position:relative;display:flex;flex-direction:column;width:min(94vw,560px);max-height:88vh;max-height:88dvh;overflow:hidden;border:1px solid rgba(255,255,255,.28);border-radius:32px;background:linear-gradient(160deg,rgba(255,255,255,.18),rgba(255,255,255,.05));-webkit-backdrop-filter:blur(30px) saturate(180%);backdrop-filter:blur(30px) saturate(180%);box-shadow:inset 0 1px 0 rgba(255,255,255,.4),0 30px 90px rgba(0,0,0,.55);animation:agSheetIn .6s cubic-bezier(.2,.8,.2,1)}',
      '@keyframes agSheetIn{0%{opacity:0;transform:translateY(28px) scale(.96);filter:blur(10px)}60%{filter:blur(0)}100%{opacity:1;transform:none;filter:none}}',
      '#ag-sub .subsheet::after{content:"";position:absolute;inset:0;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(143,227,255,.06) 0 1px,transparent 1px 4px);animation:agScan 10s linear infinite}',
      '@keyframes agScan{from{background-position:0 0}to{background-position:0 120px}}',
      '#ag-sub .head{position:relative;z-index:1;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 22px}',
      '#ag-sub .body{position:relative;z-index:1;flex:1;min-height:0;overflow:auto;display:flex;flex-direction:column;align-items:center;gap:14px;padding:4px 22px 20px;text-align:start}',
      '#ag-sub .step{margin:0 0 2px;color:#8fe3ff;font-size:.85rem;letter-spacing:.06em;text-transform:uppercase}',
      '#ag-sub h2{margin:0;font-size:1.3rem;font-weight:700}',
      '#ag-sub .gb{position:relative;overflow:hidden;display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:52px;padding:12px 22px;border:1px solid rgba(255,255,255,.22);border-radius:999px;background:linear-gradient(145deg,rgba(255,255,255,.2),rgba(255,255,255,.05));color:#eef6ff;font:inherit;font-weight:600;letter-spacing:.02em;text-align:center;cursor:pointer;-webkit-backdrop-filter:blur(24px) saturate(180%);backdrop-filter:blur(24px) saturate(180%);box-shadow:inset 0 1px 0 rgba(255,255,255,.35),inset 0 -12px 24px rgba(255,255,255,.04),0 12px 32px rgba(0,0,0,.28);transition:transform .2s ease,border-color .2s ease,background .2s ease}',
      '#ag-sub .gb:hover{border-color:rgba(255,255,255,.38)}',
      '#ag-sub .gb:active{transform:scale(.97)}',
      '#ag-sub .gb:disabled{opacity:.45;cursor:default;transform:none}',
      '#ag-sub .gb.on{border-color:#8fe3ff;background:linear-gradient(145deg,rgba(143,227,255,.42),rgba(143,227,255,.08))}',
      '#ag-sub .gb.small{min-height:40px;padding:8px 16px;font-size:.92rem}',
      '#ag-sub .gb.primary{border-color:transparent;background:linear-gradient(145deg,#ffe6b3,#ffb35c);color:#1d1400;box-shadow:0 14px 36px rgba(255,180,90,.3)}',
      '#ag-sub .row{display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:10px;width:100%}',
      '#ag-sub .field{display:flex;flex-direction:column;gap:6px;width:100%;text-align:start}',
      '#ag-sub .field > span{color:#a9bddb;font-size:.9rem}',
      '#ag-sub .field input,#ag-sub .field textarea{width:100%;resize:vertical;min-height:48px;padding:10px 16px;border:1px solid rgba(255,255,255,.22);border-radius:18px;background:rgba(255,255,255,.07);color:#eef6ff;font:inherit;-webkit-backdrop-filter:blur(10px);backdrop-filter:blur(10px)}',
      '#ag-sub .field input:focus,#ag-sub .field textarea:focus{outline:3px solid rgba(143,227,255,.9);outline-offset:3px}',
      '#ag-sub .out{margin:0;width:100%;min-height:1.7em;font-size:1.2rem;line-height:1.7;text-align:start}',
      '#ag-sub .muted{margin:0;width:100%;color:#a9bddb;font-size:.88rem}',
      '#ag-sub .muted b{color:#8fe3ff;font-weight:600}',
      '#ag-sub .hintline{margin:0;width:100%;min-height:1.4em;color:#ffd28c;font-size:.92rem}',
      '#ag-subtitle{position:fixed;left:12px;right:12px;bottom:92px;z-index:119;display:none;padding:14px 18px;border:1px solid rgba(255,255,255,.28);border-radius:24px;background:linear-gradient(160deg,rgba(255,255,255,.18),rgba(255,255,255,.05));-webkit-backdrop-filter:blur(24px) saturate(180%);backdrop-filter:blur(24px) saturate(180%);color:#eef6ff;font-family:system-ui,"Vazirmatn",Tahoma,sans-serif;font-size:1.25rem;line-height:1.7;text-align:center;direction:rtl;box-shadow:inset 0 1px 0 rgba(255,255,255,.35),0 18px 48px rgba(0,0,0,.45)}',
      '#ag-subtitle.on{display:block}',
    ].join('\n');
    document.head.appendChild(s);
  }

  // ---- Hearing the game: the phone's microphone, or a relay on the network. ----
  var hear = null, micStream = null, recorder = null, relayTimer = null;
  var RELAY_KEY = 'aigameria.subrelay';

  function relayUrl() {
    try { return localStorage.getItem(RELAY_KEY) || ''; } catch (e) { return ''; }
  }

  function saveRelay(value) {
    try { localStorage.setItem(RELAY_KEY, value); } catch (e) { /* storage off: this visit only */ }
  }

  function showSubLine(text, via) {
    var out = document.getElementById('ag-sub-out');
    var viaEl = document.querySelector('#ag-sub .via');
    if (out) out.textContent = text || '';
    if (viaEl) viaEl.textContent = via || '';
    var line = document.getElementById('ag-subtitle');
    if (!line) {
      line = el('div');
      line.id = 'ag-subtitle';
      document.body.appendChild(line);
    }
    line.textContent = text || '';
    line.className = subLive && text ? 'on' : '';
  }

  // The browser's own speech recognition hears the room: continuous, final lines only.
  function startListen(onState, onNote, onHeard) {
    var Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!Recognition) {
      onNote('This browser has no speech recognition. Use your own relay instead.');
      return false;
    }
    hear = new Recognition();
    hear.lang = 'en-US';
    hear.continuous = true;
    hear.interimResults = false;
    hear.onstart = function () { onState('Mic: listening'); };
    hear.onerror = function (ev) { onNote('Microphone: ' + String((ev && ev.error) || 'an error') + '.'); };
    hear.onend = function () {
      if (!hear) return;
      try { hear.start(); } catch (e) { onState('Mic: paused'); }
    };
    hear.onresult = function (ev) {
      for (var i = ev.resultIndex; i < ev.results.length; i += 1) {
        if (!ev.results[i].isFinal) continue;
        var said = String(ev.results[i][0].transcript || '').trim();
        if (said) onHeard(said);
      }
    };
    try { hear.start(); } catch (e) { hear = null; onNote('The microphone did not start.'); return false; }
    return true;
  }

  function stopListen() {
    if (!hear) return;
    var current = hear;
    hear = null;
    try { current.stop(); } catch (e) { /* already stopped */ }
  }

  // A relay on your own network receives five-second audio chunks and answers
  // with the English line and its Persian subtitle; nothing is invented here.
  function startRelay(url, onState, onNote, onHeard) {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia || !window.MediaRecorder) {
      onNote('This browser cannot record audio for a relay.');
      return false;
    }
    navigator.mediaDevices.getUserMedia({ audio: true }).then(function (stream) {
      micStream = stream;
      var chunks = [];
      recorder = new MediaRecorder(stream);
      recorder.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };
      relayTimer = setInterval(function () {
        if (!recorder || recorder.state !== 'recording' || !chunks.length) return;
        var blob = new Blob(chunks, { type: 'audio/webm' });
        chunks = [];
        onState('Relay: sending a line…');
        fetch(url, { method: 'POST', headers: { 'content-type': 'audio/webm' }, body: blob })
          .then(function (r) { if (!r.ok) throw new Error('status'); return r.json(); })
          .then(function (j) {
            var persian = j.persian || j.text || '';
            if (!persian) throw new Error('empty');
            onHeard(j.english || '', persian, 'your relay · ' + url.replace(/^https?:\/\//, ''));
            onState('Relay: listening');
          })
          .catch(function () { onState('Relay: no answer from ' + url); });
      }, 5000);
      recorder.start();
      onState('Relay: listening');
    }).catch(function () {
      onNote('The microphone was refused, so the relay cannot hear the game.');
    });
    return true;
  }

  function stopRelay() {
    if (relayTimer) { clearInterval(relayTimer); relayTimer = null; }
    if (recorder) { try { recorder.stop(); } catch (e) { /* already stopped */ } recorder = null; }
    if (micStream) {
      micStream.getTracks().forEach(function (track) { track.stop(); });
      micStream = null;
    }
  }

  function closeSub() {
    if (subSheet && subSheet.parentElement) subSheet.parentElement.removeChild(subSheet);
    subSheet = null;
    stopListen();
    stopRelay();
    if (!subLive) {
      var line = document.getElementById('ag-subtitle');
      if (line) line.className = '';
    }
  }

  function openSub() {
    subStyle();
    closeSub();
    var sheet2 = el('div');
    sheet2.id = 'ag-sub';
    var panel = el('div', 'subsheet');

    var head = el('div', 'head');
    var headText = el('div');
    headText.appendChild(el('p', 'step', 'English to Persian'));
    headText.appendChild(el('h2', '', 'Game sub'));
    head.appendChild(headText);
    var closeBtn = el('button', 'gb small', 'Close');
    closeBtn.type = 'button';
    closeBtn.onclick = closeSub;
    head.appendChild(closeBtn);
    panel.appendChild(head);

    var body = el('div', 'body');
    var state = el('p', 'muted');
    state.innerHTML = 'English → Persian · subtitle overlay <b>' + (subLive ? 'live' : 'off') + '</b>';
    body.appendChild(state);

    var lineField = el('label', 'field');
    lineField.appendChild(el('span', '', 'A game line in English'));
    var input = el('textarea');
    input.id = 'ag-sub-in';
    input.placeholder = 'Reload before the wave hits.';
    input.rows = 2;
    lineField.appendChild(input);
    body.appendChild(lineField);

    var row = el('div', 'row');
    var run = el('button', 'gb primary small', 'Translate');
    run.id = 'ag-sub-run';
    run.type = 'button';
    var talk = el('button', 'gb small', 'Speak');
    talk.type = 'button';
    var live = el('button', 'gb small' + (subLive ? ' on' : ''), subLive ? 'Stop live' : 'Start live');
    live.type = 'button';
    row.appendChild(run);
    row.appendChild(talk);
    row.appendChild(live);
    body.appendChild(row);

    var out = el('p', 'out');
    out.id = 'ag-sub-out';
    out.dir = 'rtl';
    out.lang = 'fa';
    body.appendChild(out);
    var via = el('p', 'muted via');
    body.appendChild(via);
    var note = el('p', 'hintline note');
    body.appendChild(note);

    // Hearing the game: the phone's microphone, or a relay on your own network.
    var relayField = el('label', 'field');
    relayField.appendChild(el('span', '', 'Your relay (optional), which hears the game and answers with the line'));
    var relayInput = el('input');
    relayInput.type = 'url';
    relayInput.placeholder = 'https://your-relay.local/translate';
    relayInput.value = relayUrl();
    relayInput.autocomplete = 'off';
    relayField.appendChild(relayInput);
    body.appendChild(relayField);

    var row2 = el('div', 'row');
    var listen = el('button', 'gb small', 'Listen (mic)');
    listen.type = 'button';
    var relay = el('button', 'gb small', 'Relay');
    relay.type = 'button';
    row2.appendChild(listen);
    row2.appendChild(relay);
    body.appendChild(row2);

    var hearLine = el('p', 'muted', 'Hearing: off');
    body.appendChild(hearLine);

    panel.appendChild(body);

    function showLine(text, source) {
      showSubLine(text, source);
    }

    run.onclick = function () {
      var text = String(input.value || '').trim();
      if (!text) { note.textContent = 'Type the line the game says first.'; return; }
      if (subBusy) return;
      subBusy = true;
      run.disabled = true;
      note.textContent = '';
      via.textContent = 'Translating…';
      translateLine(text)
        .then(function (result) { showLine(result.text, result.via); })
        .catch(function () { note.textContent = 'No translation service answered just now. Try again, or set your own server.'; via.textContent = ''; })
        .then(function () { subBusy = false; run.disabled = false; });
    };

    talk.onclick = function () {
      if (!out.textContent) { note.textContent = 'Translate a line first.'; return; }
      if (!speak(out.textContent)) note.textContent = 'No Persian voice on this device, so nothing was read.';
      else note.textContent = '';
    };

    live.onclick = function () {
      subLive = !subLive;
      live.textContent = subLive ? 'Stop live' : 'Start live';
      live.className = 'gb small' + (subLive ? ' on' : '');
      state.innerHTML = 'English → Persian · subtitle overlay <b>' + (subLive ? 'live' : 'off') + '</b>';
      var line = document.getElementById('ag-subtitle');
      if (line) {
        line.textContent = out.textContent || '';
        line.className = subLive && out.textContent ? 'on' : '';
      }
    };

    function heard(said) {
      input.value = said;
      showSubLine('', 'Translating…');
      translateLine(said)
        .then(function (result) {
          showSubLine(result.text, result.via);
          if (subLive) speak(result.text);
        })
        .catch(function () { note.textContent = 'The line was heard, but no translation service answered.'; });
    }

    function heardRelay(english, persian, source) {
      if (english) input.value = english;
      showSubLine(persian, source);
      if (subLive) speak(persian);
    }

    listen.onclick = function () {
      if (hear) {
        stopListen();
        listen.className = 'gb small';
        hearLine.textContent = 'Mic: off';
        return;
      }
      note.textContent = '';
      var started = startListen(
        function (text) { hearLine.textContent = text; },
        function (text) {
          note.textContent = text;
          // A refused or broken microphone leaves the button off, not glowing.
          if (/^Microphone/.test(text)) {
            stopListen();
            listen.className = 'gb small';
            hearLine.textContent = 'Mic: off';
          }
        },
        heard
      );
      if (started) listen.className = 'gb small on';
    };

    relay.onclick = function () {
      if (relayTimer || recorder) {
        stopRelay();
        relay.className = 'gb small';
        hearLine.textContent = 'Relay: off';
        return;
      }
      var url = String(relayInput.value || '').trim();
      if (!url) {
        note.textContent = 'Set your relay address first: it receives audio and answers with the Persian line.';
        return;
      }
      saveRelay(url);
      note.textContent = '';
      var started = startRelay(
        url,
        function (text) { hearLine.textContent = text; },
        function (text) { note.textContent = text; },
        heardRelay
      );
      if (started) relay.className = 'gb small on';
    };

    input.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); run.onclick(); }
    });

    sheet2.appendChild(panel);
    sheet2.onclick = function (ev) { if (ev.target === sheet2) closeSub(); };
    document.body.appendChild(sheet2);
    subSheet = sheet2;
    input.focus();
  }

  // ---- The game room: a card in the hub opens the game it is, with all of it. ----
  // The hub draws the cards and leaves them unclickable, so a click on one is
  // caught here and the game's own record opens over the page.
  var roomSheet = null, roomKeys = null, roomGames = { list: [], byName: {}, byId: {} };

  function roomStyle() {
    if (document.getElementById('ag-room-style')) return;
    var s = document.createElement('style');
    s.id = 'ag-room-style';
    s.textContent = [
      '#ag-room{position:fixed;inset:0;z-index:130;display:flex;align-items:stretch;justify-content:center;padding:0;background:rgba(4,7,14,.72);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}',
      '#ag-room .roomsheet{position:relative;display:flex;height:100%;width:100%;flex-direction:column;overflow:hidden;border:0;background:linear-gradient(170deg,rgba(18,26,44,.96) 0%,rgba(9,13,24,.98) 100%);color:#f4f7ff;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;animation:agRise .22s ease-out}',
      '@keyframes agRise{from{transform:translateY(18px);opacity:.4}to{transform:translateY(0);opacity:1}}',
      '@media (prefers-reduced-motion:reduce){#ag-room .roomsheet{animation:none}}',
      '#ag-room .roombar{height:5px;flex:none;background:var(--accent,#00f2fe)}',
      '#ag-room .roomhead{display:flex;align-items:flex-start;gap:12px;padding:18px 18px 12px}',
      '#ag-room .roomtitle{margin:0;font-size:22px;line-height:1.2;letter-spacing:-.01em;font-weight:800}',
      '#ag-room .roomid{margin:4px 0 0;font:600 11px/1.4 ui-monospace,SFMono-Regular,monospace;color:#7d8aa4;letter-spacing:.06em;text-transform:uppercase}',
      '#ag-room .roomclose{margin-left:auto;flex:none;height:38px;width:38px;border-radius:999px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#dbe4f4;font:700 16px/1 system-ui,sans-serif;cursor:pointer}',
      '#ag-room .roomclose:hover{background:rgba(255,255,255,.12)}',
      '#ag-room .roomframe{display:block;flex:1;min-height:0;width:100%;border:0;background:#04070b}',
      '@media (min-width:720px){#ag-room{padding:18px}#ag-room .roomsheet{border-radius:20px;border:1px solid rgba(255,255,255,.14);box-shadow:0 24px 70px rgba(0,0,0,.65)}}',
    ].join('\n');
    document.head.appendChild(s);
  }

  // The games the hub searched come from the same list this reads once, so the
  // card's name is enough to open everything the game is.
  function roomLoad() {
    if (roomGames.list.length) return;
    fetch('/api/v1/games')
      .then(function (r) { return r.json(); })
      .then(function (body) {
        var list = (body && body.data && body.data.games) || [];
        roomGames.list = list;
        roomGames.byName = {};
        roomGames.byId = {};
        list.forEach(function (game) {
          roomGames.byName[String(game.name || '').trim().toLowerCase()] = game;
          roomGames.byId[String(game.game_id || '').trim().toLowerCase()] = game;
        });
      })
      .catch(function () { /* the room opens with the card's own text instead */ });
  }

  function roomClose() {
    if (roomSheet && roomSheet.parentElement) roomSheet.parentElement.removeChild(roomSheet);
    roomSheet = null;
    if (roomKeys) {
      document.removeEventListener('keydown', roomKeys);
      roomKeys = null;
    }
    document.body.style.overflow = '';
  }

  function roomOpen(name, gameId) {
    roomStyle();
    roomClose();
    var key = String(name || '').trim().toLowerCase();
    var wanted = String(gameId || '').trim().toLowerCase();
    var game = (wanted && roomGames.byId[wanted]) || roomGames.byName[key];
    if (!game) {
      roomLoad();
      game = { name: name, game_id: gameId || '', realm: '', genre: '', platforms: [], rating_label: '', rating_value: 0, accent_color: '#00f2fe' };
    }
    var accent = /^#[0-9a-f]{3,8}$/i.test(String(game.accent_color || '')) ? game.accent_color : '#00f2fe';
    var title = String(game.name || name || 'Game');
    var sheet2 = el('div');
    sheet2.id = 'ag-room';
    sheet2.setAttribute('role', 'dialog');
    sheet2.setAttribute('aria-modal', 'true');
    sheet2.setAttribute('aria-label', title + ' room');
    sheet2.style.setProperty('--accent', accent);
    var panel = el('div', 'roomsheet');
    panel.appendChild(el('div', 'roombar'));

    var head = el('div', 'roomhead');
    var titles = el('div');
    titles.appendChild(el('h2', 'roomtitle', title));
    if (game.game_id) titles.appendChild(el('p', 'roomid', String(game.game_id)));
    head.appendChild(titles);
    var closeBtn = el('button', 'roomclose', '\u2715');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.onclick = roomClose;
    head.appendChild(closeBtn);
    panel.appendChild(head);

    // The game is shown in the coaching room the room repository builds: the
    // room is one whole application of its own, so it is loaded here as it is
    // and keeps every panel, station and style it has.
    var frame = el('iframe', 'roomframe');
    frame.setAttribute('title', title + ' coaching room');
    frame.setAttribute('allow', 'autoplay; fullscreen; microphone; camera; clipboard-write; xr-spatial-tracking');
    frame.src = '/coach/?game=' + encodeURIComponent(String(game.game_id || '')) +
      '&name=' + encodeURIComponent(title) +
      '&accent=' + encodeURIComponent(accent);
    panel.appendChild(frame);

    sheet2.appendChild(panel);
    sheet2.onclick = function (ev) { if (ev.target === sheet2) roomClose(); };
    roomKeys = function (ev) { if (ev.key === 'Escape') roomClose(); };
    document.addEventListener('keydown', roomKeys);
    document.body.style.overflow = 'hidden';
    document.body.appendChild(sheet2);
    roomSheet = sheet2;
    closeBtn.focus();
  }

  // The hub's cards are drawn after the search, so one listener on the page is
  // what turns a click on any of them into the game's room. The same list also
  // holds coaching tips, and a tip is not a game, so it keeps its own click.
  function roomWatch() {
    document.addEventListener('click', function (ev) {
      if (!ev.target || !ev.target.closest) return;
      var card = ev.target.closest('.game-card, #cs-suggest button');
      if (!card || card.closest('#ag-room')) return;
      var head = card.querySelector('strong') || card.querySelector('.t-title') || card;
      var name = String(head.textContent || '').trim();
      if (!name) return;
      if (roomGames.list.length && !roomGames.byName[name.toLowerCase()]) return;
      ev.preventDefault();
      ev.stopPropagation();
      roomLoad();
      roomOpen(name);
    }, true);
  }

  function show(err, text) {
    err.textContent = text || '';
    err.className = text ? 'err on' : 'err';
  }

  function restore() {
    if (!token) { chip(); return; }
    fetch(API + 'session?token=' + encodeURIComponent(token))
      .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); })
      .then(function (res) {
        if (res.status === 200 && res.body && res.body.success) save({ token: token, profile: res.body.data && res.body.data.profile });
        else save(null);
        chip();
      })
      .catch(chip);
  }

  function gate(ev) {
    if (signedIn()) return;
    var t = ev.target && ev.target.closest
      ? ev.target.closest('[data-tab="social"],[data-tab="arena"],[href="/social/"],[href="/arena/"],[href="/social/chat/"]')
      : null;
    if (!t) return;
    ev.preventDefault();
    ev.stopPropagation();
    open('in');
  }

  function start() {
    css();
    load();
    favicon();
    roomStyle();
    roomWatch();
    roomLoad();
    window.agRoom = { open: roomOpen, close: roomClose, games: roomGames };
    document.addEventListener('click', gate, true);
    document.addEventListener('click', socialClick, true);
    document.addEventListener('click', profileClick, true);
    chip();
    renameHubButton();
    restore();
    setInterval(function () { chip(); renameHubButton(); }, 4000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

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

  // ---- The profile page: the Crash Profile shell of its own repository. ----
  // Cloned from pedrammokarrami/Aigameria-crash-profile at its latest commit
  // (3168851): the same header, island menu, 1:1 centre slot and controls dock,
  // with the same colours, gradients, shadows, labels and crate blips.
  var PROFILE = 'https://cdn.jsdelivr.net/gh/pedrammokarrami/Aigameria-crash-profile@31688517b8b464992d02ca31bc84f1e522ae7bd0';
  var SIDE_ITEMS = [
    { id: 'character', label: 'Character', slot: 'SLOT-01' },
    { id: 'traits', label: 'Traits', slot: 'SLOT-02' },
    { id: 'searches', label: 'Searches', slot: 'SLOT-03' },
    { id: 'inventory', label: 'Crates', slot: 'SLOT-04' },
    { id: 'save-slot', label: 'Save Slot', slot: 'SLOT-05' },
  ];

  var ICONS = {
    RotateCcw: '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
    ChevronRight: '<path d="m9 18 6-6-6-6"/>',
    Play: '<path d="M6 3l14 9-14 9V3z"/>',
    SkipForward: '<path d="M21 4v16"/><path d="m3 4 12 8-12 8z"/>',
    Volume2: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/>',
    VolumeX: '<path d="M11 5 6 9H2v6h4l5 4V5z"/><path d="m22 9-6 6"/><path d="m16 9 6 6"/>',
    ArrowUp: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
    ArrowDown: '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
  };

  function icon(name, size) {
    return '<svg viewBox="0 0 24 24" width="' + (size || 16) + '" height="' + (size || 16) +
      '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      ICONS[name] + '</svg>';
  }

  // The crate blips of the repository: a square wave for a move, a triangle for a
  // selection, and the same short ramps it plays, nothing else.
  var crateAudio = null;

  function crateBlip(enabled, pitch) {
    if (!enabled) return;
    try {
      var Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!crateAudio) crateAudio = new Ctx();
      if (crateAudio.state === 'suspended') crateAudio.resume();
      var ctx = crateAudio;
      var now = ctx.currentTime;
      var osc = ctx.createOscillator();
      var gain = ctx.createGain();
      osc.type = pitch === 'select' ? 'triangle' : 'square';
      if (pitch === 'nav') {
        osc.frequency.setValueAtTime(340, now);
        osc.frequency.exponentialRampToValueAtTime(520, now + 0.055);
      } else if (pitch === 'select') {
        osc.frequency.setValueAtTime(440, now);
        osc.frequency.exponentialRampToValueAtTime(760, now + 0.09);
      } else {
        osc.frequency.setValueAtTime(480, now);
        osc.frequency.exponentialRampToValueAtTime(240, now + 0.08);
      }
      gain.gain.setValueAtTime(0.05, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now);
      osc.stop(now + 0.1);
    } catch (e) { /* a browser that blocks audio still moves the menu */ }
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
      '#ag-wrap.ag-profile{bottom:0;padding:0;display:block;overflow:auto;background:#071324}',
      '.cp{position:relative;min-height:100vh;display:flex;flex-direction:column;background:#071324;color:#fff8ea;font-family:"Fredoka",ui-sans-serif,system-ui,sans-serif;-webkit-font-smoothing:antialiased}',
      '.cp-backdrop{position:fixed;inset:0;z-index:0;overflow:hidden;pointer-events:none}',
      '.cp-backdrop img{width:100%;height:100%;object-fit:cover;opacity:.55}',
      '.cp-scrim{position:absolute;inset:0;background:linear-gradient(180deg,rgba(7,19,36,.75) 0%,rgba(7,19,36,.6) 50%,rgba(5,14,28,.9) 100%)}',
      '.cp-title-shadow{text-shadow:0 3px 0 #2d1203,-1.5px -1.5px 0 #2d1203,1.5px -1.5px 0 #2d1203,-1.5px 1.5px 0 #2d1203,1.5px 1.5px 0 #2d1203,0 6px 14px rgba(0,0,0,.55)}',
      '.cp-label-shadow{text-shadow:0 2px 0 #240f04,-1px -1px 0 #240f04,1px -1px 0 #240f04,-1px 1px 0 #240f04,1px 1px 0 #240f04}',
      '.cp-display{font-family:"Titan One","Fredoka",ui-sans-serif,system-ui,sans-serif;font-weight:400}',
      '.cp-mono{font-family:"JetBrains Mono",ui-monospace,monospace;font-weight:600}',
      '.cp-wood{background:linear-gradient(180deg,#5e3114 0%,#42200b 52%,#2e1506 100%);border:2px solid #c97a2b;box-shadow:inset 0 2px 0 rgba(255,222,138,.32),inset 0 -4px 0 rgba(26,10,2,.78),0 12px 28px -8px rgba(0,0,0,.78)}',
      '.cp-ocean{background:linear-gradient(180deg,rgba(11,33,64,.92) 0%,rgba(7,20,40,.96) 100%);border:2px solid rgba(255,184,28,.48);box-shadow:inset 0 1px 0 rgba(125,211,252,.2),0 16px 36px -12px rgba(0,0,0,.8)}',
      '.cp-btn-orange{background:linear-gradient(180deg,#ff9d1c 0%,#ff6b00 55%,#d94800 100%);border:2px solid #ffd452;box-shadow:inset 0 2px 0 rgba(255,248,210,.48),inset 0 -3px 0 rgba(110,32,0,.72),0 6px 0 #421802,0 10px 20px rgba(0,0,0,.45);color:#fffdf5}',
      '.cp-btn-orange:hover{background:linear-gradient(180deg,#ffb038 0%,#ff7a14 55%,#e65100 100%)}',
      '.cp-btn-orange:active{transform:translateY(3px);box-shadow:inset 0 2px 0 rgba(255,248,210,.35),0 3px 0 #421802,0 4px 10px rgba(0,0,0,.45)}',
      '.cp-btn-wood{background:linear-gradient(180deg,#733d19 0%,#52280e 58%,#3a1a07 100%);border:2px solid #b8732a;box-shadow:inset 0 2px 0 rgba(255,216,138,.25),inset 0 -3px 0 rgba(24,9,2,.75),0 5px 0 #230d02,0 8px 16px rgba(0,0,0,.45);color:#ffe8ba}',
      '.cp-btn-wood:hover{background:linear-gradient(180deg,#864920 0%,#633213 58%,#47210a 100%);border-color:#ffbe3b;color:#fff}',
      '.cp-btn-wood:active{transform:translateY(3px);box-shadow:inset 0 1px 0 rgba(255,216,138,.2),0 2px 0 #230d02}',
      '.cp-nudge{animation:cpNudge 1.1s ease-in-out infinite}',
      '@keyframes cpNudge{0%,100%{transform:translateX(0)}50%{transform:translateX(4px)}}',
      '@media (prefers-reduced-motion:reduce){.cp-nudge{animation:none}}',
      '.cp-header{position:sticky;top:0;z-index:40;border-bottom:2px solid rgba(201,122,43,.7);background:rgba(8,23,43,.92);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px)}',
      '.cp-header-in{margin:0 auto;display:flex;max-width:1440px;align-items:center;gap:12px;padding:12px 16px}',
      '.cp-wordmark{display:none;font-size:20px;letter-spacing:.025em;color:#ffb81c;white-space:nowrap;text-decoration:none;flex:none}',
      '.cp-player{display:flex;align-items:center;gap:10px;min-width:0;flex:1}',
      '.cp-avatar{display:flex;height:44px;width:44px;flex:none;align-items:center;justify-content:center;overflow:hidden;border-radius:999px;border:2px solid #ffd452;padding:0;background:#0c2342;color:#ffd452;font-family:"Titan One","Fredoka",sans-serif;font-size:18px;cursor:pointer;box-shadow:0 4px 0 #3b1804,inset 0 0 12px rgba(0,0,0,.6)}',
      '.cp-avatar:hover{border-color:#fff3a8}',
      '.cp-avatar.cp-has{border-color:#ffb81c;background:#061325}',
      '.cp-avatar img{display:block;width:100%;height:100%;object-fit:cover}',
      '.cp-who{display:flex;flex-direction:column;min-width:0}',
      '.cp-name{max-width:36vw;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:15px;letter-spacing:.025em;color:#fff8ea}',
      '.cp-handle{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:11px;color:#7dd3fc}',
      '.cp-exit{display:inline-flex;min-height:40px;flex:none;align-items:center;border-radius:12px;padding:6px 14px;font-size:14px;letter-spacing:.025em;white-space:nowrap;cursor:pointer;font-family:inherit}',
      '.cp-file{display:none}',
      '.cp-main{position:relative;z-index:10;margin:0 auto;display:flex;width:100%;max-width:1440px;flex:1;flex-direction:column;justify-content:center;padding:20px 16px}',
      '.cp-grid{display:grid;grid-template-columns:minmax(0,1fr);align-items:center;gap:24px}',
      '.cp-left{order:2}.cp-center{order:1}.cp-right{order:3}',
      '.cp-panel{border-radius:16px;padding:16px}',
      '.cp-panel-head{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid rgba(201,122,43,.45);padding-bottom:10px;margin-bottom:12px}',
      '.cp-panel-head h2{margin:0;font-size:18px;letter-spacing:.025em;color:#ffd452;font-family:"Titan One","Fredoka",sans-serif;font-weight:400}',
      '.cp-count{font-size:11px;color:rgba(255,230,167,.8)}',
      '.cp-items{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}',
      '.cp-item{display:flex;min-height:48px;width:100%;align-items:center;justify-content:space-between;gap:8px;border-radius:12px;padding:10px 14px;text-align:left;cursor:pointer;font-family:inherit}',
      '.cp-item[aria-pressed="true"]{transform:scale(1.02);color:#fffdf5}',
      '.cp-item .cp-item-main{display:flex;align-items:center;gap:8px;min-width:0}',
      '.cp-item .cp-item-label{font-family:"Titan One","Fredoka",sans-serif;font-size:16px;letter-spacing:.025em;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.cp-item .cp-item-tag{font-size:11px;color:rgba(255,243,214,.75);flex:none;display:none}',
      '.cp-item[aria-pressed="true"] .cp-chevron{color:#fff8d6}',
      '.cp-chevron{flex:none;color:#d98c3f}',
      '.cp-item:hover .cp-chevron{color:#ffd452}',
      '.cp-slot-wrap{display:flex;width:100%;align-items:center;justify-content:center}',
      '.cp-slot{position:relative;aspect-ratio:1/1;width:100%;max-width:320px;border-radius:16px;padding:10px;border:2px solid #ffd452;background:linear-gradient(180deg,#d6852f 0%,#8b4718 52%,#522408 100%);box-shadow:0 18px 48px -10px rgba(0,0,0,.85),inset 0 2px 0 rgba(255,244,196,.45);transition:transform .15s}',
      '.cp-slot.cp-flash{transform:scale(1.015)}',
      '.cp-brace{position:absolute;height:12px;width:12px;border-radius:2px;border:2px solid #3b1804;background:#ffb81c;pointer-events:none}',
      '.cp-inner{position:relative;display:flex;height:100%;width:100%;flex-direction:column;align-items:center;justify-content:center;overflow:hidden;border-radius:12px;border:2px solid #2a1204;background:#061325;box-shadow:inset 0 0 32px rgba(0,0,0,.75)}',
      '.cp-guide{position:absolute;inset:16px;border-radius:8px;border:1px dashed rgba(56,189,248,.3);pointer-events:none}',
      '.cp-markers{position:absolute;top:16px;left:16px;right:16px;display:flex;align-items:center;justify-content:space-between;font-size:11px;color:rgba(125,211,252,.8)}',
      '.cp-stage{position:relative;z-index:10;display:flex;flex-direction:column;align-items:center;padding:0 24px;text-align:center}',
      '.cp-question{display:flex;height:56px;width:56px;align-items:center;justify-content:center;border-radius:12px;border:2px solid rgba(255,184,28,.55);background:#0c2342;margin-bottom:12px;font-family:"Titan One","Fredoka",sans-serif;font-size:24px;color:#ffd452}',
      '.cp-stage h3{margin:0;font-size:20px;letter-spacing:.025em;color:#fff8ea;font-family:"Titan One","Fredoka",sans-serif;font-weight:400}',
      '.cp-stage .cp-target{margin:6px 0 0;font-size:14px;font-weight:500;color:#7dd3fc}',
      '.cp-stage .cp-reserved{margin:12px 0 0;font-size:11px;color:#94a3b8}',
      '.cp-dock{border-radius:16px;padding:16px}',
      '.cp-dock-head{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid rgba(255,184,28,.25);padding-bottom:10px;margin-bottom:16px}',
      '.cp-dock-head .cp-dock-title{font-size:18px;letter-spacing:.025em;color:#ffd452;font-family:"Titan One","Fredoka",sans-serif}',
      '.cp-dock-head .cp-slot-code{font-size:12px;color:#7dd3fc}',
      '.cp-actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}',
      '.cp-action{display:flex;min-height:48px;align-items:center;justify-content:center;gap:8px;border-radius:12px;padding:10px 16px;font-size:16px;letter-spacing:.025em;cursor:pointer;font-family:"Titan One","Fredoka",sans-serif}',
      '.cp-steps{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:12px}',
      '.cp-step{display:flex;min-height:48px;align-items:center;justify-content:center;border-radius:12px;cursor:pointer}',
      '.cp-readout{margin-top:16px;border-radius:12px;border:1px solid rgba(201,122,43,.4);background:rgba(6,18,34,.85);padding:10px 14px;text-align:center}',
      '.cp-readout p{margin:0}',
      '.cp-readout .cp-readout-label{font-size:11px;text-transform:uppercase;letter-spacing:.08em;color:#94a3b8}',
      '.cp-readout .cp-readout-value{margin-top:2px;font-size:14px;letter-spacing:.025em;color:#ffd452;font-family:"Titan One","Fredoka",sans-serif}',
      '.cp-foot{position:relative;z-index:10;display:flex;flex-wrap:wrap;gap:12px;justify-content:center;padding:0 16px 28px}',
      '.cp-foot button{min-height:44px;border-radius:12px;padding:8px 18px;font-size:14px;letter-spacing:.025em;cursor:pointer;font-family:"Titan One","Fredoka",sans-serif}',
      '@media (min-width:640px){.cp-header-in{padding:12px 24px}.cp-main{padding:20px 24px}.cp-wordmark{font-size:24px}.cp-items{grid-template-columns:repeat(3,minmax(0,1fr))}.cp-slot{max-width:390px}.cp-slot{padding:12px}.cp-stage h3{font-size:24px}.cp-panel,.cp-dock{padding:20px}}',
      '@media (min-width:480px){.cp-wordmark{display:block}}',
      '@media (min-width:1024px){.cp-grid{grid-template-columns:repeat(12,minmax(0,1fr));gap:32px}.cp-main{padding:32px 24px}.cp-left{order:1;grid-column:span 3}.cp-center{order:2;grid-column:span 6}.cp-right{order:3;grid-column:span 3}.cp-items{grid-template-columns:minmax(0,1fr)}.cp-actions{grid-template-columns:minmax(0,1fr)}.cp-slot{max-width:440px}}',
      '@media (min-width:1280px){.cp-item .cp-item-tag{display:inline}}',
    ].join('\n');
    document.head.appendChild(s);
  }

  function crashFonts() {
    if (document.getElementById('ag-crash-fonts')) return;
    var link = document.createElement('link');
    link.id = 'ag-crash-fonts';
    link.rel = 'stylesheet';
    link.href = 'https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=JetBrains+Mono:wght@500;600&family=Titan+One&display=swap';
    document.head.appendChild(link);
  }

  // The page itself: header, island menu, the 1:1 centre slot and the controls
  // dock, with the repository's own state (tab, menu item, sound, flash).
  function profileInto(sheet) {
    profileStyle();
    crashFonts();
    var state = { item: 'character', sound: true, flash: false, avatar: avatarSaved() };
    var page = el('div', 'cp');
    page.id = 'ag-profile';

    var backdrop = el('div', 'cp-backdrop');
    backdrop.setAttribute('aria-hidden', 'true');
    var shot = el('img');
    shot.src = PROFILE + '/src/assets/images/crash1_island_backdrop_1796253501582.jpg';
    shot.alt = '';
    shot.referrerPolicy = 'no-referrer';
    shot.onerror = function () { if (shot.parentElement) shot.parentElement.removeChild(shot); };
    backdrop.appendChild(shot);
    backdrop.appendChild(el('div', 'cp-scrim'));
    page.appendChild(backdrop);

    function summary() {
      var side = SIDE_ITEMS.filter(function (s) { return s.id === state.item; })[0] || SIDE_ITEMS[0];
      return { slot: side.slot, label: side.label };
    }

    function select() {
      state.flash = true;
      crateBlip(state.sound, 'select');
      paint();
      setTimeout(function () { state.flash = false; paint(); }, 180);
    }

    // ---- The header: the wordmark, the player and the way out. ----
    var header = el('header', 'cp-header');
    var headIn = el('div', 'cp-header-in');
    var wordmark = el('a', 'cp-wordmark cp-display cp-title-shadow', 'Crash Profile');
    wordmark.href = '#top';
    wordmark.onclick = function (ev) { ev.preventDefault(); };
    headIn.appendChild(wordmark);

    // Who is playing: their own picture, their name, and the way out.
    var player = el('div', 'cp-player');
    var avatar = el('button', 'cp-avatar');
    avatar.type = 'button';
    avatar.setAttribute('aria-label', 'Choose your avatar picture');
    avatar.onclick = function () { picker.click(); };
    var who = el('div', 'cp-who');
    var name = el('span', 'cp-name cp-display cp-label-shadow', '');
    var handle = el('span', 'cp-handle cp-mono', '');
    who.appendChild(name);
    who.appendChild(handle);
    player.appendChild(avatar);
    player.appendChild(who);
    headIn.appendChild(player);

    var exit = el('button', 'cp-exit cp-btn-orange cp-display cp-label-shadow', 'Exit Account');
    exit.type = 'button';
    exit.onclick = function () { save(null); close(); chip(); };
    headIn.appendChild(exit);

    header.appendChild(headIn);
    page.appendChild(header);

    // The file picker stays hidden: the avatar button opens it.
    var picker = el('input', 'cp-file');
    picker.type = 'file';
    picker.accept = 'image/*';
    picker.onchange = function () {
      var file = picker.files && picker.files[0];
      if (!file) return;
      avatarPick(file, function (data) {
        if (!data) return;
        state.avatar = data;
        avatarKeep(data);
        crateBlip(state.sound, 'select');
        paint();
      });
      picker.value = '';
    };
    page.appendChild(picker);

    // ---- The page: the three zones of the shell. ----
    var main = el('main', 'cp-main');

    var grid = el('div', 'cp-grid');

    var left = el('div', 'cp-left');
    var list = el('section', 'cp-panel cp-wood');
    list.setAttribute('aria-label', 'Island menu items');
    var listHead = el('div', 'cp-panel-head');
    listHead.appendChild(el('h2', 'cp-label-shadow', 'Island Menu'));
    var count = el('span', 'cp-count cp-mono', '1/5');
    listHead.appendChild(count);
    list.appendChild(listHead);
    var items = el('div', 'cp-items');
    var itemButtons = SIDE_ITEMS.map(function (item) {
      var b = el('button', 'cp-item cp-label-shadow');
      b.type = 'button';
      var line = el('span', 'cp-item-main');
      var chevron = el('span', 'cp-chevron');
      chevron.innerHTML = icon('ChevronRight', 20);
      line.appendChild(chevron);
      line.appendChild(el('span', 'cp-item-label', item.label));
      b.appendChild(line);
      b.appendChild(el('span', 'cp-item-tag cp-mono', item.slot));
      b.onclick = function () {
        state.item = item.id;
        crateBlip(state.sound, 'nav');
        paint();
      };
      items.appendChild(b);
      return { id: item.id, node: b, chevron: chevron };
    });
    list.appendChild(items);
    left.appendChild(list);
    grid.appendChild(left);

    var center = el('div', 'cp-center');
    var slotWrap = el('div', 'cp-slot-wrap');
    var slot = el('div', 'cp-slot');
    slot.id = 'center-square-slot';
    slot.setAttribute('data-slot-code', 'SLOT-01');
    [
      { top: '6px', left: '6px' }, { top: '6px', right: '6px' },
      { bottom: '6px', left: '6px' }, { bottom: '6px', right: '6px' },
    ].forEach(function (at) {
      var brace = el('span', 'cp-brace');
      brace.setAttribute('aria-hidden', 'true');
      Object.keys(at).forEach(function (side) { brace.style[side] = at[side]; });
      slot.appendChild(brace);
    });
    var inner = el('div', 'cp-inner');
    var guide = el('div', 'cp-guide');
    guide.setAttribute('aria-hidden', 'true');
    inner.appendChild(guide);
    var markers = el('div', 'cp-markers cp-mono');
    var slotCode = el('span', '', 'SLOT-01');
    markers.appendChild(slotCode);
    markers.appendChild(el('span', '', '1 : 1 SQUARE'));
    inner.appendChild(markers);
    var stage = el('div', 'cp-stage');
    stage.appendChild(el('div', 'cp-question cp-label-shadow', '?'));
    stage.appendChild(el('h3', 'cp-label-shadow', 'Center Stage'));
    var target = el('p', 'cp-target');
    stage.appendChild(target);
    stage.appendChild(el('p', 'cp-reserved cp-mono', 'Reserved 1:1 Slot'));
    inner.appendChild(stage);
    slot.appendChild(inner);
    slotWrap.appendChild(slot);
    center.appendChild(slotWrap);
    grid.appendChild(center);

    var right = el('div', 'cp-right');
    var dock = el('aside', 'cp-dock cp-ocean');
    dock.setAttribute('aria-label', 'Menu controls');
    var dockHead = el('div', 'cp-dock-head');
    dockHead.appendChild(el('span', 'cp-dock-title cp-label-shadow', 'Controls'));
    var dockCode = el('span', 'cp-slot-code cp-mono', 'SLOT-01');
    dockHead.appendChild(dockCode);
    dock.appendChild(dockHead);

    var actions = el('div', 'cp-actions');
    var play = el('button', 'cp-action cp-btn-orange cp-label-shadow');
    play.type = 'button';
    play.innerHTML = icon('Play', 16) + '<span>Select</span>';
    play.onclick = select;
    actions.appendChild(play);

    var next = el('button', 'cp-action cp-btn-wood cp-label-shadow');
    next.type = 'button';
    next.innerHTML = icon('SkipForward', 16) + '<span>Next</span>';
    next.onclick = function () { step(1); };
    actions.appendChild(next);

    var soundBtn = el('button', 'cp-action cp-btn-wood cp-label-shadow');
    soundBtn.type = 'button';
    soundBtn.onclick = function () {
      state.sound = !state.sound;
      if (state.sound) crateBlip(true, 'select');
      paint();
    };
    actions.appendChild(soundBtn);
    dock.appendChild(actions);

    var steps = el('div', 'cp-steps');
    var up = el('button', 'cp-step cp-btn-wood');
    up.type = 'button';
    up.setAttribute('aria-label', 'Previous menu item');
    up.innerHTML = icon('ArrowUp', 20);
    up.onclick = function () { step(-1); };
    var down = el('button', 'cp-step cp-btn-wood');
    down.type = 'button';
    down.setAttribute('aria-label', 'Next menu item');
    down.innerHTML = icon('ArrowDown', 20);
    down.onclick = function () { step(1); };
    steps.appendChild(up);
    steps.appendChild(down);
    dock.appendChild(steps);

    var readout = el('div', 'cp-readout');
    readout.appendChild(el('p', 'cp-readout-label cp-mono', 'Active Target'));
    var readoutValue = el('p', 'cp-readout-value cp-label-shadow', 'Profile · Character');
    readout.appendChild(readoutValue);
    dock.appendChild(readout);

    right.appendChild(dock);
    grid.appendChild(right);
    main.appendChild(grid);
    page.appendChild(main);

    // The account's own way back to the game, in the same crate style.
    var foot = el('div', 'cp-foot');
    var back = el('button', 'cp-btn-wood cp-label-shadow', 'Back to the game');
    back.type = 'button';
    back.onclick = close;
    foot.appendChild(back);
    page.appendChild(foot);

    function step(delta) {
      var ids = SIDE_ITEMS.map(function (s) { return s.id; });
      var at = ids.indexOf(state.item);
      if (at === -1) at = 0;
      state.item = ids[(at + delta + ids.length) % ids.length];
      crateBlip(state.sound, 'nav');
      paint();
    }

    function paint() {
      var info = summary();
      var active = 0;
      itemButtons.forEach(function (entry, index) {
        var on = entry.id === state.item;
        if (on) active = index;
        entry.node.setAttribute('aria-pressed', on ? 'true' : 'false');
        entry.node.className = 'cp-item cp-label-shadow ' + (on ? 'cp-btn-orange' : 'cp-btn-wood');
        entry.chevron.className = 'cp-chevron' + (on ? ' cp-nudge' : '');
      });
      count.textContent = (active + 1) + '/' + SIDE_ITEMS.length;
      slotCode.textContent = info.slot;
      slot.setAttribute('data-slot-code', info.slot);
      slot.className = state.flash ? 'cp-slot cp-flash' : 'cp-slot';
      target.textContent = info.label;
      dockCode.textContent = info.slot;
      readoutValue.textContent = info.label;

      // Who is playing: their name, their handle and their own picture.
      var long = String((user && (user.display_name || '')) || '').trim();
      var login = String((user && user.username) || '').trim();
      var short = login.split('@')[0];
      // A display name that is only the email would fill the bar with an address,
      // so the part before the @ is what the header shows.
      if (long.indexOf('@') !== -1) long = long.split('@')[0];
      name.textContent = long || short || 'Player';
      handle.textContent = '@' + (short || 'player');
      if (state.avatar) {
        var picture = avatar.querySelector('img');
        if (!picture) {
          picture = el('img');
          picture.alt = '';
          avatar.textContent = '';
          avatar.appendChild(picture);
        }
        if (picture.getAttribute('src') !== state.avatar) picture.setAttribute('src', state.avatar);
        avatar.className = 'cp-avatar cp-has';
      } else {
        avatar.className = 'cp-avatar';
        avatar.textContent = String(name.textContent).charAt(0).toUpperCase();
      }

      soundBtn.innerHTML = icon(state.sound ? 'Volume2' : 'VolumeX', 16) +
        '<span>' + (state.sound ? 'Sound On' : 'Sound Off') + '</span>';
      soundBtn.setAttribute('aria-pressed', state.sound ? 'true' : 'false');
    }

    // The console keys of the repository: the arrows step, Enter selects.
    function keys(ev) {
      if (ev.key === 'ArrowUp') { ev.preventDefault(); step(-1); }
      else if (ev.key === 'ArrowDown') { ev.preventDefault(); step(1); }
      else if (ev.key === 'Enter' && document.activeElement === document.body) { ev.preventDefault(); select(); }
    }
    profileKeys = keys;
    window.addEventListener('keydown', keys);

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

    // A signed-in player gets the profile page of the Crash Profile repository:
    // it is the whole screen, so the level, its record and the CRT stay away.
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
  var roomSheet = null, roomKeys = null, roomGames = { list: [], byName: {} };

  function roomStyle() {
    if (document.getElementById('ag-room-style')) return;
    var s = document.createElement('style');
    s.id = 'ag-room-style';
    s.textContent = [
      '#ag-room{position:fixed;inset:0;z-index:130;display:flex;align-items:flex-end;justify-content:center;padding:0;background:rgba(4,7,14,.66);backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px)}',
      '#ag-room .roomsheet{position:relative;display:flex;max-height:88vh;width:100%;flex-direction:column;overflow:hidden;border-radius:26px 26px 0 0;border:1px solid rgba(255,255,255,.14);border-bottom:0;background:linear-gradient(170deg,rgba(18,26,44,.96) 0%,rgba(9,13,24,.98) 100%);color:#f4f7ff;font-family:system-ui,-apple-system,"Segoe UI",sans-serif;box-shadow:0 -18px 60px rgba(0,0,0,.6);animation:agRise .22s ease-out}',
      '@keyframes agRise{from{transform:translateY(18px);opacity:.4}to{transform:translateY(0);opacity:1}}',
      '@media (prefers-reduced-motion:reduce){#ag-room .roomsheet{animation:none}}',
      '#ag-room .roombar{height:5px;flex:none;background:var(--accent,#00f2fe)}',
      '#ag-room .roomhead{display:flex;align-items:flex-start;gap:12px;padding:18px 18px 12px}',
      '#ag-room .roomtitle{margin:0;font-size:22px;line-height:1.2;letter-spacing:-.01em;font-weight:800}',
      '#ag-room .roomid{margin:4px 0 0;font:600 11px/1.4 ui-monospace,SFMono-Regular,monospace;color:#7d8aa4;letter-spacing:.06em;text-transform:uppercase}',
      '#ag-room .roomclose{margin-left:auto;flex:none;height:38px;width:38px;border-radius:999px;border:1px solid rgba(255,255,255,.16);background:rgba(255,255,255,.06);color:#dbe4f4;font:700 16px/1 system-ui,sans-serif;cursor:pointer}',
      '#ag-room .roomclose:hover{background:rgba(255,255,255,.12)}',
      '#ag-room .roombody{overflow:auto;padding:0 18px 18px;-webkit-overflow-scrolling:touch}',
      '#ag-room .roomrating{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:16px;border:1px solid rgba(255,255,255,.1);background:rgba(255,255,255,.04)}',
      '#ag-room .roomrating .label{font-size:12px;letter-spacing:.08em;text-transform:uppercase;color:#8f9cb4}',
      '#ag-room .roomrating .value{margin-left:auto;font-size:22px;font-weight:800;color:var(--accent,#00f2fe)}',
      '#ag-room .roomrating .scale{margin-left:6px;font-size:12px;color:#6f7c94}',
      '#ag-room .roomsteps{display:grid;grid-template-columns:repeat(10,1fr);gap:3px;margin-top:10px}',
      '#ag-room .roomsteps i{height:6px;border-radius:3px;background:rgba(255,255,255,.1)}',
      '#ag-room .roomsteps i.on{background:var(--accent,#00f2fe)}',
      '#ag-room .roomgrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px;margin-top:14px}',
      '#ag-room .roomcell{padding:12px;border-radius:16px;border:1px solid rgba(255,255,255,.08);background:rgba(255,255,255,.03)}',
      '#ag-room .roomcell .label{display:block;font-size:11px;letter-spacing:.1em;text-transform:uppercase;color:#8f9cb4}',
      '#ag-room .roomcell .value{margin-top:6px;font-size:16px;font-weight:700;color:#f4f7ff}',
      '#ag-room .roomchips{display:flex;flex-wrap:wrap;gap:6px;margin-top:8px}',
      '#ag-room .roomchip{padding:6px 10px;border-radius:999px;border:1px solid rgba(255,255,255,.14);background:rgba(255,255,255,.05);font-size:12px;font-weight:600;color:#dbe4f4}',
      '#ag-room .roomnote{margin:14px 0 0;font-size:12px;line-height:1.5;color:#7d8aa4}',
      '#ag-room .roomfoot{display:flex;gap:10px;padding:12px 18px calc(16px + env(safe-area-inset-bottom))}',
      '#ag-room .roomdone{flex:1;min-height:48px;border:0;border-radius:14px;background:var(--accent,#00f2fe);color:#05101c;font:800 15px/1 system-ui,sans-serif;cursor:pointer}',
      '@media (min-width:720px){#ag-room{align-items:center;padding:24px}#ag-room .roomsheet{max-width:560px;max-height:82vh;border-radius:26px;border-bottom:1px solid rgba(255,255,255,.14);box-shadow:0 24px 70px rgba(0,0,0,.65)}#ag-room .roomgrid{grid-template-columns:repeat(3,minmax(0,1fr))}}',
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
        list.forEach(function (game) {
          roomGames.byName[String(game.name || '').trim().toLowerCase()] = game;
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

  function roomOpen(name) {
    roomStyle();
    roomClose();
    var key = String(name || '').trim().toLowerCase();
    var game = roomGames.byName[key];
    if (!game) {
      roomLoad();
      game = { name: name, game_id: '', realm: '', genre: '', platforms: [], rating_label: '', rating_value: 0, accent_color: '#00f2fe' };
    }
    var accent = /^#[0-9a-f]{3,8}$/i.test(String(game.accent_color || '')) ? game.accent_color : '#00f2fe';
    var sheet2 = el('div');
    sheet2.id = 'ag-room';
    sheet2.setAttribute('role', 'dialog');
    sheet2.setAttribute('aria-modal', 'true');
    sheet2.setAttribute('aria-label', String(game.name || name) + ' room');
    sheet2.style.setProperty('--accent', accent);
    var panel = el('div', 'roomsheet');
    panel.appendChild(el('div', 'roombar'));

    var head = el('div', 'roomhead');
    var titles = el('div');
    titles.appendChild(el('h2', 'roomtitle', String(game.name || name || 'Game')));
    if (game.game_id) titles.appendChild(el('p', 'roomid', String(game.game_id)));
    head.appendChild(titles);
    var closeBtn = el('button', 'roomclose', '\u2715');
    closeBtn.type = 'button';
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.onclick = roomClose;
    head.appendChild(closeBtn);
    panel.appendChild(head);

    var body = el('div', 'roombody');

    var rating = el('div', 'roomrating');
    rating.appendChild(el('span', 'label', String(game.rating_label || 'Rating')));
    rating.appendChild(el('span', 'value', String(game.rating_value != null ? game.rating_value : '-')));
    rating.appendChild(el('span', 'scale', '/ 10'));
    body.appendChild(rating);
    var steps = el('div', 'roomsteps');
    for (var step = 1; step <= 10; step += 1) {
      var mark = el('i', step <= Number(game.rating_value || 0) ? 'on' : '');
      steps.appendChild(mark);
    }
    body.appendChild(steps);

    var grid = el('div', 'roomgrid');
    function cell(label, value, chips) {
      var box = el('div', 'roomcell');
      box.appendChild(el('span', 'label', label));
      if (chips) {
        var row = el('div', 'roomchips');
        chips.forEach(function (text) { row.appendChild(el('span', 'roomchip', text)); });
        box.appendChild(row);
      } else {
        box.appendChild(el('div', 'value', value));
      }
      return box;
    }
    grid.appendChild(cell('Genre', String(game.genre || '-').replace(/_/g, ' ')));
    grid.appendChild(cell('Realm', String(game.realm || '-')));
    var platforms = (game.platforms || []).map(function (one) { return String(one).toUpperCase(); });
    grid.appendChild(cell('Platforms', platforms.join(' '), platforms.length ? platforms : ['-']));
    body.appendChild(grid);

    panel.appendChild(body);

    var foot = el('div', 'roomfoot');
    var done = el('button', 'roomdone', 'Done');
    done.type = 'button';
    done.onclick = roomClose;
    foot.appendChild(done);
    panel.appendChild(foot);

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

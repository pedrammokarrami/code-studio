/* code-studio: player authentication - the island sign in and profile of Aigameria */
(function () {
  'use strict';
  var K = 'aigameria.token', U = 'aigameria.user', API = '/api/v1/users/';
  var token = '', user = null, sheet = null, mode = 'in', opened = false, profileKeys = null;
  // The island's own palette: a jungle trail of red dirt, bamboo and tiki wood,
  // the fruit's orange, and the purple sky the game's levels are played under.
  var C = {
    sky: '#2a1a4a', skyDark: '#170f2c', yellow: '#ffd400', yellowDark: '#b8860b',
    black: '#140c0a', white: '#fdf6e8', orange: '#e2570e', red: '#d21f1f',
    ground: '#b5702f', groundDark: '#7b451a', green: '#2f8f4e', greenDark: '#14502c',
    panel: '#231508', panelLine: '#4a2d12', steel: '#d7cbb8',
    gold: '#ffcf3f', goldDark: '#b8860b', brick: '#3a2412', night: '#1a1008',
    arcade: '#e8610c', arcadeDark: '#9b3606', arcadeLight: '#ffab5a', coin: '#e45c10',
    dim: '#b7a48c', skin: '#ffb27a', shoe: '#5c3a14', overalls: '#2f4bd4',
    wood: '#7a4a1c', woodDark: '#43260a', woodLight: '#a86a2c',
    dirt: '#a5612c', dirtDark: '#5d3a17', leaf: '#2f9e44', leafDark: '#10512a',
    sand: '#e8c47c', wumpa: '#ff8b1e', wumpaDark: '#c85f0a', tiki: '#c98b3a',
    fur: '#ff8b2b', furDark: '#c4640f', denim: '#2f4bd4', jeans: '#3a4a7a',
  };
  var RECORD_KEY = 'aigameria.record';
  var MONO = 'ui-monospace,"Courier New",monospace';

  // ---- The level: a free game, kept in this repository and served by it. ----
  // The platformer behind the card and behind the profile is not drawn here:
  // it is Atiqur Rahman's "Claude Bandicoot 2.0", a free 3D browser
  // platformer (Three.js, WebGL, touch controls), whose own page and files are
  // kept as they are under site/account/level and served by this site at
  // /level/. Its licence stays with it: MIT, in its repository and in the
  // LICENSE beside its page. Nothing of it is changed, so its credit stays in
  // the page and in the README. Being on this site's own origin, the record it
  // keeps on the device (cb_scores) is the record the profile reads.
  var LEVEL_URL = '/level/index.html';
  var LEVEL_REPO = 'https://github.com/atiqur-rahman-pro/claude-bandicoot';
  var LEVEL_BY = 'Atiqur Rahman';
  var SCORES_KEY = 'cb_scores';
  var levelFrame = null, playStop = null, profileOff = null;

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

  // The free game's own record: it writes its top five runs on the device
  // under its own key when a run ends. The profile reads the best of them, and
  // with none yet it says so instead of inventing a number.
  function levelScores() {
    try {
      var list = JSON.parse(localStorage.getItem(SCORES_KEY) || '[]');
      if (!Array.isArray(list)) return [];
      return list.filter(function (one) { return one && isFinite(Number(one.score)); });
    } catch (e) { return []; }
  }

  function levelRecord() {
    var list = levelScores();
    if (!list.length) return null;
    var top = list[0];
    for (var i = 1; i < list.length; i += 1) {
      if (Number(list[i].score) > Number(top.score)) top = list[i];
    }
    return { score: Math.max(0, Math.round(Number(top.score) || 0)), name: String(top.name || '') };
  }

  // ---- The islander: sixteen rows of fourteen pixels, the hero of the trail. ----
  // o fur, d hair, e eye, l muzzle, j jeans, b boots. The same grid is drawn in
  // the level and built into the icon the tab wears, so the hero on the trail and
  // the hero in the tab are one drawing. It is this page's own drawing.
  var ISLANDER = [
    '....dddddd....',
    '...dddddddd...',
    '..doooooood...',
    '..doooooood...',
    '..doeeooeeod..',
    '..doolllllood..',
    '...doooood....',
    '...oooooooo...',
    '..oooooooooo..',
    '..ojjjjjjjjo..',
    '..ojjjjjjjjo..',
    '..oojjjjjjoo..',
    '...jjjjjjjj...',
    '...jjj..jjj...',
    '...bbb..bbb...',
    '..bbbb..bbbb..',
  ];

  // A row is drawn at the first row's width: a row written one pixel too few or
  // too many still draws inside the grid instead of smearing a block of the wrong
  // colour across the hero, and a letter the palette does not know is skipped.
  function pixels() {
    var cols = ISLANDER[0].length;
    return ISLANDER.map(function (line) {
      var out = String(line || '').replace(/[^a-z.]/g, '.');
      while (out.length < cols) out += '.';
      return out.slice(0, cols);
    });
  }

  function tint(ch) {
    if (ch === 'o') return C.fur;
    if (ch === 'd') return '#3a1a08';
    if (ch === 'e') return '#160f08';
    if (ch === 'l') return '#ffd9a8';
    if (ch === 'j') return C.denim;
    if (ch === 'b') return '#6b3a12';
    return '';
  }

  // The hero on the trail: the same grid, one block per pixel.
  function islander(paint, x, y, w, h) {
    var rows = pixels();
    var cols = rows[0].length;
    var px = w / cols, py = h / rows.length;
    for (var row = 0; row < rows.length; row += 1) {
      var line = rows[row];
      for (var col = 0; col < cols; col += 1) {
        var fill = tint(line.charAt(col));
        if (!fill) continue;
        paint.fillStyle = fill;
        paint.fillRect(Math.round(x + col * px), Math.round(y + row * py), Math.ceil(px), Math.ceil(py));
      }
    }
  }

  // The tab wears the same hero: an icon made of the same pixels, on the leaf.
  function favicon() {
    if (document.getElementById('ag-icon')) return;
    var rows = pixels();
    var rects = '';
    for (var row = 0; row < rows.length; row += 1) {
      for (var col = 0; col < rows[row].length; col += 1) {
        var fill = tint(rows[row].charAt(col));
        if (!fill) continue;
        rects += '<rect x="' + col + '" y="' + row + '" width="1" height="1" fill="' + fill + '"/>';
      }
    }
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 14 16" shape-rendering="crispEdges">' +
      '<rect width="14" height="16" fill="' + C.greenDark + '"/>' + rects + '</svg>';
    var link = document.createElement('link');
    link.id = 'ag-icon';
    link.rel = 'icon';
    link.type = 'image/svg+xml';
    link.href = 'data:image/svg+xml,' + encodeURIComponent(svg);
    document.head.appendChild(link);
  }

  // ---- The sounds: the island ones, built from square waves. ----
  // The jump rises, the fruit is two notes, the crate cracks, the spin whirs and
  // the fall goes down: the sounds a player expects from the trail, made here
  // instead of loaded from a file.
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
    } else if (name === 'crate') {
      // A wooden crate breaking: two hard knocks, then the wood falling away.
      note(190, 0, 0.05, 150);
      note(120, 0.06, 0.10, 90);
      note(74, 0.17, 0.18, 52);
    } else if (name === 'spin') {
      // The spin: one short whirl of the air around the hero.
      note(520, 0, 0.14, 900, 0.08);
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
      '#ag-left,#ag-right,#ag-spin,#ag-jump{position:fixed;z-index:97;bottom:34px;pointer-events:auto;width:56px;height:56px;border:3px solid ' + C.black + ';background:' + C.woodDark + ';color:' + C.gold + ';font:700 20px/1 ui-monospace,monospace;box-shadow:0 4px 0 ' + C.black + ';cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none}',
      '#ag-left{left:14px}',
      '#ag-right{left:80px}',
      '#ag-spin{right:132px;width:84px;background:' + C.wood + ';color:' + C.gold + ';font-size:13px;letter-spacing:.06em}',
      '#ag-jump{right:14px;width:112px;background:' + C.gold + ';color:' + C.black + ';font-size:14px;letter-spacing:.08em}',
      '#ag-left:active,#ag-right:active,#ag-spin:active,#ag-jump:active{transform:translateY(3px);box-shadow:0 1px 0 ' + C.black + '}',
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
      'body.ag-open>#ag-wrap,body.ag-open>#ag-level,body.ag-open>#ag-game,body.ag-open>#ag-scene,body.ag-open>#ag-crt,body.ag-open>#ag-left,body.ag-open>#ag-right,body.ag-open>#ag-spin,body.ag-open>#ag-jump{visibility:visible}',
      // The game is the page it already is, embedded whole: its own canvas,
      // camera and lights fill this frame, and the card is over it.
      '#ag-level{position:fixed;inset:0;z-index:1;width:100%;height:100%;border:0;background:#0b1021}',
      '#ag-game{position:fixed;left:0;top:0;right:0;bottom:0;z-index:1;width:100%;height:100%}',
      '#ag-crt{position:fixed;inset:0;z-index:98;pointer-events:none;background:repeating-linear-gradient(0deg,rgba(0,0,0,.14) 0 1px,rgba(0,0,0,0) 1px 4px),radial-gradient(ellipse at center,rgba(0,0,0,0) 56%,rgba(0,0,0,.6) 100%)}',
      // The profile's tube keeps its glow over the page, without scan lines, so
      // the text is read as text and the page is one screen.
      '#ag-crt.ps-soft{background:radial-gradient(ellipse at center,rgba(0,0,0,0) 62%,rgba(0,0,0,.5) 100%)}',
      // The card's sheet is a pane over the game: a tap outside the card, and
      // every tap on the game itself, reaches the game and not the sheet.
      '#ag-wrap{bottom:0;justify-content:flex-start;background:transparent;padding:52px 12px 110px;-webkit-font-smoothing:none;pointer-events:none}',
      '#ag-wrap>*{pointer-events:auto}',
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
      '#ag-spin{border:3px solid ' + C.black + ';background:' + C.wood + ';color:' + C.gold + ';font:700 9px/1 ' + PIX + ';box-shadow:0 4px 0 ' + C.black + '}',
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

  // The ONE LIVING WORLD homepage has its own Game Sub surface. It opens the
  // same live subtitle panel as the old hub button, for signed-out and signed-in
  // visitors alike, without changing the existing button path.
  function bindGameSub() {
    var nodes = document.querySelectorAll('[data-open-game-sub]');
    for (var i = 0; i < nodes.length; i += 1) {
      var node = nodes[i];
      if (node.getAttribute('data-game-sub-bound') === '1') continue;
      node.setAttribute('data-game-sub-bound', '1');
      node.addEventListener('click', function (ev) {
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

  // ---- The level that is played with no network: drawn here in pixels. ----
  // It is the fallback for the embedded game only (a browser that is offline
  // cannot load another page), so it is the smaller of the two and never the one
  // the page shows first. Its record, its bar and its sounds stay beside it.
  var gameApi = null;
  /** The crates the player has broken, kept on the device like the record. */
  var CRATE_KEY = 'aigameria.crates';

  // The level of the sign in screen: the free game, its own page, full screen
  // behind the card. The profile has the same game instead of it, in the page's
  // own frame at the bottom, below the account's cards.
  function level() {
    if (document.getElementById('ag-level') || document.getElementById('ag-game')) return;
    if (navigator.onLine === false) {
      game();
      hud(sheet);
      return;
    }
    var frame = el('iframe');
    frame.id = 'ag-level';
    frame.title = 'Claude Bandicoot 2.0, a free 3D platformer by ' + LEVEL_BY + ' (MIT)';
    frame.src = LEVEL_URL;
    frame.setAttribute('loading', 'lazy');
    frame.setAttribute('allow', 'autoplay; fullscreen; gamepad');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    document.body.appendChild(frame);
    levelFrame = frame;
  }

  function stopLevel() {
    if (levelFrame && levelFrame.parentElement) levelFrame.parentElement.removeChild(levelFrame);
    levelFrame = null;
  }

  // A game in the page's own frame: it is loaded when the frame is seen, so the
  // account above it is drawn first and the game arrives after. The frame is the
  // game's own vendored page as it is, served from this site, so the record it
  // keeps on the device is the record this profile reads. A button on the frame
  // plays it full screen: the box itself goes full screen where the browser
  // allows it, and fills the viewport over the page where it does not.
  function levelFrameInto(box, onFull) {
    var frame = null;
    var full = el('button', 'ps-btn ps-fullbtn', 'Full screen');
    full.type = 'button';
    full.setAttribute('aria-pressed', 'false');
    full.setAttribute('aria-label', 'Play the game full screen');

    function native() {
      return document.fullscreenElement === box || document.webkitFullscreenElement === box;
    }
    function loose() { return box.className.indexOf('ps-full') !== -1; }
    function paintFull() {
      var on = native() || loose();
      full.textContent = on ? 'Exit full screen' : 'Full screen';
      full.setAttribute('aria-pressed', on ? 'true' : 'false');
      full.setAttribute('aria-label', on ? 'Leave full screen' : 'Play the game full screen');
    }
    function setFull(on) {
      if (on) {
        var ask = box.requestFullscreen || box.webkitRequestFullscreen;
        if (ask) {
          try {
            var done = ask.call(box);
            if (done && done.catch) {
              done.catch(function () { box.className = 'ps-play ps-full'; paintFull(); });
            }
            paintFull();
            return;
          } catch (e) { /* a browser with no full screen for a box fills the viewport instead */ }
        }
        box.className = 'ps-play ps-full';
      } else {
        box.className = 'ps-play';
        if (native()) {
          var leave = document.exitFullscreen || document.webkitExitFullscreen;
          if (leave) { try { leave.call(document); } catch (e) { /* it is already left */ } }
        }
      }
      paintFull();
    }
    full.onclick = function () { setFull(!(native() || loose())); };
    function changed() {
      paintFull();
      if (onFull) onFull();
    }
    document.addEventListener('fullscreenchange', changed);
    document.addEventListener('webkitfullscreenchange', changed);
    // Escape leaves a viewport-sized game before the profile hears it.
    function escape(ev) {
      if (ev.key !== 'Escape' || !loose()) return;
      ev.preventDefault();
      ev.stopPropagation();
      box.className = 'ps-play';
      paintFull();
      if (onFull) onFull();
    }
    window.addEventListener('keydown', escape, true);
    playStop = function () {
      document.removeEventListener('fullscreenchange', changed);
      document.removeEventListener('webkitfullscreenchange', changed);
      window.removeEventListener('keydown', escape, true);
      box.className = 'ps-play';
      if (native()) {
        var leave = document.exitFullscreen || document.webkitExitFullscreen;
        if (leave) { try { leave.call(document); } catch (e) { /* it is already left */ } }
      }
    };

    function load() {
      if (navigator.onLine === false) {
        box.textContent = '';
        var offline = el('p', 'ps-msg ps-bad', 'The game needs one load from the network. Reconnect and tap Load game.');
        var retry = el('button', 'ps-btn', 'Load game');
        retry.type = 'button';
        retry.onclick = function () { load(); };
        box.appendChild(offline);
        box.appendChild(retry);
        return;
      }
      box.textContent = '';
      if (!frame) {
        frame = el('iframe');
        frame.className = 'ps-frame';
        frame.title = 'Claude Bandicoot 2.0, a free 3D platformer by ' + LEVEL_BY + ' (MIT)';
        frame.setAttribute('allow', 'autoplay; fullscreen; gamepad');
        frame.setAttribute('referrerpolicy', 'no-referrer');
        frame.src = LEVEL_URL;
      }
      box.appendChild(frame);
      box.appendChild(full);
    }
    if (!window.IntersectionObserver) { load(); return; }
    var watcher = new IntersectionObserver(function (entries) {
      for (var i = 0; i < entries.length; i += 1) {
        if (!entries[i].isIntersecting) continue;
        watcher.disconnect();
        load();
      }
    }, { rootMargin: '240px' });
    watcher.observe(box);
  }

  function stopGame() {
    if (gameApi && gameApi.stop) gameApi.stop();
    gameApi = null;
    var ids = ['ag-game', 'ag-scene', 'ag-left', 'ag-right', 'ag-spin', 'ag-jump'];
    for (var i = 0; i < ids.length; i += 1) {
      var node = document.getElementById(ids[i]);
      if (node && node.parentElement) node.parentElement.removeChild(node);
    }
  }

  function cratesBest() {
    try { return Math.max(0, Math.round(Number(localStorage.getItem(CRATE_KEY) || 0) || 0)); } catch (e) { return 0; }
  }

  function cratesKeep(count) {
    try { localStorage.setItem(CRATE_KEY, String(count)); } catch (e) { /* a browser with storage off still plays */ }
  }

  function game() {
    if (document.getElementById('ag-game')) return;
    var canvas = el('canvas');
    canvas.id = 'ag-game';
    document.body.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    var W = 0, H = 0, groundY = 0;
    var width = 4200;
    var pits = [[980, 1080], [2150, 2270], [3300, 3400]];
    var fruits = [], crates = [], palms = [], rocks = [];
    var hero = { x: 150, y: 0, vy: 0, w: 30, h: 34, face: 1, run: 0, spin: 0 };
    var camera = 0, score = 0, fruitCount = 0, lives = 3;
    var recordMetres = best();
    var brokenCount = 0, brokenBest = cratesBest();
    var keys = { left: false, right: false };
    var jumpPressed = false, spinPressed = false, onGround = true, hurtFor = 0, last = 0, loop = null;
    var drawnFrames = 0, drawnAt = 0, fps = 0;

    function build() {
      fruits = []; crates = []; palms = []; rocks = [];
      for (var x = 220; x < width - 300; x += 200) {
        var index = Math.round(x / 200);
        // The fruit hangs over the trail in threes, as a level lines it.
        fruits.push({ x: x, y: groundY - 108, taken: false });
        fruits.push({ x: x + 26, y: groundY - 108, taken: false });
        if (index % 3 === 0) fruits.push({ x: x + 13, y: groundY - 136, taken: false });
        // Wooden crates stand in the path, and one on top of another here.
        if (index % 4 === 1) crates.push({ x: x + 96, y: groundY - 40, broken: false });
        if (index % 5 === 2) crates.push({ x: x + 96, y: groundY - 80, broken: false });
        if (index % 3 === 0) palms.push({ x: x + 40, h: 124 });
        if (index % 7 === 3) rocks.push({ x: x + 152, r: 18 });
      }
      // The first screen shows the whole scene: palms, a rock and two crates.
      palms.push({ x: 24, h: 132 });
      palms.push({ x: 148, h: 96 });
      rocks.push({ x: 304, r: 22 });
      crates.push({ x: 248, y: groundY - 40, broken: false });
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
      return {
        x: Math.round(hero.x), y: Math.round(hero.y), coins: fruitCount, crates: brokenCount,
        score: score, lives: lives, metres: metres, dist: pct, fps: fps,
      };
    }

    function update() {
      var record = document.getElementById('ag-record');
      var cratesEl = document.getElementById('ag-crates');
      var foot = document.getElementById('ag-level');
      var level = read();
      // The one number on the page is the player's record, in metres, and it is
      // kept as soon as the hero gets further than ever before; the crates that
      // were broken are the second, and they are kept the same way.
      if (level.metres > recordMetres) {
        recordMetres = level.metres;
        keep(recordMetres);
      }
      if (brokenCount > brokenBest) {
        brokenBest = brokenCount;
        cratesKeep(brokenBest);
      }
      if (record) record.textContent = 'RECORD ' + pad(recordMetres, 3) + ' m';
      if (cratesEl) cratesEl.textContent = 'CRATES ×' + pad(brokenBest, 2);
      if (foot) foot.textContent = 'TRAIL 1 · LIVES ×' + lives + ' · FRUIT ×' + pad(fruitCount, 2);
      var coinsEl = document.getElementById('ag-coins');
      var scoreEl = document.getElementById('ag-score');
      if (coinsEl) coinsEl.textContent = 'FRUIT ×' + pad(fruitCount, 2);
      if (scoreEl) scoreEl.textContent = 'SCORE ' + pad(score, 6);
    }

    function hurt() {
      lives -= 1;
      hero.x = Math.max(150, hero.x - 90);
      hero.y = groundY - hero.h;
      hero.vy = 0;
      hero.spin = 0;
      hurtFor = 0.9;
      if (lives < 1) { lives = 3; fruitCount = 0; score = 0; hero.x = 150; }
      play('hurt');
    }

    // A crate breaks under the spin or under the hero's own feet: that attack
    // is what the crates count, and the score it raises.
    function breakCrate(crate) {
      crate.broken = true;
      brokenCount += 1;
      score += 250;
      play('crate');
    }

    function step(dt) {
      var vx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      if (vx) { hero.face = vx; hero.run += dt * 16; }
      // The spin holds the hero for its own moment: the attack is the trade.
      if (hero.spin > 0) {
        hero.spin = Math.max(0, hero.spin - dt);
      } else {
        hero.x = Math.max(0, Math.min(width - hero.w, hero.x + vx * 178 * dt));
      }
      hero.vy = Math.min(950, hero.vy + 1600 * dt);
      hero.y += hero.vy * dt;
      if (hurtFor > 0) hurtFor -= dt;

      var overPit = false;
      for (var g = 0; g < pits.length; g += 1) {
        if (hero.x + hero.w - 6 > pits[g][0] && hero.x + 6 < pits[g][1]) overPit = true;
      }
      if (!overPit && hero.y + hero.h >= groundY) {
        hero.y = groundY - hero.h;
        hero.vy = 0;
        onGround = true;
      } else {
        onGround = false;
      }
      if (jumpPressed && onGround && hero.spin <= 0) {
        hero.vy = -600;
        onGround = false;
        play('jump');
      }
      jumpPressed = false;
      if (spinPressed) {
        spinPressed = false;
        if (hero.spin <= 0) {
          hero.spin = 0.42;
          play('spin');
        }
      }
      if (hero.y > H + 120) hurt();

      // The fruit is taken by touching it.
      for (var c = 0; c < fruits.length; c += 1) {
        var fruit = fruits[c];
        if (fruit.taken) continue;
        if (Math.abs(fruit.x - (hero.x + hero.w / 2)) < 28 && Math.abs(fruit.y - (hero.y + hero.h / 2)) < 34) {
          fruit.taken = true;
          fruitCount += 1;
          score += 100;
          play('coin');
        }
      }

      // A crate breaks beside a spin, or under the hero landing on it.
      for (var k = 0; k < crates.length; k += 1) {
        var crate = crates[k];
        if (crate.broken) continue;
        var near = Math.abs(crate.x + 20 - (hero.x + hero.w / 2)) < 36;
        var above = Math.abs(crate.y - (hero.y + hero.h)) < 14 && hero.vy >= 0;
        if (near && hero.spin > 0) breakCrate(crate);
        else if (near && above && !overPit) {
          breakCrate(crate);
          hero.vy = -340;
        }
      }
      camera = Math.max(0, Math.min(width - W, hero.x - W * 0.6));
    }

    function draw() {
      // The sky is the level's own purple haze; the scan lines and the vignette
      // come from the CRT layer over the whole page.
      var sky = ctx.createLinearGradient(0, 0, 0, Math.max(1, groundY));
      sky.addColorStop(0, C.skyDark);
      sky.addColorStop(1, C.sky);
      ctx.fillStyle = sky;
      ctx.fillRect(0, 0, W, H);
      // The jungle behind the trail: palms, drawn as trunks and leaf mounds.
      for (var h = 0; h < palms.length; h += 1) {
        var palm = palms[h];
        var hx = Math.round(palm.x - camera);
        if (hx > W + 70 || hx < -70) continue;
        ctx.fillStyle = C.leafDark;
        ctx.beginPath();
        ctx.arc(hx + 10, groundY - palm.h - 12, 32, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = C.leaf;
        ctx.beginPath();
        ctx.arc(hx, groundY - palm.h - 18, 23, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = C.wood;
        ctx.fillRect(hx + 2, groundY - palm.h, 14, palm.h);
        ctx.fillStyle = C.woodDark;
        ctx.fillRect(hx + 2, groundY - palm.h, 5, palm.h);
      }
      // The rocks the trail is cut through.
      for (var r = 0; r < rocks.length; r += 1) {
        var rock = rocks[r];
        var rx = Math.round(rock.x - camera);
        if (rx > W + 40 || rx < -40) continue;
        ctx.fillStyle = '#4a3a46';
        ctx.beginPath();
        ctx.arc(rx, groundY - rock.r, rock.r, Math.PI, 0);
        ctx.fill();
        ctx.fillStyle = '#6a5454';
        ctx.beginPath();
        ctx.arc(rx - rock.r / 3, groundY - rock.r - 4, rock.r / 2, Math.PI, 0);
        ctx.fill();
      }
      // The crates: wood, banded, with the trail's own mark painted on them.
      for (var k = 0; k < crates.length; k += 1) {
        var crate = crates[k];
        if (crate.broken) continue;
        var kx = Math.round(crate.x - camera);
        if (kx > W || kx + 40 < 0) continue;
        ctx.fillStyle = C.black;
        ctx.fillRect(kx - 4, crate.y - 4, 48, 48);
        ctx.fillStyle = C.wood;
        ctx.fillRect(kx, crate.y, 40, 40);
        ctx.fillStyle = C.woodDark;
        ctx.fillRect(kx, crate.y, 40, 8);
        ctx.fillRect(kx, crate.y + 32, 40, 8);
        ctx.fillStyle = C.tiki;
        ctx.fillRect(kx + 6, crate.y + 17, 28, 6);
        ctx.fillRect(kx + 17, crate.y + 11, 6, 18);
      }
      // The fruit: the level's orange, with a leaf on top.
      for (var c = 0; c < fruits.length; c += 1) {
        var fruit = fruits[c];
        if (fruit.taken) continue;
        var cx = Math.round(fruit.x - camera);
        if (cx > W || cx < -20) continue;
        ctx.fillStyle = C.black;
        ctx.beginPath();
        ctx.arc(cx, fruit.y, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = C.wumpa;
        ctx.beginPath();
        ctx.arc(cx, fruit.y, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = C.wumpaDark;
        ctx.beginPath();
        ctx.arc(cx + 3, fruit.y + 2, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = C.leaf;
        ctx.fillRect(cx - 2, fruit.y - 13, 5, 4);
      }
      // The trail: red dirt, its edge cut into the jungle's dark ground.
      ctx.fillStyle = C.black;
      ctx.fillRect(0, groundY - 4, W, H - groundY + 4);
      ctx.fillStyle = C.ground;
      ctx.fillRect(0, groundY, W, H - groundY);
      ctx.fillStyle = C.groundDark;
      ctx.fillRect(0, groundY + 20, W, H - groundY - 20);
      for (var bx = 0; bx < width; bx += 26) {
        var gx = Math.round(bx - camera);
        if (gx > W || gx < -26) continue;
        ctx.fillStyle = C.dirtDark;
        ctx.fillRect(gx + 4, groundY + 6, 9, 4);
        ctx.fillRect(gx + 15, groundY + 24, 6, 4);
      }
      // The pits: the trail ends and the level's own dark shows through.
      for (var p = 0; p < pits.length; p += 1) {
        var pit = pits[p];
        ctx.fillStyle = C.skyDark;
        ctx.fillRect(Math.round(pit[0] - camera), groundY - 4, pit[1] - pit[0], H - groundY + 4);
      }
      // The hero: the islander, drawn in pixels, with the spin's own swirl.
      if (!(hurtFor > 0 && Math.floor(hurtFor * 12) % 2 === 0)) {
        var hxp = Math.round(hero.x - camera);
        islander(ctx, hxp, Math.round(hero.y), hero.w, hero.h);
        if (hero.spin > 0) {
          ctx.fillStyle = 'rgba(255,207,63,.45)';
          ctx.fillRect(hxp - 7, Math.round(hero.y) + 9, hero.w + 14, 4);
          ctx.fillRect(hxp - 4, Math.round(hero.y) + 17, hero.w + 8, 3);
        }
      }
      ctx.fillStyle = 'rgba(0,0,0,.3)';
      ctx.fillRect(0, H - 3, W, 2);
    }

    function frame(now) {
      var dt = Math.min(0.034, Math.max(0.001, (now - last) / 1000 || 0.016));
      last = now;
      // The frames are counted here, so the page can say how fast the trail runs
      // instead of leaving its speed to be guessed.
      drawnFrames += 1;
      if (!drawnAt) drawnAt = now;
      if (now - drawnAt >= 1000) {
        fps = Math.round((drawnFrames * 1000) / (now - drawnAt));
        drawnFrames = 0;
        drawnAt = now;
      }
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
    foot.textContent = 'TRAIL 1 · LIVES ×3 · FRUIT ×00';
    scene.appendChild(foot);
    document.body.appendChild(scene);

    control('◀', 'ag-left', function () { keys.left = true; }, function () { keys.left = false; });
    control('▶', 'ag-right', function () { keys.right = true; }, function () { keys.right = false; });
    control('SPIN', 'ag-spin', function () { spinPressed = true; }, function () {});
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
      if (ev.key === 'x' || ev.key === 'X' || ev.key === 'Shift') { spinPressed = true; ev.preventDefault(); }
    }
    function up(ev) {
      if (ev.key === 'ArrowLeft' || ev.key === 'a' || ev.key === 'A') keys.left = false;
      if (ev.key === 'ArrowRight' || ev.key === 'd' || ev.key === 'D') keys.right = false;
    }
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('resize', resize);
    // The hint says tapping the level controls the hero, so a tap on it jumps.
    canvas.addEventListener('pointerdown', function (ev) { ev.preventDefault(); jumpPressed = true; });

    gameApi = {
      read: read,
      press: function (name) {
        if (name === 'jump') jumpPressed = true;
        else if (name === 'spin') spinPressed = true;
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
    if (profileOff) { profileOff(); profileOff = null; }
    if (playStop) { playStop(); playStop = null; }
    // The dollars are read while the profile is open, so the reading stops here.
    walletStop();
    var crt = document.getElementById('ag-crt');
    if (crt && crt.parentElement) crt.parentElement.removeChild(crt);
    document.body.classList.remove('ag-open');
    stopLevel();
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

  // ---- The profile page: the island's own screen, three things and no more. ----
  // A player picks one of ten game avatars, changes the password of the email
  // that signs in, and signs out; and every player may add a foreign wallet,
  // which the page shows in dollars, live. The linked game accounts, the
  // two-step form and the app settings are gone, and every box that carried
  // them with them.
  var WALLET = API + 'wallet';
  var WALLET_CHAINS = [
    { id: 'btc', name: 'Bitcoin', mark: 'BTC' },
    { id: 'eth', name: 'Ethereum', mark: 'ETH' },
    { id: 'sol', name: 'Solana', mark: 'SOL' },
    { id: 'trx', name: 'Tron', mark: 'TRX' },
  ];

  // The ten game avatars: this page's own drawings, twelve pixels square, so a
  // player wears a character of the games on the hub and never uploads a
  // picture. The letters are the palette: h hair, s skin, c cloth, m metal or
  // muzzle, e eye, b boots. The head of each one is seven rows; the body below
  // is the same for all ten.
  var AVATAR_BODY = [
    '..cccccccc..',
    '..cccccccc..',
    '..ss.cc.ss..',
    '...cc..cc...',
    '...bb..bb...',
  ];

  var AVATARS = [
    {
      id: 'islander', name: 'Islander',
      colors: { h: '#3a1a08', s: '#ff8b2b', c: '#2f4bd4', m: '#ffd9a8', e: '#160f08', b: '#6b3a12' },
      head: [
        '....hhhh....',
        '...hhhhhh...',
        '..hhhhhhhh..',
        '..hssssssh..',
        '..ssessess..',
        '..smmmmmms..',
        '...ssssss...',
      ],
    },
    {
      id: 'ranger', name: 'Ranger',
      colors: { h: '#4a3a1a', s: '#e8a86a', c: '#6b7a3a', m: '#c8b48a', e: '#160f08', b: '#3a2a12' },
      head: [
        '............',
        '..hhhhhhhh..',
        'hhhhhhhhhhhh',
        '..ssssssss..',
        '..ssessess..',
        '...ssssss...',
        '....ssss....',
      ],
    },
    {
      id: 'pilot', name: 'Pilot',
      colors: { h: '#2a2018', s: '#ffc49a', c: '#6b4a2a', m: '#c9d6e4', e: '#160f08', b: '#2a2010' },
      head: [
        '...hhhhhh...',
        '..hhhhhhhh..',
        '..hmmmmmmh..',
        '..mmssssmm..',
        '..ssessess..',
        '...ssssss...',
        '....ssss....',
      ],
    },
    {
      id: 'spartan', name: 'Spartan',
      colors: { h: '#b03020', s: '#e8a86a', c: '#a33018', m: '#c8b060', e: '#160f08', b: '#5a3a14' },
      head: [
        '....hhhh....',
        '...hhhhhh...',
        '..hhhhhhhh..',
        '..mmmmmmmm..',
        '..mssssssm..',
        '...ssssss...',
        '....ssss....',
      ],
    },
    {
      id: 'racer', name: 'Racer',
      colors: { h: '#d8d8d8', s: '#ffc49a', c: '#202028', m: '#3a4a6a', e: '#160f08', b: '#101014' },
      head: [
        '...hhhhhh...',
        '..hhhhhhhh..',
        '..mmmmmmmm..',
        '..mssssssm..',
        '..ssssssss..',
        '...ssssss...',
        '....ssss....',
      ],
    },
    {
      id: 'ninja', name: 'Ninja',
      colors: { h: '#1a1a22', s: '#e8b48a', c: '#1a1a22', m: '#b03020', e: '#ffd400', b: '#101014' },
      head: [
        '...hhhhhh...',
        '..hhhhhhhh..',
        '..hhhhhhhh..',
        '..ssssssss..',
        '..hhessehh..',
        '...ssssss...',
        '....ssss....',
      ],
    },
    {
      id: 'wizard', name: 'Wizard',
      colors: { h: '#4a1a7a', s: '#f0c8a0', c: '#4a1a7a', m: '#f0f0f8', e: '#160f08', b: '#2a1040' },
      head: [
        '.....hh.....',
        '....hhhh....',
        '...hhhhhh...',
        '..hhhhhhhh..',
        '...ssssss...',
        '...mmmmmm...',
        '....mmmm....',
      ],
    },
    {
      id: 'knight', name: 'Knight',
      colors: { h: '#8a9098', s: '#e8a86a', c: '#6a727c', m: '#b8c0c8', e: '#160f08', b: '#3a3a42' },
      head: [
        '...hhhhhh...',
        '..hhhhhhhh..',
        '..hmmmmmmh..',
        '..hmmmmmmh..',
        '..hmeeeemh..',
        '..hhmmmmhh..',
        '...hhhhhh...',
      ],
    },
    {
      id: 'mechanic', name: 'Mechanic',
      colors: { h: '#c86a1a', s: '#e8a86a', c: '#c86a1a', m: '#3a4a6a', e: '#160f08', b: '#2a2010' },
      head: [
        '...hhhhhh...',
        '..hhhhhhhh..',
        '..hhmmmmhh..',
        '..ssssssss..',
        '..ssessess..',
        '...ssssss...',
        '....ssss....',
      ],
    },
    {
      id: 'coach', name: 'Coach',
      colors: { h: '#2a6a3a', s: '#ffc49a', c: '#2a6a3a', m: '#f0f0f8', e: '#160f08', b: '#101a12' },
      head: [
        '....hhhh....',
        '...hhhhhh...',
        '..hhhhhhhh..',
        '..ssssssss..',
        '..ssessess..',
        '...ssssss...',
        '....ssss....',
      ],
    },
  ];

  function avatarOf(id) {
    for (var i = 0; i < AVATARS.length; i += 1) if (AVATARS[i].id === id) return AVATARS[i];
    return null;
  }

  // The avatar as the picture the page draws: one block per pixel, and a letter
  // the palette does not know is skipped rather than painted in a wrong colour.
  function avatarSvg(avatar) {
    var rows = avatar.head.concat(AVATAR_BODY);
    var cols = rows[0].length;
    var rects = '';
    for (var row = 0; row < rows.length; row += 1) {
      var line = String(rows[row] || '');
      for (var col = 0; col < cols; col += 1) {
        var ch = line.charAt(col);
        var fill = ch && avatar.colors && avatar.colors[ch];
        if (!fill) continue;
        rects += '<rect x="' + col + '" y="' + row + '" width="1" height="1" fill="' + fill + '"/>';
      }
    }
    return '<svg viewBox="0 0 ' + cols + ' ' + rows.length + '" shape-rendering="crispEdges" ' +
      'aria-hidden="true" focusable="false">' + rects + '</svg>';
  }

  // The dollar figure the wallet shows: two decimals, thousands separated, and a
  // dash when the chain or the price could not be read, never an invented one.
  function money(usd) {
    if (usd == null || !isFinite(usd)) return '—';
    var text = Number(usd).toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return (Number(usd) < 0 ? '-$' : '$') + text;
  }

  function coinAmount(amount, chain) {
    if (amount == null || !isFinite(amount)) return '';
    var places = Number(amount) >= 1 ? 4 : 6;
    return Number(amount).toFixed(places) + ' ' + String(chain || '').toUpperCase();
  }

  function shortAddress(address) {
    var text = String(address || '');
    return text.length > 16 ? text.slice(0, 6) + '…' + text.slice(-6) : text;
  }

  var ICONS = {
    Close: '<path d="m6 6 12 12"/><path d="m18 6-12 12"/>',
    ChevronRight: '<path d="m9 18 6-6-6-6"/>',
  };

  function icon(name, size) {
    return '<svg viewBox="0 0 24 24" width="' + (size || 16) + '" height="' + (size || 16) +
      '" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      ICONS[name] + '</svg>';
  }

  // The password is the account's and goes to the users API with the token;
  // the avatar and the wallet are kept by the account too, and the page keeps
  // only the avatar's id on this device.

  // The avatar belongs to the account, so two players on one device each keep
  // their own, and it is the id of one of the ten, never a file of the device.
  var AVATAR_KEY = 'aigameria.avatar';

  function avatarKey() {
    var login = String((user && user.username) || '').toLowerCase();
    return AVATAR_KEY + (login ? '.' + login : '');
  }

  function avatarSaved() {
    try {
      var saved = String(localStorage.getItem(avatarKey()) || '');
      return avatarOf(saved) ? saved : '';
    } catch (e) { return ''; }
  }

  function avatarKeep(id) {
    try { localStorage.setItem(avatarKey(), id); } catch (e) { /* a browser with storage off still shows it */ }
  }

  // Picking one of the ten replaces the one that was there; a picture the old
  // page kept on this device is not one of the ten, so it is not shown again.
  function avatarPick(id) {
    if (!avatarOf(id)) return false;
    avatarKeep(id);
    return true;
  }

  function profileStyle() {
    if (document.getElementById('ag-profile-style')) return;
    var s = document.createElement('style');
    s.id = 'ag-profile-style';
    s.textContent = [
      // The profile is one page of its own: it scrolls itself, it covers the
      // hub behind it, and the game is played in its own frame inside it.
      '#ag-wrap.ag-profile{bottom:0;padding:0;display:block;overflow:auto;background:#0b1021;pointer-events:auto}',
      '.ps{--wood:#3a2412;--wood-dark:#231508;--rim:#140c0a;--chip:#7a4a1c;--gold:#ffcf3f;--text:#fdf6e8;--dim:#c3ac8e;--ok:#57d68a;--bad:#ff7b6b;--wumpa:#ff8b1e;position:relative;min-height:100vh;padding:calc(92px + env(safe-area-inset-top,0px)) 12px 44px;color:var(--text);font-family:ui-monospace,"Courier New",monospace;-webkit-font-smoothing:none;background:radial-gradient(120% 60% at 50% 0%,#173026 0%,#0b1620 55%,#0b1021 100%)}',
      '.ps-bar{position:fixed;z-index:20;top:0;left:0;right:0;border-bottom:4px solid var(--rim);background:linear-gradient(#43260a,#231508);box-shadow:0 4px 0 rgba(0,0,0,.5)}',
      '.ps-bar-in,.ps-main{width:100%;max-width:560px;margin:0 auto}',
      '.ps-bar-in{display:flex;align-items:center;gap:10px;padding:9px 12px}',
      '.ps-shut{display:flex;height:34px;width:34px;flex:none;align-items:center;justify-content:center;border:3px solid var(--rim);background:var(--chip);color:var(--gold);cursor:pointer;box-shadow:0 3px 0 var(--rim)}',
      '.ps-shut:active{transform:translateY(2px);box-shadow:none}',
      '.ps-title{margin:0;flex:1;color:var(--gold);font-family:"Press Start 2P","Courier New",monospace;font-size:11px;font-weight:700;line-height:1.5;text-shadow:2px 2px 0 var(--rim)}',
      '.ps-flag{flex:none;border:3px solid var(--rim);background:#14502c;color:#b9f0c8;padding:5px 7px;font-family:"Press Start 2P","Courier New",monospace;font-size:7px;font-weight:700}',
      '.ps-main{padding:0}',
      '.ps-card{background:linear-gradient(#3a2412,#231508);border:4px solid var(--rim);box-shadow:inset 0 0 0 3px #a86a2c,0 6px 0 rgba(0,0,0,.45);border-radius:12px;overflow:hidden}',
      '.ps-id{display:flex;align-items:center;gap:12px;padding:14px}',
      '.ps-face{display:flex;height:62px;width:62px;flex:none;align-items:center;justify-content:center;overflow:hidden;border:4px solid var(--rim);border-radius:10px;background:#0f2a18;color:var(--gold);font-size:28px;font-weight:700;cursor:pointer;box-shadow:inset 0 0 0 3px #2f8f4e}',
      '.ps-face svg{display:block;height:100%;width:100%;image-rendering:pixelated}',
      '.ps-who{min-width:0;flex:1}',
      '.ps-name{margin:0;color:var(--gold);font-family:"Press Start 2P","Courier New",monospace;font-size:9px;font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-shadow:2px 2px 0 var(--rim)}',
      '.ps-mail{margin:7px 0 0;font-size:12px;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ps-head{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin:18px 0 7px;padding:0 3px;color:var(--gold);font-family:"Press Start 2P","Courier New",monospace;font-size:8px;font-weight:700;text-transform:uppercase;text-shadow:2px 2px 0 var(--rim)}',
      '.ps-head b{color:var(--dim);font-size:7px;font-weight:400}',
      '.ps-row{display:flex;width:100%;align-items:center;gap:12px;min-height:56px;border:0;border-top:3px solid #5a3616;padding:12px 14px;background:none;color:inherit;font-family:inherit;font-size:inherit;text-align:left}',
      '.ps-row:first-child{border-top:0}',
      'button.ps-row{cursor:pointer}',
      'button.ps-row:hover{background:rgba(255,207,63,.08)}',
      '.ps-label{flex:1;min-width:0;font-size:14px;font-weight:700;color:var(--text)}',
      '.ps-sub{display:block;margin-top:4px;font-size:11px;font-weight:400;color:var(--dim);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}',
      '.ps-danger .ps-label,.ps-danger .ps-go{color:var(--bad)}',
      '.ps-go{display:flex;flex:none;align-items:center;color:var(--dim);transition:transform .18s}',
      '.ps-go.ps-open{transform:rotate(90deg)}',
      '.ps-panel{border-top:3px solid #5a3616;padding:12px 14px 14px;display:grid;gap:11px}',
      '.ps-panel[hidden]{display:none}',
      '.ps-field{display:grid;gap:6px}',
      '.ps-field span{font-size:11px;font-weight:700;color:var(--dim)}',
      '.ps-input{min-height:46px;width:100%;box-sizing:border-box;border:3px solid var(--rim);border-radius:9px;background:#1a1008;padding:0 12px;color:var(--text);font-family:inherit;font-size:15px}',
      '.ps-input::placeholder{color:#7d6a52}',
      '.ps-input:focus{outline:none;box-shadow:0 0 0 3px var(--gold)}',
      '.ps-btn{min-height:46px;border:3px solid var(--rim);border-radius:9px;background:var(--wumpa);padding:0 14px;color:#160c04;font-family:inherit;font-size:14px;font-weight:700;cursor:pointer;box-shadow:0 4px 0 var(--rim)}',
      '.ps-btn:disabled{opacity:.55;cursor:default}',
      '.ps-btn:active{transform:translateY(2px);box-shadow:0 1px 0 var(--rim)}',
      '.ps-btn.ps-ghost{background:none;border:3px solid #5a3616;color:var(--dim);box-shadow:none}',
      '.ps-pair{display:flex;gap:8px}',
      '.ps-pair>button{flex:1}',
      '.ps-msg{margin:0;font-size:12px;line-height:1.5;color:var(--dim)}',
      '.ps-msg:empty{display:none}',
      '.ps-msg.ps-ok{color:var(--ok)}',
      '.ps-msg.ps-bad{color:var(--bad)}',
      // The ten avatars: five in a row, the chosen one ringed in gold.
      '.ps-grid{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;padding:12px}',
      '.ps-tile{display:flex;flex-direction:column;align-items:center;gap:5px;min-width:0;border:3px solid var(--rim);border-radius:9px;background:#1a1008;padding:6px 3px;color:var(--dim);font-family:inherit;font-size:inherit;cursor:pointer}',
      '.ps-tile svg{display:block;width:100%;height:auto;image-rendering:pixelated}',
      '.ps-tile span{max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:"Press Start 2P","Courier New",monospace;font-size:6px}',
      '.ps-tile[aria-pressed="true"]{border-color:var(--gold);background:#26340f;color:var(--gold);box-shadow:inset 0 0 0 2px var(--gold)}',
      // The wallet: the chain, the address and the dollars it holds, read live.
      '.ps-chain{display:flex;gap:6px;padding:12px 12px 0}',
      '.ps-chain button{flex:1;min-height:36px;border:3px solid var(--rim);border-radius:8px;background:#1a1008;color:var(--dim);font-family:"Press Start 2P","Courier New",monospace;font-size:6px;cursor:pointer}',
      '.ps-chain button[aria-pressed="true"]{background:var(--wumpa);color:#160c04}',
      '.ps-wallet-body{display:grid;gap:10px;padding:12px 14px 14px}',
      // A body that is hidden is out of the layout, as every hidden box is: the
      // grid above would otherwise keep it on the page.
      '.ps-wallet-body[hidden]{display:none}',
      '.ps-usd{margin:0;color:var(--gold);font-family:"Press Start 2P","Courier New",monospace;font-size:22px;line-height:1.2;text-shadow:2px 2px 0 var(--rim)}',
      '.ps-usd small{display:block;margin-top:8px;color:var(--dim);font-family:ui-monospace,"Courier New",monospace;font-size:12px;font-weight:400;text-shadow:none}',
      '.ps-addr{margin:0;word-break:break-all;color:var(--text);font-size:13px}',
      '.ps-live{display:inline-flex;align-items:center;gap:6px;color:var(--ok);font-size:11px}',
      '.ps-live i{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--ok);animation:psPulse 1.6s steps(2,end) infinite}',
      '.ps-live.ps-off{color:var(--bad)}',
      '.ps-live.ps-off i{background:var(--bad);animation:none}',
      '@keyframes psPulse{50%{opacity:.25}}',
      '.ps-line{margin:0;padding:12px 3px 0;font-size:11px;line-height:1.6;color:var(--dim)}',
      '.ps-foot{padding:22px 0 0;text-align:center;color:#9a8467;font-size:10px;line-height:1.7}',
      '.ps-out{width:100%;margin:20px 0 0}',
      // The game's own frame in the page: 16:9 on a phone, and its own size
      // when the phone is on its side, so the whole level is in view.
      '.ps-play{position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;width:100%;aspect-ratio:16/9;padding:0;overflow:hidden;border:4px solid var(--rim);border-radius:10px;background:#0b1021;box-shadow:inset 0 0 0 3px #2f8f4e}',
      '.ps-play .ps-frame{display:block;width:100%;height:100%;border:0;background:#0b1021}',
      '.ps-play .ps-msg{margin:0;padding:0 16px;text-align:center}',
      '.ps-play .ps-btn{min-height:44px;padding:0 18px}',
      '.ps-play:fullscreen{aspect-ratio:auto;width:100vw;height:100vh;border:0;border-radius:0;box-shadow:none}',
      // A browser that cannot take a box full screen (iPhone Safari) fills the
      // viewport with it instead, over the profile and its bar.
      '.ps-play.ps-full{position:fixed;inset:0;z-index:50;width:100vw;height:100dvh;aspect-ratio:auto;border:0;border-radius:0;box-shadow:none;padding:env(safe-area-inset-top,0px) 0 env(safe-area-inset-bottom,0px);background:#0b1021}',
      '.ps-fullbtn{position:absolute;top:10px;right:10px;z-index:2;min-height:34px;padding:0 10px;font-size:7px;font-family:"Press Start 2P","Courier New",monospace}',
      '.ps-best{margin:0;padding:0 13px 10px}',
      '@media (max-height:520px) and (orientation:landscape){.ps-play{aspect-ratio:auto;height:88vh}}',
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

  // ---- The wallet: read here, never signed here. ----
  // The page sends the address and the session token to the site's own wallet
  // service, which reads the balance on the chain and the dollar price from
  // public endpoints. The page holds no key and makes no transaction; when the
  // chain or the price cannot be read, the figure says so instead of a guess.
  var wallet = { data: null, message: '', tone: '', at: 0, chain: 'btc', timer: null };

  function walletRequest(method, body) {
    var url = WALLET + (method === 'GET' ? '?token=' + encodeURIComponent(token) : '');
    var options = { method: method, headers: { 'content-type': 'application/json' }, cache: 'no-store' };
    if (body) options.body = JSON.stringify(body);
    return fetch(url, options)
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          return { ok: r.ok, status: r.status, body: j };
        });
      })
      .catch(function () { return { ok: false, status: 0, body: {} }; });
  }

  function walletFailure(res) {
    if (res.status === 401 || res.status === 403) return 'Your session has ended. Sign in again.';
    if (res.status === 404 || res.status === 405 || res.status === 501) return 'This server does not keep wallets yet.';
    if (res.status === 0) return 'No connection to the server.';
    var body = res.body || {};
    var said = body.message || body.error || body.detail || '';
    if (said && typeof said === 'object') said = said.message || '';
    if (typeof said === 'string' && said) return said;
    return 'The wallet was not read.';
  }

  function walletRead() {
    if (!token) return Promise.resolve(null);
    return walletRequest('GET').then(function (res) {
      if (res.ok) {
        var body = res.body || {};
        wallet.data = body.wallet && body.wallet.address ? body.wallet : null;
        wallet.at = Date.now();
        wallet.message = '';
        wallet.tone = '';
        return wallet.data;
      }
      wallet.message = walletFailure(res);
      wallet.tone = 'ps-bad';
      return null;
    });
  }

  function walletStop() {
    if (wallet.timer) { clearInterval(wallet.timer); wallet.timer = null; }
  }

  // The page itself: the account at the top, the ten game avatars, the wallet
  // and the password under it, one way out, and one way back to the game.
  function profileInto(sheet) {
    profileStyle();
    var openedAt = 0;
    try { openedAt = (window.performance && window.performance.now()) || Date.now(); } catch (e) { openedAt = Date.now(); }
    var state = { avatar: avatarSaved(), chain: wallet.chain };
    var page = el('div', 'ps');
    page.id = 'ag-profile';

    // The page's own tick: the fruit's two notes, made by the level's sound.
    function tick() { play('coin'); }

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

    // ---- The bar: the way out, the name of the page and that it is signed in. ----
    var bar = el('header', 'ps-bar');
    var barIn = el('div', 'ps-bar-in');
    var shut = el('button', 'ps-shut');
    shut.type = 'button';
    shut.setAttribute('aria-label', 'Close the profile');
    shut.innerHTML = icon('Close', 20);
    shut.onclick = close;
    barIn.appendChild(shut);
    barIn.appendChild(el('h1', 'ps-title', 'Profile'));
    barIn.appendChild(el('span', 'ps-flag', 'Signed in'));
    bar.appendChild(barIn);
    page.appendChild(bar);

    var main = el('main', 'ps-main');
    page.appendChild(main);

    // ---- The account: its avatar, its name and the address that signs in. ----
    var identity = el('section', 'ps-card ps-id');
    identity.setAttribute('aria-label', 'Your account');
    var face = el('button', 'ps-face');
    face.type = 'button';
    face.setAttribute('aria-label', 'Choose your avatar');
    identity.appendChild(face);
    var who = el('div', 'ps-who');
    var name = el('p', 'ps-name');
    var mail = el('p', 'ps-mail');
    who.appendChild(name);
    who.appendChild(mail);
    identity.appendChild(who);
    main.appendChild(identity);

    // ---- The ten game avatars: one of them is the picture, never a file. ----
    var picks = heading('Avatar', AVATARS.length + ' game avatars');
    var grid = el('div', 'ps-grid');
    var tiles = AVATARS.map(function (avatar) {
      var tile = el('button', 'ps-tile');
      tile.type = 'button';
      tile.setAttribute('aria-pressed', 'false');
      tile.setAttribute('aria-label', avatar.name);
      tile.innerHTML = avatarSvg(avatar);
      tile.appendChild(el('span', '', avatar.name));
      tile.onclick = function () {
        state.avatar = avatar.id;
        avatarPick(avatar.id);
        tick();
        paint();
      };
      grid.appendChild(tile);
      return { id: avatar.id, node: tile };
    });
    picks.appendChild(grid);
    // The avatar at the top is the way to the ten: it brings them into view.
    face.onclick = function () {
      if (grid.scrollIntoView) grid.scrollIntoView({ block: 'center' });
    };

    // The way out is the last thing on the page, under the wallet and the
    // password: it is the only control that leaves this account.
    var signOut = plain('Sign out', 'Leave this account on this device');
    signOut.className = 'ps-row ps-danger ps-out';
    signOut.onclick = function () { walletStop(); save(null); close(); chip(); };

    // ---- The wallet: a foreign wallet the player adds, read in dollars, live. ----
    // The page keeps no key and makes no transaction: the address goes to the
    // site's own wallet service, which reads the balance on the chain and the
    // dollar price from public endpoints, and the figure below is that product.
    var purse = heading('Wallet', 'Live in dollars');
    var walletAdd = el('div', 'ps-wallet-body');
    var chainRow = el('div', 'ps-chain');
    var chainButtons = WALLET_CHAINS.map(function (chain) {
      var b = el('button', '', chain.mark);
      b.type = 'button';
      b.setAttribute('aria-pressed', chain.id === state.chain ? 'true' : 'false');
      b.setAttribute('aria-label', chain.name + ' wallet');
      b.onclick = function () {
        state.chain = chain.id;
        wallet.chain = chain.id;
        paintChain();
        tick();
      };
      chainRow.appendChild(b);
      return { id: chain.id, node: b };
    });
    walletAdd.appendChild(chainRow);
    var addressField = field('Wallet address', 'text', 'off');
    addressField.input.spellcheck = false;
    addressField.input.placeholder = 'bc1… / 0x… / T…';
    walletAdd.appendChild(addressField.wrap);
    var walletSave = el('button', 'ps-btn', 'Add wallet');
    walletSave.type = 'button';
    walletAdd.appendChild(walletSave);
    var walletMsg = note(wallet.message);
    walletMsg.className = 'ps-msg' + (wallet.tone ? ' ' + wallet.tone : '');
    walletAdd.appendChild(walletMsg);
    walletAdd.appendChild(el('p', 'ps-line',
      'Watch only: the page reads the address and never signs it, so the dollars ' +
      'the site pays you into show here, live, and nothing can be spent from here.'));
    purse.appendChild(walletAdd);

    var walletOn = el('div', 'ps-wallet-body');
    walletOn.hidden = true;
    var walletUsd = el('p', 'ps-usd', '—');
    var walletSub = el('small', '', 'BTC');
    walletUsd.appendChild(walletSub);
    walletOn.appendChild(walletUsd);
    var walletLive = el('span', 'ps-live');
    walletLive.appendChild(el('i'));
    walletLive.appendChild(el('span', '', 'Live'));
    walletOn.appendChild(walletLive);
    var walletAddr = el('p', 'ps-addr', '');
    walletOn.appendChild(walletAddr);
    var walletAgo = el('p', 'ps-msg', '');
    walletOn.appendChild(walletAgo);
    var walletPair = el('div', 'ps-pair');
    var walletRefresh = el('button', 'ps-btn', 'Refresh');
    walletRefresh.type = 'button';
    var walletRemove = el('button', 'ps-btn ps-ghost', 'Remove');
    walletRemove.type = 'button';
    walletPair.appendChild(walletRefresh);
    walletPair.appendChild(walletRemove);
    walletOn.appendChild(walletPair);
    var purseMsg = note('');
    walletOn.appendChild(purseMsg);
    purse.appendChild(walletOn);

    function paintChain() {
      chainButtons.forEach(function (choice) {
        choice.node.setAttribute('aria-pressed', state.chain === choice.id ? 'true' : 'false');
      });
    }

    function paintWallet() {
      var record = wallet.data;
      walletAdd.hidden = !!record;
      walletOn.hidden = !record;
      if (!record) {
        walletMsg.textContent = wallet.message || '';
        walletMsg.className = 'ps-msg' + (wallet.tone ? ' ' + wallet.tone : '');
        return;
      }
      walletUsd.textContent = money(record.usd);
      walletSub.textContent = coinAmount(record.amount, record.chain) ||
        String(record.chain || '').toUpperCase();
      walletUsd.appendChild(walletSub);
      walletLive.className = 'ps-live' + (record.live ? '' : ' ps-off');
      walletLive.lastChild.textContent = record.live ? 'Live' : 'Not read';
      walletAddr.textContent = shortAddress(record.address);
      walletAddr.title = String(record.address || '');
      var seconds = wallet.at ? Math.max(0, Math.round((Date.now() - wallet.at) / 1000)) : 0;
      walletAgo.textContent = (record.reason ? record.reason + ' · ' : '') +
        (wallet.at ? 'read ' + seconds + 's ago' : 'not read yet');
    }

    walletSave.onclick = function () {
      var address = String(addressField.input.value || '').trim();
      if (!address) return say(walletMsg, 'Enter the address of your wallet.', 'ps-bad');
      walletSave.disabled = true;
      say(walletMsg, 'Adding the wallet…', '');
      walletRequest('POST', { token: token, address: address, chain: state.chain })
        .then(function (res) {
          walletSave.disabled = false;
          if (res.ok && res.body && res.body.wallet && res.body.wallet.address) {
            wallet.data = res.body.wallet;
            wallet.at = Date.now();
            wallet.message = '';
            wallet.tone = '';
            addressField.input.value = '';
            tick();
            paintWallet();
            return;
          }
          say(walletMsg, res.ok ? 'The wallet was not read.' : walletFailure(res), 'ps-bad');
        });
    };

    walletRefresh.onclick = function () {
      walletRefresh.disabled = true;
      say(purseMsg, 'Reading the chain…', '');
      walletRead().then(function () {
        walletRefresh.disabled = false;
        paintWallet();
        say(purseMsg, wallet.message || '', wallet.message ? 'ps-bad' : '');
      });
    };

    walletRemove.onclick = function () {
      walletRemove.disabled = true;
      walletRequest('DELETE', { token: token }).then(function (res) {
        walletRemove.disabled = false;
        if (res.ok) {
          wallet.data = null;
          wallet.at = 0;
          wallet.message = '';
          wallet.tone = '';
          tick();
          paintWallet();
          return;
        }
        say(purseMsg, walletFailure(res), 'ps-bad');
      });
    };

    // ---- Petros AI advisor: profile and wallet guidance from real account data. ----
    // Only the allowlisted summary fields travel: no email, token or wallet
    // address ever leaves this page for the AI core.
    var advice = heading('Petros AI advisor', 'Profile & finance');
    var adviceLine = el('p', 'ps-line',
      'Ask the central AI core for a personal profile insight or a read of your wallet, using the real data on this page.');
    advice.appendChild(adviceLine);
    var adviceRow = el('div', 'ps-pair');
    var profileAsk = el('button', 'ps-btn', 'Profile insight');
    profileAsk.type = 'button';
    var financeAsk = el('button', 'ps-btn ps-ghost', 'Finance insight');
    financeAsk.type = 'button';
    adviceRow.appendChild(profileAsk);
    adviceRow.appendChild(financeAsk);
    advice.appendChild(adviceRow);
    var adviceOut = note('');
    adviceOut.setAttribute('aria-live', 'polite');
    advice.appendChild(adviceOut);

    function advisorContext() {
      var record = wallet.data;
      var scores = levelScores().slice(0, 3).map(function (one) {
        return { score: Number(one.score) || 0, name: String(one.name || '').slice(0, 60) };
      });
      return {
        page: 'account_profile',
        locale: document.documentElement.lang || 'en',
        profile: {
          name: String((user && (user.display_name || user.username)) || name.textContent || '').split('@')[0].slice(0, 80),
          rank: String((user && user.rank_tier) || '').slice(0, 40),
          avatar: String((avatarOf(state.avatar) || {}).name || state.avatar || '').slice(0, 40)
        },
        level_scores: scores,
        wallet: record
          ? { chain: record.chain, usd: record.usd, amount: record.amount, live: !!record.live }
          : null
      };
    }

    function askAdvisor(feature, prompt) {
      if (!window.AigameriaAI || typeof window.AigameriaAI.ask !== 'function') {
        say(adviceOut, 'The AI core is not loaded on this page.', 'ps-bad');
        return;
      }
      profileAsk.disabled = true;
      financeAsk.disabled = true;
      say(adviceOut, 'Petros AI is reading your account…', '');
      window.AigameriaAI.ask({
        feature: feature,
        message: prompt,
        context: advisorContext()
      }).then(function (result) {
        var answer = String((result && result.answer) || '').trim();
        say(adviceOut, answer || 'Petros AI returned no advice this time.', answer ? '' : 'ps-bad');
      }).catch(function (error) {
        say(adviceOut, (error && error.message) || 'Petros AI could not answer right now.', 'ps-bad');
      }).then(function () {
        profileAsk.disabled = false;
        financeAsk.disabled = false;
      });
    }

    profileAsk.onclick = function () {
      askAdvisor('profile', 'Give me a personal gamer profile insight and concrete next steps on AIGAMERIA based only on my real account data.');
    };
    financeAsk.onclick = function () {
      askAdvisor('finance', 'Analyse my wallet and economy situation on AIGAMERIA and suggest realistic next steps based only on the data provided. This is not financial advice.');
    };

    // ---- The password: the only way in, changed here with the token. ----
    var safety = heading('Password');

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

    // ---- The game: the free game is played here, in the page's own frame. ----
    // The page is one screen: the account above (its avatars, its wallet and its
    // password) and the game below them, in its own 16:9 frame, so nothing of
    // the game is drawn behind the cards and nothing overlaps them.
    var plays = heading('Play', 'Claude Bandicoot 2.0 · MIT');
    var playRecord = el('p', 'ps-msg ps-best', '');
    plays.appendChild(playRecord);
    var playBox = el('div', 'ps-play');
    plays.appendChild(playBox);
    levelFrameInto(playBox, paint);

    // The sign out, then the way back: the two ends of the page.
    main.appendChild(signOut);

    var foot = el('div', 'ps-foot');
    var back = el('button', 'ps-btn ps-ghost', 'Back to the game');
    back.type = 'button';
    back.onclick = close;
    foot.appendChild(back);
    main.appendChild(foot);

    // The page's own record: how long it took to open, and the credit of the
    // free game behind it, so the game is named where it is played.
    var openedMs = 0;
    try {
      var milestone = (window.performance && window.performance.now) ? window.performance.now() : Date.now();
      openedMs = Math.max(0, Math.round(milestone - openedAt));
    } catch (e) { openedMs = 0; }
    var footLine = el('p', 'ps-msg', '');
    foot.appendChild(footLine);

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

      var chosen = avatarOf(state.avatar);
      if (chosen) {
        face.innerHTML = avatarSvg(chosen);
        face.setAttribute('aria-label', chosen.name + ': choose another avatar');
      } else {
        face.textContent = String(name.textContent).charAt(0).toUpperCase();
        face.setAttribute('aria-label', 'Choose your avatar');
      }

      tiles.forEach(function (tile) {
        tile.node.setAttribute('aria-pressed', state.avatar === tile.id ? 'true' : 'false');
      });

      paintChain();
      paintWallet();
      paintRecord();

      var level = null;
      try { level = window.agGame && window.agGame.read ? window.agGame.read() : null; } catch (e) { level = null; }
      footLine.textContent = 'Page ' + openedMs + ' ms · game: Claude Bandicoot 2.0 by ' +
        LEVEL_BY + ' (MIT)' + (level && level.fps ? ' · ' + level.fps + ' fps' : '');
    }

    // The game's record on the profile: the best run it saved on this device.
    function paintRecord() {
      var top = levelRecord();
      if (!top) {
        playRecord.textContent = 'No record yet — a run sets it.';
        playRecord.className = 'ps-msg ps-best';
        return;
      }
      playRecord.textContent = 'Record ' + top.score.toLocaleString() + ' pts' +
        (top.name && top.name !== 'Player' ? ' · ' + top.name : '');
      playRecord.className = 'ps-msg ps-best ps-ok';
    }

    // The game writes its record from its own frame: the page hears the write
    // and paints the new record without waiting for the next read.
    function heard(ev) {
      if (ev.key === SCORES_KEY || ev.key === null) paint();
    }
    window.addEventListener('storage', heard);
    profileOff = function () { window.removeEventListener('storage', heard); };

    paint();
    sheet.appendChild(page);

    // The dollars are read live while the page is open: once when it opens, then
    // every thirty seconds, so the figure is never older than half a minute and
    // the public endpoints are asked at a rate they answer at.
    walletRead().then(function () { paint(); });
    walletStop();
    wallet.timer = setInterval(function () {
      walletRead().then(function () { paint(); });
      paintRecord();
    }, 30000);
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

    // A signed-in player gets the account's own page: the embedded game runs
    // behind it, so the page opens on the game, and the cards sit over it.
    if (mode === 'out') {
      sheet.className = 'ag-profile';
      // The tube keeps its glow over the cards, and its scan lines stay for the
      // game, so the text is read as text.
      crt.className = 'ps-soft';
      profileInto(sheet);
      document.body.appendChild(sheet);
      return;
    }

    // The sign in opens on the embedded game, with the card over it.
    level();

    var card = el('div');
    card.id = 'ag-card';
    card.appendChild(el('h1', 'title', 'Player authentication'));

    var status = el('div', 'status');
    var coins = el('span');
    coins.id = 'ag-coins';
    coins.appendChild(el('i'));
    coins.appendChild(document.createTextNode('FRUIT ×00'));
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
    emailInput.placeholder = 'player@island.com';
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
      'x or shift: spin, and a crate breaks',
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
    window.AigameriaGameSub = { open: openSub, close: closeSub };
    document.addEventListener('click', gate, true);
    document.addEventListener('click', socialClick, true);
    document.addEventListener('click', profileClick, true);
    chip();
    renameHubButton();
    bindGameSub();
    restore();
    setInterval(function () { chip(); renameHubButton(); bindGameSub(); }, 4000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

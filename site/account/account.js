/* code-studio: player authentication - the arcade sign in and register of Aigameria */
(function () {
  'use strict';
  var K = 'aigameria.token', U = 'aigameria.user', API = '/api/v1/users/';
  var token = '', user = null, sheet = null, mode = 'in';
  var C = {
    blue: '#4a90e2', blueDark: '#2f6fb8', yellow: '#ffd400', yellowDark: '#c9a400',
    black: '#0b0b0b', white: '#f7f7f7', orange: '#e25b12', red: '#c81f1f',
  };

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

  function css() {
    if (document.getElementById('ag-style')) return;
    var s = document.createElement('style');
    s.id = 'ag-style';
    s.textContent = [
      // The machine: blue scanlines, a vignette, and a card that does not move.
      '#ag-chip{position:fixed;z-index:70;top:12px;right:12px;border:3px solid ' + C.black + ';background:' + C.yellow + ';color:' + C.black + ';padding:8px 12px;font:700 12px/1 ui-monospace,"Courier New",monospace;letter-spacing:.12em;text-transform:uppercase;box-shadow:0 4px 0 ' + C.black + ';cursor:pointer}',
      '#ag-chip:hover{background:' + C.orange + ';color:' + C.white + '}',
      '#ag-chip.on{background:' + C.black + ';color:' + C.yellow + ';border-color:' + C.yellow + '}',
      // The frame draws the sky; the wrap only holds the card over it.
      '#ag-wrap{position:fixed;inset:0;z-index:95;display:flex;align-items:flex-start;justify-content:center;padding:78px 14px 96px;overflow:auto;color:' + C.white + ';font-family:ui-monospace,"Courier New",monospace;-webkit-font-smoothing:none}',
      '#ag-wrap::before{content:"";position:fixed;inset:0;pointer-events:none;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 55%,rgba(0,0,0,.28) 100%)}',
      '#ag-game{position:fixed;inset:0;z-index:90;display:block;width:100%;height:100%;image-rendering:pixelated}',
      '#ag-hud{position:fixed;z-index:96;top:12px;left:12px;display:flex;gap:6px;flex-wrap:wrap;max-width:92vw;font:700 10px/1 ui-monospace,"Courier New",monospace;letter-spacing:.10em;color:' + C.yellow + '}',
      '#ag-hud span{border:2px solid ' + C.black + ';background:' + C.black + ';padding:6px 7px;box-shadow:0 3px 0 rgba(0,0,0,.4)}',
      '#ag-left,#ag-right,#ag-jump{position:fixed;z-index:96;bottom:18px;width:62px;height:62px;border:3px solid ' + C.black + ';background:' + C.yellow + ';color:' + C.black + ';font:700 22px/1 ui-monospace,"Courier New",monospace;box-shadow:0 5px 0 ' + C.black + ';cursor:pointer;touch-action:none;user-select:none;-webkit-user-select:none}',
      '#ag-left{left:18px}',
      '#ag-right{left:88px}',
      '#ag-jump{right:18px;background:' + C.orange + ';color:' + C.white + '}',
      '#ag-left:active,#ag-right:active,#ag-jump:active{transform:translateY(3px);box-shadow:0 2px 0 ' + C.black + '}',
      '#ag-card{position:relative;width:100%;max-width:430px;text-align:center;animation:ag-in .18s steps(3) both}',
      '@keyframes ag-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}',
      '#ag-card .brand{display:inline-block;margin:0 0 18px;padding:6px 10px;border:3px solid ' + C.black + ';background:' + C.black + ';color:' + C.yellow + ';text-decoration:none;font:700 16px/1 inherit;letter-spacing:.22em;text-transform:uppercase;text-shadow:2px 2px 0 ' + C.blueDark + '}',
      '#ag-card .label{display:block;margin:0 0 10px;color:' + C.yellow + ';font:700 18px/1.2 inherit;letter-spacing:.16em;text-transform:uppercase;text-shadow:3px 3px 0 ' + C.black + ',6px 6px 0 rgba(0,0,0,.35);word-break:break-word}',
      // The panel: black frame, yellow body, orange pillars, black screen for the form.
      '#ag-panel{margin:0 auto;border:4px solid ' + C.black + ';background:' + C.yellow + ';box-shadow:0 10px 0 rgba(0,0,0,.35)}',
      '#ag-panel .bar{height:16px;background:' + C.black + '}',
      '#ag-panel .body{display:flex;align-items:stretch;gap:0;padding:0}',
      '#ag-panel .pillar{width:14px;background:' + C.orange + ';border-right:3px solid ' + C.black + ';border-left:3px solid ' + C.black + '}',
      '#ag-panel .screen{flex:1;min-width:0;background:' + C.black + ';padding:20px 16px;text-align:left}',
      '#ag-card .sub{margin:0 0 16px;color:' + C.white + ';font:400 12px/1.5 inherit;letter-spacing:.06em}',
      '#ag-card .sub button{border:0;background:none;padding:0;color:' + C.yellow + ';font:700 12px/1.5 inherit;letter-spacing:.10em;text-transform:uppercase;cursor:pointer;text-decoration:underline;text-underline-offset:3px}',
      '#ag-card form{margin:0}',
      '#ag-card .group{display:flex;flex-direction:column;gap:10px}',
      '#ag-card .group input{display:block;width:100%;box-sizing:border-box;padding:11px 12px;border:3px solid ' + C.yellow + ';background:' + C.black + ';color:' + C.white + ';font:700 13px/1.2 inherit;letter-spacing:.06em;border-radius:0;box-shadow:0 3px 0 rgba(255,212,0,.28)}',
      '#ag-card .group input::placeholder{color:#9a9a9a;text-transform:uppercase;letter-spacing:.08em}',
      '#ag-card .group input:focus{outline:none;border-color:' + C.white + ';box-shadow:0 0 0 3px ' + C.orange + '}',
      '#ag-card .group input.bad{border-color:' + C.orange + ';box-shadow:0 0 0 3px ' + C.red + '}',
      '#ag-card .err{min-height:0;margin:0;padding:0;color:' + C.orange + ';font:700 11px/1.4 inherit;letter-spacing:.06em;text-transform:uppercase}',
      '#ag-card .err.on{margin:12px 0 0;padding:10px;background:' + C.red + ';color:' + C.white + ';border:3px solid ' + C.black + '}',
      '#ag-card .row{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:14px 0 0;color:' + C.white + ';font:700 10px/1.4 inherit;letter-spacing:.08em;text-transform:uppercase}',
      '#ag-card .row label{display:flex;align-items:center;gap:8px;cursor:pointer}',
      '#ag-card .row input{width:16px;height:16px;margin:0;accent-color:' + C.orange + '}',
      '#ag-card .row button{border:0;background:none;padding:0;color:' + C.yellow + ';font:700 10px/1.4 inherit;letter-spacing:.08em;text-transform:uppercase;cursor:pointer;text-decoration:underline;text-underline-offset:3px}',
      '#ag-card .submit{display:block;width:100%;margin:18px 0 0;padding:13px 16px;border:3px solid ' + C.black + ';background:' + C.yellow + ';color:' + C.black + ';font:700 14px/1 inherit;letter-spacing:.16em;text-transform:uppercase;cursor:pointer;box-shadow:0 5px 0 ' + C.yellowDark + '}',
      '#ag-card .submit:hover{background:' + C.orange + ';color:' + C.white + ';box-shadow:0 5px 0 #8f3607}',
      '#ag-card .submit:active{transform:translateY(3px);box-shadow:0 2px 0 ' + C.yellowDark + '}',
      '#ag-card .submit[disabled]{opacity:.6;cursor:default;transform:none}',
      '#ag-card .guest{display:block;width:100%;margin:14px 0 0;padding:0;border:0;background:none;color:' + C.white + ';font:400 11px/1.5 inherit;letter-spacing:.06em;cursor:pointer;text-decoration:underline;text-underline-offset:3px}',
      // A locked social or arena tab says so, in the machine's own words.
      '[data-locked="1"]::after{content:" [LOCKED]";font-size:11px;font-weight:700;letter-spacing:.06em}',
      '@media (prefers-reduced-motion:reduce){#ag-card{animation:none}}',
    ].join('\n');
    document.head.appendChild(s);
  }

  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function chip() {
    var b = document.getElementById('ag-chip');
    if (!b) { b = document.createElement('button'); b.id = 'ag-chip'; b.type = 'button'; document.body.appendChild(b); }
    b.className = signedIn() ? 'on' : '';
    b.textContent = signedIn() ? '@' + String(user.username).split('@')[0] : 'Sign in';
    b.onclick = function () { open(signedIn() ? 'out' : 'in'); };
    var t = document.querySelectorAll('[data-tab="social"],[data-tab="arena"],[href="/social/"],[href="/arena/"],[href="/social/chat/"]');
    for (var i = 0; i < t.length; i += 1) t[i].setAttribute('data-locked', signedIn() ? '0' : '1');
  }

  function close() {
    if (sheet && sheet.parentElement) sheet.parentElement.removeChild(sheet);
    sheet = null;
    stopGame();
  }

  // The background of the sign in is a small platformer: a white pixel hero on
  // yellow ground and blocks, orange pipes, coins to collect and enemies to stomp.
  // Arrow keys, space or the three buttons move it; the card stays on top.
  var gameLoop = null;

  function game() {
    if (document.getElementById('ag-game')) return;
    var canvas = el('canvas');
    canvas.id = 'ag-game';
    document.body.appendChild(canvas);
    var ctx = canvas.getContext('2d');
    var W = 0, H = 0, dpr = 1, groundY = 0;
    var width = 6400;
    var gaps = [[1200, 1330], [2600, 2760], [4300, 4440], [5300, 5410]];
    var blocks = [], coins = [], pipes = [], enemies = [];
    var hero = { x: 80, y: 0, vy: 0, w: 26, h: 30, face: 1, walk: 0 };
    var camera = 0, score = 0, coinCount = 0, lives = 3;
    var keys = { left: false, right: false };
    var jumpPressed = false, onGround = true, hurtFor = 0;
    var lastFrame = 0;

    function build() {
      blocks = []; coins = []; pipes = []; enemies = [];
      for (var x = 320; x < width - 400; x += 210) {
        var index = Math.round(x / 210);
        blocks.push({ x: x, y: groundY - 128, w: 78, h: 26, question: index % 3 === 0 });
        coins.push({ x: x + 30, y: groundY - 172, taken: false });
        if (index % 5 === 2) pipes.push({ x: x + 140, w: 52, h: 104 });
        if (index % 3 === 1) {
          enemies.push({ x: x + 320, min: x + 220, max: x + 430, y: groundY - 24, dir: -1, alive: true, w: 26, h: 24 });
        }
      }
    }

    function resize() {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth; H = window.innerHeight;
      canvas.width = Math.round(W * dpr);
      canvas.height = Math.round(H * dpr);
      canvas.style.width = W + 'px';
      canvas.style.height = H + 'px';
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      groundY = Math.round(H - 64);
      build();
      if (!hero.y) hero.y = groundY - hero.h;
    }

    function overlap(a, b) {
      return a.x < b.x + (b.w || 26) && a.x + a.w > b.x && a.y < b.y + (b.h || 24) && a.y + a.h > b.y;
    }

    function hurt() {
      lives -= 1;
      score = Math.max(0, score - 50);
      hero.x = Math.max(40, hero.x - 140);
      hero.y = groundY - hero.h;
      hero.vy = 0;
      hurtFor = 0.9;
      if (lives < 1) { lives = 3; coinCount = 0; score = 0; hero.x = 80; }
    }

    function step(dt) {
      var vx = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
      if (vx) { hero.face = vx; hero.walk += dt * 14; }
      hero.x = Math.max(0, Math.min(width - hero.w, hero.x + vx * 180 * dt));
      hero.vy = Math.min(900, hero.vy + 1500 * dt);
      hero.y += hero.vy * dt;
      if (hurtFor > 0) hurtFor -= dt;

      var overGap = false;
      for (var g = 0; g < gaps.length; g += 1) {
        if (hero.x + hero.w - 8 > gaps[g][0] && hero.x + 8 < gaps[g][1]) overGap = true;
      }
      if (!overGap && hero.y + hero.h >= groundY) {
        hero.y = groundY - hero.h;
        hero.vy = 0;
        onGround = true;
      } else {
        onGround = false;
      }
      if (jumpPressed && onGround) { hero.vy = -560; onGround = false; }
      jumpPressed = false;
      if (hero.y > H + 120) hurt();

      for (var i = 0; i < coins.length; i += 1) {
        var coin = coins[i];
        if (!coin.taken && Math.abs(coin.x - (hero.x + hero.w / 2)) < 36 && Math.abs(coin.y - (hero.y + hero.h / 2)) < 44) {
          coin.taken = true;
          coinCount += 1;
          score += 100;
        }
      }
      for (var e = 0; e < enemies.length; e += 1) {
        var enemy = enemies[e];
        if (!enemy.alive) continue;
        enemy.x += enemy.dir * 46 * dt;
        if (enemy.x < enemy.min) { enemy.x = enemy.min; enemy.dir = 1; }
        if (enemy.x > enemy.max) { enemy.x = enemy.max; enemy.dir = -1; }
        if (overlap(hero, enemy)) {
          if (hero.vy > 0 && hero.y + hero.h - 10 < enemy.y + 6) {
            enemy.alive = false;
            score += 200;
            hero.vy = -260;
          } else if (hurtFor <= 0) {
            hurt();
          }
        }
      }
      camera = Math.max(0, Math.min(width - W, hero.x - W * 0.35));
    }

    function sky(x, y, w, h) {
      ctx.fillStyle = '#4a90e2';
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = 'rgba(0,0,0,.14)';
      for (var line = y; line < y + h; line += 4) ctx.fillRect(x, line, w, 2);
    }

    function drawHero() {
      if (hurtFor > 0 && Math.floor(hurtFor * 12) % 2 === 0) return;
      var x = Math.round(hero.x - camera);
      var y = Math.round(hero.y);
      ctx.fillStyle = '#0b0b0b';
      ctx.fillRect(x - 2, y - 2, hero.w + 4, hero.h + 4);
      ctx.fillStyle = '#f7f7f7';
      ctx.fillRect(x, y, hero.w, hero.h);
      ctx.fillStyle = '#0b0b0b';
      ctx.fillRect(x + (hero.face > 0 ? 15 : 6), y + 7, 4, 4);
      var stride = Math.floor(hero.walk) % 2 === 0 ? 0 : 5;
      ctx.fillRect(x + 3, y + hero.h - 6, 7, 4 + stride);
      ctx.fillRect(x + hero.w - 10, y + hero.h - 6, 7, 9 - stride);
    }

    function draw() {
      sky(0, 0, W, H);
      ctx.fillStyle = '#ffd400';
      ctx.fillRect(-camera, groundY, width, H - groundY);
      ctx.fillStyle = '#0b0b0b';
      ctx.fillRect(-camera, groundY, width, 4);
      ctx.fillStyle = 'rgba(0,0,0,.22)';
      for (var bx = 0; bx < width; bx += 32) {
        ctx.fillRect(bx - camera + 3, groundY + 10, 12, 3);
        ctx.fillRect(bx - camera + 14, groundY + 18, 12, 3);
      }
      for (var g = 0; g < gaps.length; g += 1) {
        sky(gaps[g][0] - camera, groundY, gaps[g][1] - gaps[g][0], H - groundY);
      }

      for (var p = 0; p < pipes.length; p += 1) {
        var pipe = pipes[p];
        var px = Math.round(pipe.x - camera);
        if (px > W || px + pipe.w < 0) continue;
        ctx.fillStyle = '#0b0b0b';
        ctx.fillRect(px - 4, groundY - pipe.h - 4, pipe.w + 8, pipe.h + 4);
        ctx.fillStyle = '#e25b12';
        ctx.fillRect(px, groundY - pipe.h, pipe.w, pipe.h);
        ctx.fillStyle = '#0b0b0b';
        ctx.fillRect(px + pipe.w - 12, groundY - pipe.h, 12, pipe.h);
        ctx.fillRect(px - 8, groundY - pipe.h - 18, pipe.w + 16, 14);
        ctx.fillStyle = '#e25b12';
        ctx.fillRect(px - 5, groundY - pipe.h - 15, pipe.w + 10, 8);
      }

      for (var b = 0; b < blocks.length; b += 1) {
        var block = blocks[b];
        var gx = Math.round(block.x - camera);
        if (gx > W || gx + block.w < 0) continue;
        ctx.fillStyle = '#0b0b0b';
        ctx.fillRect(gx - 3, block.y - 3, block.w + 6, block.h + 6);
        if (block.question) {
          ctx.fillStyle = '#ffd400';
          ctx.fillRect(gx, block.y, block.w, block.h);
          ctx.fillStyle = '#0b0b0b';
          ctx.fillRect(gx + block.w / 2 - 3, block.y + 5, 7, 4);
          ctx.fillRect(gx + block.w / 2 + 1, block.y + 8, 5, 4);
          ctx.fillRect(gx + block.w / 2 - 1, block.y + 12, 5, 3);
          ctx.fillRect(gx + block.w / 2 - 1, block.y + 18, 5, 4);
        } else {
          ctx.fillStyle = '#c9a400';
          ctx.fillRect(gx, block.y, block.w, block.h);
          ctx.fillStyle = '#ffd400';
          ctx.fillRect(gx + 3, block.y + 3, block.w / 2 - 5, block.h - 6);
          ctx.fillRect(gx + block.w / 2 + 2, block.y + 3, block.w / 2 - 5, block.h - 6);
        }
      }

      for (var c = 0; c < coins.length; c += 1) {
        var coin = coins[c];
        if (coin.taken) continue;
        var cx = Math.round(coin.x - camera);
        if (cx > W || cx < -20) continue;
        ctx.fillStyle = '#0b0b0b';
        ctx.fillRect(cx - 9, coin.y - 9, 18, 18);
        ctx.fillStyle = '#ffd400';
        ctx.fillRect(cx - 6, coin.y - 6, 12, 12);
        ctx.fillStyle = '#0b0b0b';
        ctx.fillRect(cx - 2, coin.y - 3, 4, 6);
      }

      for (var n = 0; n < enemies.length; n += 1) {
        var enemy = enemies[n];
        if (!enemy.alive) continue;
        var ex = Math.round(enemy.x - camera);
        if (ex > W || ex < -30) continue;
        ctx.fillStyle = '#0b0b0b';
        ctx.fillRect(ex - 2, enemy.y - 2, enemy.w + 4, enemy.h + 4);
        ctx.fillStyle = '#e25b12';
        ctx.fillRect(ex, enemy.y, enemy.w, enemy.h - 6);
        ctx.fillStyle = '#0b0b0b';
        ctx.fillRect(ex + 4, enemy.y + 6, 5, 5);
        ctx.fillRect(ex + enemy.w - 9, enemy.y + 6, 5, 5);
        ctx.fillStyle = '#f7f7f7';
        ctx.fillRect(ex + 3, enemy.y + enemy.h - 5, 8, 5);
        ctx.fillRect(ex + enemy.w - 11, enemy.y + enemy.h - 5, 8, 5);
      }

      drawHero();
    }

    function hudText() {
      var scoreEl = document.getElementById('ag-score');
      var coinEl = document.getElementById('ag-coins');
      var lifeEl = document.getElementById('ag-lives');
      if (scoreEl) scoreEl.textContent = 'Score ' + score;
      if (coinEl) coinEl.textContent = 'Coins ' + coinCount;
      if (lifeEl) lifeEl.textContent = 'Lives ' + lives;
    }

    function frame(now) {
      var dt = Math.min(0.034, Math.max(0.001, (now - lastFrame) / 1000 || 0.016));
      lastFrame = now;
      step(dt);
      draw();
      hudText();
      gameLoop = window.requestAnimationFrame(frame);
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
    control('◀', 'ag-left', function () { keys.left = true; }, function () { keys.left = false; });
    control('▶', 'ag-right', function () { keys.right = true; }, function () { keys.right = false; });
    control('⤒', 'ag-jump', function () { jumpPressed = true; }, function () {});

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

    // The state a browser check reads and the keys it can press, without a keyboard.
    window.agGame = {
      read: function () { return { x: Math.round(hero.x), y: Math.round(hero.y), coins: coinCount, score: score, lives: lives }; },
      press: function (name) {
        if (name === 'jump') jumpPressed = true;
        else if (name === 'left') keys.left = true;
        else if (name === 'right') keys.right = true;
      },
      release: function (name) {
        if (name === 'left') keys.left = false;
        if (name === 'right') keys.right = false;
      },
      stop: function () { if (gameLoop) window.cancelAnimationFrame(gameLoop); gameLoop = null; },
    };

    window.addEventListener('resize', resize);
    resize();
    lastFrame = 0;
    frame(0);
  }

  function stopGame() {
    if (window.agGame && window.agGame.stop) window.agGame.stop();
    var canvas = document.getElementById('ag-game');
    if (canvas && canvas.parentElement) canvas.parentElement.removeChild(canvas);
    var left = document.getElementById('ag-left');
    if (left && left.parentElement) left.parentElement.removeChild(left);
    var right = document.getElementById('ag-right');
    if (right && right.parentElement) right.parentElement.removeChild(right);
    var jump = document.getElementById('ag-jump');
    if (jump && jump.parentElement) jump.parentElement.removeChild(jump);
  }

  function hud(container) {
    var bar = el('div');
    bar.id = 'ag-hud';
    bar.appendChild(el('span', '', 'World 1-1'));
    bar.appendChild(el('span', '', signedIn() ? 'Player 1' : 'Player --'));
    var score = el('span', '', 'Score 0'); score.id = 'ag-score';
    var coins = el('span', '', 'Coins 0'); coins.id = 'ag-coins';
    var lives = el('span', '', 'Lives 3'); lives.id = 'ag-lives';
    bar.appendChild(score);
    bar.appendChild(coins);
    bar.appendChild(lives);
    container.appendChild(bar);
  }

  function open(nextMode) {
    close();
    mode = nextMode || 'in';
    sheet = el('div');
    sheet.id = 'ag-wrap';
    game();
    hud(sheet);

    var card = el('div');
    card.id = 'ag-card';

    var brand = el('a', 'brand', 'Aigameria');
    brand.href = '/';
    card.appendChild(brand);

    var login = mode === 'in';
    card.appendChild(el('span', 'label', login ? 'Player authentication' : 'New player'));

    if (mode === 'out') {
      var outPanel = el('div');
      outPanel.id = 'ag-panel';
      outPanel.appendChild(el('div', 'bar'));
      var outBody = el('div', 'body');
      outBody.appendChild(el('div', 'pillar'));
      var outScreen = el('div', 'screen');
      outScreen.appendChild(el('p', 'sub', 'Player 1 ready: @' + String(user.username).split('@')[0]));
      var outBtn = el('button', 'submit', 'Sign out');
      outBtn.type = 'button';
      outBtn.onclick = function () { save(null); close(); chip(); };
      outScreen.appendChild(outBtn);
      outBody.appendChild(outScreen);
      outBody.appendChild(el('div', 'pillar'));
      outPanel.appendChild(outBody);
      card.appendChild(outPanel);
      sheet.appendChild(card);
      sheet.onclick = function (ev) { if (ev.target === sheet) close(); };
      document.body.appendChild(sheet);
      return;
    }

    var sub = el('p', 'sub');
    sub.appendChild(el('span', '', login ? 'New player? ' : 'Already a player? '));
    var switchBtn = el('button', '', login ? 'Create player' : 'Sign in');
    switchBtn.type = 'button';
    switchBtn.onclick = function () { open(login ? 'up' : 'in'); };
    sub.appendChild(switchBtn);
    card.appendChild(sub);

    var panel = el('div');
    panel.id = 'ag-panel';
    panel.appendChild(el('div', 'bar'));
    var body = el('div', 'body');
    body.appendChild(el('div', 'pillar'));
    var screen = el('div', 'screen');

    var form = el('form');
    var group = el('div', 'group');
    var nameInput = login ? null : el('input');
    if (nameInput) { nameInput.type = 'text'; nameInput.placeholder = 'Full name'; nameInput.autocomplete = 'name'; group.appendChild(nameInput); }
    var emailInput = el('input');
    emailInput.type = 'email'; emailInput.placeholder = 'Email address'; emailInput.autocomplete = 'email'; emailInput.required = true;
    group.appendChild(emailInput);
    var passInput = el('input');
    passInput.type = 'password'; passInput.placeholder = login ? 'Password' : 'Password (min 8)';
    passInput.autocomplete = login ? 'current-password' : 'new-password'; passInput.required = true;
    group.appendChild(passInput);
    var confirmInput = login ? null : el('input');
    if (confirmInput) { confirmInput.type = 'password'; confirmInput.placeholder = 'Confirm password'; confirmInput.autocomplete = 'new-password'; group.appendChild(confirmInput); }
    form.appendChild(group);

    var err = el('p', 'err', '');
    form.appendChild(err);

    if (login) {
      var row = el('div', 'row');
      var lab = el('label');
      var box = el('input'); box.type = 'checkbox'; box.id = 'ag-remember';
      lab.appendChild(box);
      lab.appendChild(el('span', '', 'Remember me'));
      var forgot = el('button', '', 'Forgot password');
      forgot.type = 'button';
      forgot.onclick = function () { show(err, 'Ask an admin to reset the password of this account.'); };
      row.appendChild(lab);
      row.appendChild(forgot);
      form.appendChild(row);
    }

    var submitBtn = el('button', 'submit', login ? 'Press start' : 'Create player');
    submitBtn.type = 'submit';
    form.appendChild(submitBtn);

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
      if (!login && full.length < 2) { nameInput.className = 'bad'; return show(err, 'Enter your full name.'); }
      if (!login && String(confirmInput.value || '') !== pass) { confirmInput.className = 'bad'; return show(err, 'The passwords do not match.'); }
      submitBtn.disabled = true;
      fetch(API + 'register-or-session', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ username: mail, password: pass, display_name: full }),
      })
        .then(function (r) { return r.json().then(function (j) { return { status: r.status, body: j }; }); })
        .then(function (res) {
          submitBtn.disabled = false;
          if (res.status === 200 && res.body && res.body.success) { save(res.body.data); close(); chip(); return; }
          if (res.status === 401) {
            return show(err, login ? 'Wrong password for this account.' : 'This account already has a password. Sign in instead.');
          }
          show(err, (res.body && (res.body.detail || res.body.error)) || 'The account could not be opened.');
        })
        .catch(function () { submitBtn.disabled = false; show(err, 'The server did not answer. Try again.'); });
    };

    screen.appendChild(form);
    body.appendChild(screen);
    body.appendChild(el('div', 'pillar'));
    panel.appendChild(body);
    card.appendChild(panel);

    var guest = el('button', 'guest', 'Continue as guest');
    guest.type = 'button';
    guest.onclick = close;
    card.appendChild(guest);

    sheet.appendChild(card);
    sheet.onclick = function (ev) { if (ev.target === sheet) close(); };
    document.body.appendChild(sheet);
    var first = sheet.querySelector('input');
    if (first) first.focus();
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
    document.addEventListener('click', gate, true);
    chip();
    restore();
    setInterval(chip, 4000);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();

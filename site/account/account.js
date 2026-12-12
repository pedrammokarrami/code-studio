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
      '#ag-wrap{position:fixed;inset:0;z-index:95;display:flex;align-items:center;justify-content:center;padding:24px 14px;overflow:auto;background:' + C.blue + ';background-image:repeating-linear-gradient(0deg,rgba(0,0,0,.16) 0 2px,rgba(0,0,0,0) 2px 4px);color:' + C.white + ';font-family:ui-monospace,"Courier New",monospace;-webkit-font-smoothing:none}',
      '#ag-wrap::before{content:"";position:fixed;inset:0;pointer-events:none;background:radial-gradient(ellipse at center,rgba(0,0,0,0) 55%,rgba(0,0,0,.28) 100%)}',
      '#ag-hud{position:fixed;top:12px;left:12px;display:flex;gap:6px;font:700 10px/1 ui-monospace,"Courier New",monospace;letter-spacing:.10em;color:' + C.yellow + '}',
      '#ag-hud span{border:2px solid ' + C.black + ';background:' + C.black + ';padding:6px 7px;box-shadow:0 3px 0 rgba(0,0,0,.4)}',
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
  }

  function hud(container) {
    var bar = el('div');
    bar.id = 'ag-hud';
    bar.appendChild(el('span', '', 'World 1-1'));
    bar.appendChild(el('span', '', signedIn() ? 'Player 1' : 'Player --'));
    container.appendChild(bar);
  }

  function open(nextMode) {
    close();
    mode = nextMode || 'in';
    sheet = el('div');
    sheet.id = 'ag-wrap';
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

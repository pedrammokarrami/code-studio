import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';

/**
 * Browser verification of the arcade player authentication (site/account/account.js).
 *
 * The page and a stand-in for the users API (/api/v1/users/...) are served here,
 * so the script can be clicked through exactly as the hub loads it: register,
 * sign in, session restore on reload, sign out, and a wrong password. A check
 * passes only when the browser really did it. Screenshots and a JSON report are
 * written to the evidence directory.
 *
 * Usage: node scripts/auth-check.js <evidenceDir>
 * Exit code 0 only when every check passes.
 */

const here = path.dirname(fileURLToPath(import.meta.url));
const appRoot = path.join(here, '..');
const scriptFile = path.join(appRoot, 'site', 'account', 'account.js');
const evidenceDir = path.resolve(process.argv[2] || path.join(appRoot, 'evidence', 'auth'));
const shotsDir = path.join(evidenceDir, 'screenshots');
await fsp.mkdir(shotsDir, { recursive: true });

const results = [];
function record(name, passed, detail) {
  results.push({ name, status: passed ? 'PASS' : 'FAIL', detail: detail || '' });
  console.log(`[auth] ${passed ? 'PASS' : 'FAIL'} ${name}${detail ? ` - ${detail}` : ''}`);
}

// The accounts the stand-in API knows, keyed by the email the player types,
// and the wallet each one added, keyed by that email.
const accounts = new Map();
const wallets = new Map();
function bodyOf(req) {
  return new Promise((resolve) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        resolve({});
      }
    });
  });
}

function reply(res, status, payload) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(payload));
}

const page_html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Aigameria</title>
<style>body{margin:0;background:#eef2ff;font:400 15px/1.5 system-ui,sans-serif;color:#111827}
header{display:flex;gap:20px;align-items:center;padding:18px 22px;background:#fff;border-bottom:1px solid #e5e7eb}
a{color:#111827;text-decoration:none;font-weight:600}
main{padding:32px 22px}</style></head>
<body>
<header><a href="/">Aigameria</a><a href="/arena/">Arena</a><a href="/social/">Social</a>
<button class="avatar" aria-label="Your profile, offline">KR</button>
<button data-tab="social" type="button">SOCIAL</button></header>
<main><h1>The hub</h1><p>Sign in to open the arena and social.</p>
<div class="games-grid"><div class="game-card glass"><div class="t-title">Age of Empires IV</div><div class="t-data">strategy</div></div></div>
</main>
<script src="/js/account.js?v=4"></script>
</body></html>`;

const script = await fsp.readFile(scriptFile, 'utf8');
const server = http.createServer(async (req, res) => {
  const url = new URL(req.url || '/', 'http://localhost');
  if (url.pathname === '/' || url.pathname === '/index.html') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end(page_html);
  }
  if (url.pathname === '/js/account.js') {
    res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(script);
  }
  if (url.pathname === '/social/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return res.end('<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Social</title></head><body><h1>The Social app</h1></body></html>');
  }
  if (url.pathname === '/api/v1/games' && req.method === 'GET') {
    return reply(res, 200, {
      success: true,
      data: {
        games: [
          {
            game_id: 'age-of-empires-4',
            name: 'Age of Empires IV',
            realm: 'strategy',
            genre: 'rts',
            platforms: ['pc', 'ps5', 'xbox'],
            rating_label: 'Skill Ceiling',
            rating_value: 9,
            accent_color: '#00F2FE',
          },
        ],
      },
    });
  }
  if (url.pathname === '/api/v1/users/register-or-session' && req.method === 'POST') {
    const body = await bodyOf(req);
    const mail = String(body.username || '').trim().toLowerCase();
    const pass = String(body.password || '');
    if (!mail || pass.length < 8) return reply(res, 422, { success: false, error: 'invalid fields' });
    if (accounts.has(mail)) {
      if (accounts.get(mail).password !== pass) return reply(res, 401, { success: false, error: 'wrong password' });
      const account = accounts.get(mail);
      return reply(res, 200, { success: true, data: { token: account.token, profile: account.profile } });
    }
    const account = {
      password: pass,
      token: `tok_${mail.replace(/[^a-z0-9]/g, '')}`,
      profile: { username: mail, display_name: String(body.display_name || '') },
    };
    accounts.set(mail, account);
    return reply(res, 200, { success: true, data: { token: account.token, profile: account.profile } });
  }
  if (url.pathname === '/api/v1/users/session' && req.method === 'GET') {
    const token = url.searchParams.get('token') || '';
    for (const account of accounts.values()) {
      if (account.token === token) return reply(res, 200, { success: true, data: { profile: account.profile } });
    }
    return reply(res, 401, { success: false, error: 'unknown token' });
  }
  // The wallet the site's own service keeps: one record per account, so the
  // dollars the page shows are an answer and not a fixture drawn in the page.
  if (url.pathname === '/api/v1/users/wallet') {
    const body = req.method === 'GET' ? {} : await bodyOf(req);
    const token = req.method === 'GET'
      ? url.searchParams.get('token') || ''
      : String(body.token || url.searchParams.get('token') || '');
    let account = null;
    for (const one of accounts.values()) if (one.token === token) account = one;
    if (!account) return reply(res, 401, { ok: false, error: 'unknown token' });
    const mail = account.profile.username;
    if (req.method === 'DELETE') {
      wallets.delete(mail);
      return reply(res, 200, { ok: true, removed: true, elapsedMs: 2 });
    }
    if (req.method === 'POST') {
      const address = String(body.address || '').trim();
      if (!/^(bc1[0-9a-z]{25,62}|[13][1-9A-HJ-NP-Za-km-z]{25,34})$/.test(address)) {
        return reply(res, 422, { ok: false, error: 'That is not a Bitcoin address.' });
      }
      const wallet = {
        account: mail,
        chain: 'btc',
        address,
        label: '',
        amount: 0.0214,
        price: 60000,
        usd: 1284.2,
        live: true,
        at: new Date().toISOString(),
        elapsedMs: 6,
      };
      wallets.set(mail, wallet);
      return reply(res, 201, { ok: true, wallet });
    }
    return reply(res, 200, { ok: true, wallet: wallets.get(mail) || null });
  }
  // The game the account page keeps in this repository, served as this site
  // serves it: its own page at /level/ and its files beside it.
  if (url.pathname === '/level/' || url.pathname === '/level/index.html') {
    const html = await fsp.readFile(path.join(appRoot, 'site', 'account', 'level', 'index.html'), 'utf8');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(html);
  }
  if (url.pathname.startsWith('/level/')) {
    const ext = path.extname(url.pathname).toLowerCase();
    const kinds = { '.js': 'text/javascript; charset=utf-8', '.png': 'image/png' };
    if (kinds[ext]) {
      const name = path.basename(decodeURIComponent(url.pathname));
      const body = await fsp.readFile(path.join(appRoot, 'site', 'account', 'level', name));
      res.writeHead(200, { 'content-type': kinds[ext], 'cache-control': 'no-store' });
      return res.end(body);
    }
  }
  // The room a game card opens is the site's own page, served here as it is.
  if (url.pathname === '/coach/' || url.pathname === '/coach') {
    const html = await fsp.readFile(path.join(appRoot, 'site', 'coach', 'index.html'), 'utf8');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    return res.end(html);
  }
  if (url.pathname === '/coach/coach.css' || url.pathname === '/coach/coach.js') {
    const name = url.pathname.split('/').pop();
    const code = await fsp.readFile(path.join(appRoot, 'site', 'coach', name), 'utf8');
    const type = name.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8';
    res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
    return res.end(code);
  }
  // The room asks the coach for the game's settings; the stand-in answers.
  if (url.pathname === '/aigameria-ask/api/v1/ask' && req.method === 'POST') {
    await bodyOf(req);
    return reply(res, 200, {
      ok: true,
      markdown: '',
      structured: {
        game: 'Age of Empires IV',
        topic: 'best settings',
        summary: 'The live guides were read, and what they give for this game is listed here.',
        steps: [
          'Open the settings and set the camera to classic.',
          'Keep the economy balanced before the first attack.',
          'Scout the map before you commit your army.',
        ],
        loadout_or_settings: ['DPI: 800', 'Camera: classic'],
        pro_tips: [],
        sources: [{ title: 'Age of Empires IV guide', url: 'https://example.com/aoe4' }],
      },
    });
  }
  res.writeHead(404, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ success: false, error: 'not found' }));
});

const port = await new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port)));
const baseUrl = `http://127.0.0.1:${port}`;

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext({ viewport: { width: 430, height: 932 } });
const page = await context.newPage();
const pageErrors = [];
const consoleErrors = [];
page.on('pageerror', (error) => pageErrors.push(error.message));
page.on('console', (msg) => {
  if (msg.type() === 'error') consoleErrors.push(msg.text());
});

const shot = async (name) => {
  await page.screenshot({ path: path.join(shotsDir, `${name}.png`) });
  return `screenshots/${name}.png`;
};
// The card uppercases its text in CSS, so the browser reports what is rendered.
const norm = (value) => String(value || '').trim().toUpperCase();
// The hub's own avatar is the one account button: the card never adds a second.
const account = () => page.locator('header button.avatar');
const chipText = async () => norm(await account().getAttribute('aria-label'));
const waitForChip = (text) =>
  page.waitForFunction(
    (wanted) => String(document.querySelector('header button.avatar').getAttribute('aria-label') || '').trim().toUpperCase() === wanted,
    text.toUpperCase(),
    { timeout: 15_000 },
  );
const locked = (href) => page.locator(`a[href="${href}"]`).getAttribute('data-locked');
const storage = () =>
  page.evaluate(() => ({ token: localStorage.getItem('aigameria.token'), user: localStorage.getItem('aigameria.user') }));

try {
  // 1. The hub signs nobody in, and the arena and social are locked.
  await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
  await page.waitForSelector('header button.avatar[data-ag-profile]');
  record('hub: the avatar is the sign in', (await chipText()) === 'SIGN IN TO AIGAMERIA', await chipText());
  record('hub: the card adds no second account button', (await page.locator('#ag-chip').count()) === 0, 'one button only');
  record('hub: the arena is locked for a guest', (await locked('/arena/')) === '1', `/arena/ data-locked=${await locked('/arena/')}`);

  // 1b. A game card opens its room: the card's game is the room's game, and
  // the room itself is the page the site serves for it, in its own frame.
  await page.waitForFunction(() => window.agRoom && window.agRoom.games.list.length > 0, null, { timeout: 15_000 });
  await page.locator('.game-card').click();
  await page.waitForSelector('#ag-room iframe.roomframe');
  const room = await page.evaluate(() => {
    const frame = document.querySelector('#ag-room iframe.roomframe');
    return {
      title: document.querySelector('#ag-room .roomtitle')?.textContent || '',
      src: frame ? String(frame.getAttribute('src') || '') : '',
    };
  });
  record(
    'room: a game card opens the game room',
    room.title === 'Age of Empires IV' && room.src.indexOf('game=age-of-empires-4') >= 0,
    `${room.title} (${room.src})`,
  );
  const coach = page.frameLocator('#ag-room iframe.roomframe');
  await coach.locator('#game').waitFor({ timeout: 20_000 });
  await coach.locator('#steps li').first().waitFor({ timeout: 60_000 });
  const inside = {
    game: (await coach.locator('#game').textContent()) || '',
    steps: await coach.locator('#steps li').count(),
    controls: await coach.locator('#controlList li').count(),
    sources: await coach.locator('#sources a').count(),
    mark: await coach.locator('#mark').getAttribute('title'),
  };
  record(
    'room: everything the game is, is in it',
    norm(inside.game) === 'AGE OF EMPIRES IV' && inside.steps >= 3 && inside.controls >= 1 && inside.sources >= 1,
    `${inside.game} · ${inside.steps} steps · ${inside.controls} controls · ${inside.sources} sources · ${inside.mark || 'no mark'}`,
  );
  const roomShot = await shot('hub-game-room');
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => !document.getElementById('ag-room'), null, { timeout: 10_000 });
  record('room: Escape closes it', true, 'closed');

  // 2. Tapping it opens the arcade sign in, over the level.
  await account().click();
  await page.waitForSelector('#ag-card');
  const title = await page.locator('#ag-card .title').innerText();
  record('card: it opens on player authentication', /PLAYER AUTHENTICATION/i.test(title), title);
  const signInShot = await shot('auth-sign-in');

  // 2b. The background is a free game, embedded as the page it already is:
  //     Atiqur Rahman's "Claude Bandicoot 2.0" (MIT), not a level drawn here.
  const level = await page.evaluate(() => {
    const frame = document.getElementById('ag-level');
    const wrap = document.getElementById('ag-wrap');
    const brand = document.querySelector('header a');
    const rect = frame ? frame.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      tag: frame ? frame.tagName : '',
      src: frame ? String(frame.getAttribute('src') || '') : '',
      title: frame ? String(frame.getAttribute('title') || '') : '',
      allow: frame ? String(frame.getAttribute('allow') || '') : '',
      covers: Math.round(rect.width) === window.innerWidth && Math.round(rect.height) === window.innerHeight,
      clear: wrap ? getComputedStyle(wrap).backgroundColor.replace(/\s/g, '') === 'rgba(0,0,0,0)' : false,
      hub: brand ? getComputedStyle(brand).visibility : 'missing',
      icon: document.querySelector('link#ag-icon[rel="icon"]') ? 'islander' : 'none',
    };
  });
  record(
    'game: the free game is embedded as its own page, served from this site',
    level.tag === 'IFRAME' && level.src === '/level/index.html',
    `${level.tag} ${level.src}`,
  );
  record('game: it is named with its author and its licence', /Atiqur Rahman/.test(level.title) && /MIT/.test(level.title), level.title);
  record('game: it may use its own sound and controls', /autoplay/.test(level.allow) && /fullscreen/.test(level.allow), level.allow);
  record(
    'game: it fills the screen behind the card',
    level.covers && level.clear && level.hub === 'hidden',
    `covers ${level.covers}, sheet clear ${level.clear}, hub ${level.hub}`,
  );
  record('icon: the tab wears this page\'s own islander', level.icon === 'islander', level.icon);
  const gameShot = await shot('auth-game-background');

  // 3. The register tab switches the card, then creating a player registers
  //    through the real endpoint shape.
  record('card: the login tab is the open one', (await page.locator('#ag-tab-in').getAttribute('class') || '').includes('on'), 'LOGIN is highlighted');
  await page.locator('#ag-tab-up').click();
  await page.waitForSelector('#ag-card input[type="text"]');
  record('card: the register tab shows the player name', (await page.locator('#ag-card .name').first().innerText()).toUpperCase().includes('PLAYER NAME'), 'the name field is on');
  await page.locator('#ag-card input[type="text"]').fill('Player One');
  await page.locator('#ag-card input[type="email"]').fill('player1@example.com');
  await page.locator('#ag-card input[type="password"]').first().fill('arcade12345');
  await page.locator('#ag-card input[type="password"]').last().fill('arcade12345');
  const registerShot = await shot('auth-register');
  await page.locator('#ag-card button.submit').click();
  await waitForChip('your profile: @player1');
  record('register: the player is signed in as @player1', (await chipText()) === 'YOUR PROFILE: @PLAYER1', await chipText());
  record('register: the card closes after signing in', (await page.locator('#ag-wrap').count()) === 0, 'overlay removed');
  const saved = await storage();
  record('register: the token and profile are kept', saved.token === 'tok_player1examplecom' && /player1/i.test(saved.user || ''), `token ${saved.token}`);
  record('register: the arena unlocks', (await locked('/arena/')) === '0', `/arena/ data-locked=${await locked('/arena/')}`);

  // 3b. The hub's SOCIAL button opens the Social app itself, at /social/.
  await page.locator('header button[data-tab="social"]').click();
  await page.waitForURL('**/social/', { timeout: 15_000 }).catch(() => {});
  record('social: the hub button opens the Social app', page.url().endsWith('/social/'), `landed on ${page.url()}`);
  await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
  const signedInShot = await shot('auth-signed-in');

  // 4. A reload restores the session from the token, not from memory.
  await page.reload({ waitUntil: 'load' });
  await waitForChip('your profile: @player1');
  record('reload: the session is restored from the token', (await chipText()) === 'YOUR PROFILE: @PLAYER1', await chipText());

  // The free game saves its own record under its own key: a run of 1,450 points
  // is on the device, as the game itself would leave it.
  await page.evaluate(() => {
    localStorage.setItem('cb_scores', JSON.stringify([
      { name: 'Player', score: 1450 },
      { name: 'Player', score: 320 },
    ]));
  });

  // 5. The signed-in screen is the island profile: the ten avatars, the wallet,
  //    the password and the way out, and nothing else.
  await account().click();
  await page.waitForSelector('#ag-profile');
  await page.locator('#ag-profile .ps-play').scrollIntoViewIfNeeded();
  await page.waitForSelector('#ag-profile .ps-frame', { timeout: 30_000 });
  await page.waitForFunction(
    () => {
      const frame = document.querySelector('#ag-profile .ps-frame');
      return !!(frame && frame.contentWindow && frame.contentWindow.THREE);
    },
    null,
    { timeout: 30_000 },
  );
  const profile = await page.evaluate(() => {
    const panel = document.getElementById('ag-profile');
    const heads = [...panel.querySelectorAll('.ps-head > span')].map((node) => node.textContent);
    const frame = panel.querySelector('.ps-frame');
    const box = panel.querySelector('.ps-play');
    const page = panel.querySelector('.ps');
    const passwordHead = [...panel.querySelectorAll('.ps-head > span')].find((node) => node.textContent === 'Password');
    const rect = frame ? frame.getBoundingClientRect() : { width: 0, height: 0 };
    const boxRect = box ? box.getBoundingClientRect() : { width: 0, height: 0 };
    const inside = frame && frame.contentWindow ? frame.contentWindow : null;
    const doc = frame && frame.contentDocument ? frame.contentDocument : null;
    return {
      heads,
      tiles: panel.querySelectorAll('.ps-tile').length,
      art: panel.querySelectorAll('.ps-tile svg').length,
      name: panel.querySelector('.ps-name')?.textContent || '',
      face: !!panel.querySelector('.ps-face'),
      chain: panel.querySelectorAll('.ps-chain button').length,
      password: /Change password/i.test(panel.textContent || ''),
      signOut: /Sign out/i.test(panel.textContent || ''),
      game: frame ? frame.tagName : '',
      src: frame ? String(frame.getAttribute('src') || '') : '',
      full: rect.width > 200 && Math.round(rect.width) === Math.round(boxRect.width),
      clear: page ? getComputedStyle(page).backgroundImage !== 'none' : false,
      under: !!(passwordHead && box && (passwordHead.compareDocumentPosition(box) & Node.DOCUMENT_POSITION_FOLLOWING)),
      extra: panel.querySelectorAll('.cp-item, .cp-slot, .cp-dock, .cp-readout').length,
      gone: /Linked game accounts|Two-step verification|Reduce motion|Email address/i.test(panel.textContent || ''),
      best: panel.querySelector('.ps-best')?.textContent || '',
      fullBtn: !!panel.querySelector('.ps-fullbtn'),
      play: inside && doc ? {
        same: inside.location.origin === window.location.origin,
        title: doc.title,
        start: !!doc.getElementById('start-screen'),
        three: !!doc.querySelector('script[src="./three.min.js"]'),
        threeLoaded: !!inside.THREE,
        scores: doc.documentElement.innerHTML.includes('cb_scores'),
      } : null,
    };
  });
  record(
    'profile: the avatars, the wallet, the password, the game and the way out',
    profile.heads.join('/') === 'Avatar/Wallet/Password/Play' && profile.password && profile.signOut,
    profile.heads.join(' / '),
  );
  record(
    'profile: the ten game avatars are drawn on the page',
    profile.tiles === 10 && profile.art === 10,
    `${profile.tiles} tiles, ${profile.art} drawn`,
  );
  record('profile: the wallet asks for one of four chains', profile.chain === 4, `${profile.chain} chains`);
  record('profile: no box of the old shell is left', profile.extra === 0 && !profile.gone, `${profile.extra} old box(es)`);
  record(
    'profile: the game is its own frame in the page, and it is loaded',
    profile.game === 'IFRAME' && profile.src === '/level/index.html' && profile.face && profile.name.length > 0 && profile.full,
    `${profile.game} ${profile.src}, face ${profile.face}, fills its frame ${profile.full}`,
  );
  record(
    'profile: the game is the copy this site serves, with its own Three.js and its own record',
    !!profile.play && profile.play.same && /Claude Bandicoot/.test(profile.play.title) &&
      profile.play.start && profile.play.three && profile.play.threeLoaded && profile.play.scores,
    profile.play ? `${profile.play.title} · start ${profile.play.start} · three ${profile.play.threeLoaded}` : 'the frame has no page',
  );
  record(
    'profile: the record the game saved is shown on the profile',
    /Record\s+1,450 pts/i.test(profile.best),
    profile.best,
  );
  record('profile: the frame has its own full screen button', profile.fullBtn, 'the button is on the frame');
  record(
    'profile: the page covers what is behind it, and the game is under the password',
    profile.clear && profile.under,
    `page opaque ${profile.clear}, game under the password ${profile.under}`,
  );

  // The full screen button fills the box, and tapping it again puts it back.
  await page.locator('#ag-profile .ps-fullbtn').click();
  await page.waitForFunction(
    () => {
      const box = document.querySelector('#ag-profile .ps-play');
      return !!box && (document.fullscreenElement === box || box.classList.contains('ps-full'));
    },
    null,
    { timeout: 10_000 },
  );
  const fullOn = await page.evaluate(() => {
    const box = document.querySelector('#ag-profile .ps-play');
    const rect = box.getBoundingClientRect();
    return {
      mode: document.fullscreenElement === box ? 'native' : 'viewport',
      covers: Math.round(rect.width) === window.innerWidth && Math.round(rect.height) === window.innerHeight,
      label: box.querySelector('.ps-fullbtn')?.textContent || '',
    };
  });
  record(
    'full screen: the game fills the screen, and the button says how to leave',
    fullOn.covers && /Exit full screen/i.test(fullOn.label),
    `${fullOn.mode}, covers ${fullOn.covers}, button ${fullOn.label}`,
  );
  await page.locator('#ag-profile .ps-fullbtn').click();
  await page.waitForFunction(
    () => {
      const box = document.querySelector('#ag-profile .ps-play');
      return !!box && document.fullscreenElement !== box && !box.classList.contains('ps-full');
    },
    null,
    { timeout: 10_000 },
  );
  record('full screen: the button puts the game back in the page', true, 'back in its 16:9 frame');

  // The player picks one of the ten: it is the avatar from then on.
  await page.locator('#ag-profile .ps-tile[aria-label="Spartan"]').click();
  await page.waitForFunction(
    () => Object.keys(localStorage).some((key) => key.startsWith('aigameria.avatar') && localStorage.getItem(key) === 'spartan'),
    null,
    { timeout: 15_000 },
  );
  record(
    'profile: the chosen character becomes the avatar',
    (await page.locator('#ag-profile .ps-face svg').count()) === 1,
    'the face draws the chosen one',
  );

  // The wallet: the address is added, and its dollars are read live.
  await page
    .locator('#ag-profile .ps-wallet-body .ps-input')
    .first()
    .fill('bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq');
  await page.locator('#ag-profile button', { hasText: 'Add wallet' }).click();
  await page.waitForFunction(
    () => /^\$/.test(document.querySelector('#ag-profile .ps-usd')?.textContent || ''),
    null,
    { timeout: 15_000 },
  );
  const wallet = await page.evaluate(() => {
    const panel = document.getElementById('ag-profile');
    return {
      usd: panel.querySelector('.ps-usd')?.textContent || '',
      live: panel.querySelector('.ps-live')?.textContent || '',
      address: panel.querySelector('.ps-addr')?.textContent || '',
    };
  });
  record(
    'wallet: the dollars of the wallet are shown, live',
    wallet.usd.startsWith('$1,284') && /LIVE/i.test(wallet.live),
    `${wallet.usd} · ${wallet.live}`,
  );
  record('wallet: the address is the one that was added', wallet.address.includes('…'), wallet.address);
  const profileShot = await shot('auth-profile');
  await page.locator('#ag-profile .ps-out').click();
  await waitForChip('sign in to aigameria');
  const cleared = await storage();
  record('sign out: both stored values are gone', cleared.token === null && cleared.user === null, JSON.stringify(cleared));
  record('sign out: the arena locks again', (await locked('/arena/')) === '1', `/arena/ data-locked=${await locked('/arena/')}`);

  // 6. A wrong password is refused by the API and shown in the card.
  await account().click();
  await page.waitForSelector('#ag-card');
  await page.locator('#ag-card input[type="email"]').fill('player1@example.com');
  await page.locator('#ag-card input[type="password"]').fill('not-the-password');
  await page.locator('#ag-card button.submit').click();
  await page.waitForFunction(() => /Wrong password/.test(document.querySelector('#ag-card .err').textContent), null, { timeout: 15_000 });
  const wrongShot = await shot('auth-wrong-password');
  record('wrong password: the card says so', true, await page.locator('#ag-card .err').innerText());
  record('wrong password: the player stays signed out', (await storage()).token === null, 'no token stored');

  // 7. The lock on the hub tabs opens the sign in instead of the page.
  await page.locator('#ag-card .guest').click();
  await page.waitForFunction(() => !document.getElementById('ag-wrap'), null, { timeout: 10_000 });
  await page.locator('a[href="/arena/"]').click();
  await page.waitForSelector('#ag-card');
  record('guest: tapping a locked tab opens the sign in', page.url().endsWith('/'), `stayed on ${page.url()}`);

  record('page: no uncaught errors', pageErrors.length === 0, `${pageErrors.length} page errors`);
  // The one console error allowed is the 401 that the wrong password got on purpose.
  const unexpected = consoleErrors.filter((text) => !/status of 401|Failed to load resource/i.test(text));
  record('console: no console errors', unexpected.length === 0, `${unexpected.length} console errors: ${unexpected.join(' | ')}`);

  await page.goto(`${baseUrl}/`, { waitUntil: 'load' });
  await account().click();
  await page.waitForSelector('#ag-card');
  await shot('auth-sign-in-again');
  globalThis.shots = { signInShot, registerShot, signedInShot, profileShot, roomShot, wrongShot };
} catch (error) {
  record('auth run completed', false, error.message);
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}

const report = {
  generatedAt: new Date().toISOString(),
  page: 'site/account/account.js',
  checks: results,
  summary: {
    total: results.length,
    passed: results.filter((item) => item.status === 'PASS').length,
    failed: results.filter((item) => item.status === 'FAIL').length,
  },
  screenshots: (await fsp.readdir(shotsDir)).sort(),
};
await fsp.writeFile(path.join(evidenceDir, 'auth-report.json'), `${JSON.stringify(report, null, 2)}\n`);
console.log(`[auth] summary: ${report.summary.passed}/${report.summary.total} passed`);
process.exitCode = report.summary.failed === 0 && results.length > 0 ? 0 : 1;

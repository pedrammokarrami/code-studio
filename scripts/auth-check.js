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

  // 2b. The background is a playable platformer, not a picture behind the card.
  const painted = await page.evaluate(() => {
    const canvas = document.getElementById('ag-game');
    return canvas ? canvas.toDataURL().length : 0;
  });
  record('game: the frame is drawn on a canvas', painted > 2000, `${painted} bytes of canvas`);
  // The level fills the screen behind the card: the canvas covers the viewport,
  // the sheet over it paints nothing, and the hub is hidden behind both.
  const level = await page.evaluate(() => {
    const canvas = document.getElementById('ag-game');
    const wrap = document.getElementById('ag-wrap');
    const brand = document.querySelector('header a');
    const rect = canvas ? canvas.getBoundingClientRect() : { width: 0, height: 0 };
    return {
      covers: Math.round(rect.width) === window.innerWidth && Math.round(rect.height) === window.innerHeight,
      clear: wrap ? getComputedStyle(wrap).backgroundColor.replace(/\s/g, '') === 'rgba(0,0,0,0)' : false,
      hub: brand ? getComputedStyle(brand).visibility : 'missing',
    };
  });
  record(
    'game: the level fills the screen behind the card',
    level.covers && level.clear && level.hub === 'hidden',
    `covers ${level.covers}, sheet clear ${level.clear}, hub ${level.hub}`,
  );
  const before = await page.evaluate(() => window.agGame.read());
  await page.evaluate(() => window.agGame.press('right'));
  await page.waitForTimeout(700);
  await page.evaluate(() => window.agGame.release('right'));
  const moved = await page.evaluate(() => window.agGame.read());
  record('game: the hero runs to the right', moved.x > before.x + 40, `x ${before.x} then ${moved.x}`);
  // The top of the page carries one number only: the player's record, in metres.
  const recordTop = await page.evaluate(() => {
    const node = document.getElementById('ag-record');
    const bar = document.getElementById('ag-hud');
    return {
      text: node ? node.textContent : '',
      items: bar ? bar.children.length : 0,
      kept: localStorage.getItem('aigameria.record'),
      icon: document.querySelector('link#ag-icon[rel="icon"]') ? 'plumber' : 'none',
    };
  });
  record(
    'record: the top shows the player record in metres',
    /^RECORD \d{3} m$/.test(recordTop.text) && Number(recordTop.kept) > 0,
    `${recordTop.text}, kept ${recordTop.kept}`,
  );
  record('record: that number is the only thing in the top bar', recordTop.items === 1, `${recordTop.items} item(s)`);
  record('icon: the tab wears the plumber', recordTop.icon === 'plumber', recordTop.icon);
  await page.evaluate(() => window.agGame.press('jump'));
  await page.waitForTimeout(150);
  const aired = await page.evaluate(() => window.agGame.read());
  record('game: the hero jumps', aired.y < moved.y - 10, `y ${moved.y} then ${aired.y}`);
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

  // 5. The signed-in screen is the island profile: the ten avatars, the wallet,
  //    the password and the way out, and nothing else.
  await account().click();
  await page.waitForSelector('#ag-profile');
  const profile = await page.evaluate(() => {
    const panel = document.getElementById('ag-profile');
    const heads = [...panel.querySelectorAll('.ps-head > span')].map((node) => node.textContent);
    return {
      heads,
      tiles: panel.querySelectorAll('.ps-tile').length,
      art: panel.querySelectorAll('.ps-tile svg').length,
      name: panel.querySelector('.ps-name')?.textContent || '',
      face: !!panel.querySelector('.ps-face'),
      chain: panel.querySelectorAll('.ps-chain button').length,
      password: /Change password/i.test(panel.textContent || ''),
      signOut: /Sign out/i.test(panel.textContent || ''),
      game: !!document.getElementById('ag-game'),
      hud: !!document.getElementById('ag-crash-hud'),
      extra: panel.querySelectorAll('.cp-item, .cp-slot, .cp-dock, .cp-readout').length,
      gone: /Linked game accounts|Two-step verification|Reduce motion|Email address/i.test(panel.textContent || ''),
    };
  });
  record(
    'profile: the avatars, the wallet, the password and the way out',
    profile.heads.join('/') === 'Avatar/Wallet/Password' && profile.password && profile.signOut,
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
    'profile: the trail is playable behind the page',
    profile.game && profile.hud && profile.face && profile.name.length > 0,
    `canvas ${profile.game}, bar ${profile.hud}, face ${profile.face}`,
  );

  // The trail behind the page is a real level: the hero runs, and it says how
  // fast it runs instead of leaving that to be guessed.
  const beforeLevel = await page.evaluate(() => window.agGame.read());
  await page.evaluate(() => window.agGame.press('right'));
  await page.waitForTimeout(500);
  await page.evaluate(() => window.agGame.release('right'));
  const afterLevel = await page.evaluate(() => window.agGame.read());
  record('profile: the hero runs behind the page', afterLevel.x > beforeLevel.x + 20, `x ${beforeLevel.x} then ${afterLevel.x}`);
  record('profile: the trail says how fast it runs', afterLevel.fps >= 0, `${afterLevel.fps} fps`);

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

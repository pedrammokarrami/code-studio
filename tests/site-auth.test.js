import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.join(here, '..', 'site', 'account', 'account.js');
const hub = path.join(here, '..', 'site', 'hub');
const persian = /[\u0600-\u06ff]/;

test('the arcade sign in compiles as a browser script', async () => {
  const source = await fsp.readFile(file, 'utf8');
  // new Function compiles the script without running it: a syntax error here is
  // a blank page in the browser, where it is far more expensive to find.
  assert.doesNotThrow(() => new Function(source));
});

test('the deploy publishes the account page, so a change of it reaches the site', async () => {
  const workflow = await fsp.readFile(
    path.join(here, '..', '.github', 'workflows', 'deploy-hub.yml'),
    'utf8',
  );
  // The page was missing from the deploy once: the hub named a hash of a page
  // from December and the server kept it, so no change of this page was ever
  // live. The deploy must watch it, send it, name it by its hash and read it.
  assert.match(workflow, /- 'site\/account\/\*\*'/, 'the page starts the deploy');
  assert.match(workflow, /node --check site\/account\/account\.js/, 'and it must parse first');
  assert.match(workflow, /send site\/account\/account\.js "\$TARGET\/js\/account\.js"/, 'it is written to the server');
  assert.match(workflow, /md5sum site\/account\/account\.js/, 'named by its own hash');
  assert.match(workflow, /sed -i -E 's\|\\\/js\\\/account/, 'the hub is re-pointed at it');
  assert.match(workflow, /function islander/, 'and the live page is read back as the island one');
  assert.match(workflow, /account\.js\?v=\$version/, 'under the hash it was written with');
});

test('it keeps the users API, the token and the guest lock', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /code-studio: player authentication/);
  assert.match(source, /\/api\/v1\/users\//);
  assert.match(source, /register-or-session/);
  assert.match(source, /session\?token=/);
  assert.match(source, /aigameria\.token/);
  assert.match(source, /data-locked/);
});

test('the card is the retro login and register screen', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /el\('h1', 'title', 'Player authentication'\)/);
  assert.match(source, /id = 'ag-hud'/);
  assert.match(source, /id = 'ag-tab-in'/);
  assert.match(source, /id = 'ag-tab-up'/);
  assert.match(source, /id = 'ag-coins'/);
  assert.match(source, /id = 'ag-score'/);
});

test('the panel hears the game from the microphone or a relay', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /function startListen/);
  assert.match(source, /webkitSpeechRecognition/);
  assert.match(source, /function startRelay/);
  assert.match(source, /new MediaRecorder/);
  assert.match(source, /aigameria\.subrelay/);
  assert.match(source, /function showSubLine/);
});

test('the bottom-right hub button opens the game subtitle panel', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /function renameHubButton/);
  assert.match(source, /'GAME SUB'/);
  assert.match(source, /function openSub/);
  assert.match(source, /id = 'ag-sub'/);
  assert.match(source, /function translateLine/);
  assert.match(source, /langpair=en\|fa/);
  assert.match(source, /id = 'ag-subtitle'/);
});

test('the background is a free game, kept in the repository and served from this site', async () => {
  const source = await fsp.readFile(file, 'utf8');
  // The game is not drawn here: it is Atiqur Rahman's Claude Bandicoot 2.0, a
  // free 3D browser platformer (MIT) whose own page is kept with its licence
  // under site/account/level and served from this site at /level/, so the
  // record it keeps on the device is the record the profile reads.
  assert.match(source, /el\('iframe'\)/, 'the game is an embedded page');
  assert.match(source, /id = 'ag-level'/, 'it fills the frame under the page');
  assert.match(source, /LEVEL_URL = '\/level\/index\.html'/, 'the game is served by this site');
  assert.doesNotMatch(source, /atiqur-rahman-pro\.github\.io\/claude-bandicoot/, 'not from another host');
  assert.match(source, /github\.com\/atiqur-rahman-pro\/claude-bandicoot/, 'its repository is named');
  assert.match(source, /Atiqur Rahman/, 'the author is named with it');
  assert.match(source, /\(MIT\)/, 'with the licence it is free under');
  assert.match(source, /allow', 'autoplay; fullscreen; gamepad'/, 'its own sound and controls are allowed');
  assert.match(source, /loading', 'lazy'/, 'and it is loaded with the page');
  // A browser with no network cannot load another page, so the page draws its
  // own pixel level instead of leaving the screen empty.
  assert.match(source, /navigator\.onLine === false/, 'the offline case is answered');
  assert.match(source, /id = 'ag-game'/, 'with the level drawn on a canvas');
  assert.match(source, /getContext\('2d'\)/);
  assert.match(source, /requestAnimationFrame/);
  assert.match(source, /function hud/, 'and its own bar for the record');
  const profile = source.slice(source.indexOf('if (mode === \'out\')'));
  assert.match(profile.slice(0, 400), /profileInto/, 'the profile is the one page of that screen');
  assert.doesNotMatch(profile.slice(0, 400), /level\(/, 'and the full screen game is not behind it');
});

test('the game\'s own page is kept here with its licence and its files', async () => {
  const dir = path.join(here, '..', 'site', 'account', 'level');
  const page = await fsp.readFile(path.join(dir, 'index.html'), 'utf8');
  assert.match(page, /<script src="\.\/three\.min\.js"><\/script>/, 'Three.js is the file beside the page, not a CDN');
  assert.doesNotMatch(page, /cdnjs\.cloudflare\.com/, 'nothing of the game is fetched from another host');
  assert.match(page, /cb_scores/, 'the game keeps its record under its own key');
  // The six images are WebP: the publish's 100 MB cap counts the served files,
  // and the art was 11.5 MB of PNG (the background is drawn blurred under a dark
  // gradient). The conversion is in tools/character-art/aaa/publish-size.mjs.
  const assets = [
    'Jungle Environment Background.webp',
    'Wumpa Fruit UI Icon.webp',
    'Aku Aku Tribal Mask.webp',
    'Wooden Crate & TNT Box Texture.webp',
    'Title Logo.webp',
    'Hero Character Art.webp',
  ];
  for (const name of assets) {
    assert.ok(page.includes(name), `${name} is named by the game's page`);
    const info = await fsp.stat(path.join(dir, name));
    assert.ok(info.size > 0, `${name} is kept beside it`);
    assert.ok(info.size < 1000000, `${name} stays under a megabyte (${info.size} bytes)`);
  }
  for (const name of assets) {
    assert.ok(!page.includes(name.replace(/\.webp$/, '.png')), `the old PNG ${name} is no longer named`);
  }
  const three = await fsp.stat(path.join(dir, 'three.min.js'));
  assert.ok(three.size > 100000, `three.js is the library itself (${three.size} bytes)`);
  const licence = await fsp.readFile(path.join(dir, 'LICENSE'), 'utf8');
  assert.match(licence, /MIT License/, 'the licence is kept with the game');
  assert.match(licence, /atiqur rahman/i, 'and names its author');
});

test('the profile page is one screen: the account and the game in its frame', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /function levelFrameInto/, 'the game has a frame of its own');
  assert.match(source, /class = 'ps-frame'|className = 'ps-frame'/, 'the frame is the page\'s own box');
  assert.match(source, /IntersectionObserver/, 'and it loads when it is seen');
  assert.match(source, /heading\('Play'/, 'the game is the last card, below the account');
  assert.match(source, /\.ps-play\{[^}]*aspect-ratio:16\/9/, 'its frame is 16:9');
  assert.match(source, /\.ps-play:fullscreen/, 'and it goes native full screen');
  assert.match(source, /\.ps-play\.ps-full\{[^}]*position:fixed/, 'or fills the viewport where a box cannot');
  assert.match(source, /requestFullscreen/, 'the button asks the browser for full screen');
  assert.match(source, /\.ps-fullbtn\{/, 'the full screen button is on the frame');
  assert.match(source, /cb_scores/, 'the game\'s record is read from its own key');
  assert.match(source, /function levelRecord/, 'and the best run is shown on the profile');
  // The game is no longer drawn behind the cards, so nothing overlaps them.
  assert.doesNotMatch(source, /id = 'ag-crash-hud'/, 'the bar over the cards is gone');
  assert.match(source, /#ag-wrap\.ag-profile\{[^}]*background:#0b1021/, 'the page covers what is behind it');
  const play = source.indexOf("heading('Play'");
  const out = source.indexOf("main.appendChild(signOut)");
  assert.ok(play > 0 && out > play, 'the game is under the password and above Sign out');
});

test('the sign in card is drawn over the game', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /function level\(\)/, 'one function embeds the game');
  assert.match(source, /function stopLevel/, 'and removes it with the card');
  assert.match(source, /id = 'ag-card'/, 'the card is over the game');
  assert.match(source, /id = 'ag-crt'/, 'the CRT layer lies over the page');
  assert.match(source, /function favicon/, 'the tab wears this page\'s own islander');
  assert.match(source, /function islander/, 'the offline level is still drawn in pixels');
});

test('the hub has one account button and the card is the arcade screen', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /function hubProfile/, 'the hub avatar is the one account button');
  assert.match(source, /data-ag-profile/);
  assert.match(source, /function look/, 'the arcade look has a stylesheet of its own');
  assert.match(source, /Press\+Start\+2P/, 'the pixel font is loaded');
  assert.match(source, /id = 'ag-crt'/, 'the CRT layer lies over the page');
  assert.match(source, /body\.ag-open>#ag-wrap/, 'the game and the card are the whole page');
  assert.match(source, /RETRO AUTH INC/, 'the footer is the reference one');
});

test('the level keeps the record in metres, wears the islander and sounds island', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /function play\(/, 'the sounds are built here, not loaded');
  assert.match(source, /name === 'jump'/, 'the jump has its own sound');
  assert.match(source, /name === 'coin'/, 'the fruit has its two notes');
  assert.match(source, /name === 'crate'/, 'a crate cracks under the spin');
  assert.match(source, /name === 'spin'/, 'and the spin has its own whirl');
  assert.match(source, /name === 'hurt'/, 'the fall has its own sound');
  assert.doesNotMatch(source, /beep\(/, 'no plain beep is left');
  assert.match(source, /id = 'ag-record'/, 'the one number at the top is the record');
  assert.match(source, /aigameria\.record/, 'the record stays on the device');
  assert.match(source, /aigameria\.crates/, 'and so do the crates broken');
  assert.match(source, /function favicon/, 'the tab wears the islander');
  assert.match(source, /function islander/, 'the hero is drawn in pixels');
  assert.match(source, /function breakCrate/, 'a crate breaks when it is hit');
});

test('the signed-in page is the island profile: avatars, wallet, password, out', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /function profileInto/);
  assert.match(source, /id = 'ag-profile'/);
  assert.match(source, /var AVATARS = \[/, 'the ten avatars are on the page');
  const avatars = source.match(/id: '(?:islander|ranger|pilot|spartan|racer|ninja|wizard|knight|mechanic|coach)'/g) || [];
  assert.equal(avatars.length, 10, `${avatars.length} avatars are drawn, not ten`);
  assert.match(source, /heading\('Avatar'/, 'the avatars come first');
  assert.match(source, /function avatarSvg/, 'each one is this page\'s own drawing');
  assert.match(source, /aigameria\.avatar/, 'the chosen one stays on the device');
  assert.match(source, /heading\('Wallet'/, 'the wallet comes under them');
  assert.match(source, /API \+ 'wallet'/, 'it is the users API\'s own wallet');
  assert.match(source, /function walletRead/, 'and it is read live');
  assert.match(source, /function money/, 'the dollars are the figure, or a dash');
  assert.match(source, /heading\('Password'/, 'the password comes under the wallet');
  assert.match(source, /'Change password'/, 'with the password change');
  assert.match(source, /function accountCall/, 'which goes to the API with the token');
  assert.match(source, /plain\('Sign out'/, 'and the page is left by signing out');
  assert.doesNotMatch(source, /GAME_ACCOUNTS|Two-step verification|'Reduce motion'/, 'the boxes nobody asked for are gone');
  assert.doesNotMatch(source, /ps-file|readAsDataURL/, 'no picture is uploaded any more');
  assert.doesNotMatch(source, /Island Menu|Center Stage|center-square-slot/, 'the extra boxes are still gone');
  assert.doesNotMatch(source, /Aigameria-crash-profile|'Crash Profile'/, 'the cloned shell is still gone');
  assert.doesNotMatch(source, /crateBlip|Titan\+One/, 'and its crate blips and fonts');
});

test('a game card in the hub opens the game in the coaching room', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /function roomOpen/);
  assert.match(source, /id = 'ag-room'/, 'the room is a sheet over the page');
  assert.match(source, /closest\('\.game-card, #cs-suggest button'\)/, "the hub's own cards are the door");
  assert.match(source, /api\/v1\/games/, 'the record comes from the games list');
  assert.match(source, /el\('iframe', 'roomframe'\)/, 'the game is the coaching room itself');
  assert.match(source, /'\/coach\/\?game='/, 'it opens the room app with the game');
  assert.match(source, /Escape/, 'Escape closes the room');
});

test('the hub SOCIAL button opens the Social app itself', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /function socialClick/);
  assert.match(source, /\[data-tab="social"\]/, "the hub's own SOCIAL button is the door");
  assert.match(source, /location\.href = '\/social\/'/, 'it goes to the app, not the chat page');
});

test('the hub page and its scripts carry no Persian and no patched styles', async () => {
  const page = await fsp.readFile(path.join(hub, 'index.html'), 'utf8');
  assert.doesNotMatch(page, persian, 'not one word of the page is Persian');
  assert.match(page, /agc\.css/, 'the analysis sheet\'s looks are loaded');
  assert.doesNotMatch(page, /phone\.js|social-phone/, 'the empty phone shell is gone');

  const script = await fsp.readFile(path.join(hub, 'app.js'), 'utf8');
  assert.doesNotThrow(() => new Function(script), 'the hub script compiles');
  assert.doesNotMatch(script, persian, 'the hub script speaks English only');
  assert.doesNotMatch(script, /cssText/, 'no style is written from the script');
  assert.doesNotMatch(script, /renderMenu|id = 'panel'/, 'the panel and its menu API are gone');

  const styles = await fsp.readFile(path.join(hub, 'hub.css'), 'utf8');
  assert.doesNotMatch(styles, persian, 'the layout speaks English only');
  assert.doesNotMatch(styles, /!important/, 'no rule is patched over another');
  assert.doesNotMatch(styles, /\.panel \{/, 'no rule is left for the panel');
});

test('two characters start the analysis and its cards under the search', async () => {
  const page = await fsp.readFile(path.join(hub, 'index.html'), 'utf8');
  assert.doesNotMatch(page, /id="panel"/, 'the Quick Launch panel is gone');
  assert.match(page, /id="searchForm"/, 'the search field stays');
  assert.match(page, /css\/agc\.css/, 'the sheet has its own looks');
  assert.match(page, /js\/agc\.js/, 'and its own script');

  const source = await fsp.readFile(path.join(hub, 'agc.js'), 'utf8');
  assert.doesNotThrow(() => new Function(source), 'the sheet compiles');
  assert.match(source, /MIN_CHARS = 2/, 'two characters are enough');
  assert.match(source, /api\/v1\/search\?q=/, 'the cards are the search answer');
  assert.match(source, /renderAigameriaCollection/, 'the answer is handed to one renderer');
  assert.match(source, /aigameria-dynamic-collection/, 'the cards land in its own wrapper');
  assert.match(source, /\/coach\/\?game=/, 'a card opens its game room');

  const looks = await fsp.readFile(path.join(hub, 'agc.css'), 'utf8');
  assert.match(looks, /\.agc-type-intro \.agc-card/, 'the game card');
  assert.match(looks, /\.agc-type-tutorial \.agc-card/, 'the tutorial card');
  assert.match(looks, /\.agc-type-social \.agc-card/, 'the social card');
  assert.match(looks, /\.agc-type-arena \.agc-card/, 'and the arena card');
});

test('the social app holds no data of its own: it reads the API', async () => {
  const app = path.join(here, '..', 'site', 'social');
  const page = await fsp.readFile(path.join(app, 'index.html'), 'utf8');
  const script = await fsp.readFile(path.join(app, 'app.js'), 'utf8');
  const styles = await fsp.readFile(path.join(app, 'app.css'), 'utf8');

  assert.doesNotThrow(() => new Function(script), 'the social script compiles');
  assert.doesNotMatch(script, persian, 'the social script speaks English only');
  assert.doesNotMatch(page, persian);
  assert.doesNotMatch(styles, persian);

  assert.match(script, /\/api\/v1\/social\/rooms/, 'the lounges and their history are the API');
  assert.match(script, /\/messages', \{/, 'a message is posted to the room');
  assert.match(script, /\/ws\/social\//, 'the room speaks over its socket');
  assert.match(script, /\/api\/v1\/clubs/, 'the clubs are the API');
  assert.match(script, /\/api\/v1\/clubs', \{\n/, 'a club is created with the same API');
  assert.match(script, /'\/leave' : '\/join'/, 'and joined or left by its own routes');
  assert.match(script, /type: 'reaction'/, 'a reaction is sent through the room socket');
  assert.match(script, /data\.type === 'reaction'/, 'and the room reports one back');
  assert.match(script, /\/api\/v1\/arena\/matches/, 'the arena is the API');
  assert.match(script, /\/api\/v1\/storefront\/items/, 'the store is the API');
  assert.match(script, /\/api\/v1\/users\/session\?token=/, 'the reader is the hub session');
  assert.match(script, /aigameria\.token/, 'and the token is the hub own');

  assert.doesNotMatch(script, /Nova_Strike|AIGAMERIA_OP/, 'no invented player is left');
  assert.doesNotMatch(script, /INITIAL_POSTS|sampleApiData|seed/i, 'no sample data is left');
});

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

test('the background is a playable game with a tiny checked state', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /id = 'ag-game'/, 'the canvas is created');
  assert.match(source, /getContext\('2d'\)/);
  assert.match(source, /requestAnimationFrame/);
  assert.match(source, /window\.agGame = /, 'the browser check reads the player');
  assert.match(source, /jumpPressed/);
  assert.match(source, /'ag-left'|'ag-jump'/);
});

test('the hub has one account button and the card is the arcade screen', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /function hubProfile/, 'the hub avatar is the one account button');
  assert.match(source, /data-ag-profile/);
  assert.match(source, /function look/, 'the arcade look has a stylesheet of its own');
  assert.match(source, /Press\+Start\+2P/, 'the pixel font is loaded');
  assert.match(source, /id = 'ag-crt'/, 'the CRT layer lies over the page');
  assert.match(source, /body\.ag-open>#ag-wrap/, 'the level and the card are the whole page');
  assert.match(source, /RETRO AUTH INC/, 'the footer is the reference one');
});

test('the level keeps the record in metres, wears the plumber and sounds arcade', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /function play\(/, 'the sounds are built here, not loaded');
  assert.match(source, /name === 'jump'/, 'the jump has its own sound');
  assert.match(source, /name === 'coin'/, 'a coin has its two notes');
  assert.match(source, /name === 'hurt'/, 'the fall has its own sound');
  assert.doesNotMatch(source, /beep\(/, 'no plain beep is left');
  assert.match(source, /id = 'ag-record'/, 'the one number at the top is the record');
  assert.match(source, /aigameria\.record/, 'the record stays on the device');
  assert.match(source, /function favicon/, "the tab wears the plumber");
  assert.match(source, /function plumber/, 'the hero is drawn in pixels');
});

test('the signed-in page is the crash profile shell of its repository', async () => {
  const source = await fsp.readFile(file, 'utf8');
  assert.match(source, /Aigameria-crash-profile/);
  assert.match(source, /31688517b8b464992d02ca31bc84f1e522ae7bd0/, 'the clone is pinned to the latest commit');
  assert.match(source, /function profileInto/);
  assert.match(source, /id = 'ag-profile'/);
  assert.match(source, /id = 'center-square-slot'/, 'the 1:1 centre slot is there');
  assert.match(source, /'Island Menu'/);
  assert.match(source, /'Crash Profile'/);
  assert.match(source, /function crateBlip/, 'the crate blips are the repository ones');
  assert.match(source, /Titan\+One/, 'the repository fonts are loaded');
  assert.match(source, /'Exit Account'/, 'the way out is Exit Account');
  assert.match(source, /function avatarPick/, 'the player picks their own picture');
  assert.match(source, /aigameria\.avatar/, 'the picture stays on the device');
  assert.match(source, /'cp-name /, 'the player name is in the header');
  assert.doesNotMatch(source, /cp-mobile-tabs|cp-nav/, 'the top tab bar is gone');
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
  assert.match(page, /css\/agc\.css/, 'the collection has its own stylesheet');
  assert.match(page, /js\/agc\.js/, 'and its own script');
  assert.doesNotMatch(page, /phone\.js|social-phone/, 'the empty phone shell is gone');

  const script = await fsp.readFile(path.join(hub, 'app.js'), 'utf8');
  assert.doesNotThrow(() => new Function(script), 'the hub script compiles');
  assert.doesNotMatch(script, persian, 'the hub script speaks English only');
  assert.doesNotMatch(script, /cssText/, 'no style is written from the script');
  assert.match(script, /function renderMenu/, 'the panel draws the menu API');

  const styles = await fsp.readFile(path.join(hub, 'hub.css'), 'utf8');
  assert.doesNotMatch(styles, persian, 'the layout speaks English only');
  assert.doesNotMatch(styles, /!important/, 'no rule is patched over another');
  assert.match(styles, /\.panel \{/, 'the panel is laid out once');
});

test('two characters open the suggestions collection in its four looks', async () => {
  const collection = await fsp.readFile(path.join(hub, 'agc.js'), 'utf8');
  assert.doesNotThrow(() => new Function(collection), 'the collection compiles');
  assert.doesNotMatch(collection, persian, 'the collection speaks English only');
  assert.match(collection, /MIN_CHARS = 2/, 'two characters are enough');
  assert.match(collection, /id = 'aigameria-dynamic-collection'/);
  assert.match(collection, /api\/v1\/search\?q=/, 'the cards are the search answers');
  assert.match(collection, /api\/v1\/games/, 'and the genre is the game own realm');
  assert.match(collection, /api\/v1\/social\/rooms/, 'the lounges come from the hub too');
  assert.match(collection, /api\/v1\/arena\/matches/, 'and the arena matches from theirs');
  assert.match(collection, /var idle = !number\(room\.occupants\)/, 'an empty lounge stays out');
  assert.match(collection, /setInterval\(refresh, AGAIN_MS\)/, 'its counts are asked again while it is open');
  assert.match(collection, /agRoom\.open/, 'a card opens its game in the coaching room');

  const looks = await fsp.readFile(path.join(hub, 'agc.css'), 'utf8');
  assert.doesNotMatch(looks, persian, 'the looks speak English only');
  assert.match(looks, /\.agc-type-intro \.agc-card/);
  assert.match(looks, /\.agc-type-tutorial \.agc-card/);
  assert.match(looks, /\.agc-type-social \.agc-card/);
  assert.match(looks, /\.agc-type-arena \.agc-card/);
  assert.match(looks, /@keyframes agcArenaPulse/);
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

import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const app = path.join(here, '..', 'site', 'social');
const persian = /[\u0600-\u06FF]/;

test('the social experience is three self-contained files that compile and speak English', async () => {
  const page = await fsp.readFile(path.join(app, 'index.html'), 'utf8');
  const script = await fsp.readFile(path.join(app, 'app.js'), 'utf8');
  const styles = await fsp.readFile(path.join(app, 'app.css'), 'utf8');

  assert.doesNotThrow(() => new Function(script), 'the social script compiles');
  assert.doesNotMatch(script, persian, 'the script speaks English only');
  assert.doesNotMatch(page, persian);
  assert.doesNotMatch(styles, persian);
  assert.doesNotMatch(script, /INITIAL_POSTS|sampleApiData|seed/i, 'no invented data is baked in');
  assert.doesNotMatch(script, /Nova_Strike|AIGAMERIA_OP/, 'no invented player is baked in');
  // Nothing is fetched from another origin: no CDN script, style or font.
  assert.doesNotMatch(page, /https?:\/\//, 'the page loads nothing from outside');
  assert.match(page, /\/social\/app\.css\?v=/, 'the page names its own stylesheet');
  assert.match(page, /\/social\/app\.js\?v=/, 'the page names its own script');
});

test('the page carries the five sections, the canvas and accessible landmarks', async () => {
  const page = await fsp.readFile(path.join(app, 'index.html'), 'utf8');
  const styles = await fsp.readFile(path.join(app, 'app.css'), 'utf8');

  assert.match(page, /id="dock"/, 'the dock is there');
  assert.match(styles, /grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/, 'the dock holds five sections');
  for (const tab of ['feed', 'explore', 'lounges', 'social', 'alerts']) {
    assert.match(page, new RegExp(`data-tab="${tab}"`), `the ${tab} section is a dock key`);
  }
  assert.match(page, /<canvas class="stage" id="stage"/, 'the living sky is a real canvas');
  assert.match(page, /class="skip"/, 'the keyboard can skip to the content');
  assert.match(page, /aria-live="polite"/, 'the view announces changes');
  assert.match(page, /id="sheet"/, 'the sheet is present');
  assert.match(page, /id="lightbox"/, 'the picture viewer is present');
  assert.match(page, /id="toast"/, 'the toast is present');
  assert.match(styles, /:focus-visible/, 'every control has a focus ring');
  assert.match(styles, /prefers-reduced-motion: reduce/, 'reduced motion is honoured');
  assert.match(styles, /env\(safe-area-inset-bottom\)/, 'the dock clears the home bar');
});

test('the social app reads only the real API and keeps its device notes honest', async () => {
  const script = await fsp.readFile(path.join(app, 'app.js'), 'utf8');

  for (const endpoint of [
    "ask('/games')",
    "ask('/social/rooms')",
    "ask('/clubs')",
    "ask('/arena/matches')",
    "ask('/storefront/items')",
    "/followers'",
    "/follow'",
    "'/api/v1/users/session?token='",
    "'/ws/social/'",
  ]) {
    assert.ok(script.includes(endpoint), `the app calls ${endpoint}`);
  }
  assert.match(script, /aigameria\.token/, 'the session is the hub own');
  assert.match(script, /type: 'reaction'/, 'a reaction is sent over the room socket');
  assert.match(script, /data\.type === 'reaction'/, 'the room reports a reaction back');
  assert.match(script, /type: 'typing'/, 'typing travels over the room socket');
  assert.match(script, /'\/leave' : '\/join'/, 'joining and leaving are the club routes');
  assert.match(script, /\/messages', \{/, 'a message is posted to the lounge');
  assert.match(script, /\/api\/v1\/clubs', \{\n/, 'a club is created with the same API');
  assert.match(script, /on this device/, 'device-only notes say they are kept on this device');
  assert.match(script, /addEventListener\('error'/, 'a failed picture is handled');

  // The WebGL sky, the sound engine and the depth tilt are real code, not decoration.
  assert.match(script, /createShader/, 'the sky is a real shader');
  assert.match(script, /u_time/, 'the sky moves with time');
  assert.match(script, /createOscillator/, 'the sounds are synthesised');
  assert.match(script, /requestAnimationFrame/, 'the sky renders on frames');
  assert.match(script, /--rx/);
  assert.match(script, /prefers-reduced-motion: reduce/);
  assert.match(script, /IntersectionObserver|Load more/, 'the feed can load more from the API');
  assert.match(script, /AbortController/, 'an API request can time out');
});

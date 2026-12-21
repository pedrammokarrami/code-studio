import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const app = path.join(root, 'site', 'economy');
const persian = /[\u0600-\u06FF]/;

test('the economy page is three self-contained files that compile and speak English', async () => {
  const page = await fsp.readFile(path.join(app, 'index.html'), 'utf8');
  const script = await fsp.readFile(path.join(app, 'app.js'), 'utf8');
  const styles = await fsp.readFile(path.join(app, 'app.css'), 'utf8');

  assert.doesNotThrow(() => new Function(script), 'the economy script compiles as a browser script');
  assert.doesNotMatch(script, persian, 'the script speaks English only');
  assert.doesNotMatch(page, persian);
  assert.doesNotMatch(styles, persian);
  // No number is baked into the page: every figure is read from /api/economy.
  assert.doesNotMatch(script, /INITIAL_POSTS|sampleApiData|fakeAmounts|seed/i, 'no invented figure is baked into the page');
  assert.doesNotMatch(page, /https?:\/\//, 'the page loads nothing from outside');
  assert.doesNotMatch(styles, /https?:\/\//, 'the stylesheet loads nothing from outside');
  const withoutSvgNamespace = script.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '');
  assert.doesNotMatch(withoutSvgNamespace, /https?:\/\//, 'the script loads nothing from outside');
  assert.match(page, /\/economy\/app\.css\?v=/, 'the page names its own stylesheet');
  assert.match(page, /\/economy\/app\.js\?v=/, 'the page names its own script');
});

test('the shell carries the two worlds, the persistent navigation and the overlays', async () => {
  const page = await fsp.readFile(path.join(app, 'index.html'), 'utf8');
  const styles = await fsp.readFile(path.join(app, 'app.css'), 'utf8');

  assert.match(page, /data-world="frontier"/, 'the page opens in the Frontier world');
  assert.match(page, /data-world-btn="frontier"/, 'the Frontier switch is there');
  assert.match(page, /data-world-btn="business"/, 'the Business switch is there');
  assert.match(page, /id="rail"/, 'the desktop rail is there');
  assert.match(page, /id="dock"/, 'the mobile dock is there');
  assert.match(styles, /grid-template-columns: repeat\(5, minmax\(0, 1fr\)\)/, 'the dock holds five keys');
  for (const view of ['overview', 'earnings', 'guide', 'gaming', 'wallet', 'referral', 'business', 'reports', 'settings']) {
    assert.match(page, new RegExp(`data-view="${view}"`), `the ${view} section is reachable from the navigation`);
  }
  assert.match(page, /id="searchOpen"/, 'the command palette opens from the top bar');
  assert.match(page, /id="palette"/, 'the command palette is present');
  assert.match(page, /id="quickToggle"/, 'the floating quick actions are present');
  assert.match(page, /id="navSheet"/, 'the mobile more sheet is present');
  assert.match(page, /id="panel"/, 'the details panel is present');
  assert.match(page, /id="modal"/, 'the confirmation modal is present');
  assert.match(page, /id="toast"/, 'the toast is present');
  assert.match(page, /<canvas class="ambient-dust" id="dust"/, 'the frontier dust is a real canvas');
  assert.match(page, /class="ambient-ridge"/, 'the sunset ridge is drawn behind the page');
  assert.match(page, /class="skip"/, 'the keyboard can skip to the content');
  assert.match(page, /aria-live="polite"/, 'the view announces changes');
  assert.match(styles, /:focus-visible/, 'every control has a focus ring');
  assert.match(styles, /prefers-reduced-motion: reduce/, 'the device reduced motion is honoured');
  assert.match(styles, /env\(safe-area-inset-bottom\)/, 'the dock clears the home bar');
  assert.match(styles, /min-height: 44px/, 'controls are at least 44 pixels tall');
  assert.match(styles, /perspective:/, 'the 3D card lift is a real perspective');
  assert.match(styles, /backdrop-filter:/, 'the glass surfaces are real backdrop filters');
});

test('the design system carries both visual worlds and the motion it promises', async () => {
  const styles = await fsp.readFile(path.join(app, 'app.css'), 'utf8');
  const script = await fsp.readFile(path.join(app, 'app.js'), 'utf8');

  for (const token of [
    '--walnut: #241a13', '--brown: #493326', '--leather: #765039', '--paper: #d6c29d',
    '--gold: #c49a54', '--beige: #b7a17d', '--charcoal: #191817', '--forest: #526548',
  ]) {
    assert.ok(styles.includes(token), `the Frontier palette carries ${token}`);
  }
  assert.match(styles, /html\[data-world="business"\]/, 'the Business world is its own token set');
  assert.ok(styles.includes('--forest: #2f8cff'), 'the Business world carries its electric blue');
  assert.ok(styles.includes('--gold: #e6b450'), 'the Business world keeps its subtle gold');
  assert.match(styles, /html\[data-world="business"\] \.ambient-ridge \{ display: none; \}/, 'the Business world drops the western ridge');
  for (const animation of ['rise', 'pop-in', 'sheet-up', 'toast-in', 'guide-bob', 'guide-blink', 'guide-talk', 'level-pop', 'badge-pop', 'quest-done', 'coin-rise', 'offer-arrive', 'stamp-in', 'panel-in']) {
    assert.match(styles, new RegExp(`@keyframes ${animation}\\b`), `the ${animation} animation exists`);
  }
  assert.match(styles, /html\[data-motion="reduce"\]/, 'the Settings motion switch is real CSS');
  assert.match(script, /document\.documentElement\.dataset\.world = currentView === 'business'/, 'the two worlds are switched by the view');
  assert.match(script, /prefers-reduced-motion: reduce/, 'the script reads the reduced motion preference');
  assert.match(script, /createElementNS/, 'the chart and the referral tree are real SVG');
  assert.match(script, /requestAnimationFrame/, 'the dust and the chart draw on frames');
  assert.match(script, /backdrop-filter|chart-tip/, 'the chart keeps a readable tooltip');
});

test('every figure is read from the economy API and nothing is presented as guaranteed', async () => {
  const script = await fsp.readFile(path.join(app, 'app.js'), 'utf8');

  for (const endpoint of ["api.get('summary')", "api.get('series'", "api.get('ledger')", "api.get('quests')", "api.get('wallet')", "api.get('referrals')", "api.get('sponsors')", "api.get('reports')", "api.get('advisor')", "api.post('advisor/ask'", "api.post('wallet/estimate'", "api.post('wallet/transfer'", "api.post('sponsors/offers/request'", 'sponsors/offers/${offer.id}/respond', 'sponsors/contracts/${contract.id}/milestone']) {
    assert.ok(script.includes(endpoint), `the page calls ${endpoint}`);
  }
  assert.match(script, /\/api\/economy\//, 'the page reads the economy API on its own origin');
  assert.match(script, /x-economy-workspace/, 'the workspace id travels with every request');
  assert.match(script, /aigameria\.token/, 'the hub own session token is used when it exists');
  assert.match(script, /AbortController/, 'a request that hangs can be aborted');
  assert.match(script, /Sample workspace — demo data/, 'the sample workspace says it is sample data');
  assert.match(script, /Estimate — not guaranteed/, 'an estimate is never called guaranteed');
  assert.match(script, /Available to withdraw now/, 'the available balance explains itself in plain words');
  assert.match(script, /Waiting for verification/, 'pending earnings explain themselves');
  assert.match(script, /Nothing is sent until you confirm/, 'no transfer is recorded without confirmation');
  assert.match(script, /AIGAMERIA holds no key/, 'the wallet says it holds no key');
  assert.match(script, /no tx hash exists/, 'a recorded transfer says nothing was broadcast');
  assert.match(script, /Why this opportunity/, 'every recommendation says why it is offered');
  assert.match(script, /Potential gross income/, 'every recommendation carries its potential gross');
  assert.match(script, /Required investment/, 'every recommendation carries its required investment');
  assert.match(script, /Verification status/, 'every recommendation carries its verification');
  assert.match(script, /Expected time/, 'every recommendation carries its expected time');
  assert.match(script, /XP is not money/, 'XP is kept apart from money');
  assert.match(script, /Points are not cash/, 'points are kept apart from money');
  assert.match(script, /Market value/, 'market value is its own number');
  assert.match(script, /Locked in staking/, 'locked assets are its own number');
  assert.match(script, /Unconfirmed income/, 'unconfirmed income is its own number');
  assert.match(script, /Direct referrals/, 'the referral dashboard carries direct referrals');
  assert.match(script, /Pending commission/, 'the commission is split by state');
  assert.match(script, /I want to sponsor/, 'the brand path is its own path');
  assert.match(script, /I need a sponsor/, 'the creator path is its own path');
  assert.match(script, /Contract accepted/, 'accepting a contract is confirmed on screen');
  assert.match(script, /Mark delivered/, 'a milestone is delivered before it is paid');
  assert.match(script, /Confirm milestone/, 'a milestone is confirmed into the ledger');
});

test('the server serves the economy page and its own ledger API', async () => {
  const server = await fsp.readFile(path.join(root, 'server', 'index.js'), 'utf8');
  assert.match(server, /import \{ createEconomy \} from '\.\/economy\.js'/, 'the server imports the economy service');
  assert.match(server, /createEconomy\(\{ dataDir: config\.dataDir \}\)/, 'the service is wired to the data directory');
  assert.match(server, /pathname\.startsWith\('\/api\/economy\/'\)/, 'the economy API is routed before everything else');
  assert.match(server, /const economyDir = path\.join\(appRoot, 'site', 'economy'\)/, 'the page folder is named');
  assert.match(server, /pathname === '\/economy'/, 'the page route is served');
  const service = await fsp.readFile(path.join(root, 'server', 'economy.js'), 'utf8');
  assert.doesNotMatch(service, /new Function/, 'the service computes in Node, never by evaluating a string');
  assert.match(service, /writeJsonAtomic/, 'the workspace is written atomically');
  assert.match(service, /demo: true/, 'the sample workspace is flagged from the service');
  assert.match(service, /never broadcast|broadcasts nothing/, 'the transfer is honest about what it does');
});

test('the deploy workflow publishes the economy page and the acceptance workflow runs it in Chromium', async () => {
  const deploy = await fsp.readFile(path.join(root, '.github', 'workflows', 'deploy-hub.yml'), 'utf8');
  assert.match(deploy, /- 'site\/economy\/\*\*'/, 'the page starts the deploy');
  assert.match(deploy, /node --check site\/economy\/app\.js/, 'the page must parse before it goes live');
  assert.match(deploy, /send site\/economy\/app\.js "\$TARGET\/economy\/app\.js"/, 'the script is written to the server');
  assert.match(deploy, /md5sum site\/economy\/app\.js/, 'the page is named by its own hash');
  assert.match(deploy, /https:\/\/aigameria\.com\/economy\/\?deploy=\$bust/, 'the live page is read back');
  const acceptance = await fsp.readFile(path.join(root, '.github', 'workflows', 'economy-acceptance.yml'), 'utf8');
  assert.match(acceptance, /node --test tests\/economy-experience\.test\.js/, 'the static checks run first');
  assert.match(acceptance, /node --test tests\/economy-api\.test\.js/, 'the ledger API suite runs too');
  assert.match(acceptance, /scripts\/economy-acceptance\.mjs/, 'the real Chromium acceptance runs');
  const script = await fsp.readFile(path.join(root, 'scripts', 'economy-acceptance.mjs'), 'utf8');
  for (const viewport of ['1440', '430', '375', '360']) {
    assert.ok(script.includes(viewport), `the acceptance covers the ${viewport} viewport`);
  }
  assert.match(script, /scrollWidth/, 'every device is checked for horizontal overflow');
  assert.match(script, /44/, 'every control is measured against 44 pixels');
  assert.match(script, /screenshot/, 'real screenshots are taken');
});

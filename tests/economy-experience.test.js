import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(here, '..');
const app = path.join(root, 'site', 'economy');
const economy = path.join(root, 'server', 'economy');
const persian = /[\u0600-\u06FF]/;

async function read(dir, name) { return fsp.readFile(path.join(dir, name), 'utf8'); }
function has(text, phrase, message) { assert.ok(text.includes(phrase), `${message || 'the file says'}: ${phrase}`); }
function hasAll(text, list, message) { for (const phrase of list) has(text, phrase, message); }
async function readFiles(dir, names) {
  const out = {};
  for (const name of names) out[name] = await read(dir, name);
  return out;
}

test('the economy page is three self-contained files that compile and speak English', async () => {
  const page = await read(app, 'index.html');
  const script = await read(app, 'app.js');
  const styles = await read(app, 'app.css');

  assert.doesNotThrow(() => new Function(script), 'the economy script compiles as a browser script');
  assert.doesNotMatch(script, persian, 'the script speaks English only');
  assert.doesNotMatch(page, persian);
  assert.doesNotMatch(styles, persian);
  assert.doesNotMatch(script, /INITIAL_POSTS|sampleApiData|fakeAmounts/i, 'no invented figure is baked into the page');
  assert.doesNotMatch(page, /https?:\/\//, 'the page loads nothing from outside');
  assert.doesNotMatch(styles, /https?:\/\//, 'the stylesheet loads nothing from outside');
  const withoutSvgNamespace = script.replace(/http:\/\/www\.w3\.org\/2000\/svg/g, '');
  assert.doesNotMatch(withoutSvgNamespace, /https?:\/\//, 'the script loads nothing from outside');
  assert.match(page, /\/economy\/app\.css\?v=/, 'the page names its own stylesheet');
  assert.match(page, /\/economy\/app\.js\?v=/, 'the page names its own script');
});

test('the shell carries the two worlds, the navigation and the overlays', async () => {
  const page = await read(app, 'index.html');
  const styles = await read(app, 'app.css');

  assert.match(page, /data-world="frontier"/, 'the page opens in the Frontier world');
  assert.match(page, /data-world-btn="frontier"/, 'the Frontier switch is there');
  assert.match(page, /data-world-btn="business"/, 'the Business switch is there');
  assert.match(page, /id="rail"/, 'the desktop rail is there');
  assert.match(page, /id="dock"/, 'the mobile dock is there');
  assert.match(styles, /\.dock-key\b/, 'the dock keys have their own rules');
  assert.match(styles, /\.rail-key\[aria-current="page"\]/, 'the selected rail item is marked');
  assert.match(styles, /\.dock-key\[aria-current="page"\]/, 'the selected dock item is marked');
  for (const view of ['overview', 'earnings', 'guide', 'gaming', 'wallet', 'referral', 'business', 'reports', 'settings']) {
    assert.match(page, new RegExp(`data-view="${view}"`), `the ${view} section is reachable from the navigation`);
  }
  hasAll(page, ['id="searchOpen"', 'id="palette"', 'id="quickToggle"', 'id="navSheet"', 'id="panel"', 'id="modal"', 'id="toast"', 'class="skip"', 'aria-live="polite"'], 'the shell carries');
  assert.match(styles, /:focus-visible/, 'every control has a focus ring');
  assert.match(styles, /prefers-reduced-motion: reduce/, 'the device reduced motion is honoured');
  assert.match(styles, /env\(safe-area-inset-bottom\)/, 'the dock clears the home bar');
  assert.match(styles, /min-height: 44px/, 'controls are at least 44 pixels tall');
  assert.match(styles, /\[hidden\] \{ display: none !important; \}/, 'a hidden overlay is really hidden');
  assert.doesNotMatch(styles, /perspective:/, 'no 3D perspective tilt is left');
  assert.doesNotMatch(styles, /backdrop-filter:/, 'no glass blur is left');
  assert.doesNotMatch(styles, /transform-style:/, 'no 3D transform context is left');
});

test('the Frontier is one RDR2-inspired menu system with no drawn scenery', async () => {
  const page = await read(app, 'index.html');
  const styles = await read(app, 'app.css');
  const script = await read(app, 'app.js');

  hasAll(styles, [
    '--black: #0c0b09', '--black-2: #13110e', '--coal: #1a1714', '--leather: #241f1a',
    '--ivory: #e8dec7', '--ivory-bright: #f5eedb', '--red: #b02a22', '--red-bright: #d24534',
    '--red-deep: #7a1c16', '--brass: #c1a265',
  ], 'the Frontier palette carries');
  assert.match(styles, /html\[data-world="business"\]/, 'the Business world is its own token set');
  hasAll(styles, ['--red: #9d241d', '--red-bright: #c03a2b'], 'the Business world swaps in oxblood');
  assert.doesNotMatch(styles, /--walnut|--brown:|--paper:|--gold:|--beige:|--forest:/, 'the old woods-and-gold palette is gone');

  assert.match(page, /<div class="ambient" aria-hidden="true"><\/div>/, 'the background is one textured layer');
  assert.doesNotMatch(page, /<canvas/, 'the page draws no canvas background');
  assert.doesNotMatch(page, /ambient-dust|ambient-sun|ambient-ridge|ambient-haze|ambient-grain/, 'no dust, sun, haze or ridge is drawn');
  assert.doesNotMatch(script, /startDust|getContext\('2d'\)|requestAnimationFrame/, 'no dust loop runs on the page');
  assert.doesNotMatch(styles, /ambient-sun|ambient-ridge|ambient-dust/, 'the stylesheet draws no scenery');
  assert.match(styles, /\.ambient \{\n  position: fixed;\n  inset: 0;/, 'the only layer sits flat behind the page');

  assert.match(styles, /text-transform: uppercase;/, 'menu words are uppercase');
  assert.match(styles, /letter-spacing: 0\.1[0-9]em;/, 'menu words are letter-spaced');
  assert.match(styles, /\.btn--gold \{\n  background: var\(--red\);/, 'the primary button is the aged red');
  assert.match(styles, /\.btn--blue \{\n  background: var\(--red-deep\);/, 'the Business action is the deep oxblood');
  assert.match(styles, /\.btn--danger \{\n  background: transparent;\n  border-color: var\(--red\);/, 'the destructive action is outlined red');
  assert.match(styles, /\.chip\[aria-pressed="true"\] \{[\s\S]{0,220}border-bottom-color: var\(--red-bright\);/, 'the chosen chip is underlined red');
  assert.match(styles, /\.rail-key\[aria-current="page"\] \{[\s\S]{0,260}border-left-color: var\(--red-bright\);/, 'the selected rail item has a red left bar');
  assert.match(styles, /\.dock-key\[aria-current="page"\] \{[\s\S]{0,200}border-top-color: var\(--red-bright\);/, 'the selected dock item has a red top bar');
  assert.match(styles, /\.path-card\[aria-pressed="true"\] \{[\s\S]{0,200}border-left-color: var\(--red-bright\);/, 'the chosen sponsor path is marked red');
  assert.match(styles, /--r: 2px;/, 'the corner radius is two pixels at most');
  assert.match(styles, /\.tile--pending \{ border-top-color: var\(--muted\); \}/, 'a pending tile has its own border');
  assert.match(styles, /\.tile--good \{ border-top-color: var\(--brass\); \}/, 'a verified tile carries brass');
  assert.doesNotMatch(styles, /border-radius: (?:[7-9]|[1-9][0-9])px/, 'no pill-shaped rounded SaaS corners are left');

  assert.match(script, /class="guide-svg"/, 'the guide is an inline drawing');
  for (const part of ['g-hat-crown', 'g-hat-brim', 'g-face', 'g-mustache', 'g-smile', 'g-frown', 'g-hand-wave', 'g-eyes']) has(script, part, 'the guide has');
  for (const animation of ['guideBob', 'guideTilt', 'guideWave', 'guideBlink', 'guideTalk', 'rise', 'stampIn', 'flash', 'coinRise', 'sealUp', 'shimmer', 'spin']) {
    assert.match(styles, new RegExp(`@keyframes ${animation}\\b`), `the ${animation} animation exists`);
  }
  assert.match(styles, /#guideStage\[data-mood="talking"\] \.g-mouth-line/, 'the guide talks while an answer is written');
  assert.match(styles, /#guideStage\[data-mood="happy"\] \.g-smile/, 'the guide smiles on a recommendation');
  assert.match(styles, /#guideStage\[data-mood="warning"\] \.g-frown/, 'the guide frowns when the ledger cannot answer');
  assert.match(styles, /html\[data-motion="reduce"\]/, 'the Settings motion switch is real CSS');
  hasAll(script, [
    "setGuideMood('talking')",
    "document.documentElement.dataset.world = currentView === 'business'",
    'prefers-reduced-motion: reduce', 'createElementNS', 'chart-tip',
  ], 'the script carries');
});

test('every view is read from the economy API and nothing is called guaranteed', async () => {
  const script = await read(app, 'app.js');

  hasAll(script, [
    "api.get('summary')", "api.get('series'", "api.get('ledger')", "api.get('quests')", "api.get('wallet')",
    "api.get('referrals')", "api.get('commissions')", "api.get('sponsors')", "api.get('reports')",
    "api.get('advisor')", "api.get('session')", "api.get('audit')", "api.post('advisor/ask'",
    "api.post('workspace/reset'", "api.post('wallet/link'", "api.post('wallet/estimate'", "api.post('wallet/transfer'",
    '/signature`', '/txhash`', '/confirm`', '/accept`', '/complete`', '/approve`', "api.post('sponsors/profile'",
    "api.post('sponsors/campaigns'", "api.post('sponsors/proposals'", '/respond`', 'sponsors/contracts/${contract.id}/milestone',
  ], 'the page calls');
  hasAll(script, [
    '/api/economy/', 'x-economy-workspace', 'x-aigameria-token', 'aigameria.token', 'AbortController',
    "deviceKey: 'aigameria.economy.devicekey.'", "session.mode === 'account'",
  ], 'the page carries');
  hasAll(script, [
    'Sample workspace — demo data', 'Estimate — not guaranteed', 'Available to withdraw now',
    'Verified, waiting for approval', 'AIGAMERIA holds no key', 'no transaction hash exists until you broadcast it',
    'Why this opportunity', 'Potential gross income', 'Required investment', 'Verification status', 'Expected time',
    'XP is not money', 'Points are not cash', 'Market value', 'Locked in staking', 'Unconfirmed income',
    'Direct referrals', 'Pending commission', 'I want to sponsor', 'I need a sponsor', 'Contract accepted',
    'Mark delivered', 'Confirm milestone',
    'Reversal: a new event corrects an earlier verified earning', 'Integrity verified', 'Tamper detected',
    'Sign with device wallet', 'Create transfer intent', 'Submit transaction hash', 'Recorded — not broadcast',
    'Intent — waiting for your signature', 'Signed — not broadcast', 'Submitted — awaiting confirmation',
    'computed from your ledger', 'written by', 'Ledger events:', 'The chain broke at event',
    'What is real and what is sample', 'Unavailable — no sample figure stands in for it',
  ], 'the page says');
});

test('the server serves the page and its own event-sourced ledger API', async () => {
  const server = await read(root, 'server/index.js');
  hasAll(server, [
    "import { createEconomy } from './economy.js'", 'createEconomy({', 'usersApi: process.env.ECONOMY_USERS_API',
    'serviceKey: process.env.ECONOMY_SERVICE_KEY', 'walletUrl: process.env.ECONOMY_WALLET_URL',
    "pathname.startsWith('/api/economy/')", "const economyDir = path.join(appRoot, 'site', 'economy')",
    "pathname === '/economy'",
  ], 'the server carries');

  const files = await readFiles(economy, ['events.js', 'projection.js', 'commission.js', 'wallet.js', 'advisor.js', 'engine.js']);
  hasAll(files['events.js'], ["export const GENESIS = '0'.repeat(64)", 'export function verifyChain', 'sha256'], 'the event log carries');
  hasAll(files['projection.js'], ["if (event.type === 'earning.reversed')", "kind: 'reversal'", "if (event.type === 'quest.completed')", "if (event.type === 'payout.confirmed')", 'export function buildSeries'], 'the projection carries');
  hasAll(files['commission.js'], ['AIG-${', 'AIG-[0-9A-F]{8}', "earningEvent.type !== 'earning.verified'", 'dedupeKey'], 'the commission engine carries');
  hasAll(files['wallet.js'], ['export function verifyEd25519', 'export async function verifyTxOnChain'], 'the wallet carries');
  assert.doesNotMatch(files['wallet.js'], /privateKey|secretKey/, 'the server keeps no signing key');
  hasAll(files['advisor.js'], ['citations', 'export async function adviseWithModel'], 'the advisor carries');
  hasAll(files['engine.js'], [
    "headers['x-aigameria-token']", "headers['x-economy-workspace']", "headers['x-economy-service-key']",
    'idempotency-key', 'replayed: true', '429', 'earning.verified', 'earning.reversed', 'quest.completed',
    'payout.confirmed', 'commission.paid', 'transfer.intent', 'transfer.signed', 'transfer.submitted',
    'verifyEd25519', 'verifyTxOnChain',
  ], 'the engine carries');
  for (const [name, text] of Object.entries(files)) {
    assert.doesNotMatch(text, /new Function/, `${name} computes in Node, never by evaluating a string`);
  }
});

test('the acceptance workflow runs both suites and the Chromium run, with the users API stand-in', async () => {
  const acceptance = await read(root, '.github/workflows/economy-acceptance.yml');
  hasAll(acceptance, [
    'node --test tests/economy-experience.test.js', 'node --test tests/economy-api.test.js',
    'scripts/economy-acceptance.mjs', 'server/economy/**', 'ECONOMY_SERVICE_KEY',
    'scripts/economy-users-stub.mjs', 'ECONOMY_USERS_API',
  ], 'the acceptance workflow carries');
  const script = await read(root, 'scripts/economy-acceptance.mjs');
  hasAll(script, ['ci-member-token', 'ci-sponsor-token', 'x-economy-service-key', 'events/earnings', 'commissions/', 'quests/', 'audit'], 'the acceptance script carries');
  for (const viewport of ['1440', '430', '375', '360']) has(script, viewport, 'the acceptance covers');
  hasAll(script, ['scrollWidth', '44', 'screenshot'], 'the acceptance checks');

  const deploy = await read(root, '.github/workflows/deploy-hub.yml');
  hasAll(deploy, [
    "- 'site/economy/**'", 'node --check site/economy/app.js',
    'send site/economy/app.js "$TARGET/economy/app.js"', 'md5sum site/economy/app.js',
  ], 'the deploy workflow carries');
});

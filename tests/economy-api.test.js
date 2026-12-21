import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createEconomy } from '../server/economy.js';

const NOW = Date.parse('2026-12-21T12:00:00.000Z');
const SERVICE_KEY = 'service-key-for-tests';
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const BTC_ADDRESS = 'bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4';

function base58(bytes) {
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) + BigInt(byte);
  let out = '';
  while (value > 0n) {
    out = B58[Number(value % 58n)] + out;
    value /= 58n;
  }
  return out;
}

function ed25519(address) {
  const pair = crypto.generateKeyPairSync('ed25519');
  const der = pair.publicKey.export({ type: 'spki', format: 'der' });
  const raw = der.subarray(der.length - 32);
  const addressText = address || base58(raw);
  return {
    address: addressText,
    sign(payload) {
      return crypto.sign(null, Buffer.from(payload, 'utf8'), pair.privateKey).toString('base64');
    },
  };
}

async function fresh(options = {}) {
  const dataDir = options.dataDir || (await fsp.mkdtemp(path.join(os.tmpdir(), 'economy-phase2-')));
  const users = options.users || new Map();
  const fetchStub = async (url, init) => {
    const text = String(url);
    if (text.includes('/api/v1/users/session?token=')) {
      const token = decodeURIComponent(text.split('token=')[1] || '');
      if (options.usersDown) throw new Error('connect ECONNREFUSED');
      if (users.has(token)) {
        return { ok: true, status: 200, json: async () => ({ data: { profile: { email: users.get(token) } } }) };
      }
      return { ok: false, status: 401, json: async () => ({ error: 'no session' }) };
    }
    if (options.wallet && text.startsWith(options.walletUrl || 'http://wallet.test')) {
      return options.wallet(url, init);
    }
    throw new Error(`unexpected fetch: ${text}`);
  };
  const economy = createEconomy({
    dataDir,
    now: () => NOW,
    fetch: options.fetch || fetchStub,
    usersApi: 'http://users.test',
    serviceKey: SERVICE_KEY,
    walletUrl: options.walletUrl || '',
    rateLimit: options.rateLimit,
    provider: options.provider,
    aiComplete: options.aiComplete,
    verifyTx: options.verifyTx,
  });
  return { economy, dataDir, users };
}

function request(economy, method, route, options = {}) {
  const [pathname, query = ''] = String(route).split('?');
  const headers = { ...(options.headers || {}) };
  if (options.token) headers.authorization = `Bearer ${options.token}`;
  if (options.workspace) headers['x-economy-workspace'] = options.workspace;
  if (options.service) headers['x-economy-service-key'] = SERVICE_KEY;
  if (options.idempotencyKey) headers['idempotency-key'] = options.idempotencyKey;
  return economy.handle(method, `/api/economy/${pathname}`, new URLSearchParams(query), options.body || {}, headers);
}

const GUEST = { workspace: 'guest-tests' };
const guest = (economy, method, route, options = {}) => request(economy, method, route, { ...GUEST, ...options });
const signed = (economy, method, route, options = {}) => request(economy, method, route, { service: true, ...options });

test('a guest workspace is sample data, computed from a sample event log with a real hash chain', async () => {
  const { economy } = await fresh();
  const summary = await guest(economy, 'GET', 'summary');
  assert.equal(summary.status, 200);
  assert.equal(summary.body.mode, 'guest');
  assert.equal(summary.body.demo, true);
  assert.equal(summary.body.totals.pendingCents, 12540, 'the sample pending pair is $125.40');
  assert.ok(summary.body.totals.totalEarnedCents > 0);
  assert.equal(summary.body.audit.integrity, true, 'the sample log verifies');
  const ledger = await guest(economy, 'GET', 'ledger');
  const rows = ledger.body.entries;
  const sum = (list) => list.reduce((total, entry) => total + entry.amountCents, 0);
  const pending = rows.filter((entry) => (entry.kind === 'income' || entry.kind === 'commission' || entry.kind === 'reversal') && entry.status === 'pending');
  const confirmed = rows.filter((entry) => (entry.kind === 'income' || entry.kind === 'commission' || entry.kind === 'reversal') && (entry.status === 'confirmed' || entry.status === 'paid'));
  const expenses = rows.filter((entry) => entry.kind === 'expense');
  const payouts = rows.filter((entry) => entry.kind === 'payout' && entry.status === 'confirmed');
  assert.equal(summary.body.totals.pendingCents, sum(pending));
  assert.equal(summary.body.totals.totalEarnedCents, sum(confirmed));
  assert.equal(summary.body.totals.availableCents, sum(confirmed) - sum(expenses) - sum(payouts));
  const audit = await guest(economy, 'GET', 'audit');
  assert.equal(audit.body.integrity.ok, true);
  assert.equal(audit.body.length, summary.body.audit.length);
  assert.ok(audit.body.events.every((event, index, list) => index === 0 || event.seq === list[index - 1].seq + 1), 'events are numbered in order');
});

test('completing a quest adds XP and points and never creates money', async () => {
  const { economy } = await fresh();
  const before = await guest(economy, 'GET', 'summary');
  const accepted = await guest(economy, 'POST', 'quests/q-arena-wins/accept', {});
  assert.equal(accepted.status, 200);
  const deja = await guest(economy, 'POST', 'quests/q-arena-wins/complete', {});
  assert.equal(deja.status, 200);
  assert.equal(deja.body.entry, null, 'no ledger entry was created');
  assert.equal(deja.body.moneyCreated, false);
  assert.equal(deja.body.progress.xp, 300);
  assert.equal(deja.body.progress.points, 720);
  assert.deepEqual(deja.body.levelUp, { from: 1, to: 2 });
  const after = await guest(economy, 'GET', 'summary');
  assert.equal(after.body.totals.pendingCents, before.body.totals.pendingCents, 'pending money did not move');
  assert.equal(after.body.totals.availableCents, before.body.totals.availableCents, 'available money did not move');
  assert.equal(after.body.totals.totalEarnedCents, before.body.totals.totalEarnedCents);
  const events = await guest(economy, 'GET', 'audit');
  assert.ok(events.body.events.some((event) => event.type === 'quest.completed' && event.amountCents === null));
});

test('an account is authenticated by the users API and never sees sample money', async () => {
  const { economy, users } = await fresh();
  users.set('token-a', 'ada@example.com');
  const summary = await request(economy, 'GET', 'summary', { token: 'token-a' });
  assert.equal(summary.status, 200);
  assert.equal(summary.body.mode, 'account');
  assert.equal(summary.body.demo, false);
  assert.equal(summary.body.account, 'ad***@example.com');
  assert.equal(summary.body.totals.totalEarnedCents, 0, 'a new account starts with no money');
  assert.equal(summary.body.recent.length, 0);
  const ledger = await request(economy, 'GET', 'ledger', { token: 'token-a' });
  assert.equal(ledger.body.entries.length, 0);
  assert.equal(ledger.body.demo, false);
  const guestSummary = await guest(economy, 'GET', 'summary');
  assert.ok(guestSummary.body.totals.totalEarnedCents > 0, 'the guest keeps its own sample ledger');
  assert.equal(summary.body.totals.totalEarnedCents, 0, 'sample data never leaks into the account');
  const missing = await request(economy, 'GET', 'summary', {});
  assert.equal(missing.status, 400, 'a request with no token and no workspace is refused');
  const wrong = await request(economy, 'GET', 'summary', { token: 'nope' });
  assert.equal(wrong.status, 401);
  const down = await fresh({ usersDown: true });
  const unavailable = await request(down.economy, 'GET', 'summary', { token: 'token-a' });
  assert.equal(unavailable.status, 503, 'an unreachable users API is never treated as a guest');
});

test('the end-to-end pipeline: source → verified earning → ledger → commission → audit trail', async () => {
  const { economy, users } = await fresh();
  users.set('token-sponsor', 'sponsor@example.com');
  users.set('token-member', 'member@example.com');
  const sponsorSession = await request(economy, 'GET', 'session', { token: 'token-sponsor' });
  const memberSession = await request(economy, 'GET', 'session', { token: 'token-member' });
  assert.match(sponsorSession.body.referralCode, /^AIG-[0-9A-F]{8}$/);
  assert.match(memberSession.body.referralCode, /^AIG-[0-9A-F]{8}$/);
  assert.notEqual(sponsorSession.body.referralCode, memberSession.body.referralCode, 'each account has its own code');

  const claimed = await request(economy, 'POST', 'referrals/claim', { token: 'token-member', body: { code: sponsorSession.body.referralCode } });
  assert.equal(claimed.status, 201);
  const again = await request(economy, 'POST', 'referrals/claim', { token: 'token-member', body: { code: memberSession.body.referralCode } });
  assert.equal(again.status, 409, 'one sponsor per account');

  // The source verifies an earning for the member and posts it with the service key.
  const ingest = await signed(economy, 'POST', 'events/earnings', {
    body: {
      account: 'member@example.com',
      source: 'gaming',
      externalId: 'match-2026-12-21-0001',
      type: 'match-win',
      label: 'Arena match win — ranked',
      amountCents: 2000,
      verification: { method: 'arena-match-record', reference: 'arena:match:0001' },
    },
  });
  assert.equal(ingest.status, 201);
  const earningEventId = ingest.body.event.id;
  assert.equal(ingest.body.entry.status, 'pending');
  assert.equal(ingest.body.entry.amountCents, 2000);
  assert.equal(ingest.body.commissions.length, 1, 'a commission was generated for the sponsor');
  assert.equal(ingest.body.commissions[0].amountCents, 200, 'the direct rate is 10 percent');
  assert.equal(ingest.body.commissions[0].level, 1);

  // Duplicate event: the unique key (source, externalId, type) stops a second earning.
  const duplicate = await signed(economy, 'POST', 'events/earnings', {
    body: {
      account: 'member@example.com',
      source: 'gaming',
      externalId: 'match-2026-12-21-0001',
      type: 'match-win',
      label: 'Arena match win — ranked',
      amountCents: 2000,
      verification: { method: 'arena-match-record', reference: 'arena:match:0001' },
    },
  });
  assert.equal(duplicate.status, 200);
  assert.equal(duplicate.body.duplicate, true);
  assert.equal(duplicate.body.event.id, earningEventId);

  const memberLedger = await request(economy, 'GET', 'ledger', { token: 'token-member' });
  assert.equal(memberLedger.body.entries.length, 1, 'one entry for one verified earning');
  assert.equal(memberLedger.body.totals.pendingCents, 2000);
  assert.equal(memberLedger.body.totals.availableCents, 0, 'a pending earning is not available yet');

  const sponsorLedger = await request(economy, 'GET', 'ledger', { token: 'token-sponsor' });
  assert.equal(sponsorLedger.body.entries.length, 1);
  assert.equal(sponsorLedger.body.entries[0].kind, 'commission');
  assert.equal(sponsorLedger.body.entries[0].sourceEventId, earningEventId, 'the commission points at the earning it came from');
  assert.equal(sponsorLedger.body.totals.pendingCents, 200);

  const approved = await signed(economy, 'POST', `events/earnings/${earningEventId}/approve`, { body: { accountKey: 'acct-' + crypto.createHash('sha256').update('member@example.com').digest('hex').slice(0, 32) } });
  assert.equal(approved.status, 200);
  assert.equal(approved.body.entry.status, 'confirmed');
  const memberAfter = await request(economy, 'GET', 'summary', { token: 'token-member' });
  assert.equal(memberAfter.body.totals.availableCents, 2000, 'an approved verified earning is available');
  assert.equal(memberAfter.body.totals.pendingCents, 0);

  const commissions = await request(economy, 'GET', 'commissions', { token: 'token-sponsor' });
  const commissionEventId = commissions.body.commissions[0].eventId;
  assert.equal(commissions.body.commissions[0].status, 'pending');
  const commissionApproved = await request(economy, 'POST', `commissions/${commissionEventId}/approve`, { token: 'token-sponsor' });
  assert.equal(commissionApproved.status, 200);
  assert.equal(commissionApproved.body.commission.status, 'confirmed');
  const sponsorAvailable = await request(economy, 'GET', 'summary', { token: 'token-sponsor' });
  assert.equal(sponsorAvailable.body.totals.availableCents, 200);
  const paid = await signed(economy, 'POST', `commissions/${commissionEventId}/pay`, { body: { account: 'sponsor@example.com' } });
  assert.equal(paid.status, 200);
  assert.equal(paid.body.commission.status, 'paid');
  const sponsorPaid = await request(economy, 'GET', 'summary', { token: 'token-sponsor' });
  assert.equal(sponsorPaid.body.totals.availableCents, 0, 'paid commission has left the available balance');
  assert.equal(sponsorPaid.body.totals.totalEarnedCents, 200);

  const audit = await request(economy, 'GET', 'audit', { token: 'token-member' });
  const types = audit.body.events.map((event) => event.type);
  assert.deepEqual(types, ['referral.claimed', 'earning.verified', 'earning.approved']);
  assert.equal(audit.body.integrity.ok, true);
  const sponsorAudit = await request(economy, 'GET', 'audit', { token: 'token-sponsor' });
  assert.ok(sponsorAudit.body.events.some((event) => event.type === 'commission.earned'));
  assert.ok(sponsorAudit.body.events.some((event) => event.type === 'commission.approved'));
  assert.ok(sponsorAudit.body.events.some((event) => event.type === 'commission.paid'));
  assert.equal(sponsorAudit.body.integrity.ok, true);

  const network = await request(economy, 'GET', 'referrals', { token: 'token-sponsor' });
  assert.equal(network.body.dashboard.directReferrals, 1);
  assert.equal(network.body.dashboard.totalMembers, 1);
  assert.equal(network.body.dashboard.commission.paidCents, 200);
  assert.equal(network.body.tree.members[0].level, 1);
  assert.equal(network.body.tree.members[0].status, 'active');
});

test('reversals are new events: they correct the balance and never edit the original entry', async () => {
  const { economy, users } = await fresh();
  users.set('token-r', 'rev@example.com');
  const ingest = await signed(economy, 'POST', 'events/earnings', {
    body: { account: 'rev@example.com', source: 'creator', externalId: 'reel-9001', type: 'reel', amountCents: 1000, verification: { method: 'link-check', reference: 'https://example.test/reel' } },
  });
  const eventId = ingest.body.event.id;
  const accountKey = 'acct-' + crypto.createHash('sha256').update('rev@example.com').digest('hex').slice(0, 32);
  await signed(economy, 'POST', `events/earnings/${eventId}/approve`, { body: { accountKey } });
  const before = await request(economy, 'GET', 'summary', { token: 'token-r' });
  assert.equal(before.body.totals.availableCents, 1000);

  const bad = await request(economy, 'POST', 'ledger/reversals', { token: 'token-r', body: { eventId } });
  assert.equal(bad.status, 422, 'a reversal needs a reason');
  const tooMuch = await request(economy, 'POST', 'ledger/reversals', { token: 'token-r', body: { eventId, amountCents: 5000, reason: 'too much' } });
  assert.equal(tooMuch.status, 422);
  const reversed = await request(economy, 'POST', 'ledger/reversals', { token: 'token-r', body: { eventId, amountCents: 400, reason: 'the reel was taken down' } });
  assert.equal(reversed.status, 201);
  assert.equal(reversed.body.entry.kind, 'reversal');
  assert.equal(reversed.body.entry.amountCents, -400);
  assert.equal(reversed.body.original.amountCents, 1000, 'the original entry is unchanged');
  const after = await request(economy, 'GET', 'summary', { token: 'token-r' });
  assert.equal(after.body.totals.availableCents, 600);
  assert.equal(after.body.totals.totalEarnedCents, 600);
  const ledger = await request(economy, 'GET', 'ledger', { token: 'token-r' });
  assert.equal(ledger.body.entries.length, 2, 'the original and the reversal are both in the ledger');
  const rest = await request(economy, 'POST', 'ledger/reversals', { token: 'token-r', body: { eventId, reason: 'reverse the rest' } });
  assert.equal(rest.status, 201);
  assert.equal(rest.body.entry.amountCents, -600);
  const empty = await request(economy, 'GET', 'summary', { token: 'token-r' });
  assert.equal(empty.body.totals.availableCents, 0);
  const over = await request(economy, 'POST', 'ledger/reversals', { token: 'token-r', body: { eventId, reason: 'one too many' } });
  assert.equal(over.status, 409);
});

test('the audit trail is tamper-evident: a changed event is named by its sequence', async () => {
  const { economy, dataDir, users } = await fresh();
  users.set('token-t', 'tamper@example.com');
  const ingest = await signed(economy, 'POST', 'events/earnings', {
    body: { account: 'tamper@example.com', source: 'gaming', externalId: 'tamper-1', type: 'match', amountCents: 1500, verification: { method: 'arena', reference: 'a:1' } },
  });
  assert.equal(ingest.status, 201);
  const hash = crypto.createHash('sha256').update('tamper@example.com').digest('hex').slice(0, 32);
  const file = path.join(dataDir, 'economy', 'accounts', hash, 'events.jsonl');
  const before = await request(economy, 'GET', 'audit', { token: 'token-t' });
  assert.equal(before.body.integrity.ok, true);
  const lines = (await fsp.readFile(file, 'utf8')).split('\n').filter(Boolean).map((line) => JSON.parse(line));
  lines[0].data.amountCents = 150000;
  await fsp.writeFile(file, `${lines.map((event) => JSON.stringify(event)).join('\n')}\n`);
  const reopened = createEconomy({ dataDir, now: () => NOW, fetch: async (url) => ({ ok: true, status: 200, json: async () => ({ data: { profile: { email: 'tamper@example.com' } } }) }), usersApi: 'http://users.test', serviceKey: SERVICE_KEY });
  const after = await request(reopened, 'GET', 'audit', { token: 'token-t' });
  assert.equal(after.body.integrity.ok, false, 'a changed event breaks the chain');
  assert.equal(after.body.integrity.at, 1);
  assert.match(after.body.integrity.reason, /changed after it was written/);
  const summary = await request(reopened, 'GET', 'summary', { token: 'token-t' });
  assert.equal(summary.body.audit.integrity, false, 'the summary reports the broken chain too');
  assert.equal(summary.body.totals.pendingCents, 150000, 'the balance is the projection of what the log says');
});

test('commissions: a second level exists, a circle is refused and a duplicate earning pays nothing twice', async () => {
  const { economy, users } = await fresh();
  users.set('token-top', 'top@example.com');
  users.set('token-mid', 'mid@example.com');
  users.set('token-low', 'low@example.com');
  const topCode = (await request(economy, 'GET', 'session', { token: 'token-top' })).body.referralCode;
  const midCode = (await request(economy, 'GET', 'session', { token: 'token-mid' })).body.referralCode;
  assert.equal((await request(economy, 'POST', 'referrals/claim', { token: 'token-mid', body: { code: topCode } })).status, 201);
  assert.equal((await request(economy, 'POST', 'referrals/claim', { token: 'token-low', body: { code: midCode } })).status, 201);
  const self = await request(economy, 'POST', 'referrals/claim', { token: 'token-top', body: { code: topCode } });
  assert.equal(self.status, 409, 'top already has no sponsor');
  const badCode = await request(economy, 'POST', 'referrals/claim', { token: 'token-low', body: { code: 'AIG-00000000' } });
  assert.equal(badCode.status, 422);
  const ingest = await signed(economy, 'POST', 'events/earnings', {
    body: { account: 'low@example.com', source: 'gaming', externalId: 'low-1', type: 'win', amountCents: 1000, verification: { method: 'arena', reference: 'a:low:1' } },
  });
  assert.equal(ingest.status, 201);
  assert.equal(ingest.body.commissions.length, 2, 'direct and network commission were generated');
  const midLedger = await request(economy, 'GET', 'ledger', { token: 'token-mid' });
  const topLedger = await request(economy, 'GET', 'ledger', { token: 'token-top' });
  assert.equal(midLedger.body.totals.pendingCents, 100, 'level 1 earns 10 percent');
  assert.equal(topLedger.body.totals.pendingCents, 30, 'level 2 earns 3 percent');
  const dup = await signed(economy, 'POST', 'events/earnings', {
    body: { account: 'low@example.com', source: 'gaming', externalId: 'low-1', type: 'win', amountCents: 1000, verification: { method: 'arena', reference: 'a:low:1' } },
  });
  assert.equal(dup.body.duplicate, true);
  const midAgain = await request(economy, 'GET', 'ledger', { token: 'token-mid' });
  assert.equal(midAgain.body.totals.pendingCents, 100, 'no duplicate commission was created');
  const rates = await signed(economy, 'PUT', 'commission/config', { body: { direct: 0.2, network: 0.05 } });
  assert.equal(rates.status, 200);
  assert.equal(rates.body.config.direct, 0.2);
  assert.ok(rates.body.config.version >= 2, 'a rate change is a new configuration version');
  const second = await signed(economy, 'POST', 'events/earnings', {
    body: { account: 'low@example.com', source: 'gaming', externalId: 'low-2', type: 'win', amountCents: 1000, verification: { method: 'arena', reference: 'a:low:2' } },
  });
  const midAfter = await request(economy, 'GET', 'ledger', { token: 'token-mid' });
  assert.equal(midAfter.body.totals.pendingCents, 300, 'the new rate applies to the new earning only');
  assert.ok(second.body.commissions[0].amountCents === 200);
  const wrongRate = await signed(economy, 'PUT', 'commission/config', { body: { direct: 1.5 } });
  assert.equal(wrongRate.status, 422);
});

test('security: every route needs auth, a service route needs the service key and another account cannot touch your books', async () => {
  const { economy, users } = await fresh();
  users.set('token-a', 'alice@example.com');
  users.set('token-b', 'bob@example.com');
  const ingest = await signed(economy, 'POST', 'events/earnings', {
    body: { account: 'alice@example.com', source: 'gaming', externalId: 'a-1', type: 'win', amountCents: 500, verification: { method: 'arena', reference: 'a:1' } },
  });
  const eventId = ingest.body.event.id;
  const noService = await request(economy, 'POST', 'events/earnings', { body: { account: 'alice@example.com', source: 'gaming', externalId: 'x', type: 'win', amountCents: 1, verification: { method: 'a', reference: 'b' } } });
  assert.equal(noService.status, 401, 'the service route refuses a request without the service key');
  const wrongKey = await request(economy, 'POST', 'events/earnings', { headers: { 'x-economy-service-key': 'wrong' }, body: {} });
  assert.equal(wrongKey.status, 401);
  const bobLedger = await request(economy, 'GET', 'ledger', { token: 'token-b' });
  assert.equal(bobLedger.body.entries.length, 0, 'bob cannot see alice’s ledger');
  const bobReverse = await request(economy, 'POST', 'ledger/reversals', { token: 'token-b', body: { eventId, reason: 'not mine' } });
  assert.equal(bobReverse.status, 404, 'bob cannot reverse an event he does not own');
  const aliceCommission = await signed(economy, 'POST', 'events/earnings', {
    body: { account: 'alice@example.com', source: 'gaming', externalId: 'a-2', type: 'win', amountCents: 1000, verification: { method: 'arena', reference: 'a:2' } },
  });
  assert.equal(aliceCommission.status, 201);
  const badSource = await signed(economy, 'POST', 'events/earnings', {
    body: { account: 'alice@example.com', source: 'telepathy', externalId: 'a-3', type: 'win', amountCents: 1000, verification: { method: 'arena', reference: 'a:3' } },
  });
  assert.equal(badSource.status, 422);
  const noVerification = await signed(economy, 'POST', 'events/earnings', {
    body: { account: 'alice@example.com', source: 'gaming', externalId: 'a-4', type: 'win', amountCents: 1000 },
  });
  assert.equal(noVerification.status, 422, 'an earning without verification is refused');
  const noServiceConfigured = createEconomy({ dataDir: (await fresh()).dataDir, now: () => NOW, fetch: async () => ({ ok: true, status: 200, json: async () => ({ data: { profile: { email: 'alice@example.com' } } }) }), usersApi: 'http://users.test', serviceKey: '' });
  const closed = await request(noServiceConfigured, 'POST', 'events/earnings', { headers: { 'x-economy-service-key': 'anything' }, body: { account: 'alice@example.com' } });
  assert.equal(closed.status, 503, 'with no service key configured the service routes stay closed');
});

test('a rate limit answers 429 and an Idempotency-Key replays the first answer', async () => {
  const { economy, users } = await fresh({ rateLimit: { perMinute: 50, mutationsPerMinute: 3 } });
  users.set('token-i', 'idem@example.com');
  const first = await request(economy, 'POST', 'quests/q-play-hour/accept', { token: 'token-i', idempotencyKey: 'accept-1' });
  assert.equal(first.status, 200);
  const replay = await request(economy, 'POST', 'quests/q-play-hour/accept', { token: 'token-i', idempotencyKey: 'accept-1' });
  assert.equal(replay.status, 200);
  assert.equal(replay.body.replayed, true);
  const audit = await request(economy, 'GET', 'audit', { token: 'token-i' });
  assert.equal(audit.body.events.filter((event) => event.type === 'quest.accepted').length, 1, 'the replay added no second event');
  await request(economy, 'POST', 'quests/q-play-hour/complete', { token: 'token-i', idempotencyKey: 'complete-1' });
  const limited = await request(economy, 'POST', 'quests/q-web3-checkin/accept', { token: 'token-i', idempotencyKey: 'third' });
  assert.equal(limited.status, 429, 'the fourth change in the minute is rate limited');
  const tight = await fresh({ rateLimit: { perMinute: 2, mutationsPerMinute: 2 } });
  tight.users.set('token-rl', 'rate@example.com');
  assert.equal((await request(tight.economy, 'GET', 'summary', { token: 'token-rl' })).status, 200);
  assert.equal((await request(tight.economy, 'GET', 'summary', { token: 'token-rl' })).status, 200);
  assert.equal((await request(tight.economy, 'GET', 'summary', { token: 'token-rl' })).status, 429);
});

test('the wallet: unavailable is never sample, transfers need the user signature and nothing is paid before confirmation', async () => {
  const { economy, users } = await fresh();
  users.set('token-w', 'wallet@example.com');
  const wallet = await request(economy, 'GET', 'wallet', { token: 'token-w' });
  assert.equal(wallet.status, 200);
  assert.equal(wallet.body.source, 'unavailable');
  assert.equal(wallet.body.totalUsdCents, null, 'no sample portfolio is shown for an account');
  assert.equal(wallet.body.portfolio.tokens.length, 0);
  assert.match(wallet.body.reason, /not configured/i);
  const link = await request(economy, 'POST', 'wallet/link', { token: 'token-w', body: { address: BTC_ADDRESS, label: 'Trail wallet' } });
  assert.equal(link.status, 201);
  const btcIntent = await request(economy, 'POST', 'wallet/transfer', { token: 'token-w', body: { chain: 'btc', address: BTC_ADDRESS, amountCents: 500, confirm: true } });
  assert.equal(btcIntent.status, 409, 'an empty account has nothing to send');

  // One verified, approved earning gives the account something to withdraw.
  const ingest = await signed(economy, 'POST', 'events/earnings', {
    body: { account: 'wallet@example.com', source: 'gaming', externalId: 'w-1', type: 'win', amountCents: 5000, verification: { method: 'arena', reference: 'w:1' } },
  });
  const accountKey = 'acct-' + crypto.createHash('sha256').update('wallet@example.com').digest('hex').slice(0, 32);
  await signed(economy, 'POST', `events/earnings/${ingest.body.event.id}/approve`, { body: { accountKey } });

  const device = ed25519();
  await request(economy, 'POST', 'wallet/link', { token: 'token-w', body: { address: device.address, chain: 'sol', selfCustody: true } });
  const solIntent = await request(economy, 'POST', 'wallet/transfer', { token: 'token-w', body: { chain: 'sol', address: device.address, amountCents: 1000, confirm: true } });
  assert.equal(solIntent.status, 201);
  assert.equal(solIntent.body.transfer.status, 'intent');
  assert.equal(solIntent.body.transfer.broadcast, false);
  const intentId = solIntent.body.transfer.id;
  const noConfirm = await request(economy, 'POST', 'wallet/transfer', { token: 'token-w', body: { chain: 'sol', address: device.address, amountCents: 1000 } });
  assert.equal(noConfirm.status, 422, 'a transfer without confirmation is refused');

  const wrongSignature = await request(economy, 'POST', `wallet/transfer/${intentId}/signature`, { token: 'token-w', body: { signature: ed25519().sign(solIntent.body.transfer.signPayload), signer: device.address } });
  assert.equal(wrongSignature.status, 422, 'a signature from another key is refused');
  const signature = device.sign(solIntent.body.transfer.signPayload);
  const signedOut = await request(economy, 'POST', `wallet/transfer/${intentId}/signature`, { token: 'token-w', body: { signature, signer: device.address } });
  assert.equal(signedOut.status, 200);
  assert.equal(signedOut.body.transfer.status, 'signed');
  assert.equal(signedOut.body.transfer.signatureVerified, true);
  const earlyTx = await request(economy, 'POST', `wallet/transfer/${intentId}/txhash`, { token: 'token-w', body: { txHash: 'not-a-hash' } });
  assert.equal(earlyTx.status, 422);
  const txHash = '5'.repeat(88);
  const submitted = await request(economy, 'POST', `wallet/transfer/${intentId}/txhash`, { token: 'token-w', body: { txHash } });
  assert.equal(submitted.status, 200);
  assert.equal(submitted.body.transfer.status, 'submitted');
  assert.equal(submitted.body.transfer.broadcast, true);
  const beforeConfirm = await request(economy, 'GET', 'summary', { token: 'token-w' });
  assert.equal(beforeConfirm.body.totals.availableCents, 5000, 'a submitted transfer is not paid and does not lower the balance yet');
  assert.equal(beforeConfirm.body.totals.payoutsCents, 0);

  const refused = await request(economy, 'POST', `wallet/transfer/${intentId}/confirm`, { token: 'token-w', service: true, body: {} });
  assert.ok([409, 502].includes(refused.status), 'a confirmation that the chain did not verify is not a payment');

  const confirmed = await request(economy, 'POST', `wallet/transfer/${intentId}/confirm`, { token: 'token-w', service: true, body: { operator: true, reference: 'operator-check-1' } });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.transfer.status, 'confirmed');
  assert.equal(confirmed.body.transfer.txHash, txHash);
  assert.equal(confirmed.body.transfer.verification.method, 'operator');
  assert.equal(confirmed.body.entry.kind, 'payout');
  assert.equal(confirmed.body.entry.status, 'confirmed');
  const afterConfirm = await request(economy, 'GET', 'summary', { token: 'token-w' });
  assert.equal(afterConfirm.body.totals.availableCents, 5000 - (1000 + 2), 'the final amount with its fee left the available balance');
  assert.equal(afterConfirm.body.totals.payoutsCents, 1002);
});

test('the wallet reads a live watch-only balance from the wallet service and never marks it as the ledger', async () => {
  const { economy, users } = await fresh({
    walletUrl: 'http://wallet.test/api/v1/users/wallet',
    wallet: async (url) => {
      if (String(url).includes('token=token-live')) {
        return { ok: true, status: 200, json: async () => ({ ok: true, wallet: { chain: 'btc', address: BTC_ADDRESS, label: 'Trail wallet', usd: 125.4 } }) };
      }
      return { ok: false, status: 401, json: async () => ({ error: 'no' }) };
    },
  });
  users.set('token-live', 'live@example.com');
  const wallet = await request(economy, 'GET', 'wallet', { token: 'token-live' });
  assert.equal(wallet.body.source, 'live');
  assert.equal(wallet.body.totalUsdCents, 12540);
  assert.equal(wallet.body.portfolio.tokens[0].address, BTC_ADDRESS);
  assert.equal(wallet.body.portfolio.tokens[0].live, true);
  assert.equal(wallet.body.portfolio.tokens[0].watchOnly, true);
  assert.equal(wallet.body.ledger.marketValueCents, 12540);
  const summary = await request(economy, 'GET', 'summary', { token: 'token-live' });
  assert.equal(summary.body.crypto.source, 'live');
  assert.equal(summary.body.crypto.totalUsdCents, 12540);
  assert.equal(summary.body.totals.totalEarnedCents, 0, 'the wallet market value is not ledger income');
});

test('sponsor marketplace: real profiles, offers, contracts and milestones across two accounts', async () => {
  const { economy, users } = await fresh();
  users.set('token-brand', 'brand@example.com');
  users.set('token-creator', 'creator@example.com');
  users.set('token-other', 'other@example.com');
  const brandKey = 'acct-' + crypto.createHash('sha256').update('brand@example.com').digest('hex').slice(0, 32);
  const creatorKey = 'acct-' + crypto.createHash('sha256').update('creator@example.com').digest('hex').slice(0, 32);
  assert.equal((await request(economy, 'POST', 'sponsors/profile', { token: 'token-brand', body: { role: 'brand', name: 'Ridgeline Outfitters', category: 'Gaming gear', audience: 'Arena players' } })).status, 200);
  assert.equal((await request(economy, 'POST', 'sponsors/profile', { token: 'token-creator', body: { role: 'creator', name: 'Trail Team', category: 'Arena commentary', audience: 'Arena players', platforms: 'Arena' } })).status, 200);
  assert.equal((await request(economy, 'POST', 'sponsors/profile', { token: 'token-other', body: { role: 'brand', name: 'Other Brand', category: 'Audio', audience: 'Creators' } })).status, 200);

  const directory = await request(economy, 'GET', 'sponsors', { token: 'token-creator' });
  assert.equal(directory.body.demo, false);
  assert.ok(directory.body.sponsorOpportunities.some((row) => row.name === 'Ridgeline Outfitters'), 'a real brand profile is listed');
  assert.ok(directory.body.matches.length >= 2, 'matching reads the real directory');
  assert.ok(directory.body.matches[0].matchScore >= 40);

  // A brand sends a real offer to the creator.
  const sent = await request(economy, 'POST', 'sponsors/offers', { token: 'token-brand', body: { targetKey: creatorKey, amountCents: 48000, months: 3, kpi: '100,000 views', obligations: ['Two streams a month'] } });
  assert.equal(sent.status, 201);
  const offerId = sent.body.offer.id;
  const creatorView = await request(economy, 'GET', 'sponsors', { token: 'token-creator' });
  assert.equal(creatorView.body.offers[0].id, offerId);
  const brandView = await request(economy, 'GET', 'sponsors', { token: 'token-brand' });
  assert.equal(brandView.body.sentOffers[0].status, 'offered');

  const counter = await request(economy, 'POST', `sponsors/offers/${offerId}/respond`, { token: 'token-creator', body: { action: 'counter', amountCents: 54000, months: 3 } });
  assert.equal(counter.status, 200);
  assert.equal(counter.body.offer.status, 'countered');
  const accepted = await request(economy, 'POST', `sponsors/offers/${offerId}/respond`, { token: 'token-creator', body: { action: 'accept' } });
  assert.equal(accepted.status, 200);
  const contract = accepted.body.contract;
  assert.equal(contract.amountCents, 54000);
  assert.equal(contract.milestones.length, 3);
  assert.equal(contract.brandKey, brandKey);
  assert.equal(contract.creatorKey, creatorKey);
  const brandAfter = await request(economy, 'GET', 'sponsors', { token: 'token-brand' });
  assert.equal(brandAfter.body.contracts.length, 1, 'the brand sees the contract it signed');
  assert.equal(brandAfter.body.sentOffers[0].status, 'accepted');
  const again = await request(economy, 'POST', `sponsors/offers/${offerId}/respond`, { token: 'token-creator', body: { action: 'reject' } });
  assert.equal(again.status, 409, 'an accepted offer cannot be answered again');

  const milestone = contract.milestones[0];
  const brandTriesDeliver = await request(economy, 'POST', `sponsors/contracts/${contract.id}/milestone`, { token: 'token-brand', body: { milestoneId: milestone.id, action: 'deliver' } });
  assert.equal(brandTriesDeliver.status, 403, 'only the creator delivers');
  const creatorTriesConfirm = await request(economy, 'POST', `sponsors/contracts/${contract.id}/milestone`, { token: 'token-creator', body: { milestoneId: milestone.id, action: 'confirm' } });
  assert.equal(creatorTriesConfirm.status, 409, 'a milestone is confirmed only after it is delivered');
  const delivered = await request(economy, 'POST', `sponsors/contracts/${contract.id}/milestone`, { token: 'token-creator', body: { milestoneId: milestone.id, action: 'deliver' } });
  assert.equal(delivered.status, 200);
  assert.equal(delivered.body.milestone.status, 'delivered');
  const otherConfirm = await request(economy, 'POST', `sponsors/contracts/${contract.id}/milestone`, { token: 'token-other', body: { milestoneId: milestone.id, action: 'confirm' } });
  assert.equal(otherConfirm.status, 403, 'another account cannot confirm someone else’s milestone');
  const confirmed = await request(economy, 'POST', `sponsors/contracts/${contract.id}/milestone`, { token: 'token-brand', body: { milestoneId: milestone.id, action: 'confirm' } });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.milestone.status, 'paid');
  assert.equal(confirmed.body.milestone.paymentStatus, 'paid');
  assert.equal(confirmed.body.entry.kind, 'income');
  assert.equal(confirmed.body.entry.status, 'confirmed');
  assert.equal(confirmed.body.entry.amountCents, milestone.amountCents);
  const creatorLedger = await request(economy, 'GET', 'summary', { token: 'token-creator' });
  assert.equal(creatorLedger.body.totals.availableCents, milestone.amountCents, 'the creator was paid into the ledger');
  const creatorAudit = await request(economy, 'GET', 'audit', { token: 'token-creator' });
  assert.equal(creatorAudit.body.integrity.ok, true);
  assert.ok(creatorAudit.body.events.some((event) => event.type === 'sponsor.milestone.confirmed'));
  assert.ok(creatorAudit.body.events.filter((event) => event.type === 'earning.verified').length === 1, 'one verified earning for one confirmed milestone');
  const brandAudit = await request(economy, 'GET', 'audit', { token: 'token-brand' });
  assert.ok(brandAudit.body.events.some((event) => event.type === 'sponsor.milestone.confirmed'));
  assert.equal(brandAudit.body.integrity.ok, true);

  // A creator proposal to a brand becomes a contract when the brand accepts it.
  const proposal = await request(economy, 'POST', 'sponsors/proposals', { token: 'token-creator', body: { targetKey: brandKey, amountCents: 30000, months: 2, note: 'Two months of commentary.' } });
  assert.equal(proposal.status, 201);
  const brandInbox = await request(economy, 'GET', 'sponsors', { token: 'token-brand' });
  assert.equal(brandInbox.body.applications.length, 1);
  const acceptedApplication = await request(economy, 'POST', `sponsors/applications/${proposal.body.proposal.id}/respond`, { token: 'token-brand', body: { action: 'accept' } });
  assert.equal(acceptedApplication.status, 200);
  const creatorContracts = await request(economy, 'GET', 'sponsors', { token: 'token-creator' });
  assert.equal(creatorContracts.body.contracts.length, 2, 'the creator holds the new contract');
  const brandContracts = await request(economy, 'GET', 'sponsors', { token: 'token-brand' });
  assert.equal(brandContracts.body.contracts.length, 2, 'the brand sees the new contract too');
});

test('sponsors: the guest sample flow still works and a milestone is a verified earning event', async () => {
  const { economy } = await fresh();
  const sponsors = await guest(economy, 'GET', 'sponsors');
  assert.equal(sponsors.body.demo, true);
  const offer = sponsors.body.offers[0];
  assert.equal(offer.status, 'offered');
  const accepted = await guest(economy, 'POST', `sponsors/offers/${offer.id}/respond`, { body: { action: 'accept' } });
  assert.equal(accepted.status, 200);
  const contract = accepted.body.contract;
  const milestone = contract.milestones[0];
  const before = await guest(economy, 'GET', 'summary');
  assert.equal((await guest(economy, 'POST', `sponsors/contracts/${contract.id}/milestone`, { body: { milestoneId: milestone.id, action: 'deliver' } })).status, 200);
  const confirmed = await guest(economy, 'POST', `sponsors/contracts/${contract.id}/milestone`, { body: { milestoneId: milestone.id, action: 'confirm' } });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.entry.status, 'confirmed');
  assert.equal(confirmed.body.entry.source, 'sponsor');
  const after = await guest(economy, 'GET', 'summary');
  assert.equal(after.body.totals.availableCents, before.body.totals.availableCents + milestone.amountCents);
  assert.equal(after.body.totals.totalEarnedCents, before.body.totals.totalEarnedCents + milestone.amountCents);
  const audit = await guest(economy, 'GET', 'audit');
  assert.equal(audit.body.integrity.ok, true);
  const requested = await guest(economy, 'POST', 'sponsors/offers/request', { body: { sponsorId: 'brand-2', months: 2 } });
  assert.equal(requested.status, 201);
  assert.equal(requested.body.offer.demo, true);
  const reset = await guest(economy, 'POST', 'workspace/reset', {});
  assert.equal(reset.status, 200);
  const resetSummary = await guest(economy, 'GET', 'summary');
  assert.equal(resetSummary.body.totals.pendingCents, 12540, 'the sample workspace comes back');
  const resetAudit = await guest(economy, 'GET', 'audit');
  assert.equal(resetAudit.body.integrity.ok, true);
});

test('the Guide is grounded: deterministic answers cite events, and a model answer is kept only when its facts and ids hold', async () => {
  const { economy, users } = await fresh();
  users.set('token-g', 'guide@example.com');
  const ingest = await signed(economy, 'POST', 'events/earnings', {
    body: { account: 'guide@example.com', source: 'gaming', externalId: 'g-1', type: 'win', amountCents: 2500, verification: { method: 'arena', reference: 'g:1' } },
  });
  const eventId = ingest.body.event.id;
  const advisor = await request(economy, 'GET', 'advisor', { token: 'token-g' });
  assert.equal(advisor.status, 200);
  assert.equal(advisor.body.modelConfigured, false);
  assert.ok(advisor.body.messages[0].text.includes('$25.00 is waiting for approval'));
  const pending = await request(economy, 'POST', 'advisor/ask', { token: 'token-g', body: { question: 'What is pending approval right now?' } });
  assert.equal(pending.status, 200);
  assert.ok(pending.body.reply.includes('$25.00'));
  assert.ok(pending.body.citations.includes(eventId), 'the deterministic answer cites the pending event');
  assert.equal(pending.body.source, 'deterministic');
  const insight = advisor.body.insights[0];
  assert.ok(Array.isArray(insight.citations) && insight.citations.includes(eventId));
  assert.equal(insight.guaranteed, false);

  // A model that cites the event and only uses the ledger figure is kept.
  const good = await fresh({
    users: new Map([['token-g', 'guide@example.com']]),
    provider: async () => ({ baseUrl: 'http://model.test/v1', model: 'frontier-model' }),
    aiComplete: async ({ user }) => ({
      text: user.includes(`[${eventId}]`) ? `You have $25.00 waiting for approval [${eventId}]. It is not available to withdraw yet.` : 'no facts',
    }),
  });
  await signed(good.economy, 'POST', 'events/earnings', {
    body: { account: 'guide@example.com', source: 'gaming', externalId: 'g-1', type: 'win', amountCents: 2500, verification: { method: 'arena', reference: 'g:1' } },
  });
  const goodAnswer = await request(good.economy, 'POST', 'advisor/ask', { token: 'token-g', body: { question: 'What is pending approval right now?' } });
  assert.equal(goodAnswer.body.source, 'model');
  assert.equal(goodAnswer.body.model, 'frontier-model');
  assert.ok(goodAnswer.body.citations.includes(eventId));

  // A model that invents a figure is not kept: the deterministic answer stands.
  const invents = await fresh({
    users: new Map([['token-g', 'guide@example.com']]),
    provider: async () => ({ baseUrl: 'http://model.test/v1', model: 'frontier-model' }),
    aiComplete: async () => ({ text: `You have $999.99 waiting [evt-00001].` }),
  });
  await signed(invents.economy, 'POST', 'events/earnings', {
    body: { account: 'guide@example.com', source: 'gaming', externalId: 'g-1', type: 'win', amountCents: 2500, verification: { method: 'arena', reference: 'g:1' } },
  });
  const invented = await request(invents.economy, 'POST', 'advisor/ask', { token: 'token-g', body: { question: 'What is pending approval right now?' } });
  assert.equal(invented.body.source, 'deterministic');
  assert.ok(invented.body.reply.includes('$25.00'));
  assert.match(invented.body.error, /not in the ledger facts/);

  // A model that cites no real event id is not kept either.
  const noCite = await fresh({
    users: new Map([['token-g', 'guide@example.com']]),
    provider: async () => ({ baseUrl: 'http://model.test/v1', model: 'frontier-model' }),
    aiComplete: async () => ({ text: 'You have $25.00 waiting for approval.' }),
  });
  await signed(noCite.economy, 'POST', 'events/earnings', {
    body: { account: 'guide@example.com', source: 'gaming', externalId: 'g-1', type: 'win', amountCents: 2500, verification: { method: 'arena', reference: 'g:1' } },
  });
  const uncited = await request(noCite.economy, 'POST', 'advisor/ask', { token: 'token-g', body: { question: 'What is pending approval right now?' } });
  assert.equal(uncited.body.source, 'deterministic');
  assert.match(uncited.body.error, /cited no ledger entry/);
});

test('the account workspace is durable across a restart and keeps its chain', async () => {
  const { economy, dataDir, users } = await fresh();
  users.set('token-p', 'persist@example.com');
  const ingest = await signed(economy, 'POST', 'events/earnings', {
    body: { account: 'persist@example.com', source: 'gaming', externalId: 'p-1', type: 'win', amountCents: 900, verification: { method: 'arena', reference: 'p:1' } },
  });
  assert.equal(ingest.status, 201);
  const reopened = createEconomy({
    dataDir,
    now: () => NOW,
    usersApi: 'http://users.test',
    serviceKey: SERVICE_KEY,
    fetch: async () => ({ ok: true, status: 200, json: async () => ({ data: { profile: { email: 'persist@example.com' } } }) }),
  });
  const summary = await request(reopened, 'GET', 'summary', { token: 'token-p' });
  assert.equal(summary.body.totals.pendingCents, 900);
  assert.equal(summary.body.audit.integrity, true);
  const audit = await request(reopened, 'GET', 'audit', { token: 'token-p' });
  assert.equal(audit.body.length, 1);
  const guestReset = await request(reopened, 'POST', 'workspace/reset', { token: 'token-p' });
  assert.equal(guestReset.status, 409, 'a real account is never reset to sample data');
});

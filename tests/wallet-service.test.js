import assert from 'node:assert/strict';
import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createWalletService } from '../server/wallets.js';

/**
 * The wallet service on a real port, with a stand-in for the users API and for
 * the chains and prices it reads. Every request below is a real HTTP request to
 * the running service, so a route, a status or a timing here is the one a page
 * gets; nothing is stubbed at the handler.
 */

const SESSIONS = { tok_player1: 'player1@example.com', tok_player2: 'player2@example.com' };
const BTC = 'bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq';

function fakeFetch(options = {}) {
  const calls = [];
  const fetcher = async (url) => {
    const text = String(url);
    calls.push(text);
    if (text.startsWith('https://users.test/api/v1/users/session?token=')) {
      if (options.usersDown) throw new Error('the users API is unreachable');
      const token = decodeURIComponent(text.split('token=')[1]);
      const mail = SESSIONS[token];
      return {
        ok: Boolean(mail),
        status: mail ? 200 : 401,
        json: async () => (mail ? { success: true, data: { profile: { username: mail } } } : { success: false }),
      };
    }
    if (text.includes('mempool.space') || text.includes('blockstream.info')) {
      if (options.chainDown) throw new Error('the chain did not answer');
      return {
        ok: true,
        status: 200,
        json: async () => ({ chain_stats: { funded_txo_sum: 250000000, spent_txo_sum: 50000000 } }),
      };
    }
    if (text.includes('coingecko')) {
      if (options.priceDown) throw new Error('no prices');
      return { ok: true, status: 200, json: async () => ({ bitcoin: { usd: 60000 } }) };
    }
    if (text.includes('api.binance.com')) {
      if (options.priceDown) throw new Error('no prices');
      return { ok: true, status: 200, json: async () => ({ price: '60000.00' }) };
    }
    throw new Error(`no route for ${text}`);
  };
  fetcher.calls = calls;
  return fetcher;
}

async function start(t, options = {}) {
  const dataDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'wallet-service-'));
  const fetcher = fakeFetch(options);
  const service = createWalletService({ dataDir, usersApi: 'https://users.test', fetch: fetcher });
  const address = await service.listen(0);
  t.after(async () => {
    await service.close();
    await fsp.rm(dataDir, { recursive: true, force: true }).catch(() => {});
  });
  const base = `http://127.0.0.1:${address.port}`;
  const call = async (method, body = {}, token = 'tok_player1') => {
    const url = method === 'GET'
      ? `${base}/api/v1/users/wallet?token=${encodeURIComponent(token)}`
      : `${base}/api/v1/users/wallet`;
    const answer = await fetch(url, {
      method,
      headers: { 'content-type': 'application/json' },
      // The service reads the session token from the query on a read and from
      // the body (or the query) on a write; the helper sends it where it goes.
      body: method === 'GET' ? undefined : JSON.stringify({ ...body, token }),
    });
    return { status: answer.status, body: await answer.json() };
  };
  return { service, dataDir, base, call, fetcher };
}

test('a wallet is stored for one account and read in dollars, live', async (t) => {
  const { call, fetcher } = await start(t);

  const empty = await call('GET');
  assert.equal(empty.status, 200, 'a player with no wallet is not an error');
  assert.equal(empty.body.wallet, null, 'no wallet is invented');

  const wrong = await call('POST', { address: 'not-an-address', chain: 'btc' });
  assert.equal(wrong.status, 422, 'an address of the wrong shape is refused');

  const added = await call('POST', { address: BTC, chain: 'btc' });
  assert.equal(added.status, 201, added.body.error || '');
  const wallet = added.body.wallet;
  assert.equal(wallet.address, BTC);
  assert.equal(wallet.chain, 'btc');
  // 250,000,000 funded minus 50,000,000 spent sats is exactly two coins.
  assert.equal(wallet.amount, 2, `the chain said ${wallet.amount}`);
  assert.equal(wallet.price, 60000);
  assert.equal(wallet.usd, 120000, 'the dollars are the amount times the price');
  assert.equal(wallet.live, true);
  assert.ok(fetcher.calls.some((url) => url.includes('mempool.space')), 'the chain was really read');
  assert.ok(fetcher.calls.some((url) => url.includes('coingecko')), 'the price was really read');

  const read = await call('GET');
  assert.deepEqual(read.body.wallet.address, BTC, 'the wallet is read back');
  assert.equal(read.body.wallet.usd, 120000);
});

test('the wallet belongs to the account and survives a restart', async (t) => {
  const first = await start(t);
  assert.equal((await first.call('POST', { address: BTC, chain: 'btc' })).status, 201);

  // The other player on the same service has no wallet of their own.
  const other = await first.call('GET', {}, 'tok_player2');
  assert.equal(other.body.wallet, null, 'one account does not read another');

  // A restart is a second service on the same data directory.
  const restarted = createWalletService({
    dataDir: first.dataDir,
    usersApi: 'https://users.test',
    fetch: fakeFetch(),
  });
  const address = await restarted.listen(0);
  const answer = await fetch(
    `http://127.0.0.1:${address.port}/api/v1/users/wallet?token=tok_player1`,
  ).then((response) => response.json());
  await restarted.close();
  assert.equal(answer.wallet.address, BTC, 'the stored wallet is read after a restart');

  // The file holds the address and no token, so a copy of it opens nothing.
  const files = await fsp.readdir(first.dataDir);
  const store = path.join(first.dataDir, 'wallets');
  const kept = await fsp.readdir(store);
  assert.equal(files.includes('wallets'), true, 'the wallets are a folder of their own');
  for (const name of kept) {
    const raw = await fsp.readFile(path.join(store, name), 'utf8');
    assert.doesNotMatch(raw, /tok_player1/, 'no token is written to disk');
  }
});

test('a token the users API refuses reads nothing', async (t) => {
  const { call } = await start(t);
  assert.equal((await call('GET', {}, 'not-a-token')).status, 401, 'a wrong token is refused');
  assert.equal((await call('POST', { address: BTC, chain: 'btc' }, 'not-a-token')).status, 401);
});

test('an unreachable users API says so instead of storing anything', async (t) => {
  const { call } = await start(t, { usersDown: true });
  const answer = await call('POST', { address: BTC, chain: 'btc' });
  assert.equal(answer.status, 503, 'the account could not be verified');
  assert.match(String(answer.body.error), /verified/i);
});

test('no dollar figure is invented when the chain cannot be read', async (t) => {
  const { call } = await start(t, { chainDown: true });
  const added = await call('POST', { address: BTC, chain: 'btc' });
  assert.equal(added.status, 201, 'the address is still stored');
  assert.equal(added.body.wallet.usd, null, 'an unread chain is no money');
  assert.equal(added.body.wallet.live, false);
  assert.match(String(added.body.wallet.reason), /not read/i, 'the answer says why');
});

test('a priced wallet with no chain is no money either', async (t) => {
  const { call } = await start(t, { priceDown: true });
  const added = await call('POST', { address: BTC, chain: 'btc' });
  assert.equal(added.body.wallet.usd, null, 'a price that was not read is no money');
  assert.match(String(added.body.wallet.reason), /price/i);
});

test('the second read is served from the cache, fast, and a removal is final', async (t) => {
  const { call } = await start(t);
  const added = await call('POST', { address: BTC, chain: 'btc' });
  assert.equal(added.status, 201);
  assert.equal(added.body.wallet.cached, false, 'adding a wallet reads the chain');

  const warm = await call('GET');
  assert.equal(warm.body.wallet.cached, true, 'the value that was read is kept for the next read');
  assert.equal(warm.body.wallet.usd, 120000);
  // A cached answer is the record of the section's speed: it is served from
  // memory, so the page waits for no chain and no exchange.
  assert.ok(warm.body.elapsedMs <= 60, `a cached read took ${warm.body.elapsedMs} ms`);
  console.log(`[wallet] a cached read took ${warm.body.elapsedMs} ms`);

  const removed = await call('DELETE');
  assert.equal(removed.status, 200);
  assert.equal(removed.body.removed, true);
  const after = await call('GET');
  assert.equal(after.body.wallet, null, 'the wallet is gone');
});

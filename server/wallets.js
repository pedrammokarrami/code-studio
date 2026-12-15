import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ensureDir, readJson, writeJsonAtomic } from './util.js';

/**
 * Wallet service: one foreign wallet for every account, read in dollars, live.
 *
 * The account is the users API's own: a session token is checked against
 * `GET /api/v1/users/session?token=` before anything is read or written, and the
 * email it signs in with is the key the wallet is kept under. Nothing is signed
 * and no key is held: the service reads the balance on the chain and the dollar
 * price from public endpoints, and answers with their product.
 *
 * What it does not do: it never invents a value (a chain or a price that cannot
 * be read answers `usd: null` with its reason), it never holds a token on disk
 * (the file is named by a hash of the account and holds the address only), and
 * it never makes a transaction, so adding a wallet can only watch it.
 *
 * Storage: `<DATA_DIR>/wallets/<sha256(account)>.json`, one file per account,
 * written atomically and readable by its owner only. The balance of an address
 * is cached for `WALLET_CACHE_MS` and the dollar prices for
 * `WALLET_PRICE_MS`, so the page's own poll never becomes a rate limit here.
 */

const CHAIN_DEFAULT_PORT = 8096;

const CHAINS = {
  btc: {
    name: 'Bitcoin',
    pattern: /^(?:bc1[a-z0-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/,
    unitPerCoin: 1e8,
    price: 'bitcoin',
    balance: btcBalance,
  },
  eth: {
    name: 'Ethereum',
    pattern: /^0x[0-9a-fA-F]{40}$/,
    unitPerCoin: 1e18,
    price: 'ethereum',
    balance: ethBalance,
  },
  sol: {
    name: 'Solana',
    pattern: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/,
    unitPerCoin: 1e9,
    price: 'solana',
    balance: solBalance,
  },
  trx: {
    name: 'Tron',
    pattern: /^T[1-9A-HJ-NP-Za-km-z]{33}$/,
    unitPerCoin: 1e6,
    price: 'tron',
    balance: trxBalance,
  },
};

/** The chain an address belongs to, read from its own shape. */
function chainOf(address) {
  const text = String(address || '');
  if (/^0x[0-9a-fA-F]{40}$/.test(text)) return 'eth';
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(text)) return 'trx';
  if (/^(?:bc1|[13])/.test(text)) return 'btc';
  return 'sol';
}

async function json(url, ctx) {
  const answer = await ctx.fetch(url, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(ctx.timeoutMs),
    cache: 'no-store',
  });
  if (!answer.ok) throw new Error(`${new URL(url).host} answered ${answer.status}`);
  return answer.json();
}

async function rpc(url, method, params, ctx) {
  const answer = await ctx.fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    signal: AbortSignal.timeout(ctx.timeoutMs),
    cache: 'no-store',
  });
  if (!answer.ok) throw new Error(`${new URL(url).host} answered ${answer.status}`);
  const body = await answer.json();
  if (body && body.error) throw new Error(String(body.error.message || 'the node refused the call'));
  return body ? body.result : null;
}

/** Bitcoin: the funded outputs minus the spent ones, in satoshis. */
async function btcBalance(address, ctx) {
  let failure = '';
  for (const host of ['https://mempool.space', 'https://blockstream.info']) {
    try {
      const body = await json(`${host}/api/address/${address}`, ctx);
      const stats = body && body.chain_stats;
      if (!stats) throw new Error('the chain gave no chain_stats');
      const funded = Number(stats.funded_txo_sum || 0);
      const spent = Number(stats.spent_txo_sum || 0);
      if (!Number.isFinite(funded) || !Number.isFinite(spent)) throw new Error('the chain gave no balance');
      return Math.max(0, funded - spent);
    } catch (error) {
      failure = String(error.message || error);
    }
  }
  throw new Error(failure || 'the Bitcoin chain did not answer');
}

/** Ethereum: the node's own `eth_getBalance`, in wei. Tokens are not read. */
async function ethBalance(address, ctx) {
  const result = await rpc('https://ethereum-rpc.publicnode.com', 'eth_getBalance', [address, 'latest'], ctx);
  const wei = Number.parseInt(String(result || '0x0'), 16);
  if (!Number.isFinite(wei)) throw new Error('the Ethereum node gave no balance');
  return wei;
}

/** Solana: `getBalance`, in lamports. */
async function solBalance(address, ctx) {
  const result = await rpc('https://api.mainnet-beta.solana.com', 'getBalance', [address], ctx);
  const lamports = Number(result && result.value != null ? result.value : NaN);
  if (!Number.isFinite(lamports)) throw new Error('the Solana node gave no balance');
  return lamports;
}

/** Tron: the account record's balance, in sun. An account with nothing is 0. */
async function trxBalance(address, ctx) {
  const body = await json(`https://api.trongrid.io/v1/accounts/${address}`, ctx);
  const record = Array.isArray(body && body.data) ? body.data[0] : null;
  const sun = Number(record && record.balance != null ? record.balance : 0);
  if (!Number.isFinite(sun)) throw new Error('the Tron node gave no balance');
  return sun;
}

/** The dollar prices, from the first source that answers, kept for a minute. */
async function readPrices(ctx) {
  const usd = {};
  try {
    const body = await json(
      'https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,solana,tron&vs_currencies=usd',
      ctx,
    );
    for (const id of Object.keys(body || {})) {
      const value = Number(body[id] && body[id].usd);
      if (Number.isFinite(value) && value > 0) usd[id] = value;
    }
  } catch (error) {
    /* the exchange's own ticker is asked below */
  }
  if (Object.keys(usd).length) return usd;
  const pairs = { bitcoin: 'BTCUSDT', ethereum: 'ETHUSDT', solana: 'SOLUSDT', tron: 'TRXUSDT' };
  for (const id of Object.keys(pairs)) {
    try {
      const body = await json(`https://api.binance.com/api/v3/ticker/price?symbol=${pairs[id]}`, ctx);
      const value = Number(body && body.price);
      if (Number.isFinite(value) && value > 0) usd[id] = value;
    } catch (error) {
      /* this coin has no price right now, and no price is invented for it */
    }
  }
  return usd;
}

async function pricesOf(ctx) {
  const kept = ctx.prices;
  if (kept.at && ctx.now() - kept.at < ctx.priceMs && Object.keys(kept.usd).length) return kept.usd;
  const usd = await readPrices(ctx);
  if (Object.keys(usd).length) ctx.prices = { at: ctx.now(), usd };
  return Object.keys(usd).length ? usd : kept.usd;
}

/** One read of a wallet: its amount, the price and their product in dollars. */
async function valueOf(record, ctx) {
  const chain = CHAINS[record.chain];
  const seen = ctx.values.get(record.address);
  if (seen && ctx.now() - seen.at < ctx.cacheMs) return { ...seen.value, cached: true };

  let raw = null;
  let reason = '';
  try {
    raw = await chain.balance(record.address, ctx);
  } catch (error) {
    reason = `The ${chain.name} chain was not read: ${String(error.message || error)}`;
  }

  let price = null;
  if (raw != null) {
    try {
      const prices = await pricesOf(ctx);
      const value = Number(prices[chain.price]);
      if (Number.isFinite(value) && value > 0) price = value;
      else reason = `No dollar price for ${chain.name} was read.`;
    } catch (error) {
      reason = `No dollar price for ${chain.name} was read.`;
    }
  }

  const amount = raw == null ? null : raw / chain.unitPerCoin;
  const usd = amount == null || price == null ? null : Math.round(amount * price * 100) / 100;
  const value = {
    amount: amount == null ? null : Math.round(amount * 1e8) / 1e8,
    usd,
    price,
    live: usd != null,
    at: new Date(ctx.now()).toISOString(),
    ...(reason ? { reason } : null),
  };
  // A value that was not read is not kept: the next read asks again.
  if (usd != null) ctx.values.set(record.address, { at: ctx.now(), value });
  return { ...value, cached: false };
}

/** One file per account, named by a hash: the file holds no token. */
function fileFor(ctx, account) {
  const key = crypto.createHash('sha256').update(String(account)).digest('hex').slice(0, 32);
  return path.join(ctx.walletsDir, `${key}.json`);
}

async function readWallet(ctx, account) {
  const record = await readJson(fileFor(ctx, account), null);
  if (!record || typeof record.address !== 'string' || !CHAINS[record.chain]) return null;
  return record;
}

async function writeWallet(ctx, account, record) {
  const file = fileFor(ctx, account);
  await ensureDir(ctx.walletsDir);
  await writeJsonAtomic(file, record);
  try {
    await fsp.chmod(file, 0o600);
  } catch (error) {
    /* a filesystem without modes still keeps the address */
  }
  return record;
}

/** The account behind a session token, checked by the users API itself. */
async function accountOf(ctx, token) {
  const value = String(token || '').trim();
  if (!value || value.length > 400) return { account: null, reason: 'missing' };
  let answer;
  try {
    answer = await ctx.fetch(`${ctx.usersApi}/api/v1/users/session?token=${encodeURIComponent(value)}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(ctx.timeoutMs),
      cache: 'no-store',
    });
  } catch (error) {
    return { account: null, reason: 'unreachable' };
  }
  if (!answer.ok) return { account: null, reason: 'refused' };
  const body = await answer.json().catch(() => null);
  const profile = body && body.data && body.data.profile;
  const account = String((profile && (profile.username || profile.email)) || '').trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+$/.test(account)) return { account: null, reason: 'refused' };
  return { account, reason: '' };
}

async function readBody(req, limit = 8 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error('the body is over 8 KiB');
    chunks.push(chunk);
  }
  const text = Buffer.concat(chunks).toString('utf8').trim();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch (error) {
    return {};
  }
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'access-control-allow-origin': '*',
    'access-control-allow-headers': 'content-type',
    'access-control-allow-methods': 'GET,POST,DELETE,OPTIONS',
  });
  res.end(JSON.stringify(body));
}

async function run(req, res, ctx) {
  const started = ctx.now();
  // Every answer says how long it took, so the page's own record of speed is
  // the service's own number and not an estimate made in the browser.
  const reply = (status, body) =>
    sendJson(res, status, { ...body, elapsedMs: Math.max(0, ctx.now() - started) });

  if (req.method === 'OPTIONS') return reply(204, {});

  const url = new URL(req.url || '/', 'http://localhost');
  const pathname = url.pathname.replace(/\/+$/, '') || '/';

  if (pathname === '/health') {
    let wallets = 0;
    try {
      wallets = (await fsp.readdir(ctx.walletsDir)).filter((name) => name.endsWith('.json')).length;
    } catch (error) {
      wallets = 0;
    }
    return reply(200, {
      ok: true,
      service: 'aigameria-wallets',
      usersApi: ctx.usersApi,
      wallets,
      chains: Object.keys(CHAINS),
      cacheSeconds: Math.round(ctx.cacheMs / 1000),
    });
  }

  if (pathname !== '/api/v1/users/wallet') {
    return reply(404, { ok: false, error: 'Not Found' });
  }

  if (!['GET', 'POST', 'DELETE'].includes(req.method)) {
    return reply(405, { ok: false, error: 'Only GET, POST and DELETE are read here.' });
  }

  const body = req.method === 'GET' ? {} : await readBody(req).catch(() => ({}));
  const token = req.method === 'GET'
    ? url.searchParams.get('token') || ''
    : String(body.token || url.searchParams.get('token') || '');

  const who = await accountOf(ctx, token);
  if (!who.account) {
    if (who.reason === 'unreachable') {
      return reply(503, { ok: false, error: 'The account could not be verified just now.' });
    }
    return reply(401, { ok: false, error: 'Sign in to read the wallet of your account.' });
  }
  const account = who.account;

  if (req.method === 'GET') {
    const record = await readWallet(ctx, account);
    if (!record) return reply(200, { ok: true, wallet: null });
    const value = await valueOf(record, ctx);
    return reply(200, { ok: true, wallet: { ...record, ...value } });
  }

  if (req.method === 'POST') {
    const address = String(body.address || '').trim();
    if (address.length < 16 || address.length > 120) {
      return reply(422, { ok: false, error: 'That is not a wallet address.' });
    }
    const chain = String(body.chain || '').toLowerCase() || chainOf(address);
    const kind = CHAINS[chain];
    if (!kind) {
      return reply(422, { ok: false, error: 'The chain must be btc, eth, sol or trx.' });
    }
    if (!kind.pattern.test(address)) {
      return reply(422, { ok: false, error: `That is not a ${kind.name} address.` });
    }
    const before = await readWallet(ctx, account);
    const at = new Date(ctx.now()).toISOString();
    const record = {
      account,
      chain,
      address,
      label: String(body.label || '').trim().slice(0, 40),
      createdAt: (before && before.createdAt) || at,
      updatedAt: at,
    };
    await writeWallet(ctx, account, record);
    const value = await valueOf(record, ctx);
    return reply(201, { ok: true, wallet: { ...record, ...value } });
  }

  const record = await readWallet(ctx, account);
  if (!record) return reply(200, { ok: true, removed: false });
  try {
    await fsp.rm(fileFor(ctx, account), { force: true });
  } catch (error) {
    return reply(500, { ok: false, error: 'The wallet was not removed.' });
  }
  ctx.values.delete(record.address);
  return reply(200, { ok: true, removed: true });
}

export function createWalletService(options = {}) {
  const fetcher = options.fetch || globalThis.fetch;
  const ctx = {
    dataDir: path.resolve(options.dataDir || process.env.DATA_DIR || path.join(process.cwd(), 'data')),
    usersApi: String(options.usersApi || process.env.USERS_API || 'http://127.0.0.1:8090').replace(/\/+$/, ''),
    timeoutMs: Number(options.timeoutMs || process.env.WALLET_TIMEOUT_MS || 6000),
    cacheMs: Number(options.cacheMs || process.env.WALLET_CACHE_MS || 45000),
    priceMs: Number(options.priceMs || process.env.WALLET_PRICE_MS || 60000),
    now: options.now || (() => Date.now()),
    fetch: (url, init) => fetcher(url, init),
    values: new Map(),
    prices: { at: 0, usd: {} },
  };
  ctx.walletsDir = path.join(ctx.dataDir, 'wallets');

  const server = http.createServer((req, res) => {
    run(req, res, ctx).catch((error) => sendJson(res, 500, { ok: false, error: String(error.message || error) }));
  });

  return {
    server,
    context: ctx,
    listen(port = Number(process.env.PORT || CHAIN_DEFAULT_PORT)) {
      return new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(port, '0.0.0.0', () => resolve(server.address()));
      });
    },
    close() {
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

/** Start it and print the port and the users API it checks every token against. */
export async function startWalletService(options = {}) {
  const service = createWalletService(options);
  const address = await service.listen();
  process.stdout.write(`wallet service on ${address.port} → ${service.context.usersApi}\n`);
  return service;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  startWalletService().catch((error) => {
    process.stderr.write(`wallet service did not start: ${error.message}\n`);
    process.exitCode = 1;
  });
}

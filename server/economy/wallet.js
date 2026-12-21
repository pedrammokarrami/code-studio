import crypto from 'node:crypto';

/**
 * The wallet side of the economy.
 *
 * A watch-only wallet is read from the wallet service (its own endpoint,
 * `GET <walletUrl>?token=`), and an unavailable service answers with its
 * reason, never with sample numbers. A transfer is a real intent: the server
 * writes what the user is about to send, the user signs it in their own wallet
 * (the device keeps its own key; the server never does), and the transaction
 * hash is recorded with its own verification status. Nothing is marked paid
 * until its transaction is confirmed.
 */

export const NETWORKS = {
  btc: { name: 'Bitcoin', symbol: 'BTC', pattern: /^(?:bc1[a-z0-9]{25,62}|[13][a-km-zA-HJ-NP-Z1-9]{25,34})$/, feeCents: 120, txPattern: /^[0-9a-fA-F]{64}$/, explorer: 'https://mempool.space/api/tx/' },
  eth: { name: 'Ethereum', symbol: 'ETH', pattern: /^0x[0-9a-fA-F]{40}$/, feeCents: 95, txPattern: /^0x[0-9a-fA-F]{64}$/, explorer: 'https://ethereum-rpc.publicnode.com' },
  sol: { name: 'Solana', symbol: 'SOL', pattern: /^[1-9A-HJ-NP-Za-km-z]{32,44}$/, feeCents: 2, txPattern: /^[1-9A-HJ-NP-Za-km-z]{64,90}$/, explorer: 'https://api.mainnet-beta.solana.com' },
  trx: { name: 'Tron', symbol: 'TRX', pattern: /^T[1-9A-HJ-NP-Za-km-z]{33}$/, feeCents: 1, txPattern: /^[0-9a-fA-F]{64}$/, explorer: 'https://api.trongrid.io/v1/transactions/' },
};

const BASE58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const ED25519_SPKI_PREFIX = Buffer.from('302a300506032b6570032100', 'hex');

export function base58Decode(text) {
  let value = 0n;
  for (const char of String(text || '')) {
    const index = BASE58.indexOf(char);
    if (index < 0) throw new Error('The address is not base58.');
    value = value * 58n + BigInt(index);
  }
  let hex = value.toString(16);
  if (hex.length % 2) hex = `0${hex}`;
  const body = hex === '0' ? [] : [...Buffer.from(hex, 'hex')];
  let zeros = 0;
  for (const char of String(text || '')) {
    if (char === '1') zeros += 1;
    else break;
  }
  return Buffer.from([...Array(zeros).fill(0), ...body]);
}

export function chainOfAddress(address) {
  const text = String(address || '');
  if (/^0x[0-9a-fA-F]{40}$/.test(text)) return 'eth';
  if (/^T[1-9A-HJ-NP-Za-km-z]{33}$/.test(text)) return 'trx';
  if (/^(?:bc1|[13])/.test(text)) return 'btc';
  return 'sol';
}

/**
 * Read the account's watch-only wallet from the wallet service. A service that
 * does not answer is unavailable with its reason, never a sample number.
 */
export async function readWalletService(ctx, token) {
  if (!token) return { source: 'unavailable', reason: 'No account session was found on this browser.', wallets: [] };
  if (!ctx.walletUrl) return { source: 'unavailable', reason: 'The wallet service is not configured for this economy.', wallets: [] };
  try {
    const separator = ctx.walletUrl.includes('?') ? '&' : '?';
    const answer = await ctx.fetch(`${ctx.walletUrl}${separator}token=${encodeURIComponent(token)}`, {
      headers: { accept: 'application/json' },
      signal: AbortSignal.timeout(ctx.timeoutMs),
      cache: 'no-store',
    });
    if (!answer.ok) throw new Error(`the wallet service answered ${answer.status}`);
    const body = await answer.json();
    const wallet = body && body.wallet ? body.wallet : null;
    if (!wallet) return { source: 'unavailable', reason: 'The wallet service has no wallet for this account.', wallets: [] };
    return {
      source: 'live',
      reason: null,
      wallets: [
        {
          id: 'live-wallet',
          chain: wallet.chain,
          address: wallet.address,
          label: wallet.label || '',
          usdCents: Number.isFinite(Number(wallet.usd)) ? Math.round(Number(wallet.usd) * 100) : null,
          usdReason: wallet.usd == null ? String(wallet.usdReason || wallet.reason || 'The wallet service read no dollar value for this wallet.') : null,
          live: true,
          watchOnly: true,
        },
      ],
    };
  } catch (error) {
    const reason = error && error.name === 'TimeoutError'
      ? 'The wallet service did not answer in time.'
      : String((error && error.message) || 'The wallet service did not answer.');
    return { source: 'unavailable', reason, wallets: [] };
  }
}

export function estimateFee(chain, amountCents) {
  const network = NETWORKS[chain];
  if (!network) return { error: 'The network must be btc, eth, sol or trx.' };
  const amount = Math.round(Number(amountCents) || 0);
  if (amount <= 0) return { error: 'Enter an amount above zero.' };
  return {
    chain,
    symbol: network.symbol,
    amountCents: amount,
    feeCents: network.feeCents,
    finalCents: amount + network.feeCents,
    source: 'schedule',
    note: 'Estimated from the network fee schedule — not a live quote.',
  };
}

/** The exact text a user signs for a transfer intent. */
export function signPayloadOf(transfer) {
  return [
    'AIGAMERIA Economy transfer',
    `id:${transfer.id}`,
    `network:${transfer.chain}`,
    `asset:${transfer.asset}`,
    `amountCents:${transfer.amountCents}`,
    `feeCents:${transfer.feeCents}`,
    `finalCents:${transfer.finalCents}`,
    `to:${transfer.address}`,
    `createdAt:${transfer.createdAt}`,
  ].join('\n');
}

/**
 * Verify a Solana (Ed25519) signature against the address itself: the address
 * is the base58 public key, so the server needs no key of its own.
 */
export function verifyEd25519({ address, payload, signatureBase64 }) {
  try {
    const raw = base58Decode(address);
    if (raw.length !== 32) return { ok: false, reason: 'The address is not a 32 byte Ed25519 public key.' };
    const signature = Buffer.from(String(signatureBase64 || ''), 'base64');
    if (signature.length !== 64) return { ok: false, reason: 'The signature is not a 64 byte Ed25519 signature.' };
    const key = crypto.createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, raw]), format: 'der', type: 'spki' });
    const ok = crypto.verify(null, Buffer.from(payload, 'utf8'), key, signature);
    return ok ? { ok: true, reason: '' } : { ok: false, reason: 'The signature does not match the address and the payload.' };
  } catch (error) {
    return { ok: false, reason: String((error && error.message) || 'The signature could not be read.') };
  }
}

async function jsonAnswer(url, init, ctx) {
  const answer = await ctx.fetch(url, { ...init, headers: { accept: 'application/json', ...(init && init.headers ? init.headers : {}) }, signal: AbortSignal.timeout(ctx.timeoutMs), cache: 'no-store' });
  if (!answer.ok) throw new Error(`the explorer answered ${answer.status}`);
  return answer.json();
}

/**
 * Ask the chain whether a transaction exists and is confirmed. Unknown or
 * unanswered is never treated as confirmed.
 */
export async function verifyTxOnChain(ctx, chain, txHash) {
  const network = NETWORKS[chain];
  if (!network) return { ok: false, reason: 'The network must be btc, eth, sol or trx.' };
  if (!network.txPattern.test(String(txHash || ''))) return { ok: false, reason: `That is not a ${network.name} transaction hash.` };
  try {
    if (chain === 'btc') {
      const body = await jsonAnswer(`${network.explorer}${txHash}`, {}, ctx);
      if (body && body.status && body.status.confirmed) return { ok: true, confirmed: true, reason: '' };
      return { ok: true, confirmed: false, reason: 'The transaction is in the mempool, not confirmed yet.' };
    }
    if (chain === 'eth') {
      const receipt = await jsonAnswer(network.explorer, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'eth_getTransactionReceipt', params: [txHash] }),
      }, ctx);
      const result = receipt && receipt.result;
      if (result && result.blockNumber) {
        if (String(result.status || '0x1') === '0x1') return { ok: true, confirmed: true, reason: '' };
        return { ok: true, confirmed: false, reason: 'The transaction was mined but it failed.' };
      }
      return { ok: true, confirmed: false, reason: 'The transaction is not confirmed on-chain yet.' };
    }
    if (chain === 'sol') {
      const body = await jsonAnswer(network.explorer, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'getTransaction', params: [txHash, { encoding: 'json', maxSupportedTransactionVersion: 0 }] }),
      }, ctx);
      const result = body && body.result;
      if (!result) return { ok: true, confirmed: false, reason: 'The transaction was not found on-chain.' };
      const status = (result.meta && result.meta.err === null) ? 'confirmed' : 'failed';
      if (status === 'confirmed') return { ok: true, confirmed: true, reason: '' };
      return { ok: true, confirmed: false, reason: 'The transaction failed on-chain.' };
    }
    const body = await jsonAnswer(`${network.explorer}${txHash}`, {}, ctx);
    const row = body && Array.isArray(body.data) ? body.data[0] : null;
    if (row && row.ret && row.ret[0] && row.ret[0].contractRet === 'SUCCESS' && row.blockNumber) {
      return { ok: true, confirmed: true, reason: '' };
    }
    return { ok: true, confirmed: false, reason: 'The transaction is not confirmed on-chain yet.' };
  } catch (error) {
    return { ok: false, confirmed: false, reason: String((error && error.message) || 'The chain explorer did not answer.') };
  }
}

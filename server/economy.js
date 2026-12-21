/**
 * AIGAMERIA Economy OS — the economy engine (Phase 2).
 *
 * The engine is split by responsibility under `./economy/`: the append-only
 * event log (`events.js`), the ledger projection (`projection.js`), the
 * commission engine (`commission.js`), the wallet and its signatures
 * (`wallet.js`), the sample workspace (`seed.js`) and the grounded Frontier
 * Guide (`advisor.js`). This module keeps the name the server imports.
 */
export { createEconomy } from './economy/engine.js';

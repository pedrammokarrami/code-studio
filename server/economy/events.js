import crypto from 'node:crypto';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { ensureDir } from '../util.js';

/**
 * The append-only event log every Economy figure comes from.
 *
 * One log per user (an account or a guest workspace), one JSON object per line
 * in `events.jsonl`, each event numbered in order and chained to the one before
 * it by its hash. Nothing is ever edited or deleted: a correction is a new
 * event (`earning.reversed`, `commission.approved`, `payout.confirmed`), and the
 * projection is always replayed from the full log.
 *
 * A log that was tampered with shows it: `verifyChain` re-computes every hash
 * from the first event and names the first event whose hash, sequence or
 * previous hash does not match.
 */

export const GENESIS = '0'.repeat(64);

/** Stable JSON: keys sorted, so the same event always has the same hash. */
export function canonical(value) {
  if (value === null || value === undefined) return 'null';
  if (typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => canonical(item)).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
}

export function hashOf(prevHash, event) {
  const body = canonical({
    id: event.id,
    seq: event.seq,
    at: event.at,
    userId: event.userId,
    type: event.type,
    data: event.data,
    idempotencyKey: event.idempotencyKey || null,
  });
  return crypto.createHash('sha256').update(`${prevHash}\n${body}`).digest('hex');
}

export function eventIdFor(seq) {
  return `evt-${String(seq).padStart(5, '0')}`;
}

/** Re-compute the chain and report the first broken event, if any. */
export function verifyChain(events) {
  let prev = GENESIS;
  let expected = 1;
  for (const event of events) {
    if (!event || typeof event !== 'object') return { ok: false, at: expected, reason: 'the event is not an object' };
    if (event.seq !== expected) return { ok: false, at: expected, reason: `expected seq ${expected} but found ${event.seq}` };
    if (event.prevHash !== prev) return { ok: false, at: event.seq, reason: `event ${event.id} does not point at the event before it` };
    const hash = hashOf(prev, event);
    if (hash !== event.hash) return { ok: false, at: event.seq, reason: `event ${event.id} was changed after it was written` };
    prev = event.hash;
    expected += 1;
  }
  return { ok: true, at: null, reason: '', head: prev, length: events.length };
}

export class EventLog {
  constructor({ dir, now = () => Date.now() }) {
    this.dir = dir;
    this.file = path.join(dir, 'events.jsonl');
    this.now = now;
    this.events = null;
    this.queue = Promise.resolve();
  }

  async load() {
    if (this.events) return this.events;
    let raw = '';
    try {
      raw = await fsp.readFile(this.file, 'utf8');
    } catch (error) {
      if (error && error.code === 'ENOENT') {
        this.events = [];
        return this.events;
      }
      throw error;
    }
    const events = [];
    const lines = raw.split('\n');
    for (let index = 0; index < lines.length; index += 1) {
      const line = lines[index].trim();
      if (!line) continue;
      try {
        events.push(JSON.parse(line));
      } catch (error) {
        // A torn line is kept as a break in the chain: verification names it.
        events.push({ seq: index + 1, id: `unreadable-${index + 1}`, prevHash: null, hash: null, type: 'unreadable', data: {}, at: '' });
      }
    }
    this.events = events;
    return events;
  }

  /**
   * Append one or more events, in order, each chained to the event before it.
   * A seeded event carries its own `at` and `idempotencyKey`; every other one
   * is stamped now. Writing is serialised so two requests never write the same
   * sequence number.
   */
  append(inputs) {
    const run = async () => {
      const events = await this.load();
      const written = [];
      const lines = [];
      let prev = events.length ? events[events.length - 1].hash : GENESIS;
      let seq = events.length + 1;
      for (const input of [].concat(inputs)) {
        const base = {
          id: eventIdFor(seq),
          seq,
          at: input.at ? new Date(input.at).toISOString() : new Date(this.now()).toISOString(),
          userId: input.userId,
          type: input.type,
          data: input.data || {},
          idempotencyKey: input.idempotencyKey || null,
          prevHash: prev,
        };
        const hash = hashOf(prev, base);
        const event = {
          id: base.id,
          seq: base.seq,
          at: base.at,
          userId: base.userId,
          type: base.type,
          data: base.data,
          idempotencyKey: base.idempotencyKey,
          prevHash: prev,
          hash,
        };
        events.push(event);
        written.push(event);
        lines.push(JSON.stringify(event));
        prev = hash;
        seq += 1;
      }
      if (lines.length) {
        await ensureDir(this.dir);
        await fsp.appendFile(this.file, `${lines.join('\n')}\n`);
      }
      return written;
    };
    const next = this.queue.then(run, run);
    this.queue = next.catch(() => {});
    return next;
  }
}

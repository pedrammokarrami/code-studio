import fsp from 'node:fs/promises';
import path from 'node:path';

/**
 * The social database is one JSON file that is written whole, never half.
 *
 * The preview container keeps its files only while it lives, so the store is
 * written to disk after every change and read back on boot: a restart of the
 * container is the same as a restart of the database, and what was written
 * before it is still there. Writes go one at a time through a temporary file
 * that is renamed into place, so a reader never sees a file that is half
 * written.
 */
export class SocialStore {
  constructor({ dataDir, starter }) {
    this.dir = dataDir;
    this.file = path.join(dataDir, 'social.json');
    this.starter = starter || (() => ({}));
    this.state = null;
    this.chain = Promise.resolve();
  }

  async load() {
    if (this.state) return this.state;
    await fsp.mkdir(this.dir, { recursive: true });
    let raw = null;
    try {
      raw = await fsp.readFile(this.file, 'utf8');
    } catch {
      raw = null;
    }
    let parsed = null;
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
    }
    // A file that cannot be read as the database is kept beside the new one,
    // so no lounge is ever lost because one write on a full disk was cut.
    if (raw && !parsed) {
      await fsp.writeFile(`${this.file}.broken-${Date.now()}`, raw, 'utf8').catch(() => {});
    }
    this.state = parsed || this.starter();
    for (const key of [
      'users',
      'sessions',
      'games',
      'rooms',
      'messages',
      'clubs',
      'matches',
      'items',
      'follows',
      'posts',
      'comments',
      'bookmarks',
      'conversations',
      'dmMessages',
      'notifications',
      'uploads',
    ]) {
      if (!this.state[key] || typeof this.state[key] !== 'object') this.state[key] = {};
    }
    if (!Array.isArray(this.state.reports)) this.state.reports = [];
    if (!parsed) await this.save();
    return this.state;
  }

  save() {
    const run = async () => {
      if (!this.state) return;
      const body = JSON.stringify(this.state);
      const tmp = `${this.file}.${process.pid}.tmp`;
      await fsp.writeFile(tmp, body, 'utf8');
      await fsp.rename(tmp, this.file);
    };
    this.chain = this.chain.then(run, run);
    return this.chain;
  }
}

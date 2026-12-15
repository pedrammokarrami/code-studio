import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';

const EMPTY = () => ({ meta: { seq: 0 } });

/**
 * A durable JSON document store. Writes are atomic (tmp file + rename) and
 * coalesced, so a crash mid-write can never leave a corrupt database.
 *
 * A collection is created the first time the application reads or writes it, so
 * each application owns the documents it stores and nothing else.
 */
export function createDb(file) {
  let state = EMPTY();
  try {
    state = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    state = EMPTY();
  }
  const shape = EMPTY();
  for (const key of Object.keys(shape)) {
    if (!(key in state) || state[key] === null) state[key] = shape[key];
  }

  let pending = null;

  function save() {
    if (pending) return pending;
    pending = (async () => {
      await fsp.mkdir(path.dirname(file), { recursive: true });
      const tmp = `${file}.${process.pid}.tmp`;
      await fsp.writeFile(tmp, JSON.stringify(state, null, 2));
      await fsp.rename(tmp, file);
      pending = null;
    })();
    return pending;
  }

  function nextId(prefix) {
    state.meta.seq += 1;
    return `${prefix}_${state.meta.seq.toString(36)}`;
  }

  function collection(name) {
    if (!Array.isArray(state[name])) state[name] = [];
    const items = state[name];
    const prefix = name.slice(0, 3);
    return {
      all: () => items.slice(),
      find: (predicate) => items.filter(predicate),
      get: (id) => items.find((item) => item.id === id) || null,
      insert(doc = {}) {
        const record = {
          ...doc,
          id: doc.id || nextId(prefix),
          createdAt: doc.createdAt || new Date().toISOString(),
        };
        items.push(record);
        save();
        return record;
      },
      update(id, patch = {}) {
        const record = items.find((item) => item.id === id);
        if (!record) return null;
        Object.assign(record, patch, { updatedAt: new Date().toISOString() });
        save();
        return record;
      },
      remove(id) {
        const index = items.findIndex((item) => item.id === id);
        if (index === -1) return false;
        items.splice(index, 1);
        save();
        return true;
      },
    };
  }

  return {
    data: state,
    collection,
    nextId,
    save,
    async flush() {
      while (pending) await pending;
    },
  };
}

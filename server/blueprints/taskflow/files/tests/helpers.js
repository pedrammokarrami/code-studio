import fsp from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createApp } from '../src/app.js';

/** Boot the app on an ephemeral port with a throw-away database. */
export async function startApp() {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), '{{APP_SLUG}}-'));
  const { server, db } = await createApp({ dataFile: path.join(dir, 'data', 'app.json') });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  async function call(method, pathname, body, cookie) {
    const response = await fetch(`${base}${pathname}`, {
      method,
      headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await response.text();
    let payload = null;
    try {
      payload = JSON.parse(text);
    } catch {
      payload = text;
    }
    const setCookie = response.headers.get('set-cookie') || '';
    return { status: response.status, body: payload, cookie: setCookie.split(';')[0] };
  }

  async function signUp(email, password = 'password123') {
    return call('POST', '/api/auth/register', { email, password, name: email.split('@')[0] });
  }

  return {
    base,
    db,
    dir,
    api: call,
    signUp,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      await db.flush();
      await fsp.rm(dir, { recursive: true, force: true });
    },
  };
}

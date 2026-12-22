/* Minimal native Safari.app WebDriver probe with short, visible timeouts.
 * Not an evidence run: it only proves whether safaridriver can create a
 * session, navigate and execute JS on this runner.
 */
import fsp from 'node:fs/promises';

const driver = String(process.env.SAFARIDRIVER_URL || 'http://127.0.0.1:4444').replace(/\/+$/, '');
const target = String(process.env.SAFARI_TARGET || 'macos').toLowerCase();
const url = process.argv[2] || 'https://example.com/';
const shot = process.argv[3] || '/tmp/quick-probe.png';
const timeout = Number(process.env.PROBE_TIMEOUT_MS || 45000);

async function call(method, pathname, body) {
  const started = Date.now();
  const answer = await fetch(`${driver}${pathname}`, {
    method,
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
  });
  const text = await answer.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  console.log(`[probe] ${method} ${pathname} → HTTP ${answer.status} in ${Date.now() - started} ms`);
  if (!answer.ok || (json?.value && typeof json.value === 'object' && json.value.error)) {
    throw new Error(`HTTP ${answer.status} ${JSON.stringify(json)}`);
  }
  return json?.value;
}

const capabilities =
  target === 'ios'
    ? {
        browserName: 'safari',
        platformName: 'ios',
        'safari:useSimulator': true,
        'safari:deviceUDID': process.env.SAFARI_UDID || undefined,
        'safari:automaticInspection': false,
        'safari:automaticProfiling': false,
      }
    : { browserName: 'safari', 'safari:automaticInspection': false, 'safari:automaticProfiling': false };
for (const key of Object.keys(capabilities)) if (capabilities[key] === undefined) delete capabilities[key];

const created = await call('POST', '/session', { capabilities: { alwaysMatch: capabilities } });
console.log('[probe] session', JSON.stringify({ sessionId: created.sessionId, capabilities: created.capabilities }));
const id = created.sessionId;
try {
  await call('POST', `/session/${id}/url`, { url });
  console.log('[probe] navigated');
  const result = await call('POST', `/session/${id}/execute/sync`, {
    script: `
      const canvas = document.createElement('canvas');
      let gl = null;
      let webgl2 = false;
      try { gl = canvas.getContext('webgl2'); webgl2 = Boolean(gl); if (!gl) gl = canvas.getContext('webgl'); } catch (e) {}
      let info = null;
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        info = {
          renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
          vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
          version: gl.getParameter(gl.VERSION),
        };
      }
      return { ua: navigator.userAgent, title: document.title, href: location.href, webgl2, info };
    `,
    args: [],
  });
  console.log('[probe] result', JSON.stringify(result, null, 2));
  const data = await call('GET', `/session/${id}/screenshot`);
  await fsp.writeFile(shot, Buffer.from(data, 'base64'));
  console.log('[probe] screenshot', shot);
} catch (error) {
  console.log('[probe] ERROR', String(error?.stack || error));
  process.exitCode = 1;
} finally {
  await call('DELETE', `/session/${id}`).catch((error) => console.log('[probe] delete error', String(error?.message || error)));
}

/* A small native Safari.app probe through /usr/bin/safaridriver.
 *
 *   SAFARI_TARGET=macos node scripts/room-aaa-safari-probe.mjs https://example.com /tmp/probe.png
 *
 * It proves which browser actually answered (Safari.app, not the FreeMilk
 * WKWebView), records the real WebGL2 context and writes one screenshot.
 * No product code is changed by this script.
 */
import fsp from 'node:fs/promises';

const [urlArg, shotArg] = process.argv.slice(2);
const url = urlArg || 'https://example.com/';
const shot = shotArg || '/tmp/safari-probe.png';
const target = String(process.env.SAFARI_TARGET || 'macos').toLowerCase();
const driver = String(process.env.SAFARIDRIVER_URL || 'http://127.0.0.1:4444').replace(/\/+$/, '');

async function call(method, path, body) {
  const answer = await fetch(`${driver}${path}`, {
    method,
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await answer.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }
  if (!answer.ok || json?.value?.error) {
    const value = json?.value || {};
    throw new Error(`${method} ${path} → HTTP ${answer.status} ${value.error || ''} ${value.message || text}`);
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
    : {
        browserName: 'safari',
        'safari:automaticInspection': false,
        'safari:automaticProfiling': false,
      };

for (const key of Object.keys(capabilities)) {
  if (capabilities[key] === undefined) delete capabilities[key];
}

const session = await call('POST', '/session', { capabilities: { alwaysMatch: capabilities } });
const id = session.sessionId;
console.log(JSON.stringify({ target, sessionId: id, capabilities: session.capabilities }, null, 2));

try {
  await call('POST', `/session/${id}/url`, { url });
  for (let attempt = 0; attempt < 60; attempt += 1) {
    const ready = await call('POST', `/session/${id}/execute/sync`, {
      script: "return { ready: document.readyState, oneRoom: Boolean(window.oneRoom), href: location.href, title: document.title };",
      args: [],
    });
    if (ready.ready === 'complete' && (ready.oneRoom || attempt > 20)) {
      console.log('READY', JSON.stringify(ready));
      break;
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  const result = await call('POST', `/session/${id}/execute/sync`, {
    script: `
      const canvas = document.createElement('canvas');
      let gl = null;
      let webgl2 = false;
      let error = null;
      try {
        gl = canvas.getContext('webgl2');
        webgl2 = Boolean(gl);
        if (!gl) { gl = canvas.getContext('webgl'); }
      } catch (e) { error = String(e && e.message || e); }
      let glInfo = null;
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        glInfo = {
          renderer: ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
          vendor: ext ? gl.getParameter(ext.UNMASKED_VENDOR_WEBGL) : gl.getParameter(gl.VENDOR),
          version: gl.getParameter(gl.VERSION),
          shadingLanguage: gl.getParameter(gl.SHADING_LANGUAGE_VERSION),
          maxTextureSize: gl.getParameter(gl.MAX_TEXTURE_SIZE),
          textureUnits: gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS),
          vertexTextureUnits: gl.getParameter(gl.MAX_VERTEX_TEXTURE_IMAGE_UNITS),
          maxSamples: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext ? gl.getParameter(gl.MAX_SAMPLES) : null,
          gpuTimer: Boolean(gl.getExtension('EXT_disjoint_timer_query_webgl2')),
        };
      }
      let observer = null;
      try {
        observer = typeof PerformanceObserver !== 'undefined' && Array.isArray(PerformanceObserver.supportedEntryTypes)
          ? PerformanceObserver.supportedEntryTypes
          : null;
      } catch (e) { observer = null; }
      return {
        ua: navigator.userAgent,
        platform: navigator.platform || null,
        oneRoom: Boolean(window.oneRoom),
        href: location.href,
        title: document.title,
        webgl2,
        error,
        glInfo,
        viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio },
        screen: { width: screen.width, height: screen.height, dpr: devicePixelRatio },
        touch: Boolean(window.matchMedia && window.matchMedia('(pointer: coarse)').matches),
        memory: performance.memory ? {
          usedMB: Number((performance.memory.usedJSHeapSize / 1048576).toFixed(1)),
          limitMB: Number((performance.memory.jsHeapSizeLimit / 1048576).toFixed(1)),
        } : null,
        longTaskSupported: (observer || []).includes('longtask'),
        supportedEntryTypes: observer,
        visibility: document.visibilityState,
        hardwareConcurrency: navigator.hardwareConcurrency || null,
        deviceMemoryGB: Number(navigator.deviceMemory) || null,
      };
    `,
    args: [],
  });
  console.log('RESULT', JSON.stringify(result, null, 2));
  const shotData = await call('GET', `/session/${id}/screenshot`);
  await fsp.writeFile(shot, Buffer.from(shotData, 'base64'));
  console.log('SCREENSHOT', shot);
  const stats = await call('POST', `/session/${id}/execute/sync`, {
    script: "return window.oneRoom ? { stats: window.oneRoom.stats(), benchmark: window.oneRoom.benchmark() } : null;",
    args: [],
  });
  console.log('PAGE', JSON.stringify(stats, null, 2));
} finally {
  await call('DELETE', `/session/${id}`).catch(() => {});
}

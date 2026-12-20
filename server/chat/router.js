import { runRemote, testConnection } from '../remote/ssh.js';
import { runRepairLoop } from '../remote/repair-loop.js';
import { applyPatch } from '../remote/repair.js';
import { runTool, toolCatalogue } from '../tools.js';
import { callSiteApi, knownSites, learnSiteApi } from './site-api.js';

/**
 * One chat, every action.
 *
 * A message is read as an intent so the user never needs a settings form or a
 * terminal. The router only recognises actions it can really perform; anything
 * else is answered with what it did understand, never with a fake success.
 *
 * Every result carries a short human summary plus the real steps that ran.
 */

const yes = /^(بله|اره|آره|yes|yep|ok|okay)$/i;

export function parseIntent(text) {
  const raw = String(text || '').trim();
  const lower = raw.toLowerCase();

  if (!raw) return { kind: 'empty' };

  if (/^(کمک|help|راهنما)$/i.test(raw) || /help/.test(lower)) return { kind: 'help' };

  // ابزارها / ابزار <id> <arg…> — a tool the factory carries runs here, no server needed
  if (/^(ابزارها|ابزار|tools|tool)$/i.test(raw)) return { kind: 'tools' };
  const tool = raw.match(/^(?:ابزار|tool)\s+([a-z][\w-]*)\s*(.*)$/i);
  if (tool) {
    const args = tool[2].trim() ? tool[2].trim().split(/\s+/) : [];
    return { kind: 'tool', id: tool[1].toLowerCase(), args };
  }

  // server <host> <user> <port> <password> — connect once, in plain language
  const server = raw.match(/(?:سرور|server)\s*[:=]?\s*([\w.-]+)\s+(?:کاربر|user)?\s*[:=]?\s*([\w.-]+)\s+(?:پورت|port)?\s*[:=]?\s*(\d{2,5})\s+(.+)$/i);
  if (server) {
    return { kind: 'connect', host: server[1], user: server[2], port: Number(server[3]), password: server[4].trim() };
  }
  if (/(اتصال|وصل|connect)/i.test(raw) && /(سرور|server|ssh)/i.test(raw)) return { kind: 'connect-missing' };
  if (/(password|رمز)/i.test(raw) && /(hidden|پنهان|ذخیره)/i.test(raw)) return { kind: 'secret-note' };

  // Reverse API engineer: take the API from a site that has no public API.
  const siteUrlMatch = raw.match(/https?:\/\/[^\s،,]+/i);
  const siteUrl = siteUrlMatch ? siteUrlMatch[0].replace(/[).;،,]+$/, '') : '';
  if (/^(?:سایت[‌ ]?های\s+(?:api|ای[‌ -]?پی[‌ -]?آی)|(?:api|ای[‌ -]?پی[‌ -]?آی)\s+سایت[‌ ]?ها|site[-\s]?api\s+sites|site[-\s]?apis)$/i.test(raw)) {
    return { kind: 'site-api-sites' };
  }
  const apiCall = raw.match(/^(?:api|فراخوانی(?:\s+(?:api|ای[‌ -]?پی[‌ -]?آی))?)\s+(https?:\/\/\S+)\s*(.*)$/i);
  if (apiCall) {
    const callUrl = apiCall[1].replace(/[).;،,]+$/, '');
    const rest = apiCall[2].trim();
    let endpoint = '';
    const params = {};
    for (const token of rest ? rest.split(/\s+/) : []) {
      const pair = token.match(/^([^=]+)=(.*)$/);
      if (pair) params[pair[1]] = pair[2];
      else if (!endpoint) endpoint = token;
    }
    return { kind: 'site-api-call', url: callUrl, endpoint, params };
  }
  if (
    siteUrl &&
    /(?:ریورس|reverse|ساخت\s+(?:api|ای[‌ -]?پی[‌ -]?آی)|(?:api|ای[‌ -]?پی[‌ -]?آی)\s+(?:از|بگیر|بساز))/i.test(raw)
  ) {
    return { kind: 'site-api-learn', url: siteUrl };
  }

  const url = raw.match(/https?:\/\/[^\s،,]+/i);
  if (/(تست|test|health|بررسی)/i.test(raw) && !url) return { kind: 'test' };

  if (url && /(چک|check|تست|test|۲۰۰|200)/i.test(raw)) return { kind: 'check', url: url[0] };

  if (/(حلقه|loop|تعمیر|repair|درستش)/i.test(raw) && url) return { kind: 'loop', url: url[0] };

  const cmd = raw.match(/(?:اجرا|run|دستور|command)\s*[:=]?\s*(.+)$/i);
  if (cmd) return { kind: 'run', command: cmd[1].trim() };

  if (/(وضعیت|status|کجاییم)/i.test(raw)) return { kind: 'status' };

  return { kind: 'unknown', text: raw };
}

export const HELP = [
  'همه‌چیز با چت:',
  '• اتصال: `سرور 193.239.84.138 root 6579 رمز`',
  '• تست اتصال: «اتصال رو تست کن»',
  '• چک سایت: «https://site.com رو چک کن» (کد ۲۰۰)',
  '• اجرای دستور: «اجرا: ls /opt»',
  '• حلقه تعمیر: «حلقه: https://site.com»',
  '• ابزارها: «ابزارها»',
  '• اجرای ابزار: «ابزار contrast #ffffff #000000»',
  '• ریورس سایت: «ریورس https://site.com» (ساختن API و کلاینت از خود سایت)',
  '• فراخوانی API سایت: «api https://site.com get_items page=2»',
  '• سایت‌های API: «سایت‌های api»',
  '• وضعیت: «وضعیت»',
].join('\n');

function step(name, ok, detail) {
  return { name, ok: Boolean(ok), detail: detail || '' };
}

/** Perform the intent against the configured server and answer in one short message. */
export async function handleIntent(intent, { remote, saveRemote, getSettings }) {
  if (intent.kind === 'help') return { reply: HELP, steps: [] };
  if (intent.kind === 'empty') return { reply: 'چی بگم انجام بدم؟', steps: [] };
  if (intent.kind === 'unknown') {
    // Not an action: say what it can do instead of asking for a connection.
    return { reply: `این را نفهمیدم. ${HELP}`, steps: [] };
  }
  if (intent.kind === 'secret-note') {
    return { reply: 'رمز فقط در تنظیمات همین سرور ذخیره می‌شود و در چت، لاگ یا فرمان نمی‌آید.', steps: [] };
  }
  if (intent.kind === 'connect-missing') {
    return { reply: 'برای اتصال این شکل بنویس: `سرور <آی‌پی> <کاربر> <پورت> <رمز>`', steps: [] };
  }
  if (intent.kind === 'tools') {
    const catalogue = await toolCatalogue();
    const lines = catalogue.tools.map((tool) => `• ${tool.id} — ${tool.summary}${tool.available ? '' : ' (اجرا نمی‌شود)'}`);
    return {
      reply: [
        `ابزارهای همراه (${catalogue.python ? 'python3 آماده است' : 'python3 نصب نیست'}):`,
        ...lines,
        'اجرا: `ابزار contrast #ffffff #000000`',
      ].join('\n'),
      steps: [],
    };
  }
  if (intent.kind === 'tool') {
    // The tools are local, so this answer needs no server connection.
    const result = await runTool({ id: intent.id, args: intent.args });
    if (result.kind === 'invalid' || result.kind === 'blocked') return { reply: result.error, steps: [] };
    const out = String(result.output || '').trim().slice(0, 1200);
    return {
      reply: result.ok
        ? `${result.id} اجرا شد (exit 0):\n${out}`
        : `${result.id} خطا داد (exit ${result.exitCode}):\n${out}`,
      steps: [step(result.id, result.ok, `${result.command} · ${result.durationMs}ms`)],
    };
  }
  if (intent.kind === 'site-api-sites') {
    const sites = knownSites();
    if (!sites.length) {
      return { reply: 'هنوز هیچ سایتی یاد گرفته نشده. بنویس: `ریورس https://site.com`', steps: [] };
    }
    const lines = sites.map(
      (site) => `• ${site.site} — ${site.endpoints} endpoint${site.chat ? ' · chat' : ''}`,
    );
    return { reply: ['سایت‌های یاد گرفته شده:', ...lines].join('\n'), steps: [] };
  }
  if (intent.kind === 'site-api-learn') {
    const spec = await learnSiteApi(intent.url);
    if (!spec.ok) {
      const why = spec.kind === 'invalid' ? spec.error : spec.error || 'پاسخی شبیه API نداشت.';
      return {
        reply: `API این سایت پیدا نشد: ${why}`,
        steps: [step('ریورس سایت', false, intent.url)],
      };
    }
    const lines = spec.endpoints.map(
      (endpoint) =>
        `• ${endpoint.id} — ${endpoint.method} ${endpoint.path} (${endpoint.kind}${endpoint.verified ? '' : ' · از اسکریپت'})`,
    );
    const chatLine = spec.chat
      ? `endpoint چت: ${spec.chat.endpoint} (${spec.chat.method} ${spec.chat.path})`
      : 'endpoint چت پیدا نشد؛ از endpointهای بالا استفاده کن.';
    const python = String(spec.clients?.python || '');
    const first = spec.endpoints[0]?.id || '';
    return {
      reply: [
        `API سایت ${spec.site} خوانده شد (${spec.endpoints.length} endpoint):`,
        ...lines.slice(0, 12),
        chatLine,
        `کلاینت پایتون و تایپ‌اسکریپت ساخته شد (${python.length} کاراکتر).`,
        python.slice(0, 900),
        `صدا زدن: \`api ${spec.startUrl} ${first}\``,
      ].join('\n'),
      steps: [step('ریورس سایت', true, `${spec.site} · ${spec.endpoints.length} endpoint · ${spec.probed} probe`)],
      result: spec,
    };
  }
  if (intent.kind === 'site-api-call') {
    const result = await callSiteApi(intent.url, intent.endpoint || '', {
      params: intent.params || {},
    });
    if (!result.ok) {
      const known = Array.isArray(result.endpoints) && result.endpoints.length
        ? ` endpointهای موجود: ${result.endpoints.join(', ')}`
        : '';
      return {
        reply: `فراخوانی API انجام نشد: ${result.error || 'خطای نامشخص'}${known}`,
        steps: [step(intent.endpoint || 'endpoint', false, intent.url)],
      };
    }
    const shown = result.data !== null && result.data !== undefined
      ? JSON.stringify(result.data)
      : String(result.text || '');
    return {
      reply: `پاسخ API (HTTP ${result.status}) ${result.method} ${result.url}:\n${shown.slice(0, 1200)}`,
      steps: [
        step(
          result.endpoint || intent.endpoint || 'endpoint',
          true,
          `${result.method} ${result.url} · HTTP ${result.status} · ${result.elapsedMs}ms`,
        ),
      ],
      result,
    };
  }
  if (intent.kind === 'connect') {
    if (!saveRemote) return { reply: 'ذخیره تنظیمات در دسترس نیست.', steps: [] };
    const saved = await saveRemote({ host: intent.host, user: intent.user, port: intent.port, password: intent.password });
    const result = await testConnection(saved.remote || {});
    const lines = String(result.output || '').trim().split('\n').slice(0, 3).join(' · ');
    return {
      reply: result.ok
        ? `وصل شدم به ${intent.user}@${intent.host}:${intent.port}. ${lines}`
        : `اتصال برقرار نشد: ${result.reason || result.output || `exit ${result.exitCode}`}`,
      steps: [step('ذخیره تنظیمات', true, `${intent.user}@${intent.host}:${intent.port}`), step('تست SSH', result.ok, lines)],
      remote: result.ok,
    };
  }
  if (intent.kind === 'status') {
    const settings = await getSettings();
    const r = settings.remote || {};
    return {
      reply: r.host
        ? `سرور: ${r.user}@${r.host}:${r.port} · رمز ${r.password ? 'ذخیره شده' : 'ندارد'} · کلید ${r.key ? 'دارد' : 'ندارد'}`
        : 'سروری تنظیم نشده. بگو: `سرور <آی‌پی> <کاربر> <پورت> <رمز>`',
      steps: [],
    };
  }

  const server = remote || {};
  const ready = server.host && server.user && (server.password || server.key || server.keyPath);
  if (!ready) {
    return { reply: 'اول باید وصل شویم: `سرور <آی‌پی> <کاربر> <پورت> <رمز>`', steps: [] };
  }

  if (intent.kind === 'test') {
    const result = await testConnection(server);
    return {
      reply: result.ok ? `اتصال سالم است (exit 0).` : `اتصال تست نشد: ${result.reason || result.output}`,
      steps: [step('SSH', result.ok, result.command)],
    };
  }

  if (intent.kind === 'run') {
    const result = await runRemote(server, intent.command, { timeoutMs: 120000 });
    const out = String(result.output || '').trim();
    return {
      reply: result.ok ? `اجرا شد (exit 0):\n${out.slice(0, 1200)}` : `دستور خطا داد (exit ${result.exitCode}):\n${out.slice(0, 1200)}`,
      steps: [step(intent.command, result.ok, result.command)],
    };
  }

  if (intent.kind === 'check' || intent.kind === 'loop') {
    const host = new URL(intent.url).host;
    const spec = {
      slug: host.replace(/[^a-z0-9-]/gi, '-').toLowerCase(),
      checks: [{ id: 'page', kind: 'http', url: intent.url, host, expect: 200, fixes: [] }],
    };
    const result = await runRepairLoop(server, spec, { maxCycles: intent.kind === 'loop' ? 3 : 1 });
    const first = (result.results || [])[0] || {};
    return {
      reply:
        result.kind === 'invalid'
          ? `درخواست نامعتبر: ${(result.problems || []).join('; ')}`
          : result.ok
            ? `${intent.url} جواب داد (HTTP ${first.status}) در ${result.cycles} چرخه.`
            : `${intent.url} درست نشد: ${result.reason || `HTTP ${first.status}`}`,
      steps: [step('چک HTTP', Boolean(result.ok), `${intent.url} → ${first.status ?? 'بدون پاسخ'}`)],
      result,
    };
  }

  return {
    reply: `این را نفهمیدم. ${HELP}`,
    steps: [],
  };
}

export { yes, applyPatch };
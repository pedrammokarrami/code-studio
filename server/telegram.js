import { progress } from './graph.js';

/**
 * Telegram bridge: progress reports every 30 minutes, plus /status on demand.
 *
 * Reuse first: this uses Telegram's own Bot API over https and long polling, so
 * nothing new is installed and no port or webhook has to be exposed. The token is
 * read from the environment (set in Settings) and never written into a file or log.
 *
 * The factory keeps running while the container runs; if the bridge is stopped or
 * the token is revoked, it says so in the log and retries, it never pretends a
 * report was delivered.
 */

const API = 'https://api.telegram.org/bot';
const SITE = 'https://aigameria.com';
const SITE_CHECKS = [
  { label: 'home', path: '/' },
  { label: 'menu', path: '/api/v1/menu' },
  { label: 'search', path: '/api/v1/search?q=gta' },
];

/** Real HTTP status of the live site, one line per check. Never throws. */
export async function siteStatus(fetchImpl = fetch, base = SITE) {
  const results = [];
  for (const check of SITE_CHECKS) {
    try {
      const response = await fetchImpl(`${base}${check.path}`, { redirect: 'manual', signal: AbortSignal.timeout(8000) });
      results.push(`${check.label} ${response.status}`);
    } catch (error) {
      results.push(`${check.label} unreachable (${error.name})`);
    }
  }
  return `Aigameria site: ${results.join(' · ')}`;
}

export function factoryReport(store, limit = 5, site = null) {
  const missions = store.list();
  const siteLine = site ? [site] : [];
  if (!missions.length) return ['Factory: no mission yet. Send one from the chat.', ...siteLine].join('\n');
  const lines = missions.slice(0, limit).map((mission) => {
    const stats = progress(mission);
    const parts = [
      `• ${String(mission.title).slice(0, 46)}`,
      `${mission.status}${mission.phase ? ` · ${mission.phase}` : ''}`,
      `${stats.completed}/${stats.total} tasks`,
    ];
    if (failedChecks(mission)) parts.push('checks failing');
    if (mission.reportReady) parts.push('report ready');
    return parts.join(' — ');
  });
  const running = missions.filter((mission) => ['PLANNING', 'RESEARCHING', 'EXECUTING', 'INTEGRATING', 'VERIFYING'].includes(mission.status)).length;
  return [
    `Factory report ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`,
    `${missions.length} mission(s), ${running} running`,
    ...lines,
    ...siteLine,
  ].join('\n');
}

function failedChecks(mission) {
  return (mission.checks || []).some((check) => check.exitCode !== 0);
}

/**
 * One message per finished task, so every separate job is reported on its own:
 * its status, the agent that ran it, the commands it ran on the server and its note.
 */
export function taskLine(mission, task) {
  if (!mission || !task) return null;
  const status = String(task.status || '');
  if (!['COMPLETED', 'FAILED', 'BLOCKED'].includes(status)) return null;
  const evidence = task.evidence || {};
  const server = (evidence.serverCommands || []).filter((command) => command.exitCode !== null);
  const changed = (evidence.serverPatches || []).filter((patch) => patch.action === 'applied' || patch.action === 'already');
  const parts = [
    `${String(mission.title || mission.id).slice(0, 40)} — ${task.id} ${status}`,
    evidence.agent ? `agent ${evidence.agent}` : '',
    server.length ? `${server.filter((command) => command.ok).length}/${server.length} command(s) on the server` : '',
    changed.length ? `${changed.length} file(s) changed on the server` : '',
    (evidence.filesChanged || 0) && !server.length ? `${evidence.filesChanged} file(s) changed` : '',
    String(task.note || '').replace(/\s+/g, ' ').slice(0, 160),
  ].filter(Boolean);
  return parts.join('\n');
}

export function startTelegram({ store, chatId, intervalMs = 5 * 60 * 1000, log = () => {}, onMessage = null, token = process.env.TELEGRAM_BOT_TOKEN, chat_id = null }) {
  const target = String(chat_id || chatId || process.env.TELEGRAM_CHAT_ID || '');
  if (!token) {
    log('[telegram] no TELEGRAM_BOT_TOKEN is set, so the bot is not started.');
    return null;
  }
  if (!target) {
    log('[telegram] no chat id is set, so there is nowhere to send the report.');
    return null;
  }

  let offset = 0;
  let stopped = false;

  async function call(method, body) {
    const response = await fetch(`${API}${token}/${method}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = await response.json().catch(() => null);
    if (!json?.ok) {
      const error = new Error(json?.description || `Telegram ${method} answered ${response.status}`);
      error.retryable = response.status !== 401;
      throw error;
    }
    return json.result;
  }

  async function send(text) {
    try {
      await call('sendMessage', { chat_id: target, text: String(text).slice(0, 4000), disable_web_page_preview: true });
      return true;
    } catch (error) {
      // The token is never printed, only Telegram's own words.
      log(`[telegram] send failed: ${error.message}`);
      return false;
    }
  }

  const timer = setInterval(async () => {
    if (!stopped) await send(factoryReport(store, 5, await siteStatus()));
  }, intervalMs);

  (async function poll() {
    while (!stopped) {
      let updates = [];
      try {
        updates = await call('getUpdates', { offset, timeout: 25, allowed_updates: ['message'] });
      } catch (error) {
        log(`[telegram] polling paused: ${error.message}`);
        await new Promise((resolve) => setTimeout(resolve, 5000));
        continue;
      }
      for (const update of updates) {
        offset = update.update_id + 1;
        const text = String(update.message?.text || '').trim().toLowerCase();
        if (!text) continue;
        if (text.startsWith('/status') || text === 'وضعیت' || text === 'گزارش') {
          await send(factoryReport(store, 5, await siteStatus()));
        } else if (text.startsWith('/start') || text.startsWith('/help')) {
          await send('Aigameria factory bot\nEvery message you send becomes a mission.\n/status — the current report\nA report is also sent every few minutes.');
        } else if (onMessage) {
          // Any other message is the mission itself: no commands to learn.
          try {
            await send(await onMessage(String(update.message.text).trim()));
          } catch (error) {
            await send(`I could not start that mission: ${error.message}`);
          }
        }
      }
    }
  })().catch((error) => log(`[telegram] bridge stopped: ${error.message}`));

  log(`[telegram] bridge started, reporting to chat ${target} every ${Math.round(intervalMs / 60000)} min`);
  return {
    stop() {
      stopped = true;
      clearInterval(timer);
    },
    report: async () => factoryReport(store, 5, await siteStatus()),
    send,
  };
}

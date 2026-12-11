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

export function factoryReport(store, limit = 5) {
  const missions = store.list();
  if (!missions.length) return 'Factory: no mission yet. Send one from the chat.';
  const lines = missions.slice(0, limit).map((mission) => {
    const stats = progress(mission);
    const failing = (mission.checks || []).filter((check) => check.exitCode !== 0).length;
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
  return [`Factory report ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC`, `${missions.length} mission(s), ${running} running`, ...lines].join('\n');
}

function failedChecks(mission) {
  return (mission.checks || []).some((check) => check.exitCode !== 0);
}

export function startTelegram({ store, chatId, intervalMs = 30 * 60 * 1000, log = () => {}, token = process.env.TELEGRAM_BOT_TOKEN, chat_id = null }) {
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

  const timer = setInterval(() => {
    if (!stopped) send(factoryReport(store)).catch(() => {});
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
          await send(factoryReport(store));
        } else if (text.startsWith('/start') || text.startsWith('/help')) {
          await send('Aigameria factory bot\n/status — the current report\nA report is also sent every 30 minutes.');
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
    report: () => factoryReport(store),
    send,
  };
}

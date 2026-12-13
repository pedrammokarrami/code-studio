/*
 * Aigameria — the coach behind the AI core's chat.
 *
 * `src/chat/aigameria-adapter.js` in the AI core calls exactly one object:
 * `window.AigameriaAPI.send({ text })`. This script is that object: it asks the
 * gaming coach that researches the live web on the server (`/aigameria-ask/`,
 * the coach backend on port 8080) and hands the answer back as words. When that
 * coach is away, the free gateway's own coach answers instead. Nothing is
 * invented here — when neither answers, the page is told so.
 */
(function () {
  'use strict';

  var ASK = '/aigameria-ask/api/v1/ask';
  var CHAT = '/aigameria-ai/api/chat';
  var AGENT = 'aigameria-local-agent';
  var ASK_TIMEOUT_MS = 90000;
  var CHAT_TIMEOUT_MS = 30000;
  var LIMIT = 2400;

  function post(path, body, timeout) {
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, timeout);
    return fetch(path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
      .then(function (answer) {
        return answer.text().then(function (text) {
          var payload = null;
          try {
            payload = JSON.parse(text);
          } catch (error) {
            payload = null;
          }
          if (!answer.ok) {
            var reason =
              (payload && payload.error && (payload.error.message || payload.error)) ||
              (payload && payload.detail) ||
              'the coach answered ' + answer.status;
            throw new Error(String(reason));
          }
          return payload;
        });
      })
      .finally(function () {
        clearTimeout(timer);
      });
  }

  /** The live coach: it searches the web, reads the pages and cites them. */
  function askLive(question) {
    return post(ASK, { question: question, include_sources: true, use_cache: true }, ASK_TIMEOUT_MS)
      .then(function (body) {
        return words(body);
      });
  }

  /** The gateway's own coach: small and offline, and there as a last word. */
  function askLocal(question) {
    return post(CHAT, { model: AGENT, message: question }, CHAT_TIMEOUT_MS)
      .then(function (body) {
        return words(body);
      });
  }

  /** The words of an answer, whichever field the coach puts them in. */
  function words(body) {
    if (!body) return '';
    if (typeof body === 'string') return body.trim();
    if (typeof body.markdown === 'string' && body.markdown.trim()) return body.markdown.trim();
    var choice = body.choices && body.choices[0];
    if (choice && choice.message && typeof choice.message.content === 'string') {
      return choice.message.content.trim();
    }
    if (typeof body.text === 'string' && body.text.trim()) return body.text.trim();
    if (typeof body.message === 'string' && body.message.trim()) return body.message.trim();
    if (typeof body.answer === 'string' && body.answer.trim()) return body.answer.trim();
    if (typeof body.content === 'string' && body.content.trim()) return body.content.trim();
    var answer = body.answer && typeof body.answer === 'object' ? body.answer : null;
    if (answer) {
      if (typeof answer.markdown === 'string' && answer.markdown.trim()) return answer.markdown.trim();
      if (typeof answer.text === 'string') return answer.text.trim();
    }
    var structured = body.structured || {};
    var lines = [];
    if (structured.summary) lines.push(structured.summary);
    (structured.steps || []).forEach(function (step, index) {
      lines.push(index + 1 + '. ' + step);
    });
    (structured.loadout_or_settings || []).forEach(function (item) {
      lines.push('· ' + item);
    });
    (structured.pro_tips || []).forEach(function (item) {
      lines.push('Tip: ' + item);
    });
    return lines.join('\n').trim();
  }

  /** The answer as the bubble shows it: the coach's own words, without markup. */
  function plain(text) {
    var shown = String(text)
      .replace(/^#{1,6}\s*/gm, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^\s*[-*]\s+/gm, '· ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (shown.length > LIMIT) {
      shown = shown.slice(0, LIMIT).replace(/\s+\S*$/, '') + '…';
    }
    return shown;
  }

  window.AigameriaAPI = {
    async send(payload) {
      var question = String((payload && payload.text) || '').trim();
      if (!question) return { text: 'Ask about a game and the coach answers.' };
      var text = '';
      try {
        text = await askLive(question);
      } catch (error) {
        text = '';
      }
      if (!plain(text)) {
        text = await askLocal(question);
      }
      var answer = plain(text);
      if (!answer) throw new Error('The coach answered without a word.');
      return { text: answer };
    },
  };
}());

/*
 * Aigameria — the coach behind the AI core's chat.
 *
 * `src/chat/aigameria-adapter.js` in the AI core calls exactly one object:
 * `window.AigameriaAPI.send({ text })`. This script is that object: it asks the
 * gaming coach the hub runs on the server and hands the answer back as text.
 * Nothing is invented here — when the coach is away, the page is told so.
 */
(function () {
  'use strict';

  var CHAT = '/aigameria-ai/api/chat';
  var MODEL = 'gemini-1.5-flash';
  var SYSTEM =
    'You are Aigameria, a professional gaming coach. Answer in the language of ' +
    'the question with concrete settings, loadouts, steps and counter-play. Keep ' +
    'gaming terms (FPS, ADS, DPI, loadout, meta) as they are. Be exact, short ' +
    'and up to date; if something changes by patch, say which patch you mean.';
  var TIMEOUT_MS = 60000;

  function post(path, body) {
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, TIMEOUT_MS);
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
            throw new Error('The coach could not answer: ' + String(reason));
          }
          return payload;
        });
      })
      .finally(function () {
        clearTimeout(timer);
      });
  }

  /** The words of an answer, whichever field the coach puts them in. */
  function words(body) {
    if (!body) return '';
    if (typeof body === 'string') return body.trim();
    var choice = body.choices && body.choices[0];
    if (choice && choice.message && typeof choice.message.content === 'string') {
      return choice.message.content.trim();
    }
    if (typeof body.text === 'string') return body.text.trim();
    if (typeof body.message === 'string') return body.message.trim();
    if (typeof body.answer === 'string') return body.answer.trim();
    if (typeof body.content === 'string') return body.content.trim();
    var answer = body.answer && typeof body.answer === 'object' ? body.answer : null;
    if (answer) {
      if (typeof answer.markdown === 'string' && answer.markdown.trim()) return answer.markdown.trim();
      if (typeof answer.text === 'string') return answer.text.trim();
    }
    if (Array.isArray(body.steps)) return body.steps.join('\n');
    return '';
  }

  /** The answer as the bubble shows it: the coach's own words, without markup. */
  function plain(text) {
    return String(text)
      .replace(/^#{1,6}\s*/gm, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^\s*[-*]\s+/gm, '· ')
      .trim();
  }

  window.AigameriaAPI = {
    async send(payload) {
      var question = String((payload && payload.text) || '').trim();
      if (!question) return { text: 'Ask about a game and the coach answers.' };
      var body = await post(CHAT, {
        model: MODEL,
        messages: [
          { role: 'system', content: SYSTEM },
          { role: 'user', content: question },
        ],
      });
      var text = plain(words(body));
      if (!text) throw new Error('The coach answered without a word.');
      return { text: text };
    },
  };
}());

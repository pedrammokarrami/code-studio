/*
 * Aigameria — the coach behind the AI core's chat.
 *
 * `src/chat/aigameria-adapter.js` in the AI core calls exactly one object:
 * `window.AigameriaAPI.send({ text })`. This script is that object: it posts
 * the question to the gaming coach the hub runs on the server and hands the
 * answer back as text. Nothing is invented here — when the coach is away, the
 * page is told so.
 */
(function () {
  'use strict';

  var ASK = '/aigameria-ai/api/v1/ask';
  var TIMEOUT_MS = 55000;

  function askOnce(question) {
    var controller = new AbortController();
    var timer = setTimeout(function () {
      controller.abort();
    }, TIMEOUT_MS);
    return fetch(ASK, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question: question, include_sources: true, use_cache: true }),
      signal: controller.signal,
    })
      .then(function (answer) {
        return answer.text().then(function (text) {
          var body = null;
          try {
            body = JSON.parse(text);
          } catch (error) {
            body = null;
          }
          if (!answer.ok) {
            var reason = (body && (body.detail || body.error)) || 'the coach answered ' + answer.status;
            throw new Error('The coach could not answer: ' + reason);
          }
          return body;
        });
      })
      .finally(function () {
        clearTimeout(timer);
      });
  }

  /** The answer as the bubble shows it: the coach's own words, no markup. */
  function answerText(body) {
    if (!body) return '';
    var markdown = typeof body.markdown === 'string' ? body.markdown.trim() : '';
    if (markdown) return plain(markdown);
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
    var sources = structured.sources || body.sources || [];
    if (sources.length) {
      lines.push(
        'Sources: ' +
          sources
            .map(function (one) {
              return one.title || one.url;
            })
            .join(' · ')
      );
    }
    return lines.join('\n\n');
  }

  function plain(markdown) {
    return markdown
      .replace(/^#{1,6}\s*/gm, '')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/^\s*[-*]\s+/gm, '· ');
  }

  window.AigameriaAPI = {
    async send(payload) {
      var question = String((payload && payload.text) || '').trim();
      if (!question) return { text: 'Ask about a game and the coach answers.' };
      var body = await askOnce(question);
      var text = answerText(body);
      if (!text) throw new Error('The coach answered without a word.');
      return { text: text };
    },
  };
}());

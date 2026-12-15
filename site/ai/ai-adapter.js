/*
 * Aigameria — the coach behind the AI core's chat.
 *
 * `src/chat/aigameria-adapter.js` in the AI core calls exactly one object:
 * `window.AigameriaAPI.send({ text })`. This script is that object: it asks the
 * gaming coach that researches the live web on the server (`/aigameria-ask/`,
 * the coach backend on port 8080) and hands the answer back in the language the
 * question was asked in. The question is put into English first, so the coach
 * finds the right game (a Persian "والورانت" is searched as "Valorant"), and the
 * answer is put back afterwards. When that coach is away, the free gateway's own
 * coach answers instead. Nothing is invented here — when neither answers, the
 * page is told so.
 */
(function () {
  'use strict';

  var ASK = '/aigameria-ask/api/v1/ask';
  var CHAT = '/aigameria-ai/api/chat';
  var AGENT = 'aigameria-local-agent';
  var TRANSLATE = '/translate/translate_a/single?client=gtx&dt=t';
  var ASK_TIMEOUT_MS = 150000;
  var CHAT_TIMEOUT_MS = 30000;
  var TRANSLATE_TIMEOUT_MS = 12000;
  var CHUNK = 700;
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

  /** The language the question is written in, as a translator names it. */
  function scriptOf(text) {
    if (/[\u0600-\u06FF]/.test(text)) {
      return /[\u067E\u0686\u0698\u06AF\u06CC\u06A9]/.test(text) ? 'fa' : 'ar';
    }
    if (/[\u0400-\u04FF]/.test(text)) return 'ru';
    if (/[\u4E00-\u9FFF]/.test(text)) return 'zh-CN';
    if (/[\u3040-\u30FF]/.test(text)) return 'ja';
    if (/[\uAC00-\uD7AF]/.test(text)) return 'ko';
    if (/[\u0E00-\u0E7F]/.test(text)) return 'th';
    if (/[\u0590-\u05FF]/.test(text)) return 'iw';
    if (/[\u0900-\u097F]/.test(text)) return 'hi';
    if (/[\u0370-\u03FF]/.test(text)) return 'el';
    if (/[\u0621-\u064A]/.test(text)) return 'ar';
    return 'en';
  }

  /** One translation: the keyless Google endpoint, no key and no account.
   *
   * It answers fast but drops a request now and then, so one failure is tried
   * again before the answer is left as the coach wrote it.
   */
  function translate(text, from, to) {
    var url =
      TRANSLATE +
      '&sl=' + encodeURIComponent(from) +
      '&tl=' + encodeURIComponent(to) +
      '&q=' + encodeURIComponent(text);
    function once(attempt) {
      var controller = new AbortController();
      var timer = setTimeout(function () {
        controller.abort();
      }, TRANSLATE_TIMEOUT_MS);
      return fetch(url, { signal: controller.signal })
        .then(function (answer) {
          if (!answer.ok) throw new Error('the translator answered ' + answer.status);
          return answer.json();
        })
        .then(function (body) {
          var parts = (body && body[0]) || [];
          var done = parts
            .map(function (part) {
              return (part && part[0]) || '';
            })
            .join('')
            .trim();
          if (!done) throw new Error('the translator answered nothing');
          return done;
        })
        .catch(function (error) {
          if (attempt >= 2) throw error;
          return new Promise(function (resolve) {
            setTimeout(resolve, attempt === 0 ? 600 : 1600);
          }).then(function () {
            return once(attempt + 1);
          });
        })
        .finally(function () {
          clearTimeout(timer);
        });
    }
    return once(0);
  }

  /** A whole answer, line by line, so one long answer is still translated. */
  function translateAll(text, from, to) {
    var lines = String(text).split('\n');
    var chunks = [];
    var current = '';
    lines.forEach(function (line) {
      if (current && current.length + line.length + 1 > CHUNK) {
        chunks.push(current);
        current = line;
        return;
      }
      current = current ? current + '\n' + line : line;
    });
    if (current) chunks.push(current);
    return chunks.reduce(function (chain, chunk) {
      return chain.then(function (done) {
        if (!chunk.trim()) return done.concat(chunk);
        return translate(chunk, from, to)
          .then(function (word) {
            return done.concat(word);
          })
          .catch(function () {
            // One refused piece stays as the coach wrote it, so the rest of the
            // answer still arrives in the language that was asked.
            return done.concat(chunk);
          });
      });
    }, Promise.resolve([])).then(function (words) {
      return words.join('\n').trim();
    });
  }

  /** Terms a translator must not touch: game names and the words players use. */
  var KEEP = [
    'FPS', 'DPI', 'eDPI', 'ADS', 'FOV', 'HUD', 'MMR', 'DPS', 'AoE', 'MOBA', 'MMO', 'RPG',
    'GPU', 'CPU', 'PS5', 'PS4', 'Xbox', 'Steam', 'Epic', 'Riot', 'Blizzard', 'Nintendo',
  ];

  /** The words of an answer that must come back exactly as the coach wrote them. */
  function keepTerms(text, extra) {
    var terms = [];
    function add(term) {
      var word = String(term || '').trim();
      if (word.length < 2 || terms.indexOf(word) >= 0) return;
      // A plain lowercase word is a word to translate ("of", "the"); only a
      // name, an acronym or a number is kept as it is.
      if (!/[A-Z0-9]/.test(word) && word.length < 4) return;
      terms.push(word);
    }
    KEEP.forEach(add);
    (extra || []).forEach(add);
    var title = String(text).split('\n')[0] || '';
    (title.match(/\b[A-Z][A-Za-z0-9:'’.-]{2,}\b/g) || []).forEach(add);
    (String(text).match(/\b(?:[A-Z]{2,}[A-Za-z0-9]*|[A-Za-z]+[0-9]+)\b/g) || []).forEach(add);
    return terms.sort(function (a, b) {
      return b.length - a.length;
    });
  }

  /** "Valorant" is a name, not a word to translate: the brackets keep it whole. */
  function maskTerms(text, terms) {
    var masked = String(text);
    terms.forEach(function (term) {
      var pattern = new RegExp('\\b' + term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'g');
      masked = masked.replace(pattern, '[[' + term + ']]');
    });
    return masked;
  }

  function unmaskTerms(text) {
    return String(text).replace(/\[\[\s*([^[\]]+?)\s*\]\]/g, '$1');
  }

  /** The live coach: it searches the web, reads the pages and cites them. */
  function askLive(question) {
    return post(ASK, { question: question, include_sources: true, use_cache: true }, ASK_TIMEOUT_MS)
      .then(function (body) {
        var structured = (body && body.structured) || {};
        return {
          text: words(body),
          game: String(structured.game || ''),
          structured: structured
        };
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
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1')
      .replace(/^\s*[-*]\s+/gm, '· ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (shown.length > LIMIT) {
      shown = shown.slice(0, LIMIT).replace(/\s+\S*$/, '') + '…';
    }
    return shown;
  }

  /** A greeting is not an answer: it only says what the coach may be asked. */
  function praised(text) {
    return /knowledge base including|Ask me about:/i.test(String(text));
  }

  window.AigameriaAPI = {
    async send(payload) {
      var question = String((payload && payload.text) || '').trim();
      if (!question) return { text: 'Ask about a game and the coach answers.' };

      // The coach searches in English, so the game is named the way it is
      // written on the web; the answer comes back in the asked language.
      var language = scriptOf(question);
      var asked = question;
      if (language !== 'en') {
        try {
          asked = (await translate(question, 'auto', 'en')) || question;
        } catch (error) {
          asked = question;
        }
      }

      var text = '';
      var game = '';
      var structured = null;
      try {
        var live = await askLive(asked);
        text = live.text;
        game = live.game;
        structured = live.structured || null;
      } catch (error) {
        text = '';
      }
      if (!plain(text) || praised(text)) {
        // The gateway's own coach says hello instead of answering a question it
        // does not know, and it has no words for a question in Persian.
        try {
          text = await askLocal(asked);
        } catch (error) {
          text = '';
        }
      }
      var answer = plain(text);
      if (!answer || praised(answer)) {
        throw new Error(
          language === 'fa'
            ? 'مربی الان جواب نداد. یک بار دیگر بپرس یا بازی را با اسم انگلیسی بنویس.'
            : 'The coach did not answer this one. Ask again, or name the game as it is written.'
        );
      }
      if (language !== 'en') {
        try {
          var terms = keepTerms(answer, game ? game.split(/\s+/) : []);
          var masked = maskTerms(answer, terms);
          answer = plain(unmaskTerms(await translateAll(masked, 'en', language))) || answer;
        } catch (error) {
          answer = answer;
        }
      }
      // The game the answer is about is the page's own news: the core takes
      // that company's mark, the web's picture of it, and the coach room.
      if (game) {
        try {
          document.dispatchEvent(
            new CustomEvent('aigameria:game', {
              detail: { game: game, text: answer, structured: structured, language: language },
            })
          );
        } catch (error) {
          /* the room is an addition, not a requirement */
        }
      }
      // The coach says its answer aloud in the voice and the tone of the
      // game's genre, in the answer's own language: the plan comes from the
      // coach's own API, never from this page's guess at it.
      var speech = null;
      try {
        speech = await post(
          ASK.replace(/\/ask$/, '/speak'),
          { text: answer, language: language, game: game || '', question: asked },
          ASK_TIMEOUT_MS
        );
        if (!speech || !speech.ok) speech = null;
        // The coach's own voice: the words of that plan are read back as
        // audio/mpeg from the same API, so the page plays its real voice.
        if (speech) speech.sayUrl = ASK.replace(/\/ask$/, '/say');
      } catch (error) {
        speech = null;
      }
      return { text: answer, speech: speech };
    },
  };
}());

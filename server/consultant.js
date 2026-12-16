import { complete, hasProvider } from './agents/llm.js';
import { searchWeb } from './firecrawl.js';

/**
 * The consultant.
 *
 * A question in the chat is answered like a consultant answers it — never turned
 * into a build order. The web is searched for the question first (Firecrawl
 * `/search`) and the answer is written from what the pages really say:
 *
 * - With a model endpoint connected, the model writes the answer in the
 *   founder's language: the direct answer first, every number and name from the
 *   pages that were read with its source, what could not be checked said
 *   plainly, and one concrete next step. Nothing is invented.
 * - With no endpoint (or a failing one), the factory's own answer is written
 *   from the pages themselves and says that it is what the search returned —
 *   never a guess and never a made-up number.
 */

function persian(text) {
  return /[\u0600-\u06FF]/.test(String(text || ''));
}

// A message that starts with a question word asks something; an order does not.
const ASKS =
  /^(?:لطفا\s*)?(?:چه|چی|چیه|چیست|چطور|چطوری|چگونه|چرا|کجا|کِی|کی|کدام|کدوم|آیا|چقدر|چند|بهتره|بهتر است|باید|میشه|می‌شه|میتونم|می‌تونم|چطوره|what|how|why|when|where|which|who|can|should|could|is|are|does|do|tell me|explain|compare|help me|recommend)\b/i;

// A question that puts its subject first: “قیمت‌گذاری چطوره”, “pricing how”.
const ASKS_AT_END =
  /(?:چطوره|چطور است|چگونه است|چیه|چیست|چرا|کدوم|آیا|چقدر|how\s+(?:do|can|should|much|to)|what\s+is|which\s+is)[\s.؟?!]*$/i;

// An order to build software: a software word with a build verb after it.
const ORDERS =
  /^(?:لطفا\s*)?(?:یک\s+|یه\s+|a\s+|an\s+)?(?:سایت|وبسایت|وب\s?سایت|برنامه|اپ|اپلیکیشن|website|web site|site|app|application|landing page|لندینگ)[\s\S]{0,40}(?:بساز|درست کن|راه بنداز|بنا کن|build|create|make)/i;

/** A message that asks a question (or for advice) instead of ordering software. */
export function isQuestion(text) {
  const raw = String(text || '').replace(/\s+/g, ' ').trim();
  if (raw.length < 4) return false;
  // A question ends with a question mark; an order does not.
  if (/[?؟]\s*$/.test(raw)) return !/^(بساز|build|create|make)\b/i.test(raw);
  if (ORDERS.test(raw)) return false;
  return ASKS.test(raw) || ASKS_AT_END.test(raw);
}

function clean(text, max = 400) {
  return String(text ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
}

const SYSTEM = [
  'You are the founder’s consultant inside an autonomous software factory.',
  'Answer the founder’s question exactly and briefly, in the language of the question.',
  'Rules:',
  '- The first sentence is the direct answer. No preamble and no restating of the question.',
  '- Every number, name, price and date must come from the search results given below, with its source next to it.',
  '- Never invent a number, a statistic, a name, a date or a source. If the results do not answer the question, say what you checked and what is missing.',
  '- Say plainly what you could not check.',
  '- End with one concrete next step, in one or two lines.',
  '- No flattery, no filler and no list of everything you could do. At most a few short paragraphs or bullets.',
  '- Plain text only: no markdown headings and no bold.',
].join('\n');

function brief(question, pages) {
  const list = pages.length
    ? pages
        .map((page, index) => `${index + 1}. ${page.title || page.url}\n   ${page.url}${page.description ? `\n   ${page.description}` : ''}`)
        .join('\n')
    : '(no result)';
  return `Question: ${question}\n\nSearch results (Firecrawl /search, real pages):\n${list}`;
}

function ownAnswer(pages, lang, failure) {
  const fa = lang === 'fa';
  const lines = [];
  if (pages.length) {
    lines.push(fa ? 'آنچه در صفحه‌های واقعی پیدا شد:' : 'What the real pages say:');
    for (const page of pages.slice(0, 3)) {
      lines.push(`• ${page.title || page.url}${page.description ? ` — ${page.description}` : ''}`);
      lines.push(`  ${page.url}`);
    }
  } else {
    lines.push(
      fa
        ? 'جست‌وجوی وب منبعی برای این سؤال پیدا نکرد؛ چیزی از خودم نمی‌گویم.'
        : 'The web search found no source for this question; I do not make anything up.',
    );
  }
  lines.push('');
  lines.push(
    fa
      ? `برای جواب مشاوره‌ای با استدلال (هزینه، ریسک، قدم بعدی) به یک مدل وصل نیست${failure ? ` (${failure})` : ''}. بالا همان چیزی است که واقعاً خوانده شد.`
      : `A reasoned consultant answer (cost, risk, next step) needs a model endpoint connected${failure ? ` (${failure})` : ''}. Above is only what was really read.`,
  );
  return lines.join('\n');
}

/**
 * Answer one question in the chat: the web is searched first and the answer
 * is written from what the pages really say. `search` is injectable so the
 * research can be replaced in a test.
 */
export async function consult(prompt, { provider = null, search = searchWeb } = {}) {
  const question = String(prompt || '').replace(/\s+/g, ' ').trim();
  const lang = persian(question) ? 'fa' : 'en';
  let searchResult;
  try {
    searchResult = await search(question, { limit: 5 });
  } catch (error) {
    searchResult = { ok: false, error: String(error?.message || 'the search did not answer') };
  }
  const pages = searchResult?.ok ? searchResult.results || [] : [];
  const checked = searchResult?.ok
    ? `Firecrawl /search — ${pages.length} result(s) for “${clean(searchResult.query || question, 160)}”`
    : `Firecrawl /search — ${clean(searchResult?.error || 'no answer', 200)}`;

  if (hasProvider(provider)) {
    try {
      const { text } = await complete({
        provider,
        maxTokens: 1200,
        timeoutMs: 45000,
        system: SYSTEM,
        user: brief(question, pages),
      });
      const answer = String(text || '').trim();
      if (answer) {
        return { lang, question, answer, sources: pages, checked, source: 'model', model: provider.model || null };
      }
      const error = 'the endpoint answered with no text';
      return { lang, question, answer: ownAnswer(pages, lang, error), sources: pages, checked, source: 'factory', model: null, error };
    } catch (error) {
      const reason = String(error?.message || 'the endpoint did not answer');
      return { lang, question, answer: ownAnswer(pages, lang, reason), sources: pages, checked, source: 'factory', model: null, error: reason };
    }
  }
  return { lang, question, answer: ownAnswer(pages, lang, ''), sources: pages, checked, source: 'factory', model: null };
}

/** What the API shows of the advice that was given. */
export function publicAdvice(advice) {
  if (!advice) return null;
  return {
    lang: advice.lang,
    question: advice.question,
    answer: advice.answer,
    checked: advice.checked,
    source: advice.source,
    model: advice.model || null,
    route: advice.route || null,
    error: advice.error || null,
    at: advice.at || null,
    sources: (advice.sources || []).slice(0, 6).map((page) => ({ title: page.title || '', url: page.url, description: page.description || '' })),
  };
}

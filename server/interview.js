import { completeJson, hasProvider } from './agents/llm.js';
import { fallbackBlueprint, selectBlueprint } from './blueprints/index.js';
import { businessOptions, domainOf, nameOptions, siteNameFrom, topicLabel, topicOptions } from './blueprints/website/index.js';
import { appNameFrom } from './planner.js';
import { approvalWords, asksForBusiness } from './venture.js';

/**
 * The Founder Interview.
 *
 * One question at a time, chosen from what the request still leaves open: what
 * the founder already said is extracted first and never asked again, an answer
 * decides the next question (the kind of site decides which names are offered),
 * a question is never repeated, and when the founder does not know the interview
 * researches and suggests. The interview ends once enough is known.
 *
 * Everything it hears lives in mission memory (`mission.interview`): the
 * questions, the answers, whether the founder chose or the factory suggested,
 * and the one question it is waiting on. The chat stays the only interface: the
 * question shows as the option card and the answer comes back as a message.
 */

const MAX_QUESTIONS = 3;

function persian(text) {
  return /[\u0600-\u06FF]/.test(String(text || ''));
}

function titleCase(value = '') {
  return String(value)
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');
}

export const WORDS = {
  fa: {
    intro: 'قبل از شروع، سؤال‌هایم را یکی‌یکی می‌پرسم. هر کدام را که دوست نداشتی، جواب خودت را بنویس.',
    kind: 'چه سایتی می‌خواهی؟',
    businessKind: 'چه کسب‌وکاری؟',
    siteName: 'اسم سایت چه باشد؟',
    appName: 'اسم برنامه چه باشد؟',
    dontKnow: 'نمی‌دانم، پیشنهاد بده',
    suggestKind: (value) => `پیشنهاد من «${value}» است؛ از بررسی همین درخواست درآمده. اگر بخواهی بعداً عوضش می‌کنیم.`,
    suggestName: (value) => `پیشنهاد من «${value}» است. اگر بخواهی بعداً عوضش می‌کنیم.`,
    appFallbackName: 'برنامهٔ من',
  },
  en: {
    intro: 'Before I start, I will ask one question at a time. If none of the options fits, type your own answer.',
    kind: 'What kind of site do you want?',
    businessKind: 'Which business is it?',
    siteName: 'What should the site be called?',
    appName: 'What should the app be called?',
    dontKnow: 'I don’t know — suggest one',
    suggestKind: (value) => `My suggestion is “${value}” — it comes from the check of this very request. We can change it later.`,
    suggestName: (value) => `My suggestion is “${value}”. We can change it later.`,
    appFallbackName: 'My App',
  },
};

/** Create the interview state on a mission the first time it is needed. */
export function initInterview(mission) {
  if (!mission.interview || typeof mission.interview !== 'object') {
    mission.interview = {
      lang: persian(mission.prompt) ? 'fa' : 'en',
      introPosted: false,
      asked: [],
      turns: [],
      current: null,
      done: false,
      acknowledged: false,
    };
  } else {
    mission.interview.asked = mission.interview.asked || [];
    mission.interview.turns = mission.interview.turns || [];
    mission.interview.lang = mission.interview.lang || (persian(mission.prompt) ? 'fa' : 'en');
  }
  return mission.interview;
}

export function interviewIntro(lang) {
  return (WORDS[lang] || WORDS.en).intro;
}

function answersText(mission) {
  return (mission.interview?.turns || [])
    .map((turn) => turn.answer)
    .filter(Boolean)
    .join('\n');
}

/**
 * What the request and the answers so far already say. A known fact is never
 * asked about again.
 */
export function knownsOf(mission) {
  const legacy = mission?.clarify?.answers || [];
  // What the founder said at the approval gate is part of the request: the idea
  // they kept, or the direction they accepted, is already known and never asked.
  const said = approvalWords(mission);
  const text = [mission.prompt || '', ...(said ? [said] : []), ...legacy, answersText(mission)].join('\n');
  const blueprint = selectBlueprint(text).blueprint || fallbackBlueprint;
  const lang = persian(mission.prompt) ? 'fa' : 'en';
  const domain = domainOf(text);
  // “Start me a business” names no product: the first thing to know is the
  // business itself, never a name for an application nobody asked for.
  const unspecified = asksForBusiness(text);
  const known = {};
  if (blueprint.id === 'website') {
    if (domain !== 'generic') known.kind = domain;
    // The business the model read from the request is a known kind: never asked again.
    else if (mission?.venture?.site?.label) known.kind = mission.venture.site.label;
    const name = siteNameFrom(text);
    if (name) known.name = name;
  } else if (['taskflow', 'fitness', 'general-app'].includes(blueprint.id) && !unspecified) {
    const name = appNameFrom(text);
    if (name) known.name = name;
  }
  return { text, blueprint, lang, domain, known, unspecified };
}

/** Which unknowns are decision-relevant for this kind of project, most important first. */
function topicsFor(blueprintId, unspecified = false) {
  if (blueprintId === 'website' || unspecified) return ['kind', 'name'];
  if (['taskflow', 'fitness', 'general-app'].includes(blueprintId)) return ['name'];
  return [];
}

function appNameChoices(blueprint, lang) {
  const words = WORDS[lang] || WORDS.en;
  const english = (blueprint.keywords || []).filter((keyword) => /^[a-z][a-z -]*$/i.test(keyword));
  return [...new Set([blueprint.appName, ...english.map(titleCase), words.appFallbackName])].slice(0, 3);
}

function buildQuestion(topic, { blueprint, lang, known, text, unspecified = false }) {
  const words = WORDS[lang] || WORDS.en;
  if (topic === 'kind') {
    // A business is asked which business it is; a site, which kind of site it is.
    return {
      id: 'kind',
      topic: 'kind',
      text: unspecified ? words.businessKind : words.kind,
      options: [...(unspecified ? businessOptions(lang) : topicOptions(lang)), words.dontKnow],
    };
  }
  const choices = blueprint.id === 'website' ? nameOptions(text) : appNameChoices(blueprint, lang);
  return {
    id: 'name',
    topic: 'name',
    text: blueprint.id === 'website' ? words.siteName : words.appName,
    options: [...new Set([...choices, words.dontKnow])],
  };
}

/**
 * The next question the interview needs: the most decision-relevant unknown the
 * request has not answered and the interview has not asked yet. Returns null —
 * and closes the interview — once enough is known.
 */
export function nextQuestion(mission) {
  const state = initInterview(mission);
  if (state.done) return null;
  if (state.current) return state.current;
  const { blueprint, lang, known, text, unspecified } = knownsOf(mission);
  const asked = new Set(state.asked || []);
  const remaining = topicsFor(blueprint.id, unspecified).filter((topic) => !known[topic] && !asked.has(topic));
  if (!remaining.length || (state.turns || []).length >= MAX_QUESTIONS) {
    state.done = true;
    return null;
  }
  return buildQuestion(remaining[0], { blueprint, lang, known, text, unspecified });
}

/**
 * The same question, worded by the model when an endpoint is connected — still
 * one question, on the topic the interview chose, never a repeat of one asked.
 * A failing endpoint leaves the factory's own wording in place.
 */
export async function nextQuestionFor(mission, { provider = null } = {}) {
  const state = initInterview(mission);
  if (state.done) return null;
  if (state.current) return state.current;
  const question = nextQuestion(mission);
  if (!question || !hasProvider(provider)) return question;
  try {
    const { blueprint, lang, known, unspecified } = knownsOf(mission);
    const words = WORDS[lang] || WORDS.en;
    const askedBefore = (state.turns || []).map((turn, index) => `${index + 1}. ${turn.question} -> ${turn.answer}`);
    const result = await completeJson({
      provider,
      maxTokens: 500,
      timeoutMs: 30000,
      system:
        'You are the founder interview of a software factory. Ask exactly one question on the given topic, in the ' +
        'language of the founder, with two to five short options. Never repeat a question already asked. ' +
        'Answer with JSON only: {"text": "…", "options": ["…", "…"]}',
      user: `Founder request: ${mission.prompt}\nLanguage: ${lang === 'fa' ? 'Persian' : 'English'}\n` +
        `The factory will build: ${blueprint.name}\nAlready known: ${JSON.stringify(known)}\n` +
        `Asked so far:\n${askedBefore.join('\n') || '(none)'}\n` +
        `Ask now about: ${question.topic === 'kind' ? (unspecified ? 'which business it is' : 'which kind of site') : 'the name'} — for example "${question.text}" ` +
        `with options such as ${question.options.slice(0, 3).join(' / ')}`,
    });
    const clean = (value, max = 120) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
    const text = clean(result?.text, 140);
    const options = (Array.isArray(result?.options) ? result.options : []).map((option) => clean(option, 40)).filter(Boolean);
    const alreadyAsked = new Set((state.turns || []).map((turn) => turn.question));
    if (text.length >= 4 && !alreadyAsked.has(text) && options.length >= 2) {
      return { ...question, text, options: [...new Set([...options.slice(0, 4), words.dontKnow])] };
    }
  } catch {
    // The factory's own question stands.
  }
  return question;
}

function unknownAnswer(text, lang) {
  const value = String(text || '');
  const words = WORDS[lang] || WORDS.en;
  if (value.includes(words.dontKnow)) return true;
  return /(نمی\s?دانم|نمی\s?دونم|نمیدانم|نمی دونم|idk|don'?t know|no idea|not sure|whatever|هرچی|خودت پیشنهاد|پیشنهاد بده)/i.test(value);
}

/**
 * When the founder does not know: research and suggest. The suggestion comes
 * from the check already done for this request (the venture analysis for the
 * kind of site, the domain's own names for a name).
 */
function suggestFor(topic, mission, lang) {
  const words = WORDS[lang] || WORDS.en;
  const { blueprint, text } = knownsOf(mission);
  if (topic === 'kind') {
    const venture = mission.venture;
    const fromIdeas = domainOf([...(venture?.differentiation || []), venture?.pushback?.proposal || ''].join(' '));
    const fromGoal = domainOf(venture?.goal || '');
    const domain = fromIdeas !== 'generic' ? fromIdeas : fromGoal !== 'generic' ? fromGoal : 'shop';
    const value = topicLabel(domain, lang);
    return { value, domain, message: words.suggestKind(value) };
  }
  const value = blueprint.id === 'website' ? nameOptions(text)[0] : appNameChoices(blueprint, lang)[0];
  return { value, message: words.suggestName(value) };
}

/**
 * Record the founder's answer to the question the interview waits on. The
 * question is marked asked, so it is never put again; a picked option comes as
 * "1. question → option" and only the option is the answer. When the founder
 * says they do not know, a researched suggestion becomes the answer and is said
 * in the chat.
 */
export function receiveAnswer(mission, text) {
  const state = mission.interview;
  const question = state?.current;
  if (!question) return null;
  const lang = state.lang || 'en';
  const raw = String(text || '').trim();
  let answer = raw;
  const arrow = raw.lastIndexOf('→');
  if (arrow >= 0) answer = raw.slice(arrow + 1).trim();

  let source = 'founder';
  let message = null;
  if (unknownAnswer(answer, lang)) {
    const suggestion = suggestFor(question.topic || question.id, mission, lang);
    answer = suggestion.value;
    source = 'suggested';
    message = suggestion.message;
  }

  const turn = {
    id: question.id,
    topic: question.topic || question.id,
    question: question.text,
    answer,
    source,
    at: new Date().toISOString(),
  };
  state.turns.push(turn);
  state.asked = [...new Set([...(state.asked || []), question.id])];
  state.current = null;
  return { turn, message };
}

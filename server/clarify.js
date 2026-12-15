import { completeJson, hasProvider } from './agents/llm.js';
import { fallbackBlueprint, selectBlueprint } from './blueprints/index.js';
import { isSiteMission } from './planner.js';
import { domainOf, nameOptions, topicOptions } from './blueprints/website/index.js';
import { approvalWords } from './venture.js';

/**
 * The questions asked before anything is built.
 *
 * Nothing is pre-written. With a model endpoint configured the questions are
 * written by the model at that moment, for this exact request: the one to three
 * most relevant questions it can ask, each with options to tap, in the language
 * of the request, asking only what changes what gets built and that the request
 * does not already answer.
 *
 * With no endpoint — or when the endpoint fails — the factory works the
 * questions out itself, again at that moment and from this request: the gaps the
 * project really has (the kind of site the request leaves open, the name only
 * the user knows), with the options taken from the blueprint that is about to
 * build it.
 *
 * The answers travel with the prompt into planning, research and the build.
 */

// What the question writer is told, whatever the request is.
const SYSTEM = [
  'You are the questions step of an autonomous software factory.',
  'A chat message is about to be built. Write the questions that make what is built match what the user meant.',
  'Rules:',
  '- Ask only what changes what gets built and that the request does not already answer.',
  '- Never ask about anything the request already says; never ask a question it answers itself.',
  '- The options are the most likely answers for THIS exact request, in its own subject, best first.',
  '- Each question is one short sentence (at most 12 words); each option is one to four words.',
  '- Two to five options per question, no duplicates, never an "other" option, never an empty option.',
  '- One to three questions: the one that changes the result the most comes first. One is often enough.',
  '- Write every question and option in the language of the request (Persian when it is Persian).',
  'Answer with JSON only: {"questions": [{"text": "the question", "options": ["option", "option"]}]}',
].join('\n');

const WORDS = {
  fa: {
    introOne: 'یک سؤال کوتاه، بعد شروع می‌کنم. فقط یکی از گزینه‌ها را بزن.',
    introTwo: 'دو سؤال کوتاه، بعد شروع می‌کنم. برای هر کدام یک گزینه را بزن.',
    introThree: 'سه سؤال کوتاه، بعد شروع می‌کنم. برای هر کدام یک گزینه را بزن.',
  },
  en: {
    introOne: 'One quick question, then I start. Just tap one of the options.',
    introTwo: 'Two quick questions, then I start. Tap one option for each.',
    introThree: 'Three quick questions, then I start. Tap one option for each.',
  },
};

function persian(text) {
  return /[\u0600-\u06FF]/.test(String(text || ''));
}

/** The line that says how many questions are asked: one, two or three. */
function introFor(count, words) {
  if (count <= 1) return words.introOne;
  return count === 2 ? words.introTwo : words.introThree;
}

/** The model's questions, kept only when they can be tapped and are asked once. */
export function cleanQuestions(value) {
  const list = Array.isArray(value) ? value : Array.isArray(value?.questions) ? value.questions : [];
  const out = [];
  for (const item of list) {
    const text = String(item?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, 140);
    if (text.length < 4) continue;
    if (out.some((question) => question.text === text)) continue;
    const options = [];
    for (const option of Array.isArray(item?.options) ? item.options : []) {
      const label = String(option ?? '').replace(/\s+/g, ' ').trim().slice(0, 48);
      if (label.length < 1 || options.includes(label)) continue;
      options.push(label);
      if (options.length >= 5) break;
    }
    if (options.length < 2) continue;
    out.push({ id: `q${out.length + 1}`, text, options });
    if (out.length >= 3) break;
  }
  return out;
}

/** What the question writer is given: the request, the language and what will build it. */
function questionBrief(prompt, blueprint) {
  const lang = persian(prompt) ? 'fa' : 'en';
  const lines = [
    `Request: ${String(prompt || '').trim()}`,
    `Language of the request: ${lang === 'fa' ? 'Persian' : 'English'}`,
    `The factory will build: ${blueprint.name} — ${blueprint.summary}`,
  ];
  if (blueprint.id === 'website') {
    const domain = domainOf(prompt);
    lines.push(
      domain === 'generic'
        ? 'The request names no kind of site. The website the factory writes is one page for one of: shop, cafe, restaurant, studio, sports club, betting tips. Ask which one it is, or what the page must show, with those kinds as the options.'
        : `The request names the kind of site: ${domain}. Ask what that page needs that the request has not said, and never ask its kind again.`,
    );
  } else {
    const capabilities = (blueprint.capabilities || []).map((capability) => capability.title);
    if (capabilities.length) lines.push(`The parts it builds: ${capabilities.join('; ')}`);
  }
  lines.push('Write the JSON with the questions now.');
  return { lang, text: lines.join('\n') };
}

// The few plain words the factory's own questions are made of, in each language.
const OWN = {
  fa: { name: 'اسمش را چه بگذارم؟', topic: 'چه سایتی می‌خواهی؟', appName: 'برنامهٔ من' },
  en: { name: 'What should its name be?', topic: 'What kind of site do you want?', appName: 'My App' },
};

function titleCase(value = '') {
  return String(value)
    .split(/[\s-]+/)
    .filter(Boolean)
    .map((word) => word[0].toUpperCase() + word.slice(1))
    .join(' ');
}

/**
 * The questions the factory works out itself, when no model wrote them: only
 * the gaps this project really has — the kind of site the request left open,
 * and the name only the user knows — with the options taken from the blueprint
 * that is about to build it.
 */
export function ownQuestions(prompt, blueprint = null) {
  const lang = persian(prompt) ? 'fa' : 'en';
  const words = OWN[lang];
  const chosen = blueprint || selectBlueprint(prompt).blueprint || fallbackBlueprint;
  const questions = [];
  if (chosen.id === 'website') {
    if (domainOf(prompt) === 'generic') {
      questions.push({ id: 'topic', text: words.topic, options: topicOptions(lang) });
    }
    questions.push({ id: 'name', text: words.name, options: nameOptions(prompt) });
  } else {
    // An application is named from the words of its own blueprint.
    const english = (chosen.keywords || []).filter((keyword) => /^[a-z][a-z -]*$/i.test(keyword));
    const names = [chosen.appName, ...english.map(titleCase), words.appName];
    questions.push({ id: 'name', text: words.name, options: [...new Set(names)].slice(0, 3) });
  }
  return {
    lang,
    blueprint: chosen.id,
    source: 'factory',
    model: null,
    intro: introFor(questions.length, WORDS[lang]),
    questions,
  };
}

/**
 * The questions for this mission at this moment. With a model endpoint
 * connected the model writes them for this exact request; with none (or when the
 * endpoint fails) the factory works them out itself from the request and the
 * blueprint it is about to build.
 */
export async function clarifyFor(prompt, { provider } = {}) {
  const lang = persian(prompt) ? 'fa' : 'en';
  const blueprint = selectBlueprint(prompt).blueprint || fallbackBlueprint;
  const quiet = { lang, blueprint: blueprint.id, source: 'none', model: null, intro: '', questions: [] };
  if (!asksQuestions({ prompt })) return quiet;
  if (!hasProvider(provider)) return ownQuestions(prompt, blueprint);
  try {
    const brief = questionBrief(prompt, blueprint);
    const result = await completeJson({
      provider,
      maxTokens: 900,
      // A slow or stuck endpoint must not hold the mission for ever.
      timeoutMs: 45000,
      system: SYSTEM,
      user: brief.text,
    });
    const questions = cleanQuestions(result);
    if (!questions.length) {
      return { ...ownQuestions(prompt, blueprint), error: 'the endpoint answered without usable questions' };
    }
    return {
      lang,
      blueprint: blueprint.id,
      source: 'ai',
      model: provider.model || null,
      intro: introFor(questions.length, WORDS[lang]),
      questions,
    };
  } catch (error) {
    // A failing endpoint never holds up the mission: the factory's own questions
    // are asked instead, and the chat says why the model's were not written.
    return { ...ownQuestions(prompt, blueprint), error: String(error?.message || 'the endpoint did not answer') };
  }
}

/** A site mission publishes to the server it is named for: it needs no questions. */
export function asksQuestions(mission) {
  return !isSiteMission(mission?.prompt);
}

/** The request as it is built: what the user asked, and what they answered. */
export function briefFor(mission) {
  const interview = mission?.interview?.turns || [];
  const approval = mission?.venture?.approval;
  // What the founder said at the approval gate belongs to the request, so the
  // plan, the spec and the blueprint read the idea they actually gave.
  const said = approvalWords(mission);
  const gate = !said
    ? []
    : approval?.decision === 'accept'
      ? [`The founder accepted this direction: ${said}`]
      : approval?.question
        ? [`${approval.question} → ${said}`]
        : [said];
  const answers = [
    ...gate,
    ...(mission?.clarify?.answers || []),
    ...interview.map((turn, index) => `${index + 1}. ${turn.question} → ${turn.answer}`),
  ];
  if (!answers.length) return String(mission?.prompt || '');
  return `${mission.prompt}\n\nWhat the user asked for:\n${answers.join('\n')}`;
}

/** Said once the answers are in, before planning, research and the build. */
export function briefMessage(mission) {
  const fa = persian(briefFor(mission));
  return fa
    ? 'ممنون. الان نقشه می‌ریزم، تحقیق می‌کنم و بعد می‌سازم.'
    : 'Thanks. Now I plan it, research what exists, and then start building.';
}

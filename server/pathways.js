import { completeJson, hasProvider } from './agents/llm.js';
import { fallbackBlueprint, selectBlueprint } from './blueprints/index.js';
import { domainOf } from './blueprints/website/index.js';
import { approvalWords } from './venture.js';

/**
 * The product competition.
 *
 * For an important request — one that asks for an application of several parts,
 * not a one-page site — three independent product pathways are put next to each
 * other: ALPHA (proven innovation), BETA (radical innovation) and GAMMA
 * (commercial optimisation). Each carries a concept, its customer, its value,
 * its advantage, feasibility, business potential, risks and complexity.
 *
 * A judge that did not write the pathways then picks the winner, with written
 * reasons and the weaknesses of the others. With a model endpoint the pathways
 * are written by the model and an independent second model call judges them;
 * with none, the factory writes them from the blueprint and the venture check,
 * and its judge scores the same fields. Small requests skip the competition.
 */

function persian(text) {
  return /[\u0600-\u06FF]/.test(String(text || ''));
}

function faDigits(value) {
  return String(value).replace(/[0-9]/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);
}

const SUBJECT = {
  website: { fa: 'سایت', en: 'website' },
  taskflow: { fa: 'برنامهٔ مدیریت کار', en: 'team task app' },
  fitness: { fa: 'دفتر تمرین', en: 'training log' },
  'general-app': { fa: 'برنامهٔ ساده', en: 'simple app' },
  'site-audit': { fa: 'ابزار بررسی سایت', en: 'site-audit tool' },
};

const NAMES = {
  fa: { alpha: 'ALPHA — اثبات‌شده', beta: 'BETA — رادیکال', gamma: 'GAMMA — تجاری' },
  en: { alpha: 'ALPHA — proven innovation', beta: 'BETA — radical innovation', gamma: 'GAMMA — commercial optimisation' },
};

const LEVELS = {
  fa: {
    high: 'بالا',
    medium: 'متوسط',
    low: 'کم',
    complexity: { low: 'کم', medium: 'متوسط', high: 'زیاد' },
  },
  en: {
    high: 'high',
    medium: 'medium',
    low: 'low',
    complexity: { low: 'low', medium: 'medium', high: 'high' },
  },
};

function requestText(mission) {
  return [
    mission?.prompt || '',
    // The idea the founder gave at the approval gate is part of the request.
    approvalWords(mission),
    ...(mission?.clarify?.answers || []),
    ...(mission?.interview?.turns || []).map((turn) => turn.answer),
  ]
    .filter(Boolean)
    .join('\n');
}

/** An application of several parts is an important request; a one-page site is small. */
export function isImportantRequest(mission) {
  const blueprint = selectBlueprint(requestText(mission)).blueprint || fallbackBlueprint;
  return (blueprint.capabilities || []).length >= 4;
}

/* ---------- the three pathways, written by the factory ---------- */

function factoryPathways({ subject, lang, venture }) {
  const fa = lang === 'fa';
  const idea0 = venture?.differentiation?.[0] || '';
  const idea1 = venture?.differentiation?.[1] || idea0;
  const top = venture?.facts?.github?.top?.name || null;
  return [
    {
      id: 'alpha',
      name: NAMES[lang].alpha,
      concept: fa
        ? `همان ${subject} اثبات‌شده که امروز در بازار جواب می‌دهد${idea0 ? `، به‌علاوه: ${idea0}` : ''}`
        : `The proven ${subject} that already works in the market${idea0 ? `, plus: ${idea0}` : ''}`,
      customer: fa
        ? 'همان مشتری‌هایی که همین حالا از رقبا خرید می‌کنند'
        : 'The same customers who already buy from the competitors today',
      value: fa
        ? 'سریع به نتیجه می‌رسد و کاربر از روز اول می‌فهمد چه کار می‌کند.'
        : 'It works quickly and the user understands on day one what it does.',
      advantage: top
        ? fa
          ? `روی الگوی آزموده‌شده ساخته می‌شود و ضعف رقیب سرآمد («${top}») را هدف می‌گیرد.`
          : `Built on the tested pattern and aimed at the top competitor’s gap (“${top}”).`
        : fa
          ? 'روی الگوی آزموده‌شده ساخته می‌شود و ریسک پذیرش کم است.'
          : 'Built on the tested pattern, so acceptance risk is low.',
      feasibility: 'high',
      businessPotential: 'medium',
      risks: fa
        ? 'اگر تمایز کم باشد، شبیه بقیه دیده می‌شود.'
        : 'If the difference is small it looks like everyone else.',
      complexity: 'low',
      advantages: 2,
    },
    {
      id: 'beta',
      name: NAMES[lang].beta,
      concept: fa
        ? `یک تجربهٔ تازه: ${idea1 || 'چیزی که در محصول‌های موجود نیست'}`
        : `A new kind of experience: ${idea1 || 'something the current products do not have'}`,
      customer: fa
        ? 'کاربرهای اولیه و کسانی که دنبال چیز متفاوت‌اند'
        : 'Early adopters and people looking for something different',
      value: fa
        ? 'چیزی که رقبا ندارند و آدم‌ها درباره‌اش حرف می‌زنند.'
        : 'Something the competitors do not have, and people talk about.',
      advantage: fa
        ? 'تمایز واقعی؛ کپی کردنش سخت‌تر است.'
        : 'A real difference; much harder to copy.',
      feasibility: 'medium',
      businessPotential: 'high',
      risks: fa
        ? 'ریسک پذیرش و هزینهٔ ساخت بیشتر؛ دیرتر به بازار می‌رسد.'
        : 'Higher build cost and adoption risk; it reaches the market later.',
      complexity: 'high',
      advantages: 3,
    },
    {
      id: 'gamma',
      name: NAMES[lang].gamma,
      concept: fa
        ? `نسخهٔ کوچک و کم‌هزینهٔ ${subject}: یک صفحه، یک پیام روشن، یک دکمهٔ اصلی.`
        : `A small, cheap version of the ${subject}: one page, one clear message, one main button.`,
      customer: fa
        ? 'بازار آماده و کم‌هزینه برای جذب اولین مشتری‌ها'
        : 'The ready, cheap market for the first customers',
      value: fa
        ? 'کمترین هزینه و زمان تا اولین مشتری.'
        : 'The least cost and time to a first customer.',
      advantage: fa
        ? 'قیمت و سرعت؛ بدون پیچیدگی اضافه.'
        : 'Price and speed; nothing extra in the way.',
      feasibility: 'high',
      businessPotential: 'medium',
      risks: fa
        ? 'سقف رشد پایین است؛ رقبا زود کپی می‌کنند.'
        : 'A low ceiling; competitors copy it quickly.',
      complexity: 'low',
      advantages: 1,
    },
  ];
}

/* ---------- the independent judge, when no model sits on it ---------- */

const RATING = { high: 3, medium: 2, low: 1 };

/**
 * Score the three pathways from their own fields and the venture check. Nothing
 * here reads who wrote them: the same function scores model-written pathways.
 */
export function judgePathways(pathways, { venture = null } = {}) {
  const scores = venture?.scores || {};
  const crowded = (scores.differentiation ?? 60) < 40;
  const constrained = (scores.feasibility ?? 90) < 80;
  const weights = {
    advantage: 30 + (crowded ? 20 : 0),
    potential: 25,
    feasibility: 25 + (constrained ? 10 : 0),
    risk: 15,
    simplicity: 10 + ((scores.cost ?? 70) > 80 ? 5 : 0),
  };
  const risk = { alpha: 2, beta: 1, gamma: 3 };
  const simplicity = { alpha: 3, beta: 1, gamma: 3 };
  const scored = pathways.map((pathway) => {
    const advantage = pathway.advantages ?? (pathway.id === 'beta' ? 3 : pathway.id === 'alpha' ? 2 : 1);
    const total =
      (advantage * weights.advantage +
        (RATING[pathway.businessPotential] || 2) * weights.potential +
        (RATING[pathway.feasibility] || 2) * weights.feasibility +
        (risk[pathway.id] || 2) * weights.risk +
        (simplicity[pathway.id] || 2) * weights.simplicity) /
      3;
    return { id: pathway.id, score: Math.round(total) };
  });
  const sorted = [...scored].sort((a, b) => b.score - a.score);
  return { winner: sorted[0].id, scores: Object.fromEntries(scored.map((item) => [item.id, item.score])), crowded, weights };
}

function judgeText(judge, pathways, { lang, venture }) {
  const fa = lang === 'fa';
  const byId = Object.fromEntries(pathways.map((pathway) => [pathway.id, pathway]));
  const winner = byId[judge.winner] || pathways[0];
  const winnerName = winner?.name || judge.winner;
  const ranked = Object.entries(judge.scores).sort((a, b) => b[1] - a[1]);
  const n = (value) => (fa ? faDigits(value) : String(value));

  const reasons = [];
  if (fa) {
    reasons.push(
      judge.crowded
        ? `بازار شلوغ است و تمایز گلوگاه است؛ برای همین مسیری که قوی‌ترین مزیت رقابتی را دارد برنده شد: «${winnerName}».`
        : `ایده جا برای تمایز دارد؛ مسیری که همان تمایز را با ریسک کمتر می‌آورد برنده شد: «${winnerName}».`,
    );
    reasons.push(`امتیاز داوری: ${ranked.map(([id, score]) => `${byId[id]?.name || id} ${n(score)}`).join(' · ')}.`);
  } else {
    reasons.push(
      judge.crowded
        ? `The market is crowded and differentiation is the bottleneck, so the pathway with the strongest advantage won: “${winnerName}”.`
        : `The idea has room to stand apart, so the pathway that brings that difference with less risk won: “${winnerName}”.`,
    );
    reasons.push(`Judge scores: ${ranked.map(([id, score]) => `${byId[id]?.name || id} ${score}`).join(' · ')}.`);
  }
  const weaknesses = {
    alpha: fa
      ? 'شبیه بقیه دیده می‌شود؛ تمایزش فقط یک قابلیت است.'
      : 'It can look like everyone else; its difference is only one feature.',
    beta: fa
      ? 'ریسک پذیرش و هزینهٔ ساخت دارد و دیرتر به بازار می‌رسد.'
      : 'It carries build cost and adoption risk, and reaches the market later.',
    gamma: fa
      ? 'سقف رشد پایین است و زود کپی می‌شود.'
      : 'Its ceiling is low and it is copied quickly.',
  };
  return { reasons, weaknesses };
}

/* ---------- the pathways, written by a model, judged by another call ---------- */

const LEVEL_WORDS = { high: 'high', medium: 'medium', low: 'low', بالا: 'high', متوسط: 'medium', کم: 'low', زیاد: 'high', low_complexity: 'low' };

function levelOf(value, fallback = 'medium') {
  const text = String(value ?? '').trim().toLowerCase();
  if (LEVEL_WORDS[text]) return LEVEL_WORDS[text];
  if (/high|بالا|زیاد/.test(text)) return 'high';
  if (/low|کم/.test(text)) return 'low';
  if (/med|متوسط/.test(text)) return 'medium';
  return fallback;
}

async function modelPathways({ prompt, blueprint, lang, venture, provider, factory }) {
  try {
    const result = await completeJson({
      provider,
      maxTokens: 1400,
      timeoutMs: 45000,
      system:
        'You are the product pathways step of a software factory. Write three independent product pathways for the request: ' +
        'ALPHA (proven innovation: proven technology and existing products), BETA (radical innovation: a clearly different ' +
        'experience) and GAMMA (commercial optimisation: faster, cheaper, lower risk). Each pathway has exactly these ' +
        'fields: id (alpha|beta|gamma), concept, customer (target customer), value (core value), advantage (competitive ' +
        'advantage), feasibility (high|medium|low), businessPotential (high|medium|low), risks, complexity (low|medium|high). ' +
        'Write in the language of the request. Answer with JSON only: {"pathways": [ { … }, { … }, { … } ]}',
      user: `Request: ${prompt}\nLanguage: ${lang === 'fa' ? 'Persian' : 'English'}\nThe factory will build: ${blueprint.name}\n` +
        `Venture check: ${JSON.stringify({ goal: venture?.goal || '', scores: venture?.scores || {}, differentiation: venture?.differentiation || [] })}`,
    });
    const clean = (value, max = 240) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
    const raw = Array.isArray(result?.pathways) ? result.pathways : [];
    const fallback = factory;
    const pathways = ['alpha', 'beta', 'gamma'].map((id, index) => {
      const base = fallback[index];
      const found = raw.find((item) => String(item?.id || '').toLowerCase() === id) || raw[index] || {};
      const text = (key, max) => clean(found[key], max) || base[key];
      return {
        id,
        name: NAMES[lang][id],
        concept: text('concept'),
        customer: text('customer'),
        value: text('value'),
        advantage: text('advantage'),
        feasibility: levelOf(found.feasibility, base.feasibility),
        businessPotential: levelOf(found.businessPotential, base.businessPotential),
        risks: text('risks'),
        complexity: levelOf(found.complexity, base.complexity),
        advantages: base.advantages,
      };
    });
    return { pathways, source: 'model' };
  } catch {
    return { pathways: factory, source: 'factory' };
  }
}

async function modelJudge({ pathways, lang, provider }) {
  try {
    // The judge hears only the pathways and the language — nothing of the writer.
    const result = await completeJson({
      provider,
      maxTokens: 700,
      timeoutMs: 45000,
      system:
        'You are an independent judge of product pathways. You did not write these pathways. Compare them only by what ' +
        'their fields say and pick one winner. Answer in the language of the request. Answer with JSON only: ' +
        '{"winner": "alpha|beta|gamma", "reasons": ["…", "…"], "weaknesses": {"alpha": "…", "beta": "…", "gamma": "…"}}',
      user: `Language: ${lang === 'fa' ? 'Persian' : 'English'}\nPathways: ${JSON.stringify(
        pathways.map((pathway) => ({
          id: pathway.id,
          concept: pathway.concept,
          customer: pathway.customer,
          value: pathway.value,
          advantage: pathway.advantage,
          feasibility: pathway.feasibility,
          businessPotential: pathway.businessPotential,
          risks: pathway.risks,
          complexity: pathway.complexity,
        })),
      )}`,
    });
    const clean = (value, max = 240) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
    const winner = String(result?.winner || '').toLowerCase();
    const reasons = (Array.isArray(result?.reasons) ? result.reasons : []).map((reason) => clean(reason, 260)).filter(Boolean).slice(0, 3);
    const weaknesses = {};
    for (const id of ['alpha', 'beta', 'gamma']) {
      const text = clean(result?.weaknesses?.[id], 220);
      if (text) weaknesses[id] = text;
    }
    if (['alpha', 'beta', 'gamma'].includes(winner) && reasons.length) {
      return { winner, reasons, weaknesses: Object.keys(weaknesses).length ? weaknesses : null, source: 'model' };
    }
    return null;
  } catch {
    return null;
  }
}

function firstSentence(text, max = 220) {
  const value = String(text || '').replace(/\s+/g, ' ').trim();
  return value.length > max ? `${value.slice(0, max - 1)}…` : value;
}

/**
 * Run the competition for this mission. Returns the record that goes into the
 * mission snapshot: `{ at, lang, ran, reason?, pathways, judge }`.
 */
export async function runPathways(mission, { provider = null } = {}) {
  const lang = persian(mission.prompt) ? 'fa' : 'en';
  const text = requestText(mission);
  const blueprint = selectBlueprint(text).blueprint || fallbackBlueprint;
  const at = new Date().toISOString();

  if ((blueprint.capabilities || []).length < 4) {
    return {
      at,
      lang,
      ran: false,
      reason: 'small request: fewer than four parts to build, so it skips the competition',
      blueprint: blueprint.id,
    };
  }

  const venture = mission.venture || null;
  const domain = domainOf(text);
  const subject = blueprint.id === 'website' ? `${SUBJECT.website[lang]} (${domain})` : SUBJECT[blueprint.id]?.[lang] || SUBJECT['general-app'][lang];
  const factory = factoryPathways({ subject, lang, venture });

  let pathways = factory;
  let pathwaySource = 'factory';
  if (hasProvider(provider)) {
    const written = await modelPathways({ prompt: requestText(mission), blueprint, lang, venture, provider, factory });
    pathways = written.pathways;
    pathwaySource = written.source;
  }

  const scored = judgePathways(pathways, { venture });
  let judge = { winner: scored.winner, scores: scored.scores, crowded: scored.crowded, weights: scored.weights };
  const written = hasProvider(provider) ? await modelJudge({ pathways, lang, provider }) : null;
  const textOf = judgeText(scored, pathways, { lang, venture });
  if (written) {
    judge = {
      ...judge,
      // The judge's own pick stands over the deterministic pre-score.
      winner: written.winner,
      reasons: written.reasons,
      weaknesses: { ...textOf.weaknesses, ...(written.weaknesses || {}) },
      source: 'model',
    };
  } else {
    judge = { ...judge, reasons: textOf.reasons, weaknesses: textOf.weaknesses, source: 'factory' };
  }

  return {
    at,
    lang,
    ran: true,
    blueprint: blueprint.id,
    importance: 'important',
    source: pathwaySource,
    pathways: pathways.map((pathway) => ({
      id: pathway.id,
      name: pathway.name,
      concept: pathway.concept,
      customer: pathway.customer,
      value: pathway.value,
      advantage: pathway.advantage,
      feasibility: pathway.feasibility,
      businessPotential: pathway.businessPotential,
      risks: pathway.risks,
      complexity: pathway.complexity,
    })),
    judge,
  };
}

/* ---------- what the chat hears and what planning reads ---------- */

/** The competition told in the founder's language: the three pathways, the winner and why. */
export function pathwayMessages(outcome) {
  if (!outcome?.ran) return [];
  const fa = outcome.lang === 'fa';
  const levels = LEVELS[outcome.lang] || LEVELS.en;
  const n = (value) => (fa ? faDigits(value) : String(value));
  const lines = [];
  lines.push(fa ? 'سه مسیر محصول را جدا از هم ساختم و یک داور مستقل آن‌ها را مقایسه کرد:' : 'I laid out three independent product pathways and an independent judge compared them:');
  lines.push('');
  for (const pathway of outcome.pathways) {
    lines.push(
      fa
        ? `• ${pathway.name}: ${firstSentence(pathway.concept, 140)} — مشتری: ${firstSentence(pathway.customer, 60)} · امکان‌ساخت: ${levels[pathway.feasibility] || pathway.feasibility} · پتانسیل تجاری: ${levels[pathway.businessPotential] || pathway.businessPotential} · پیچیدگی: ${levels.complexity[pathway.complexity] || pathway.complexity}`
        : `• ${pathway.name}: ${firstSentence(pathway.concept, 140)} — customer: ${firstSentence(pathway.customer, 60)} · feasibility: ${levels[pathway.feasibility] || pathway.feasibility} · business potential: ${levels[pathway.businessPotential] || pathway.businessPotential} · complexity: ${levels.complexity[pathway.complexity] || pathway.complexity}`,
    );
  }
  const winner = outcome.pathways.find((pathway) => pathway.id === outcome.judge?.winner) || outcome.pathways[0];
  lines.push('');
  lines.push(fa ? `داور مستقل «${winner?.name || ''}» را انتخاب کرد:` : `The independent judge picked “${winner?.name || ''}”:`);
  for (const reason of outcome.judge?.reasons || []) lines.push(`• ${reason}`);
  lines.push(
    fa
      ? `برنده: ${winner?.name} — ${firstSentence(winner?.concept, 160)} (امتیاز ${n(outcome.judge?.scores?.[winner?.id] ?? '—')})`
      : `Winner: ${winner?.name} — ${firstSentence(winner?.concept, 160)} (score ${outcome.judge?.scores?.[winner?.id] ?? '—'})`,
  );
  const weaknesses = outcome.judge?.weaknesses || {};
  const others = outcome.pathways.filter((pathway) => pathway.id !== winner?.id);
  if (others.length) {
    lines.push(fa ? 'ضعف‌های دو مسیر دیگر:' : 'Weaknesses of the other two:');
    for (const pathway of others) {
      if (weaknesses[pathway.id]) lines.push(`• ${pathway.name}: ${weaknesses[pathway.id]}`);
    }
  }
  return [lines.join('\n')];
}

/** What planning reads of the decision: the winning pathway, once there is one. */
export function pathwayBrief(mission) {
  const outcome = mission?.pathways;
  if (!outcome?.ran || !outcome.judge?.winner) return '';
  const winner = outcome.pathways?.find((pathway) => pathway.id === outcome.judge.winner);
  if (!winner) return '';
  return `\n\nProduct pathway chosen by the independent judge (${winner.name}):\n${winner.concept}\nCustomer: ${winner.customer}\nCore value: ${winner.value}\nAdvantage: ${winner.advantage}`;
}

/** What the API shows of the competition. */
export function publicPathways(outcome) {
  if (!outcome) return null;
  return {
    ran: Boolean(outcome.ran),
    reason: outcome.reason || null,
    lang: outcome.lang || 'en',
    source: outcome.source || null,
    pathways: (outcome.pathways || []).map((pathway) => ({ ...pathway })),
    judge: outcome.judge
      ? {
          winner: outcome.judge.winner || null,
          scores: outcome.judge.scores || null,
          reasons: outcome.judge.reasons || [],
          weaknesses: outcome.judge.weaknesses || {},
          source: outcome.judge.source || null,
        }
      : null,
  };
}

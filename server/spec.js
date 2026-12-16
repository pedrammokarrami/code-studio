import { fallbackBlueprint, selectBlueprint } from './blueprints/index.js';
import { domainOf } from './blueprints/website/index.js';
import { approvalWords, goalFor } from './venture.js';

/**
 * The product specification.
 *
 * Before anything is planned, the decision (the venture judgement, the founder's
 * answers, the winning pathway) becomes a written specification the build
 * actually reads: vision, requirements, a persona, user journeys, core features,
 * non-functional and UX requirements, technical architecture, data model, API
 * contracts, security requirements and testable acceptance criteria. It is added
 * to the mission (`mission.spec`), summarised in the chat once, put into the
 * planning brief and put into the mission report. No parallel build path: the
 * same blueprint planner still turns the plan into tasks.
 */

function persian(text) {
  return /[\u0600-\u06FF]/.test(String(text || ''));
}

export function requestTextOf(mission) {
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

const SUBJECT = {
  website: { fa: 'سایت', en: 'website' },
  taskflow: { fa: 'برنامهٔ مدیریت کار', en: 'team task-management app' },
  fitness: { fa: 'دفتر تمرین', en: 'training log' },
  'general-app': { fa: 'برنامهٔ ثبت و پیگیری', en: 'records app' },
  'site-audit': { fa: 'ابزار بررسی سایت', en: 'site-audit tool' },
};

const DOMAIN_CUSTOMER = {
  shop: { fa: 'خریدار آنلاین', en: 'online shopper' },
  cafe: { fa: 'مشتری کافه', en: 'cafe customer' },
  restaurant: { fa: 'مشتری رستوران', en: 'restaurant guest' },
  realestate: { fa: 'خریدار یا مستأجر خانه', en: 'home buyer or renter' },
  sports: { fa: 'ورزشکار باشگاهی', en: 'club member' },
  studio: { fa: 'کارفرمای پروژه', en: 'project client' },
  betting: { fa: 'کاربر علاقه‌مند به پیش‌بینی', en: 'prediction reader' },
  movies: { fa: 'بینندهٔ فیلم', en: 'film viewer' },
  generic: { fa: 'بازدیدکنندهٔ سایت', en: 'site visitor' },
};

function durationWords(count, lang) {
  if (lang === 'fa') return count <= 3 ? 'کوتاه' : count <= 6 ? 'متوسط' : 'چند مرحله‌ای';
  return count <= 3 ? 'short' : count <= 6 ? 'medium' : 'multi-step';
}

/** The specification of this mission, written in the founder's language. */
export function specFor(mission) {
  const lang = persian(mission?.prompt) ? 'fa' : 'en';
  const text = requestTextOf(mission);
  const blueprint = selectBlueprint(text).blueprint || fallbackBlueprint;
  const domain = domainOf(text);
  const fa = lang === 'fa';
  const subject = SUBJECT[blueprint.id]?.[lang] || SUBJECT['general-app'][lang];
  const capabilities = blueprint.capabilities || [];
  const venture = mission?.venture || null;
  const pathway = mission?.pathways?.ran
    ? (mission.pathways.pathways || []).find((item) => item.id === mission.pathways.judge?.winner)
    : null;

  // What the venture said before the founder named the business is not the
  // vision any more: once the answer names it, the goal for it is written here.
  const stated = venture?.facts?.unspecified ? '' : venture?.goal;
  const vision =
    (fa ? pathway?.concept || stated : pathway?.concept || stated) ||
    goalFor(blueprint, domain, lang) ||
    (fa
      ? `یک ${subject} که نیاز اصلی درخواست را برطرف کند و روی هر صفحه‌ای درست کار کند.`
      : `A ${subject} that answers the core of the request and works on every screen.`);

  const persona = {
    name: fa
      ? `کاربر ${venture?.site?.label || DOMAIN_CUSTOMER[domain]?.fa || 'اصلی'}`
      : `The ${venture?.site?.label || DOMAIN_CUSTOMER[domain]?.en || 'main user'}`,
    goal: fa
      ? `در کمتر از یک دقیقه ${blueprint.id === 'website' ? 'چیزی که لازم دارد را ببیند و سفارش یا تماس بگیرد' : 'کارش را ثبت کند و وضعیتش را ببیند'}.`
      : `Get what they came for in under a minute — see it, use it and finish the task.`,
    pain: fa
      ? 'صفحه‌های شلوغ، دکمه‌های گنگ و فرم‌های طولانی.'
      : 'Cluttered pages, vague buttons and long forms.',
  };

  const journeys = fa
    ? [
        `۱. وارد صفحهٔ اصلی می‌شود و در یک نگاه می‌فهمد اینجا چه چیزی ارائه می‌شود.`,
        `۲. ${blueprint.id === 'website' ? 'از میان موارد، یکی را انتخاب می‌کند و به سبد یا فرم تماس اضافه می‌کند.' : 'وارد می‌شود، مورد تازه می‌سازد و وضعیت آن را می‌بیند.'}`,
        '۳. کارش را تمام می‌کند و بازخورد روشن می‌گیرد.',
      ]
    : [
        '1. Lands on the home page and sees in one glance what is offered here.',
        `2. ${blueprint.id === 'website' ? 'Picks one of the items and adds it to the cart or reaches the contact.' : 'Signs in, creates a record and sees its status.'}`,
        '3. Finishes the task and gets a clear confirmation.',
      ];

  const features = capabilities.map((capability) => ({
    id: capability.id,
    title: capability.title,
    objective: capability.objective,
    acceptance: capability.acceptance || [],
  }));

  const nonFunctional = fa
    ? [
        'بارگذاری سریع روی موبایل؛ بدون وابستگی سنگین در زمان اجرا.',
        'کار کردن در نمای روشن و تیره و راست‌به‌چپ وقتی زبان فارسی است.',
        'دسترس‌پذیری: زبان صفحه، عنوان، برچسب دکمه‌ها و کنتراست خوانا.',
        'پایداری: داده‌ها با نوشتن اتمی ذخیره شوند و بعد از راه‌اندازی دوباره از دست نروند.',
      ]
    : [
        'Fast on a phone; no heavy runtime dependency.',
        'Works in light and dark appearance and right-to-left when the language is Persian.',
        'Accessibility: page language, title, labelled buttons and readable contrast.',
        'Durability: data saved atomically and still there after a restart.',
      ];

  const ux = fa
    ? [
        'هر صفحه یک هدف روشن دارد؛ دکمهٔ اصلی در هر بخش یکی است.',
        'بازخورد هر عمل (افزودن، ذخیره، خطا) دیده می‌شود.',
        'متن‌ها کوتاه و به زبان خودِ مخاطب نوشته می‌شوند.',
      ]
    : [
        'Every screen has one clear purpose and one main action.',
        'Every action (add, save, error) gives visible feedback.',
        'Copy is short and in the customer’s own words.',
      ];

  const apiContracts = [];
  for (const capability of capabilities) {
    for (const line of capability.acceptance || []) {
      if (/\/api\/|GET \/|POST \/|PUT \/|DELETE \//.test(line)) apiContracts.push(`${capability.id}: ${line}`);
    }
  }
  if (!apiContracts.length) apiContracts.push(fa ? 'قرارداد API جداگانه‌ای لازم نیست؛ رابط کاربری روی همان سرور سرو می‌شود.' : 'No separate API contract; the interface is served by the same server.');

  const security = fa
    ? [
        'کلیدها و رمزها فقط سمت سرور می‌مانند و در لاگ چاپ نمی‌شوند.',
        'ورودی‌ها اعتبارسنجی می‌شوند و مسیرها از پوشهٔ پروژه بیرون نمی‌روند.',
        'مجوز وابستگی‌های بازبینی‌شده بررسی می‌شود؛ وابستگی کپی‌لفت وارد نمی‌شود.',
        'هیچ انتشار یا اقدام بیرونی بدون تأیید بنیانگذار انجام نمی‌شود.',
      ]
    : [
        'Keys and passwords stay server-side and are never logged.',
        'Inputs are validated and paths stay inside the project folder.',
        'Licences of reused parts are checked; no copyleft dependency slips in.',
        'Nothing is published or sent outside without the founder’s approval.',
      ];

  const acceptance = capabilities.flatMap((capability) => capability.acceptance || []);

  return {
    at: new Date().toISOString(),
    lang,
    blueprint: blueprint.id,
    domain,
    vision,
    requirements: capabilities.map((capability) => `${capability.title} — ${capability.objective}`),
    persona,
    journeys,
    features,
    nonFunctional,
    ux,
    architecture: {
      blueprint: blueprint.name,
      runtime: blueprint.stack?.runtime || 'Node.js 22',
      dependencies: blueprint.stack?.dependencies || [],
      database: blueprint.stack?.database || 'n/a',
      tests: blueprint.stack?.tests || 'node:test',
      ui: blueprint.stack?.ui || 'single-page HTML/CSS/JS',
      modules: capabilities.map((capability) => capability.module).filter((module, index, all) => all.indexOf(module) === index),
      size: durationWords(capabilities.length, lang),
    },
    dataModel: fa
      ? `${blueprint.stack?.database || 'JSON'} — یک رکورد برای هر موردی که درخواست خواسته، با فیلدهای لازم برای نمایش و پیگیری.`
      : `${blueprint.stack?.database || 'JSON'} — one record per item the request names, with the fields the screens read and update.`,
    apiContracts,
    security,
    acceptance,
  };
}

/** What planning reads of the specification: the vision, the persona and the criteria. */
export function specBrief(mission) {
  const spec = mission?.spec;
  if (!spec) return '';
  const lines = [
    'Product specification:',
    `Vision: ${spec.vision}`,
    `Persona: ${spec.persona?.name} — ${spec.persona?.goal}`,
    `Core features: ${(spec.features || []).map((feature) => feature.title).join('; ')}`,
    `Acceptance criteria: ${(spec.acceptance || []).length} testable criteria`,
  ];
  return `\n\n${lines.join('\n')}`;
}

/** The one chat line that says the specification was written, in the founder's language. */
export function specMessage(spec) {
  if (!spec) return '';
  const fa = spec.lang === 'fa';
  return fa
    ? `مشخصات محصول را نوشتم: ${spec.vision} — ${spec.features.length} قابلیت، ${spec.acceptance.length} معیار پذیرش آزمون‌پذیر، برای «${spec.persona.name}».`
    : `I wrote the product specification: ${spec.vision} — ${spec.features.length} features, ${spec.acceptance.length} testable acceptance criteria, for ${spec.persona.name}.`;
}

/** What the API shows of the specification. */
export function publicSpec(spec) {
  if (!spec) return null;
  return {
    lang: spec.lang,
    vision: spec.vision,
    persona: spec.persona,
    features: (spec.features || []).map((feature) => feature.title),
    acceptanceCount: (spec.acceptance || []).length,
    requirements: spec.requirements || [],
  };
}

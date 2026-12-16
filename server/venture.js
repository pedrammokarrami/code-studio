import { completeJson, hasProvider } from './agents/llm.js';
import { fallbackBlueprint, selectBlueprint } from './blueprints/index.js';
import { domainOf, readSite } from './blueprints/website/index.js';

/**
 * The Venture Brain.
 *
 * Before anything is planned it reads the founder's request, says what the real
 * goal is, researches the market and the competitors over real public sources
 * (GitHub, npm, Hacker News, Wikipedia), scores the opportunity with the basis
 * of every score kept as evidence, names ways to differentiate, and pushes back
 * with reasons when the idea is weak.
 *
 * It never changes the founder's vision on its own: when the idea is weak it
 * proposes a differentiated direction and waits for the founder to accept it or
 * keep the original idea. Every decision is kept in the mission snapshot
 * (`mission.venture`) and every word it says in the chat is in the founder's
 * language.
 */

function persian(text) {
  return /[\u0600-\u06FF]/.test(String(text || ''));
}

function faDigits(value) {
  return String(value).replace(/[0-9]/g, (digit) => '۰۱۲۳۴۵۶۷۸۹'[Number(digit)]);
}

function clamp(value, min = 0, max = 100) {
  return Math.max(min, Math.min(max, Math.round(value)));
}

/* ---------- what the request is about ---------- */

const STOP = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'will', 'your', 'you', 'are',
  'build', 'make', 'create', 'please', 'want', 'need', 'our', 'app', 'application', 'site',
  'website', 'web', 'page', 'landing', 'small', 'new', 'www', 'com',
]);

const DOMAIN_TERMS = {
  shop: 'online shop store',
  cafe: 'coffee shop menu',
  restaurant: 'restaurant menu food',
  realestate: 'real estate property listings',
  sports: 'gym fitness club',
  studio: 'design studio agency',
  betting: 'betting tips predictions',
  movies: 'movie streaming films',
  generic: 'landing page business website',
};

const BLUEPRINT_TERMS = {
  taskflow: 'task management app project tracker',
  fitness: 'workout log fitness tracker',
  'general-app': 'productivity tracker app',
  'site-audit': 'website audit tool',
};

// Words that ask for a business itself, and words that name software the factory
// builds. “Start me a business” names no product: nothing is invented for it.
const BUSINESS_WORDS = /(بیزینس|بیزنس|کسب\s?و\s?کار|کسبوکار|business|startup|start-up|راه\s?انداز|venture)/i;
const PRODUCT_WORDS =
  /(برنامه|اپ(?:لیکیشن)?|سایت|وب(?:سایت)?|سامانه|سرویس|پلتفرم|ابزار|داشبورد|پنل|فروشگاه|کافه|رستوران|باشگاه|استودیو|فیلم|سریال|بازی|app|application|site|website|platform|service|tool|dashboard|panel|shop|store|cafe|restaurant|studio|movie|film|game|tracker|log)/i;

/**
 * A request that asks to start a business and names no software to build:
 * the founder has not said yet which business, so nothing can be planned.
 */
export function asksForBusiness(prompt = '') {
  const text = String(prompt || '');
  if (!BUSINESS_WORDS.test(text)) return false;
  if (PRODUCT_WORDS.test(text)) return false;
  return !selectBlueprint(text).blueprint;
}

/** What is said when the founder has not named the business yet. */
const UNSPECIFIED_GOAL = {
  fa: (prompt) => `خواستهٔ تو «${prompt}» است؛ ولی نگفتی چه کسب‌وکاری و چه چیزی باید ساخته شود.`,
  en: (prompt) => `You asked to “${prompt}”; but you have not said which business or what should be built.`,
};

/** English search terms for the evidence sources, whatever language the request is in. */
export function searchTerms(prompt = '', blueprint = null) {
  const words = String(prompt || '')
    .toLowerCase()
    .match(/[a-z][a-z0-9-]{2,}/g) || [];
  const terms = words.filter((word) => !STOP.has(word));
  const bp = blueprint?.id || 'general-app';
  if (bp === 'website') terms.unshift(DOMAIN_TERMS[domainOf(prompt)] || DOMAIN_TERMS.generic);
  else terms.unshift(BLUEPRINT_TERMS[bp] || BLUEPRINT_TERMS['general-app']);
  const unique = [...new Set(terms.join(' ').split(/\s+/).filter(Boolean))];
  return unique.slice(0, 5).join(' ');
}

/* ---------- real sources ---------- */

async function fetchJson(url, { timeoutMs = 6500, headers = {} } = {}) {
  const response = await fetch(url, {
    headers: { accept: 'application/json', 'user-agent': 'code-studio-venture', ...headers },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.json();
}

/**
 * Ask the public sources what already exists for this request. Every source is
 * kept as it answered — count, top items and links — and a source that could
 * not be reached is recorded as failed, never filled in.
 */
export async function gatherEvidence(query, { githubToken = '', offline = false, timeoutMs = 6500 } = {}) {
  const sources = [];
  if (offline) return { query, offline: true, sources };
  const q = encodeURIComponent(query || '');
  const tasks = [
    {
      id: 'github',
      label: 'GitHub',
      run: async () => {
        const headers = githubToken ? { authorization: `Bearer ${githubToken}` } : {};
        const data = await fetchJson(`https://api.github.com/search/repositories?q=${q}&sort=stars&order=desc&per_page=5`, {
          timeoutMs,
          headers,
        });
        const items = (data.items || []).map((item) => ({
          name: item.full_name,
          url: item.html_url,
          stars: item.stargazers_count || 0,
          description: String(item.description || '').slice(0, 160),
          pushedAt: item.pushed_at || null,
          license: item.license?.spdx_id || null,
        }));
        return { total: Number(data.total_count) || items.length, items };
      },
    },
    {
      id: 'npm',
      label: 'npm',
      run: async () => {
        const data = await fetchJson(`https://registry.npmjs.org/-/v1/search?text=${q}&size=5`, { timeoutMs });
        const items = (data.objects || []).map((entry) => ({
          name: entry.package?.name || '',
          url: entry.package?.links?.npm || entry.package?.links?.repository || '',
          description: String(entry.package?.description || '').slice(0, 160),
          date: entry.package?.date || null,
        }));
        return { total: Number(data.total) || items.length, items };
      },
    },
    {
      id: 'hackernews',
      label: 'Hacker News',
      run: async () => {
        const data = await fetchJson(`https://hn.algolia.com/api/v1/search?query=${q}&tags=story&hitsPerPage=5`, { timeoutMs });
        const items = (data.hits || []).map((hit) => ({
          title: String(hit.title || '').slice(0, 140),
          points: Number(hit.points) || 0,
          comments: Number(hit.num_comments) || 0,
          url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
        }));
        return { total: Number(data.nbHits) || items.length, items };
      },
    },
    {
      id: 'wikipedia',
      label: 'Wikipedia',
      run: async () => {
        const data = await fetchJson(
          `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${q}&format=json&srlimit=2&origin=*`,
          { timeoutMs },
        );
        const first = (data.query?.search || [])[0];
        if (!first) return { total: 0, items: [] };
        let extract = '';
        try {
          const summary = await fetchJson(
            `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(String(first.title).replace(/ /g, '_'))}`,
            { timeoutMs },
          );
          extract = String(summary.extract || '').slice(0, 300);
        } catch {
          extract = '';
        }
        return {
          total: (data.query?.search || []).length,
          items: [{ name: first.title, url: `https://en.wikipedia.org/wiki/${encodeURIComponent(String(first.title).replace(/ /g, '_'))}`, extract }],
        };
      },
    },
  ];
  const settled = await Promise.allSettled(tasks.map((task) => task.run()));
  settled.forEach((result, index) => {
    const { id, label } = tasks[index];
    if (result.status === 'fulfilled') sources.push({ id, label, ok: true, total: result.value.total, items: result.value.items });
    else sources.push({ id, label, ok: false, error: String(result.reason?.message || result.reason), total: 0, items: [] });
  });
  return { query, offline: false, sources };
}

/* ---------- the score, with its basis ---------- */

function sourceOf(evidence, id) {
  return (evidence?.sources || []).find((source) => source.id === id) || null;
}

/**
 * Score the opportunity from the evidence that came back. Nothing here is a
 * random number: each score is a function of the counts and items in `facts`,
 * and the message shows that basis next to the number.
 */
export function scoreOpportunity({ prompt = '', blueprint = null, evidence = { sources: [] }, site = null } = {}) {
  const domain = domainOf(prompt);
  const gh = sourceOf(evidence, 'github');
  const npm = sourceOf(evidence, 'npm');
  const hn = sourceOf(evidence, 'hackernews');
  const wiki = sourceOf(evidence, 'wikipedia');

  const ghItems = gh?.ok ? gh.items || [] : [];
  const ghTotal = gh?.ok ? gh.total : null;
  const npmItems = npm?.ok ? npm.items || [] : [];
  const npmTotal = npm?.ok ? npm.total : null;
  const hnItems = hn?.ok ? hn.items || [] : [];
  const hnThreads = hn?.ok ? hn.total : null;
  const hnPoints = hnItems.reduce((sum, item) => sum + (item.points || 0) + (item.comments || 0) * 2, 0);
  const wikiItem = wiki?.ok ? (wiki.items || [])[0] || null : null;

  const tasks = (blueprint?.capabilities || []).length || 3;
  const text = String(prompt || '');
  // “Generic” is about the idea, not the website domain: an application blueprint
  // (task tracking, workout log) is a concrete product, and its prompt has no
  // website domain to match.
  const genericWords = /(معمولی|معمول|ساده|همه چیز|همه‌چیز|generic|ordinary|basic|simple)/i.test(text);
  const appBlueprint = Boolean(blueprint) && !['website', 'general-app'].includes(blueprint.id);
  // A business the model read from the request is a named subject, not a “generic site”.
  const namedSubject = Boolean(site && (site.label || site.id));
  const generic = genericWords || (!appBlueprint && !namedSubject && (domain === 'generic' || !blueprint || blueprint.id === 'general-app'));
  const niche = /(تخصصی|خاص|فقط|ویژه|niche|only|special)/i.test(text);

  const searchWorked = Boolean(gh?.ok || npm?.ok || hn?.ok || wiki?.ok);

  const value = clamp(
    20 + (searchWorked ? 6 : 0) + Math.min(hnPoints, 260) * 0.2 + (wikiItem ? 22 : 0) + Math.min(hnItems.length, 4) * 5,
  );
  const market = clamp(
    24 + (wikiItem ? 26 : 0) + Math.min(ghTotal || 0, 60) * 0.8 + Math.min(npmTotal || 0, 80) * 0.35 + Math.min(hnThreads || 0, 40) * 0.3,
  );
  const topStars = ghItems[0]?.stars || 0;
  const competition = clamp(
    96 -
      Math.min(ghTotal || 0, 24) * 3 -
      (topStars > 1000 ? 22 : topStars > 200 ? 12 : topStars > 30 ? 6 : 0) -
      (npmTotal > 60 ? 10 : (npmTotal || 0) > 15 ? 5 : 0),
  );
  const differentiation = clamp((generic ? 24 : 58) + (niche ? 16 : 0) - (competition < 35 ? 12 : 0));
  const feasibility = clamp(72 + (blueprint && blueprint.id !== 'general-app' ? 16 : 0) + (tasks <= 3 ? 6 : 0));
  const cost = clamp(96 - tasks * 4);
  const time = clamp(96 - tasks * 5);
  const overall = clamp(
    value * 0.2 +
      market * 0.2 +
      competition * 0.15 +
      differentiation * 0.2 +
      feasibility * 0.1 +
      cost * 0.075 +
      time * 0.075,
  );
  const verdict = overall >= 70 ? 'strong' : overall >= 48 ? 'promising' : 'weak';

  return {
    domain,
    scores: { value, market, competition, differentiation, feasibility, cost, time, overall },
    verdict,
    facts: {
      generic,
      niche,
      tasks,
      blueprint: blueprint?.id || null,
      github: gh?.ok ? { total: ghTotal, top: ghItems[0] || null, items: ghItems.slice(0, 3) } : null,
      npm: npm?.ok ? { total: npmTotal, top: npmItems[0] || null, items: npmItems.slice(0, 3) } : null,
      hackernews: hn?.ok ? { total: hnThreads, points: hnPoints, top: hnItems[0] || null, items: hnItems.slice(0, 3) } : null,
      wikipedia: wiki?.ok ? { title: wikiItem?.name || null, url: wikiItem?.url || null } : null,
    },
  };
}

/* ---------- the goal, the ways to differentiate, the pushback ---------- */

const DOMAIN_LABELS = {
  shop: { fa: 'فروش آنلاین', en: 'an online shop' },
  cafe: { fa: 'کافه', en: 'a cafe' },
  restaurant: { fa: 'رستوران', en: 'a restaurant' },
  realestate: { fa: 'مشاور املاک', en: 'a real-estate agency' },
  sports: { fa: 'باشگاه ورزشی', en: 'a sports club' },
  studio: { fa: 'استودیو', en: 'a studio' },
  betting: { fa: 'پیش‌بینی ورزشی', en: 'a betting tips page' },
  movies: { fa: 'فیلم و سریال', en: 'a film page' },
  generic: { fa: 'معرفی کار', en: 'a business' },
};

const GOALS = {
  website: {
    fa: (domain) => `یک سایت برای ${DOMAIN_LABELS[domain].fa}: صفحه‌ای روشن که مشتری از آن ببیند چه چیزی داری، چقدر قیمت دارد و چطور سفارش یا تماس بگیرد.`,
    en: (domain) => `A website for ${DOMAIN_LABELS[domain].en}: one clear page where a customer sees what you offer, what it costs and how to order or get in touch.`,
  },
  taskflow: {
    fa: () => 'یک برنامهٔ مدیریت کار که مدیر و اعضای تیم در آن پروژه‌ها، کارها، مسئول هر کار و وضعیتشان را ببینند و کارها را پیگیری کنند.',
    en: () => 'A task-management application where the manager and the team see projects, tasks, who owns each one and its status, and follow the work to done.',
  },
  fitness: {
    fa: () => 'یک دفتر تمرین که هر جلسهٔ ورزشی را ثبت کند و پیشرفت هفته‌به‌هفته را نشان بدهد.',
    en: () => 'A training log that records each workout and shows progress week by week.',
  },
  'general-app': {
    fa: () => 'یک برنامهٔ ساده برای ثبت و پیگیری اطلاعات کاری روزمره در یک جا.',
    en: () => 'A simple application to record and track everyday working information in one place.',
  },
  'site-audit': {
    fa: () => 'بررسی یک سایت زنده و گفتن اینکه کدام صفحه یا قابلیت کار نمی‌کند.',
    en: () => 'An audit of a live site that says which page or feature is not working.',
  },
};

const IDEAS = {
  'website:shop': {
    fa: [
      'فقط یک دستهٔ خاص بفروش (مثلاً قهوهٔ تخصصی یا صنایع دستی) با ارسال روز بعد',
      'بستهٔ ماهانهٔ غافلگیرکننده با انتخاب سلیقهٔ مشتری',
      'خرید گروهی برای محله‌ها با تحویل در همان روز',
    ],
    en: [
      'Sell one narrow category well (specialty coffee or handmade goods) with next-day delivery',
      'A monthly surprise box picked by taste',
      'Group buying for neighbourhoods with same-day delivery',
    ],
  },
  'website:cafe': {
    fa: ['یک نوشیدنی امضایی که فقط در همین کافه پیدا می‌شود', 'اشتراک قهوهٔ ماهانه برای مشتری‌های همیشگی', 'منوی فصلی با مواد محلی و معرفی تأمین‌کننده'],
    en: ['One signature drink only this cafe has', 'A monthly coffee subscription for regulars', 'A seasonal menu with local ingredients and the farmer named'],
  },
  'website:restaurant': {
    fa: ['منوی کوتاه روزانه با سه غذای خانگی ثابت', 'سفارش خانوادگی با قیمت شفاف و تحویل گرم', 'داستان آشپزخانه و دستور پخت‌ها روی سایت'],
    en: ['A short daily menu of three fixed home dishes', 'Family orders with clear prices and hot delivery', 'The kitchen’s story and recipes on the site'],
  },
  'website:sports': {
    fa: ['برنامهٔ تمرین آنلاین با پیگیری هفتگی', 'کلاس‌های گروهی با ظرفیت محدود و ثبت‌نام سریع', 'نسخهٔ موبایل برای ثبت تمرین در خود باشگاه'],
    en: ['Online training plans with weekly tracking', 'Small-group classes with fast sign-up', 'A phone-first way to log workouts inside the club'],
  },
  'website:studio': {
    fa: ['نمونه‌کارهای واقعی با نتیجهٔ عددی هر پروژه', 'قیمت شفاف و بسته‌های آماده برای شروع سریع', 'فرم مشاورهٔ پنج‌دقیقه‌ای در خود سایت'],
    en: ['Real case studies with a number for each result', 'Clear prices and ready packages to start fast', 'A five-minute consultation form on the site'],
  },
  'website:realestate': {
    fa: ['فقط یک محله را انتخاب کن و ملک‌های همان محله را کامل بپوشان', 'بازدید آنلاین با ویدیوی هر ملک و متراژ دقیق', 'دفتر حقوقی همراه برای بررسی سند و قرارداد'],
    en: ['Pick one neighbourhood and cover its homes fully', 'A video walk-through and exact sizes for every listing', 'A lawyer beside the buyer for the title and the contract'],
  },
  'website:betting': {
    fa: ['آمار واقعی و کارنامهٔ شفاف پیش‌بینی‌ها', 'تحلیل کوتاه هر مسابقه به زبان ساده', 'هشدار مسئولانه و محدودیت سنی روشن'],
    en: ['Real statistics and a transparent record of predictions', 'A short plain-language note on each match', 'A clear responsible-gambling warning and age limit'],
  },
  'website:movies': {
    fa: ['فهرست شبانه با یک انتخاب برای هر حال‌وهوا', 'یادداشت نویسنده برای هر فیلم به‌جای امتیاز خشک', 'فهرست شخصی تماشا که در مرورگر ذخیره می‌شود'],
    en: ['A nightly list with one pick per mood', 'A human note on each film instead of a bare score', 'A personal watch list saved in the browser'],
  },
  'website:generic': {
    fa: ['یک موضوع مشخص را انتخاب کن و همان را کامل بپوشان', 'یک قابلیت کوچک که رقیب‌ها ندارند', 'نام و لحن مخصوص خودت را روی صفحه بیاور'],
    en: ['Pick one narrow subject and cover it fully', 'One small feature the competitors do not have', 'Put your own name and voice on the page'],
  },
  taskflow: {
    fa: ['یک نمای «امروز» ساده که فقط کارهای امروز هر نفر را نشان بدهد', 'ورود با لینک ایمیل بدون رمز برای تیم‌های کوچک'],
    en: ['A simple “today” view showing only each person’s work for the day', 'Passwordless email-link sign-in for small teams'],
  },
  fitness: {
    fa: ['ثبت تمرین با یک ضربه و نمایش پیشرفت هفته', 'برنامهٔ پیشنهادی سبک برای مبتدی‌ها'],
    en: ['One-tap logging with the week’s progress up front', 'Light suggested plans for beginners'],
  },
  'general-app': {
    fa: ['یک کاربر واقعی و یک مسئلهٔ مشخص را هدف بگیر', 'یک صفحهٔ ساده بدون بخش‌های اضافه'],
    en: ['Target one real user and one clear problem', 'One simple screen with nothing extra'],
  },
  'site-audit': {
    fa: ['گزارش ساده برای صاحب سایت بدون اصطلاح فنی', 'بررسی روزانه و هشدار وقتی صفحه‌ای خراب شد'],
    en: ['A plain report for the site owner with no jargon', 'A daily check with an alert when a page breaks'],
  },
};

export function goalFor(blueprint, domain, lang, label = null) {
  if (label && blueprint?.id === 'website') {
    return lang === 'fa'
      ? `یک سایت برای ${label}: صفحه‌ای روشن که مشتری از آن ببیند چه چیزی داری، چقدر قیمت دارد و چطور سفارش یا تماس بگیرد.`
      : `A website for ${label}: one clear page where a customer sees what you offer, what it costs and how to order or get in touch.`;
  }
  const entry = GOALS[blueprint?.id] || GOALS['general-app'];
  return (entry[lang] || entry.en)(domain);
}

function ideasFor(blueprint, domain, lang) {
  const key = blueprint?.id === 'website' ? `website:${domain}` : blueprint?.id || 'general-app';
  const entry = IDEAS[key] || IDEAS['website:generic'];
  return [...(entry[lang] || entry.en)].slice(0, 3);
}

function pushbackReasons(facts, scores, lang) {
  const reasons = [];
  const fa = lang === 'fa';
  const gh = facts.github;
  const npm = facts.npm;
  if (scores.competition < 48) {
    if (fa) {
      const parts = [];
      if (gh) parts.push(`${faDigits(gh.total)} پروژه در گیت‌هاب`);
      if (npm) parts.push(`${faDigits(npm.total)} بسته در npm`);
      const top = gh?.top ? `، سرآمدش «${gh.top.name}» با ${faDigits(gh.top.stars)} ستاره` : '';
      reasons.push(`بازار شلوغ است: ${parts.join(' و ') || 'چند رقیب جدی'}${top}.`);
    } else {
      const parts = [];
      if (gh) parts.push(`${gh.total} GitHub projects`);
      if (npm) parts.push(`${npm.total} npm packages`);
      const top = gh?.top ? `, led by “${gh.top.name}” with ${gh.top.stars} stars` : '';
      reasons.push(`The market is crowded: ${parts.join(' and ') || 'several serious competitors'}${top}.`);
    }
  }
  if (scores.differentiation < 48) {
    reasons.push(
      fa
        ? facts.generic
          ? 'درخواست هیچ تمایزی با بقیه نگفته؛ همه‌چیز شبیه همان محصول‌های موجود است.'
          : 'درخواست هنوز مشخص نمی‌کند کدام بخش را بهتر از رقبا انجام می‌دهی.'
        : facts.generic
          ? 'The request names no difference from the rest; it reads like the products already out there.'
          : 'The request does not yet say which part you will do better than the competitors.',
    );
  }
  if (scores.value < 45) {
    reasons.push(
      fa
        ? 'سیگنال روشنی از تقاضا در گفت‌وگوهای عمومی پیدا نکردم.'
        : 'I found no clear sign of demand in public discussion.',
    );
  }
  if (!reasons.length) {
    reasons.push(
      fa
        ? 'امتیاز کلی فرصت پایین است؛ با شکل فعلی، شانس دیده‌شدن کم است.'
        : 'The overall opportunity score is low; as it stands it is unlikely to stand out.',
    );
  }
  return reasons;
}

/* ---------- putting the analysis together ---------- */

/**
 * Run the Venture Brain for a request: real sources first, then the scores, the
 * goal, the ways to differentiate and — for a weak idea — the pushback and the
 * approval question. With a model endpoint connected the narrative is written by
 * the model from the evidence; the scores always come from the evidence itself.
 */
export async function reviewVenture(prompt, { provider = null, githubToken = '', offline = false } = {}) {
  const blueprint = selectBlueprint(prompt).blueprint || fallbackBlueprint;
  // A request that names no business to work on has nothing to research yet: no
  // query is invented for it, and the founder is asked what it is first.
  const unspecified = asksForBusiness(prompt);
  // The business the request names, read by the model — any business in the
  // world; the fixed list is only the fallback when no model is connected.
  const site =
    !unspecified && blueprint.id === 'website' && domainOf(prompt) === 'generic' ? await readSite(prompt, { provider }) : null;
  const query = unspecified ? '' : site?.terms || searchTerms(prompt, blueprint);
  const evidence = unspecified ? { query: '', offline: false, sources: [] } : await gatherEvidence(query, { githubToken, offline });
  return analyseVenture({ prompt, blueprint, evidence, provider, site });
}

/** The analysis itself, from evidence already gathered (kept separate so it is testable). */
export async function analyseVenture({
  prompt,
  blueprint = null,
  evidence = { query: '', offline: true, sources: [] },
  provider = null,
  site = null,
}) {
  const lang = persian(prompt) ? 'fa' : 'en';
  const chosen = blueprint || selectBlueprint(prompt).blueprint || fallbackBlueprint;
  const query = evidence?.query || '';
  const scored = scoreOpportunity({ prompt, blueprint: chosen, evidence, site });
  const domain = scored.domain;
  const unspecified = asksForBusiness(prompt);

  let goal = unspecified ? UNSPECIFIED_GOAL[lang](String(prompt || '').trim()) : goalFor(chosen, domain, lang, site?.label || null);
  let differentiation = unspecified ? [] : ideasFor(chosen, domain, lang);
  let source = 'factory';
  let model = null;
  let modelError = null;

  if (hasProvider(provider) && !unspecified) {
    try {
      const evidenceBrief = evidence.sources.map((item) => ({
        source: item.label,
        ok: item.ok,
        total: item.total,
        error: item.error || undefined,
        top: (item.items || []).slice(0, 3),
      }));
      const result = await completeJson({
        provider,
        maxTokens: 900,
        timeoutMs: 45000,
        system:
          'You are the Venture Brain of a software factory. You are given a founder request and the evidence collected ' +
          'from GitHub, npm, Hacker News and Wikipedia. Say the real goal in one paragraph, name two or three concrete ways ' +
          'to differentiate, and if the idea is weak, the reasons and one proposed direction. Use only the evidence given; ' +
          'never invent numbers. Answer in the language of the request. Answer with JSON only: ' +
          '{"goal": "…", "differentiation": ["…", "…"], "reasons": ["…"], "proposal": "…"}',
        user: `Request: ${prompt}\nLanguage: ${lang === 'fa' ? 'Persian' : 'English'}\nThe factory will build: ${chosen.name} — ${chosen.summary}\nScores (from the evidence): ${JSON.stringify(scored.scores)}\nEvidence: ${JSON.stringify(evidenceBrief)}`,
      });
      const clean = (value, max = 300) => String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
      const modelGoal = clean(result?.goal, 400);
      const modelIdeas = (Array.isArray(result?.differentiation) ? result.differentiation : [])
        .map((idea) => clean(idea, 160))
        .filter(Boolean)
        .slice(0, 3);
      if (modelGoal) {
        goal = modelGoal;
        source = 'model';
        model = provider.model || null;
        if (modelIdeas.length >= 2) differentiation = modelIdeas;
        if (Array.isArray(result?.reasons)) {
          const reasons = result.reasons.map((reason) => clean(reason, 220)).filter(Boolean).slice(0, 3);
          if (reasons.length) scored.facts.modelReasons = reasons;
        }
        const proposal = clean(result?.proposal, 240);
        if (proposal) scored.facts.modelProposal = proposal;
      }
    } catch (error) {
      modelError = String(error?.message || 'the endpoint did not answer');
    }
  }

  // Without a known business nothing is judged: no weak verdict, no pushback and
  // no approval gate — the founder is asked what the business is instead.
  const weak = !unspecified && (scored.verdict === 'weak' || (scored.scores.differentiation < 40 && scored.scores.competition < 45));
  const reasons = weak ? scored.facts.modelReasons || pushbackReasons(scored.facts, scored.scores, lang) : [];
  const proposal = scored.facts.modelProposal || differentiation[0] || '';
  delete scored.facts.modelReasons;
  delete scored.facts.modelProposal;
  if (unspecified) scored.facts.unspecified = true;

  const approval = weak
    ? {
        required: true,
        question: lang === 'fa' ? 'چطور ادامه بدهم؟' : 'How should I continue?',
        acceptLabel: lang === 'fa' ? 'مسیر متمایز را بساز' : 'Build the differentiated option',
        keepLabel: lang === 'fa' ? 'همین ایدهٔ خودم را بساز' : 'Build my idea as it is',
        proposal,
        decision: null,
        answer: null,
        decidedAt: null,
      }
    : {
        required: false,
        question: null,
        acceptLabel: null,
        keepLabel: null,
        proposal: null,
        decision: null,
        answer: null,
        decidedAt: null,
      };

  return {
    at: new Date().toISOString(),
    lang,
    blueprint: chosen.id,
    blueprintName: chosen.name,
    domain,
    goal,
    source,
    model,
    modelError,
    query,
    evidence,
    // The business the model read from the request (any business in the world).
    site: site ? { id: site.id || 'site', label: site.label || '', terms: site.terms || '' } : null,
    facts: scored.facts,
    scores: unspecified ? null : scored.scores,
    verdict: unspecified ? 'unclear' : scored.verdict,
    differentiation,
    pushback: weak ? { reasons, proposal } : null,
    approval,
  };
}

/* ---------- what the chat hears, in the founder's language ---------- */

function verdictLabel(verdict, lang) {
  if (lang === 'fa') {
    return { strong: 'ایدهٔ قوی', promising: 'قابل قبول', weak: 'ضعیف' }[verdict] || verdict;
  }
  return { strong: 'a strong idea', promising: 'promising', weak: 'weak' }[verdict] || verdict;
}

function sourceLines(facts, lang) {
  const fa = lang === 'fa';
  const lines = [];
  if (facts.github) {
    const top = facts.github.top;
    lines.push(
      fa
        ? `• گیت‌هاب: ${faDigits(facts.github.total)} پروژه${top ? ` — سرآمد: ${top.name} با ${faDigits(top.stars)} ستاره` : ''}`
        : `• GitHub: ${facts.github.total} projects${top ? ` — top: ${top.name} with ${top.stars} stars` : ''}`,
    );
  } else {
    lines.push(fa ? '• گیت‌هاب: در دسترس نبود' : '• GitHub: unreachable');
  }
  if (facts.npm) {
    const top = facts.npm.top;
    lines.push(
      fa
        ? `• npm: ${faDigits(facts.npm.total)} بسته${top ? ` — سرآمد: ${top.name}` : ''}`
        : `• npm: ${facts.npm.total} packages${top ? ` — top: ${top.name}` : ''}`,
    );
  } else {
    lines.push(fa ? '• npm: در دسترس نبود' : '• npm: unreachable');
  }
  if (facts.hackernews) {
    lines.push(
      fa
        ? `• هکرنیوز: ${faDigits(facts.hackernews.total)} گفت‌وگو (${faDigits(facts.hackernews.points)} امتیاز و نظر)`
        : `• Hacker News: ${facts.hackernews.total} threads (${facts.hackernews.points} points and comments)`,
    );
  } else {
    lines.push(fa ? '• هکرنیوز: در دسترس نبود' : '• Hacker News: unreachable');
  }
  if (facts.wikipedia?.title) {
    lines.push(fa ? `• ویکی‌پدیا: ${facts.wikipedia.title}` : `• Wikipedia: ${facts.wikipedia.title}`);
  } else {
    lines.push(fa ? '• ویکی‌پدیا: مدخلی پیدا نشد' : '• Wikipedia: no entry found');
  }
  return lines;
}

/** The analysis message and, for a weak idea, the pushback with the approval question. */
export function ventureMessages(venture) {
  if (!venture) return [];
  const fa = venture.lang === 'fa';
  const n = (value) => (fa ? faDigits(value) : String(value));
  const facts = venture.facts || {};

  // Nothing is judged or researched when the founder has not named the business:
  // the brain says what is missing and asks it, instead of inventing a product.
  if (facts.unspecified) {
    return [
      [
        fa ? 'پیش از هر ساختن، درخواستت را خواندم — و هنوز نگفتی چه چیزی باید ساخته شود.' : 'Before anything is built, I read your request — and you have not said what should be built.',
        '',
        `${fa ? 'هدف واقعی' : 'The real goal'}: ${venture.goal}`,
        '',
        fa
          ? 'بازار و رقیب را بررسی نکردم و امتیازی هم ندادم، چون تا معلوم نباشد چه کسب‌وکاری و چه محصولی است، بررسی‌شان معنا ندارد.'
          : 'I checked no market or competitor and gave no score: until it is known what the business or the product is, checking them means nothing.',
        '',
        fa
          ? 'این کارخانه نرم‌افزارش را می‌سازد (سایت یا برنامه). اول بگو چه کسب‌وکاری، بعد بازارش را بررسی می‌کنم، نقشه می‌ریزم و می‌سازم.'
          : 'This factory builds its software (a site or an app). First say which business it is; then I check its market, plan it and build it.',
      ].join('\n'),
    ];
  }

  const scores = venture.scores || {};

  const lines = [];
  lines.push(fa ? 'پیش از هر ساختن، ایده و بازارش را بررسی کردم.' : 'Before anything is built, I checked the idea and its market.');
  lines.push('');
  lines.push(`${fa ? 'هدف واقعی' : 'The real goal'}: ${venture.goal}`);
  lines.push('');
  lines.push(fa ? 'بازار و رقبا (منابع واقعی):' : 'Market and competitors (real sources):');
  lines.push(...sourceLines(facts, venture.lang));
  lines.push('');
  lines.push(
    fa
      ? `امتیاز فرصت: ${n(scores.overall)} از ۱۰۰ (${verdictLabel(venture.verdict, venture.lang)})`
      : `Opportunity score: ${n(scores.overall)} of 100 (${verdictLabel(venture.verdict, venture.lang)})`,
  );
  lines.push(
    fa
      ? `• ارزش برای مشتری ${n(scores.value)} · بازار ${n(scores.market)} · فضای رقابت ${n(scores.competition)}`
      : `• Customer value ${n(scores.value)} · market ${n(scores.market)} · competitive room ${n(scores.competition)}`,
  );
  lines.push(
    fa
      ? `• تمایز ${n(scores.differentiation)} · امکان ساخت ${n(scores.feasibility)} · هزینه ${n(scores.cost)} · زمان ${n(scores.time)}`
      : `• Differentiation ${n(scores.differentiation)} · feasibility ${n(scores.feasibility)} · cost ${n(scores.cost)} · time ${n(scores.time)}`,
  );
  if ((venture.differentiation || []).length) {
    lines.push('');
    lines.push(fa ? 'راه‌های تمایز:' : 'Ways to stand apart:');
    venture.differentiation.forEach((idea, index) => {
      lines.push(`${fa ? faDigits(index + 1) : index + 1}. ${idea}`);
    });
  }

  const messages = [lines.join('\n')];
  if (venture.pushback && venture.approval?.required) {
    const again = [];
    again.push(
      fa
        ? 'صریح بگویم: با این شکل، مزیت روشنی در برابر رقبا نمی‌بینم.'
        : 'Plainly: as it stands, I do not see a clear advantage over the competitors.',
    );
    for (const reason of venture.pushback.reasons || []) again.push(`• ${reason}`);
    again.push('');
    again.push(
      fa
        ? `پیشنهاد من یک مسیر متمایز است: ${venture.pushback.proposal}`
        : `My suggestion is one differentiated direction: ${venture.pushback.proposal}`,
    );
    again.push(
      fa
        ? 'چشم‌انداز تو را خودم عوض نمی‌کنم: یا مسیر متمایز را می‌سازم، یا همین ایدهٔ خودت را دقیقاً همان‌طور که گفتی.'
        : 'I will not change your vision on my own: either I build the differentiated option, or your own idea exactly as you said it.',
    );
    messages.push(again.join('\n'));
  }
  return messages;
}

/** What the app and API see of the venture analysis. */
export function publicVenture(venture) {
  if (!venture) return null;
  return {
    lang: venture.lang,
    goal: venture.goal,
    verdict: venture.verdict,
    source: venture.source,
    model: venture.model || null,
    overall: venture.scores?.overall ?? null,
    scores: venture.scores || null,
    differentiation: venture.differentiation || [],
    pushback: venture.pushback || null,
    approval: venture.approval || null,
    site: venture.site || null,
    evidence: (venture.evidence?.sources || []).map((item) => ({
      id: item.id,
      label: item.label,
      ok: item.ok,
      total: item.total || 0,
      error: item.error || null,
    })),
  };
}

/**
 * Read the founder's reply to the approval question. Only a clear acceptance
 * changes the direction; anything else keeps the founder's own idea.
 */
export function readApprovalDecision(text, approval = {}) {
  const value = String(text || '');
  if (approval.acceptLabel && value.includes(approval.acceptLabel)) return 'accept';
  if (approval.keepLabel && value.includes(approval.keepLabel)) return 'keep';
  const cleaned = value.replace(/^\s*\d+\.\s*/, '').trim();
  // No \b after the word: Persian letters are not \w, so a boundary never matched them.
  if (/^(بله|آره|باشه|موافقم|قبول|بپذیر|adopt|yes|yep|ok(?:ay)?|sure|approve|approved|accept|accepted)(?![a-z0-9])/i.test(cleaned)) {
    return 'accept';
  }
  return 'keep';
}

// Words that answer the approval question itself and carry no idea of their own.
const PLAIN_REPLY =
  'بله|آره|باشه|موافقم|قبول|بپذیر|نه|خیر|ادامه|adopt|yes|yep|ok(?:ay)?|sure|approve|approved|accept|accepted|keep|kept|no|nope|continue';
const PLAIN_ONLY = new RegExp(`^(${PLAIN_REPLY})[.،!؟?!]*$`, 'i');
// “نه، بستنی فروشی” — the plain word comes first and the idea after it.
const PLAIN_LEAD = new RegExp(`^(${PLAIN_REPLY})(?![a-z0-9])[\\s،,.:：-]+(.+)$`, 'i');

// What the founder wrote themselves: a picked option is the factory's wording.
function ownWords(approval) {
  const raw = String(approval?.answer || '').trim();
  if (!raw) return '';
  if ([approval.acceptLabel, approval.keepLabel].some((label) => label && raw.includes(label))) return '';
  const arrow = raw.lastIndexOf('→');
  let value = (arrow >= 0 ? raw.slice(arrow + 1) : raw).trim();
  if (PLAIN_ONLY.test(value)) return '';
  const rest = value.match(PLAIN_LEAD);
  if (rest) value = rest[2];
  return value.replace(/[.،!؟?!]+$/, '').trim();
}

/**
 * What the founder said at the approval gate: the idea they kept, in their own
 * words, or the direction they accepted.
 */
export function approvalWords(mission) {
  const approval = mission?.venture?.approval;
  if (!approval || approval.decision == null) return '';
  const words = ownWords(approval);
  if (approval.decision === 'accept') {
    return [String(approval.proposal || '').trim(), words].filter(Boolean).join('\n');
  }
  return words;
}

/** The approved (or kept) direction, carried into the planning brief. */
export function ventureBrief(mission) {
  const venture = mission?.venture;
  if (!venture?.approval?.required) return '';
  if (venture.approval.decision === 'accept') {
    return `\n\nVenture decision — the founder approved this differentiated direction:\n${venture.approval.proposal}`;
  }
  if (venture.approval.decision === 'keep') {
    const words = approvalWords(mission);
    return words
      ? `\n\nThe founder kept their original idea and said it in their own words:\n${words}`
      : '\n\nThe founder kept their original idea as it is.';
  }
  return '';
}

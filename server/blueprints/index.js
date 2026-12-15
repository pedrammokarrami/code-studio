import fitness from './fitness/index.js';
import general from './general/index.js';
import siteAudit from './site-audit/index.js';
import taskflow from './taskflow/index.js';
import website from './website/index.js';

export const blueprints = [taskflow, fitness, website, general, siteAudit];

/** The blueprint that covers a request no other blueprint matches. */
export const fallbackBlueprint = general;

// Words that name a site itself, so a request carrying one asks for a website.
const SITE_WORDS = ['سایت', 'وبسایت', 'وب سایت', 'website', 'web site', 'webpage', 'web page', 'landing page', 'لندینگ', 'صفحه فرود'];

export function normalize(text = '') {
  return String(text)
    .toLowerCase()
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function getBlueprint(id) {
  return blueprints.find((blueprint) => blueprint.id === id) || null;
}

/**
 * Pick the blueprint whose capabilities cover the request. Scoring is the number
 * of matched keywords weighted by how specific they are, so "task management"
 * outranks "dashboard". A request that names a site itself builds the site, even
 * when the site's subject is a domain another blueprint covers: a sports site is
 * a site, not the workout log application.
 */
export function selectBlueprint(prompt) {
  const text = normalize(prompt);
  let best = { blueprint: null, score: 0, hits: [] };
  for (const blueprint of blueprints) {
    const hits = blueprint.keywords.filter((keyword) => text.includes(normalize(keyword)));
    const score = hits.reduce((total, keyword) => total + keyword.split(' ').length, 0);
    if (score > best.score) best = { blueprint, score, hits };
  }
  const site = blueprints.find((blueprint) => blueprint.id === 'website');
  // A site audit names its own blueprint, so the site words do not take it over.
  if (
    site &&
    best.blueprint &&
    best.blueprint.id !== 'website' &&
    best.blueprint.id !== 'site-audit' &&
    SITE_WORDS.some((word) => text.includes(normalize(word)))
  ) {
    const hits = site.keywords.filter((keyword) => text.includes(normalize(keyword)));
    return { blueprint: site, score: hits.reduce((total, keyword) => total + keyword.split(' ').length, 0), hits };
  }
  return best;
}

export function capabilitiesOf(blueprint, ids = []) {
  return ids
    .map((id) => blueprint.capabilities.find((capability) => capability.id === id))
    .filter(Boolean);
}

export function renderFiles(blueprint, paths, variables = {}) {
  const vars = {
    APP_NAME: blueprint.appName,
    APP_SLUG: blueprint.slug,
    ...variables,
  };
  const output = {};
  for (const filePath of paths) {
    const contents = blueprint.files[filePath];
    if (contents === undefined) continue;
    output[filePath] = contents.replace(/\{\{([A-Z_]+)\}\}/g, (match, key) => (key in vars ? String(vars[key]) : match));
  }
  return output;
}

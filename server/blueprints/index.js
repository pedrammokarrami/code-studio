import taskflow from './taskflow/index.js';
import siteAudit from './site-audit/index.js';

export const blueprints = [taskflow, siteAudit];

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
 * outranks "dashboard".
 */
export function selectBlueprint(prompt) {
  const text = normalize(prompt);
  let best = { blueprint: null, score: 0, hits: [] };
  for (const blueprint of blueprints) {
    const hits = blueprint.keywords.filter((keyword) => text.includes(normalize(keyword)));
    const score = hits.reduce((total, keyword) => total + keyword.split(' ').length, 0);
    if (score > best.score) best = { blueprint, score, hits };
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

/* Quality tiers and levels of detail for the character pack.
 *
 * The same four tiers the room already switches between (ultra / high / low,
 * plus a phone tier for the small screen), applied to people instead of walls:
 * pixel ratio, shadows, texture budget, animation sampling and which LOD level
 * is drawn at which distance. Pure data and pure helpers: no three.js import,
 * so `node:test` checks the tiers without installing anything.
 */

export const QUALITY_TIERS = {
  ultra: {
    label: 'Ultra',
    pixelRatio: 2,
    shadows: true,
    shadowMapSize: 2048,
    maxTextureSize: 2048,
    anisotropy: 8,
    clipFps: 30,
    lodDistances: [0, 9, 22],
    envIntensity: 0.9,
  },
  high: {
    label: 'High',
    pixelRatio: 1.5,
    shadows: true,
    shadowMapSize: 1024,
    maxTextureSize: 2048,
    anisotropy: 4,
    clipFps: 30,
    lodDistances: [0, 7, 16],
    envIntensity: 0.85,
  },
  low: {
    label: 'Low',
    pixelRatio: 1,
    shadows: false,
    shadowMapSize: 512,
    maxTextureSize: 1024,
    anisotropy: 2,
    clipFps: 24,
    lodDistances: [0, 5, 12],
    envIntensity: 0.7,
  },
  phone: {
    label: 'Phone',
    pixelRatio: 1.25,
    shadows: false,
    shadowMapSize: 0,
    maxTextureSize: 512,
    anisotropy: 1,
    clipFps: 20,
    lodDistances: [0, 4, 10],
    envIntensity: 0.65,
  },
};

export const TIER_ORDER = ['phone', 'low', 'high', 'ultra'];

/**
 * Pick a tier from what the device says it is: a phone held in the hand gets
 * the phone tier, a weak or memory-starved machine the low one, a fast desktop
 * the ultra one.
 */
export function pickTier(info = {}) {
  const width = info.width || 1280;
  const height = info.height || 800;
  const pixelRatio = info.pixelRatio || 1;
  const memoryGB = info.memoryGB || 4;
  const cores = info.cores || 4;
  const coarse = info.coarse === true;
  const shortest = Math.min(width, height);
  const longest = Math.max(width, height);
  if (coarse || shortest <= 520 || longest <= 940) return 'phone';
  if (memoryGB <= 4 || cores <= 4) return 'low';
  if (pixelRatio >= 1.8 && memoryGB >= 8 && cores >= 8) return 'ultra';
  return 'high';
}

/** Which of the three LOD levels a character at this distance should draw. */
export function lodLevelFor(distance, tierName = 'high') {
  const tier = QUALITY_TIERS[tierName] || QUALITY_TIERS.high;
  const distances = tier.lodDistances;
  let level = 0;
  for (let index = 0; index < distances.length; index += 1) {
    if (distance >= distances[index]) level = index;
  }
  return level;
}

/** The LOD files a tier may use: the low tiers stop at level 1. */
export function lodLevelsFor(tierName = 'high') {
  return tierName === 'phone' || tierName === 'low' ? [0, 1] : [0, 1, 2];
}

/** The texture size a base texture is drawn at on each tier (power of two). */
export function textureSizeFor(size, tierName = 'high') {
  const cap = (QUALITY_TIERS[tierName] || QUALITY_TIERS.high).maxTextureSize;
  const limit = Math.max(32, Math.min(Number(size) || 1024, cap));
  let out = 32;
  while (out * 2 <= limit) out *= 2;
  return out;
}

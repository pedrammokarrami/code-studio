/* ONE ROOM — the performance policy shared by the r160 page and its tests.
 *
 * Pure data and pure functions (no three.js import), so node:test can check
 * the exact tiers, texture sets, pixel budgets and initial-tier choice the
 * page uses at runtime. Nothing here touches the r128 slice or the thirteen
 * room world.
 */

/** The three quality tiers. High and Low are independent pipelines, not just
 * switches on the Ultra pass chain: High has bloom only, Low renders directly
 * without a composer at all. */
export const TIERS = {
  ultra: {
    label: 'Ultra',
    dpr: 2,
    pixelBudget: 4.0,
    shadow: 2048,
    shadows: true,
    shadowType: 'PCFSoft',
    ssao: true,
    dof: true,
    bloom: true,
    composer: true,
    textures: '2k',
    anisotropy: 8,
    pointLights: 3,
  },
  high: {
    label: 'High',
    dpr: 1.5,
    pixelBudget: 2.5,
    shadow: 1024,
    shadows: true,
    shadowType: 'PCF',
    ssao: false,
    dof: false,
    bloom: true,
    composer: true,
    textures: '1k',
    anisotropy: 4,
    pointLights: 3,
  },
  low: {
    label: 'Low',
    dpr: 1,
    pixelBudget: 1.2,
    shadow: 512,
    shadows: false,
    shadowType: 'PCF',
    ssao: false,
    dof: false,
    bloom: false,
    composer: false,
    textures: '1k',
    anisotropy: 2,
    pointLights: 1,
  },
};

export const TIER_ORDER = ['ultra', 'high', 'low'];

const TEXTURE_ROOT = '/room/assets/textures';

/** The two texture sets: High and Low never fetch the 2K files. */
export const TEXTURE_SETS = {
  '1k': {
    size: 1024,
    woodDiff: `${TEXTURE_ROOT}/wood_floor_diff_1k.jpg`,
    woodNor: `${TEXTURE_ROOT}/wood_floor_nor_gl_1k.jpg`,
    woodArm: `${TEXTURE_ROOT}/wood_floor_arm_1k.jpg`,
    wallDiff: `${TEXTURE_ROOT}/plaster_diff_1k.jpg`,
    wallNor: `${TEXTURE_ROOT}/plaster_nor_gl_1k.jpg`,
    wallArm: `${TEXTURE_ROOT}/plaster_arm_1k.jpg`,
  },
  '2k': {
    size: 2048,
    woodDiff: `${TEXTURE_ROOT}/wood_floor_diff_2k.jpg`,
    woodNor: `${TEXTURE_ROOT}/wood_floor_nor_gl_2k.jpg`,
    woodArm: `${TEXTURE_ROOT}/wood_floor_arm_2k.jpg`,
    wallDiff: `${TEXTURE_ROOT}/plaster_diff_2k.jpg`,
    wallNor: `${TEXTURE_ROOT}/plaster_nor_gl_2k.jpg`,
    wallArm: `${TEXTURE_ROOT}/plaster_arm_2k.jpg`,
  },
};

export const TEXTURE_KEYS = ['woodDiff', 'woodNor', 'woodArm', 'wallDiff', 'wallNor', 'wallArm'];

export const ENV_TEXTURE = '/room/assets/hdri/studio_small_09_1k.hdr';

export const MODEL_ASSETS = {
  person: '/room/assets/models/Michelle.glb',
  clips: '/room/assets/models/Soldier.glb',
  mannequin: '/room/assets/models/Xbot.glb',
  chair: '/room/assets/models/SheenChair.glb',
};

/**
 * The render scale for a viewport: the DPR cap and the tier's pixel budget,
 * whichever is smaller, never below 0.5. On a large tablet the budget wins
 * over a fixed DPR so the internal pixel count stays bounded.
 */
export function computePixelScale(tierName, cssWidth, cssHeight, devicePixelRatio) {
  const tier = TIERS[tierName] || TIERS.high;
  const area = Math.max(1, cssWidth * cssHeight);
  const byDpr = Math.min(Number(devicePixelRatio) || 1, tier.dpr);
  const byBudget = Math.sqrt((tier.pixelBudget * 1e6) / area);
  const scale = Math.max(0.25, Math.min(byDpr, byBudget));
  return Math.round(scale * 1000) / 1000;
}

/**
 * The tier a device starts on before the user touches anything: phones and
 * tablets start on Low (weak) or High (capable), a desktop with half-float
 * render targets starts on Ultra. A URL ?tier= overrides it for the tests.
 */
export function pickInitialTier(capabilities = {}) {
  const lowEnd =
    (capabilities.hardwareConcurrency > 0 && capabilities.hardwareConcurrency <= 4) ||
    (capabilities.deviceMemory > 0 && capabilities.deviceMemory <= 4) ||
    (capabilities.maxTextureSize > 0 && capabilities.maxTextureSize <= 4096);
  if (capabilities.coarsePointer) return lowEnd ? 'low' : 'high';
  return capabilities.halfFloat ? 'ultra' : 'high';
}

/** Uncompressed RGBA8 with mips for the six maps of a texture set, in MB. */
export function textureSetMemoryMB(kind) {
  const set = TEXTURE_SETS[kind] || TEXTURE_SETS['1k'];
  const bytesPerMap = set.size * set.size * 4 * (4 / 3);
  return Math.round(((bytesPerMap * TEXTURE_KEYS.length) / 1048576) * 10) / 10;
}

/** Estimated render-target memory of a composer pipeline at a pixel count. */
export function estimateRenderTargetsMB({ pixels, halfFloat = true, ssao = false, bloom = false, shadowMap = 0 }) {
  const bpp = halfFloat ? 8 : 4;
  let bytes = pixels * bpp * 2; // read and write buffers
  if (bloom) {
    // bloom mips start at half resolution and shrink by 4 (two directions)
    bytes += pixels * 0.25 * bpp * 2 * (1 + 1 / 4 + 1 / 16 + 1 / 64 + 1 / 256);
  }
  if (ssao) {
    // normal + depth, ssao and blur targets at the CSS (1x) resolution
    bytes += pixels * bpp * 3;
  }
  if (shadowMap > 0) bytes += shadowMap * shadowMap * 4;
  return Math.round((bytes / 1048576) * 10) / 10;
}

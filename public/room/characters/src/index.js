/* The public surface of the Startup HQ character pack. */

export { BASES, LOD_FILES, PACK_ROOT, assetUrls } from './assets.js';
export { CLIP_INFO, CLIP_ORDER, sampleAllClips, sampleClip, toAnimationClip } from './clips.js';
export { QUALITY_TIERS, TIER_ORDER, lodLevelFor, lodLevelsFor, pickTier, textureSizeFor } from './lod.js';
export { LOOKS, MAX_HEIGHT, MIN_HEIGHT, clothRole, getLook, hides, lookNames, looksFor } from './looks.js';
export { CORE_BONES, FINGER_BONES, OPTIONAL_BONES, normalizeBoneName, normalizeSkeleton, skeletonSummary } from './skeleton.js';
export { loadCharacter, loadCharacterOn, loadGlb } from './character.js';

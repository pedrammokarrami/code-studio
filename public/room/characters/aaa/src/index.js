/* The AAA character pack public surface. */

export { CORE_BONES, FINGER_BONES } from '../../src/skeleton.js';
export { AAA_CLIPS, AAA_PEOPLE, PACK, loadAaaCharacter, loadGlb } from './character-aaa.js';
export { ARKIT_CHANNELS, VISEME_CHANNELS, CHANNEL_NAMES, EXPRESSIONS, expressionNames, gazeWeights, blinkAt, blinkTimes, saccadeAt, lipSyncTimeline, visemeWeightsAt, faceWeightsAt, resolveFacial, applyFacial } from './facial.js';
export { FINGER_CHAINS, FINGER_BONES, postureDrift, fingerCurl, typingFingers, pointingFingers, fingerLayer, lookAtDelta } from './motion.js';
export { streamPlan, streamTextures, MaterialSlot, STREAM_BUDGET, TIERS } from './textures.js';
export { ROCKETBOX_MAP, renameBone, rocketboxSummary, shortMorphName } from './skeleton-aaa.js';
export { buildStudioLighting } from './lighting.js';

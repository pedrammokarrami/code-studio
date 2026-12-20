/* The AAA facial driver: expressions, blinking, eye gaze and lip sync, written
 * against the 52 ARKit blendshapes and 15 visemes the Rocketbox facial FBX
 * carries (measured: AK_01..AK_52 and AA_VI_00..AA_VI_14, renamed to short
 * names by the conversion). Pure data and pure functions — no three.js import
 * — so `node:test` checks the lip-sync mapping and the blink schedule with
 * nothing installed, and the browser runtime only copies the weights onto
 * `morphTargetInfluences`.
 */

export const ARKIT_CHANNELS = [
  'BrowDownLeft',
  'BrowDownRight',
  'BrowInnerUp',
  'BrowOuterUpLeft',
  'BrowOuterUpRight',
  'CheekPuff',
  'CheekSquintLeft',
  'CheekSquintRight',
  'EyeBlinkLeft',
  'EyeBlinkRight',
  'EyeLookDownLeft',
  'EyeLookDownRight',
  'EyeLookInLeft',
  'EyeLookInRight',
  'EyeLookOutLeft',
  'EyeLookOutRight',
  'EyeLookUpLeft',
  'EyeLookUpRight',
  'EyeSquintLeft',
  'EyeSquintRight',
  'EyeWideLeft',
  'EyeWideRight',
  'JawForward',
  'JawLeft',
  'JawOpen',
  'JawRight',
  'MouthClose',
  'MouthDimpleLeft',
  'MouthDimpleRight',
  'MouthFrownLeft',
  'MouthFrownRight',
  'MouthFunnel',
  'MouthLeft',
  'MouthLowerDownLeft',
  'MouthLowerDownRight',
  'MouthPressLeft',
  'MouthPressRight',
  'MouthPucker',
  'MouthRight',
  'MouthRollLower',
  'MouthRollUpper',
  'MouthShrugLower',
  'MouthShrugUpper',
  'MouthSmileLeft',
  'MouthSmileRight',
  'MouthStretchLeft',
  'MouthStretchRight',
  'MouthUpperUpLeft',
  'MouthUpperUpRight',
  'NoseSneerLeft',
  'NoseSneerRight',
  'TongueOut',
];

export const VISEME_CHANNELS = [
  'viseme_sil',
  'viseme_PP',
  'viseme_FF',
  'viseme_TH',
  'viseme_DD',
  'viseme_KK',
  'viseme_CH',
  'viseme_SS',
  'viseme_nn',
  'viseme_RR',
  'viseme_aa',
  'viseme_E',
  'viseme_I',
  'viseme_O',
  'viseme_U',
];

export const CHANNEL_NAMES = [...ARKIT_CHANNELS, ...VISEME_CHANNELS];

/** Facial expression presets, every weight between 0 and 1. */
export const EXPRESSIONS = {
  neutral: {},
  friendly: {
    MouthSmileLeft: 0.55,
    MouthSmileRight: 0.55,
    CheekSquintLeft: 0.3,
    CheekSquintRight: 0.3,
    EyeSquintLeft: 0.18,
    EyeSquintRight: 0.18,
    BrowInnerUp: 0.12,
  },
  smile: {
    MouthSmileLeft: 0.9,
    MouthSmileRight: 0.9,
    MouthDimpleLeft: 0.35,
    MouthDimpleRight: 0.35,
    CheekSquintLeft: 0.5,
    CheekSquintRight: 0.5,
    EyeSquintLeft: 0.3,
    EyeSquintRight: 0.3,
  },
  surprise: {
    BrowInnerUp: 0.95,
    BrowOuterUpLeft: 0.85,
    BrowOuterUpRight: 0.85,
    EyeWideLeft: 0.75,
    EyeWideRight: 0.75,
    JawOpen: 0.38,
    MouthFunnel: 0.2,
  },
  thinking: {
    BrowDownLeft: 0.35,
    BrowDownRight: 0.3,
    BrowInnerUp: 0.25,
    EyeSquintLeft: 0.4,
    EyeSquintRight: 0.4,
    MouthPucker: 0.35,
    MouthLeft: 0.22,
    EyeLookUpLeft: 0.35,
    EyeLookUpRight: 0.35,
  },
  focused: {
    BrowDownLeft: 0.5,
    BrowDownRight: 0.5,
    EyeSquintLeft: 0.35,
    EyeSquintRight: 0.35,
    MouthPressLeft: 0.32,
    MouthPressRight: 0.32,
    MouthShrugLower: 0.18,
  },
  skeptical: {
    BrowDownLeft: 0.55,
    BrowDownRight: 0.12,
    BrowOuterUpLeft: 0.25,
    EyeSquintLeft: 0.45,
    EyeSquintRight: 0.2,
    MouthRight: 0.35,
    MouthPressLeft: 0.3,
  },
  concerned: {
    BrowInnerUp: 0.6,
    BrowDownLeft: 0.25,
    BrowDownRight: 0.25,
    MouthFrownLeft: 0.4,
    MouthFrownRight: 0.4,
    EyeSquintLeft: 0.2,
    EyeSquintRight: 0.2,
  },
};

export function expressionNames() {
  return Object.keys(EXPRESSIONS);
}

/**
 * Eye gaze as blendshape weights: `yaw` in radians, positive turns the eyes to
 * the character's own left; `pitch` positive looks up. Both eyes move together.
 */
export function gazeWeights(yaw = 0, pitch = 0) {
  const weights = {};
  const sideways = Math.max(-1, Math.min(1, yaw / 0.45));
  const vertical = Math.max(-1, Math.min(1, pitch / 0.3));
  if (sideways > 0.01) {
    weights.EyeLookOutLeft = sideways;
    weights.EyeLookInRight = sideways;
  } else if (sideways < -0.01) {
    weights.EyeLookInLeft = -sideways;
    weights.EyeLookOutRight = -sideways;
  }
  if (vertical > 0.01) {
    weights.EyeLookUpLeft = vertical;
    weights.EyeLookUpRight = vertical;
  } else if (vertical < -0.01) {
    weights.EyeLookDownLeft = -vertical;
    weights.EyeLookDownRight = -vertical;
  }
  return weights;
}

/** Deterministic pseudo-random in [0, 1) from an integer seed. */
function random(seed) {
  const value = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return value - Math.floor(value);
}

/**
 * Blink amount over time: a 0.16 s close/close/open curve every 2.8–5.6 s
 * (plus the occasional double blink), seeded per person so two people never
 * blink in step. Returns 0..1 for both eyelids together.
 */
export function blinkAt(time, seed = 1) {
  if (time < 1.2 + random(seed) * 2.4) return 0;
  let period = 2.8 + random(seed + 1) * 2.6;
  let cursor = 1.2 + random(seed) * 2.4;
  let index = 0;
  while (cursor < time && index < 400) {
    const width = 0.16;
    if (time >= cursor && time <= cursor + width) {
      const phase = (time - cursor) / width;
      return Math.sin(Math.min(1, Math.max(0, phase)) * Math.PI);
    }
    // One blink in twelve is a double blink 0.28 s later.
    if (random(seed + index * 7.3) > 0.92 && time >= cursor + 0.28 && time <= cursor + 0.28 + width) {
      const phase = (time - cursor - 0.28) / width;
      return Math.sin(Math.min(1, Math.max(0, phase)) * Math.PI);
    }
    cursor += period;
    period = 2.8 + random(seed + index * 3.1) * 2.6;
    index += 1;
  }
  return 0;
}

/** Blink times a test can check against: the first `count` blinks of a person. */
export function blinkTimes(seed = 1, count = 6) {
  const times = [];
  let cursor = 1.2 + random(seed) * 2.4;
  let index = 0;
  while (times.length < count && index < 200) {
    times.push(Number(cursor.toFixed(2)));
    cursor += 2.8 + random(seed + index * 3.1) * 2.6;
    index += 1;
  }
  return times;
}

/**
 * Small saccades: the eyes drift to a new fixation every 0.4–1.4 s even when
 * nothing in the room moves. Returns {yaw, pitch} in radians.
 */
export function saccadeAt(time, seed = 1) {
  const step = Math.floor(time / 0.55);
  const jitter = random(seed * 17 + step * 5.3);
  const jitter2 = random(seed * 29 + step * 11.7);
  return {
    yaw: (jitter - 0.5) * 0.16,
    pitch: (jitter2 - 0.5) * 0.1,
  };
}

/* ---------- lip sync ---------- */

const LETTER_VISEMES = {
  a: 'aa',
  e: 'E',
  i: 'I',
  y: 'I',
  o: 'O',
  u: 'U',
  w: 'U',
  m: 'PP',
  b: 'PP',
  p: 'PP',
  f: 'FF',
  v: 'FF',
  d: 'DD',
  t: 'DD',
  k: 'KK',
  g: 'KK',
  c: 'KK',
  q: 'KK',
  s: 'SS',
  z: 'SS',
  x: 'SS',
  n: 'nn',
  l: 'nn',
  r: 'RR',
};

const DIGRAPH_VISEMES = {
  th: 'TH',
  sh: 'CH',
  ch: 'CH',
  j: 'CH',
  ph: 'FF',
  wh: 'U',
  qu: 'KK',
};

const VISEME_JAW = {
  viseme_sil: 0,
  viseme_PP: 0.02,
  viseme_FF: 0.08,
  viseme_TH: 0.16,
  viseme_DD: 0.2,
  viseme_KK: 0.24,
  viseme_CH: 0.22,
  viseme_SS: 0.1,
  viseme_nn: 0.14,
  viseme_RR: 0.18,
  viseme_aa: 0.5,
  viseme_E: 0.3,
  viseme_I: 0.16,
  viseme_O: 0.42,
  viseme_U: 0.3,
};

/** Text to a viseme timeline: one entry per mouth shape, with its time. */
export function lipSyncTimeline(text, options = {}) {
  const perViseme = options.perViseme || 0.078;
  const words = String(text || '').toLowerCase().split(/\s+/).filter(Boolean);
  const segments = [];
  let time = 0;
  for (let word = 0; word < words.length; word += 1) {
    const letters = words[word];
    let index = 0;
    while (index < letters.length) {
      const pair = letters.slice(index, index + 2);
      let viseme = DIGRAPH_VISEMES[pair];
      let step = 2;
      if (!viseme) {
        viseme = LETTER_VISEMES[letters[index]] || 'nn';
        step = 1;
      }
      // A silent letter at the end of a word stays silent.
      const silent = index === letters.length - 1 && /[e]/.test(letters[index]) && letters.length > 2 && viseme === 'E';
      const strength = silent ? 0.35 : 1;
      segments.push({
        start: Number(time.toFixed(3)),
        end: Number((time + perViseme).toFixed(3)),
        viseme: `viseme_${viseme}`,
        weight: strength,
      });
      time += perViseme;
      index += step;
    }
    // A pause between words: the mouth closes.
    segments.push({
      start: Number(time.toFixed(3)),
      end: Number((time + perViseme * 0.9).toFixed(3)),
      viseme: 'viseme_sil',
      weight: 1,
    });
    time += perViseme * 0.9;
  }
  return { segments, seconds: Number(time.toFixed(3)) };
}

/** The viseme and jaw weights at one moment of a timeline, blended smoothly. */
export function visemeWeightsAt(timeline, time) {
  const weights = {};
  const segments = timeline.segments || [];
  const blend = 0.035;
  let current = null;
  let next = null;
  for (let index = 0; index < segments.length; index += 1) {
    const segment = segments[index];
    if (time >= segment.start - blend && time <= segment.end + blend) {
      current = segment;
      next = segments[index + 1] || null;
      break;
    }
  }
  if (!current) {
    weights.viseme_sil = 1;
    for (const name of VISEME_CHANNELS) weights[name] = name === 'viseme_sil' ? 1 : 0;
    weights.JawOpen = 0;
    return weights;
  }
  for (const name of VISEME_CHANNELS) weights[name] = 0;
  let target = current;
  let weight = current.weight;
  if (next && time > current.end - blend) {
    const mix = Math.min(1, Math.max(0, (time - (current.end - blend)) / (blend * 2)));
    weights[current.viseme] = weight * (1 - mix);
    weights[next.viseme] = Math.max(weights[next.viseme] || 0, next.weight * mix);
    target = mix > 0.5 ? next : current;
  } else if (time < current.start + blend) {
    const mix = Math.min(1, Math.max(0, (time - (current.start - blend)) / (blend * 2)));
    weights[current.viseme] = weight * mix;
  } else {
    weights[current.viseme] = weight;
  }
  weights.JawOpen = (VISEME_JAW[target.viseme] || 0) * target.weight;
  return weights;
}

/**
 * The weights a face should wear at one moment: an expression, a gaze and a
 * blink layered over an optional lip-sync timeline. Every value clamped 0..1.
 */
export function faceWeightsAt({ time = 0, seed = 1, expression = 'neutral', speaking = null, look = null }) {
  const weights = {};
  const add = (name, value) => {
    weights[name] = Math.max(0, Math.min(1, (weights[name] || 0) + value));
  };
  for (const [name, value] of Object.entries(EXPRESSIONS[expression] || {})) add(name, value);
  const blink = blinkAt(time, seed);
  if (blink > 0.001) {
    add('EyeBlinkLeft', blink);
    add('EyeBlinkRight', blink);
  }
  const saccade = saccadeAt(time, seed);
  let yaw = saccade.yaw;
  let pitch = saccade.pitch;
  if (look) {
    yaw = look.yaw ?? yaw;
    pitch = look.pitch ?? pitch;
  }
  for (const [name, value] of Object.entries(gazeWeights(yaw, pitch))) add(name, value);
  if (speaking) {
    for (const [name, value] of Object.entries(visemeWeightsAt(speaking, time))) add(name, value);
  }
  return weights;
}

/** Resolve the channel names against a mesh's real morph dictionary. */
export function resolveFacial(morphDictionary) {
  const indices = {};
  const missing = [];
  for (const name of CHANNEL_NAMES) {
    const index = morphDictionary ? morphDictionary[name] : undefined;
    if (typeof index === 'number') indices[name] = index;
    else missing.push(name);
  }
  return { indices, missing };
}

/** Copy a weights map onto a THREE mesh's morphTargetInfluences array. */
export function applyFacial(mesh, resolved, weights) {
  const indices = resolved && (resolved.indices || resolved.resolved || resolved);
  if (!mesh || !mesh.morphTargetInfluences || !indices) return 0;
  const influences = mesh.morphTargetInfluences;
  let touched = 0;
  // Reset only the channels this driver owns, so morph targets it does not
  // address are left at zero.
  for (const [name, index] of Object.entries(indices)) {
    const value = Math.max(0, Math.min(1, weights && weights[name] ? weights[name] : 0));
    if (influences[index] !== value) {
      influences[index] = value;
      if (value > 0) touched += 1;
    }
  }
  return touched;
}

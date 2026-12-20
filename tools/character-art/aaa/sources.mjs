/* The AAA character sources: Microsoft Rocketbox (MIT), the Business avatars.
 *
 * Fetched from the repository's own raw URLs, pinned to a commit (recorded by
 * the fetch script in .cache/aaa/sources.json). Pure data: no network here, so
 * the tests can read the same list without installing anything.
 */

export const ROCKETBOX_REPO = 'https://github.com/microsoft/Microsoft-Rocketbox';
export const ROCKETBOX_REF = 'master';
export const ROCKETBOX_RAW = `https://raw.githubusercontent.com/microsoft/Microsoft-Rocketbox/${ROCKETBOX_REF}`;
export const ROCKETBOX_API = 'https://api.github.com/repos/microsoft/Microsoft-Rocketbox';

/** The people: Business avatars in business formal clothes, MIT licence. */
export const PEOPLE = {
  founder: {
    id: 'Business_Male_01',
    folder: 'Professions',
    gender: 'm',
    role: 'founder',
    label: 'Founder — Business_Male_01',
    height: 1.8,
    licence: 'Microsoft Rocketbox Avatar Library, MIT (Copyright (c) 2020 Microsoft)',
  },
  'staff-male': {
    id: 'Business_Male_02',
    folder: 'Professions',
    gender: 'm',
    role: 'staff',
    label: 'Staff — Business_Male_02',
    height: 1.74,
    licence: 'Microsoft Rocketbox Avatar Library, MIT (Copyright (c) 2020 Microsoft)',
  },
  'staff-female': {
    id: 'Business_Female_01',
    folder: 'Professions',
    gender: 'f',
    role: 'staff',
    label: 'Staff — Business_Female_01',
    height: 1.68,
    licence: 'Microsoft Rocketbox Avatar Library, MIT (Copyright (c) 2020 Microsoft)',
  },
};

/**
 * The mocap clips (MIT, from the same repository). `dir` is the animation
 * folder: static has no root motion, xy carries walk/run root motion. The
 * typing clip is not in Rocketbox: fingers are driven procedurally in
 * src/fingers.js on top of the seated clip.
 */
export const CLIPS = {
  idle: { base: 'idle_neutral_01', dir: 'all_animations_max_motextr_static', inPlace: false, loop: true },
  idle_breathe: { base: 'idle_breathe_01', dir: 'all_animations_max_motextr_static', inPlace: false, loop: true },
  idle_look: { base: 'idle_look_around_01', dir: 'all_animations_max_motextr_static', inPlace: false, loop: true },
  talk: { base: 'gestic_talk_neutral_01', dir: 'all_animations_max_motextr_static', inPlace: false, loop: true },
  wave: { base: 'wave_01', dir: 'all_animations_max_motextr_static', inPlace: false, loop: true },
  sit: { base: 'sit_table_idle_neutral_01', dir: 'all_animations_max_motextr_static', inPlace: false, loop: true },
  sit_chair: { base: 'sit_chair_idle_neutral_01', dir: 'all_animations_max_motextr_static', inPlace: false, loop: true },
  walk: { base: 'walk_neutral_01', dir: 'all_animations_max_motextr_xy', inPlace: true, loop: true },
  run: { base: 'run_neutral_01', dir: 'all_animations_max_motextr_xy', inPlace: true, loop: true },
};

export function clipFile(gender, key) {
  const clip = CLIPS[key];
  if (!clip) throw new Error(`unknown clip ${key}`);
  return `${clip.dir}/${gender}_${clip.base}.max.fbx`;
}

export function avatarDir(person) {
  return `Assets/Avatars/${person.folder}/${person.id}`;
}

export const TEXTURE_TIERS = [512, 1024, 2048];

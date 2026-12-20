/* The people of Startup HQ: who they are, what they wear and how tall they are.
 *
 * Every look is business casual on a licensed human rig — a blazer or overshirt,
 * trousers or chinos, real shoes — and every colour is chosen against the room's
 * own palette (the #f5a524 founder badge and the #1fa6a0 staff badge of
 * public/room/hq.js). `role` splits the set into founders and staff; each
 * role has more than three distinct appearances.
 *
 * Colours are 0xRRGGBB. `hide` lists the mesh / material names a look hides
 * (an avatar exported with a cap or a beard can take it off). This module is
 * pure data plus pure helpers: no three.js import.
 */

export const LOOKS = {
  'founder-navy': {
    role: 'founder',
    label: 'Founder · navy blazer',
    base: 'founder-rpm',
    height: 1.78,
    badge: 0xf5a524,
    hide: ['Headwear'],
    palette: { top: 0x24354f, bottom: 0x3a4250, footwear: 0x2a1e18, body: 0xc79c7c },
  },
  'founder-charcoal': {
    role: 'founder',
    label: 'Founder · charcoal overshirt',
    base: 'founder-rpm',
    height: 1.74,
    badge: 0xf5a524,
    hide: ['Headwear', 'Beard'],
    palette: { top: 0x2f3237, bottom: 0x8b8377, footwear: 0x1c1c1e, body: 0xbf9070 },
  },
  'founder-teal': {
    role: 'founder',
    label: 'Founder · deep teal shirt',
    base: 'founder-rpm',
    height: 1.81,
    badge: 0xf5a524,
    hide: ['Headwear'],
    palette: { top: 0x1f5f63, bottom: 0x2b2f36, footwear: 0x3b2d22, body: 0xd0a886 },
  },
  'staff-olive': {
    role: 'staff',
    label: 'Staff · olive overshirt',
    base: 'founder-rpm',
    height: 1.7,
    badge: 0x1fa6a0,
    hide: ['Headwear', 'Beard'],
    palette: { top: 0x55603f, bottom: 0x2f3742, footwear: 0x22201d, body: 0xc79b78 },
  },
  'staff-sand': {
    role: 'staff',
    label: 'Staff · sand shirt',
    base: 'founder-rpm',
    height: 1.66,
    badge: 0x1fa6a0,
    hide: ['Headwear'],
    palette: { top: 0xc9b79a, bottom: 0x3e4a5a, footwear: 0x6b5a49, body: 0xd2ab8c },
  },
  'staff-rust': {
    role: 'staff',
    label: 'Staff · rust knit',
    base: 'founder-rpm',
    height: 1.8,
    badge: 0x1fa6a0,
    hide: ['Headwear', 'Beard'],
    palette: { top: 0x9a4f34, bottom: 0x2c3340, footwear: 0x2a2622, body: 0xb98b68 },
  },
  'staff-michelle': {
    role: 'staff',
    label: 'Staff · Michelle in casual clothes',
    base: 'staff-michelle',
    height: 1.68,
    badge: 0x1fa6a0,
    hide: [],
    palette: { outfit: 0xffffff },
  },
  'staff-michelle-cool': {
    role: 'staff',
    label: 'Staff · Michelle, cool daylight grade',
    base: 'staff-michelle',
    height: 1.63,
    badge: 0x1fa6a0,
    hide: [],
    palette: { outfit: 0xe4ebf4 },
  },
  'staff-fallback': {
    role: 'staff',
    label: 'Staff · rigged fallback (no face mesh)',
    base: 'mannequin-xbot',
    height: 1.76,
    badge: 0x1fa6a0,
    hide: [],
    palette: { suit: 0x33414f },
  },
};

export function lookNames() {
  return Object.keys(LOOKS);
}

export function getLook(name) {
  const look = LOOKS[name];
  if (!look) throw new Error(`unknown look: ${name}`);
  return look;
}

export function looksFor(role) {
  return Object.keys(LOOKS).filter((name) => LOOKS[name].role === role);
}

/** A human height, in metres, that the room can stand on its floor. */
export const MIN_HEIGHT = 1.5;
export const MAX_HEIGHT = 1.95;

/**
 * Which palette role a mesh or material name plays on a character. The pack's
 * three bases name their clothes differently (`Wolf3D_Outfit_Top`, `Ch03_Body`,
 * `Beta_Joints_MAT`), so one matcher covers them all.
 */
export function clothRole(name) {
  const key = String(name || '').toLowerCase();
  if (/headwear|hair|fringe|pony|hat$|cap$/.test(key)) return 'headwear';
  if (/beard|brow|lash/.test(key)) return 'beard';
  if (/outfit_top|shirt|jacket|blazer|overshirt|knit|sweater|top$/.test(key)) return 'top';
  if (/outfit_bottom|trouser|pants|jeans|chino|bottom$|skirt/.test(key)) return 'bottom';
  if (/outfit_footwear|footwear|shoe|boot|sneaker/.test(key)) return 'footwear';
  if (/eye|teeth|tooth/.test(key)) return 'face';
  if (/beta_joints|beta_highlimbs|limbs|joints|mannequin/.test(key)) return 'suit';
  if (/ch03_body/.test(key)) return 'outfit';
  if (/wolf3d_body$|wolf3d_skin|^body$|^skin$/.test(key)) return 'body';
  return 'other';
}

/** Does a look hide this mesh / material name? */
export function hides(look, name) {
  return (look.hide || []).some((pattern) => new RegExp(pattern, 'i').test(String(name || '')));
}

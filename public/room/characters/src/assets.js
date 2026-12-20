/* The lib.js of the pack: the ready assets the characters load. Pure data, no
 * three.js import, so `node:test` checks every path and every licence entry.
 * The pack shares the room folder `/room/characters/`. */

export const PACK_ROOT = '/room/characters';

export const BASES = {
  'founder-rpm': {
    file: 'assets/founder-rpm.glb',
    label: 'Founder / staff — human in real clothes, 67-joint rig',
    source: 'three.js r187 examples/models/gltf/readyplayer.me.glb',
    licence: 'three.js MIT example file (MIT) — avatar exported from Ready Player Me',
    // Which way the model's own face points: 0 = +Z (towards a camera on +Z),
    // Math.PI = -Z (the room's own Xbot and Michelle both face -Z and the HQ
    // turns its holder by Math.PI for them; the loader turns the root instead).
    yaw: 0,
    // The founder base is bound in an A-pose, not a T-pose: its arms already
    // rest ~60 degrees below horizontal (measured: rest arm direction
    // (0.50, -0.86, -0.07)). A clip authored from a T-pose has to give these
    // two bones back that rest angle before its own delta is applied, or the
    // arms cross the body. Values are XYZ Euler radians in the armature frame.
    restOffsets: { LeftArm: [0, 0, -1.044], RightArm: [0, 0, 1.044] },
    triangles: 15817,
    bones: 67,
    materials: [
      'Wolf3D_Eye',
      'Wolf3D_Skin',
      'Wolf3D_Teeth',
      'Wolf3D_Beard',
      'Wolf3D_Headwear',
      'Wolf3D_Body',
      'Wolf3D_Outfit_Bottom',
      'Wolf3D_Outfit_Footwear',
      'Wolf3D_Outfit_Top',
    ],
  },
  'staff-michelle': {
    file: 'assets/staff-michelle.glb',
    label: 'Staff — human in casual clothes, Mixamo 65-joint rig',
    source: 'three.js r187 examples/models/gltf/Michelle.glb',
    licence: 'three.js MIT example file (MIT) — character from Mixamo (royalty-free commercial use)',
    yaw: 0,
    triangles: 28106,
    bones: 65,
    materials: ['Ch03_Body'],
  },
  'mannequin-xbot': {
    file: 'assets/mannequin-xbot.glb',
    label: 'Fallback — rigged humanoid mannequin with seven mocap clips',
    source: 'three.js r187 examples/models/gltf/Xbot.glb',
    licence: 'three.js MIT example file (MIT) — character from Mixamo (royalty-free commercial use)',
    yaw: Math.PI,
    triangles: 49112,
    bones: 67,
    materials: ['Beta_Joints_MAT', 'asdf1:Beta_HighLimbsGeoSG2'],
  },
};

/**
 * The LOD files the CI build writes beside the base files. A LOD that was not
 * built yet is simply absent: the character loader falls back to the level it
 * has, so a clone of the repository before the first CI run still works.
 */
export const LOD_FILES = {
  'founder-rpm': { lod1: 'assets/lod/founder-rpm.lod1.glb', lod2: 'assets/lod/founder-rpm.lod2.glb' },
  'staff-michelle': { lod1: 'assets/lod/staff-michelle.lod1.glb', lod2: 'assets/lod/staff-michelle.lod2.glb' },
  'mannequin-xbot': { lod1: 'assets/lod/mannequin-xbot.lod1.glb', lod2: 'assets/lod/mannequin-xbot.lod2.glb' },
};

/** Every URL the pack can ask the server for; tests assert each one exists. */
export function assetUrls() {
  const urls = [];
  for (const base of Object.values(BASES)) urls.push(`${PACK_ROOT}/${base.file}`);
  for (const pairs of Object.values(LOD_FILES)) {
    for (const file of Object.values(pairs)) urls.push(`${PACK_ROOT}/${file}`);
  }
  return urls;
}

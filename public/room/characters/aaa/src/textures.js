/* PBR texture streaming for the AAA characters.
 *
 * The GLB ships geometry, skeleton, morph targets and animation; every map is
 * a separate file (albedo JPEG, OpenGL normal WebP, roughness JPEG, RGBA
 * cutout, at 512 / 1024 / 2048) streamed in a fixed priority order: a 512
 * albedo first so the person is dressed at once, then 1K normals and
 * roughness, then the 2K maps on a desktop budget or the 1K ones on a phone.
 * The loader yields to the browser between files so streaming never blocks a
 * frame, and reports its real progress and bytes for the tests.
 *
 * No three.js import: THREE is passed in, so the module is pure JavaScript and
 * `node:test` can read its queue order without installing anything.
 */

export const TIERS = [512, 1024, 2048];

export const STREAM_BUDGET = {
  ultra: { final: 2048, budgetMB: 140, anisotropy: 8 },
  high: { final: 2048, budgetMB: 110, anisotropy: 4 },
  low: { final: 1024, budgetMB: 64, anisotropy: 2 },
  phone: { final: 1024, budgetMB: 48, anisotropy: 1 },
};

/**
 * The order a person's textures stream in, as `slot:kind@tier` steps. A phone
 * stops at 1024, a desktop finishes at 2048; the first frame always gets a
 * 512 albedo so nobody is ever an untextured mannequin.
 */
export function streamPlan(slots, finalSize = 2048, kinds = ['albedo', 'normal', 'roughness', 'opacity']) {
  const steps = [];
  const push = (slot, kind, tier) => {
    if (tier <= finalSize) steps.push(`${slot}:${kind}@${tier}`);
  };
  for (const slot of slots) push(slot, 'albedo', 512);
  for (const slot of slots) push(slot, 'roughness', 512);
  for (const slot of slots) push(slot, 'albedo', 1024);
  for (const slot of slots) push(slot, 'normal', 1024);
  for (const slot of slots) push(slot, 'roughness', 1024);
  for (const slot of slots) push(slot, 'opacity', 1024);
  for (const slot of slots) push(slot, 'albedo', 2048);
  for (const slot of slots) push(slot, 'normal', 2048);
  for (const slot of slots) push(slot, 'roughness', 2048);
  return steps.filter((step) => {
    const [rest, tierText] = step.split('@');
    const kind = rest.split(':')[1];
    return kinds.includes(kind) && Number(tierText) >= 512;
  });
}

function fallbackBitmapLoader() {
  return async (url) => {
    if (typeof createImageBitmap === 'function' && typeof fetch === 'function') {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${response.status} ${url}`);
      return createImageBitmap(await response.blob());
    }
    return new Promise((resolve, reject) => {
      const image = new Image();
      image.crossOrigin = 'anonymous';
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error(`image failed: ${url}`));
      image.src = url;
    });
  };
}

function nextTick() {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => resolve());
    else setTimeout(resolve, 0);
  });
}

/** A 1×1 neutral map (white or the flat normal) in the map's colour space. */
function placeholderTexture(THREE, rgba, colorSpace) {
  const texture = new THREE.DataTexture(new Uint8Array(rgba), 1, 1, THREE.RGBAFormat);
  texture.colorSpace = colorSpace;
  texture.flipY = false; // glTF UVs
  texture.generateMipmaps = false;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.needsUpdate = true;
  return texture;
}

/** One material that receives streamed maps (skin, cloth or hair). */
export class MaterialSlot {
  constructor(THREE, slot, material, basePath, role) {
    this.THREE = THREE;
    this.slot = slot;
    this.material = material;
    this.basePath = basePath;
    this.role = role;
    this.current = {};
    this.bytes = 0;
    this.textures = [];
    this.tier = 0;
    // The body and head materials carry neutral 1×1 placeholder maps from the
    // start (white for albedo/roughness, the flat normal for the normal map):
    // multiplying the material's own base colour and roughness by white
    // changes nothing, so the look before a bitmap arrives is the same base
    // colour as with no map, the shader compiles once with all three map
    // slots present, and each streamed bitmap replaces a placeholder without
    // recompiling the program.
    if (slot === 'body' || slot === 'head') {
      const albedo = placeholderTexture(THREE, [255, 255, 255, 255], THREE.SRGBColorSpace);
      const normal = placeholderTexture(THREE, [128, 128, 255, 255], THREE.NoColorSpace);
      const roughness = placeholderTexture(THREE, [255, 255, 255, 255], THREE.NoColorSpace);
      albedo.name = `${slot}:albedo@placeholder`;
      normal.name = `${slot}:normal@placeholder`;
      roughness.name = `${slot}:roughness@placeholder`;
      material.map = albedo;
      material.normalMap = normal;
      material.roughnessMap = roughness;
      this.current = { albedo, normal, roughness };
      this.textures.push(albedo, normal, roughness);
    }
  }

  setMap(kind, bitmap, tier, anisotropy = 4) {
    const THREE = this.THREE;
    const texture = new THREE.Texture(bitmap);
    texture.colorSpace = kind === 'albedo' || kind === 'opacity' ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    texture.flipY = false; // glTF UVs
    texture.anisotropy = anisotropy;
    texture.needsUpdate = true;
    texture.name = `${this.slot}:${kind}@${tier}`;
    const old = this.current[kind];
    if (old) old.dispose();
    this.textures.push(texture);
    this.current[kind] = texture;
    if (old) this.textures = this.textures.filter((entry) => entry !== old);
    const material = this.material;
    if (kind === 'albedo') {
      material.map = texture;
      material.color.setHex(0xffffff);
    } else if (kind === 'normal') {
      material.normalMap = texture;
      material.normalScale.setScalar(this.role === 'skin' ? 0.85 : 1.0);
    } else if (kind === 'roughness') {
      material.roughnessMap = texture;
      material.roughness = 1;
      material.metalness = 0;
    } else if (kind === 'opacity') {
      // The Rocketbox cutout (hair, lashes) is an RGBA map: its own colour and
      // its alpha, cut out rather than blended, so it never sorts wrong.
      material.map = texture;
      material.alphaMap = texture;
      material.color.setHex(0xffffff);
      material.transparent = false;
      material.alphaTest = 0.42;
      material.roughness = 0.62;
      material.metalness = 0;
      material.side = THREE.DoubleSide;
    }
    material.needsUpdate = true;
    this.tier = Math.max(this.tier, kind === 'albedo' ? tier : this.tier);
  }

  dispose() {
    for (const texture of this.textures) texture.dispose();
    this.textures = [];
  }
}

/**
 * Stream every map of one character in the plan's order. `manifest` is the
 * textures.json written by prepare-textures.py; `slots` maps a slot name to a
 * MaterialSlot. Resolves with the real bytes and step count.
 */
export async function streamTextures({
  manifest,
  basePath,
  slots,
  finalSize = 2048,
  anisotropy = 4,
  budgetMB = 120,
  loadBitmap = fallbackBitmapLoader(),
  onStep = null,
  shouldStop = null,
}) {
  const plan = streamPlan(Object.keys(slots), finalSize, ['albedo', 'normal', 'roughness', 'opacity']);
  let steps = 0;
  let bytes = 0;
  let skipped = 0;
  const budget = budgetMB * 1048576;
  for (const step of plan) {
    if (shouldStop && shouldStop()) break;
    const [rest, tierText] = step.split('@');
    const [slot, kind] = rest.split(':');
    const tier = Number(tierText);
    const map = manifest.maps[`${kind}:${slot}`];
    const file = map && map.files && map.files[String(tier)];
    if (!file) {
      skipped += 1;
      continue;
    }
    if (bytes + file.bytes > budget && kind !== 'albedo') {
      skipped += 1;
      continue;
    }
    try {
      const bitmap = await loadBitmap(`${basePath}/${file.file}`);
      slots[slot].setMap(kind, bitmap, tier, anisotropy);
      bytes += file.bytes;
      steps += 1;
      if (onStep) onStep({ step, tier, slot, kind, bytes, steps });
    } catch (error) {
      skipped += 1;
      if (onStep) onStep({ step, tier, slot, kind, error: String(error.message || error) });
    }
    await nextTick();
  }
  return { steps, bytes, skipped, plan: plan.length };
}

# Startup HQ character pack

Realistic people for ONE ROOM's Startup HQ: a founder and staff in business casual clothes, on one
standard skeleton (the Mixamo biped), with seven motions and three quality tiers — built for the
newest three.js (r187) and for phones. It is a self-contained library: it changes no engine file
and no Startup HQ file.

```
public/room/characters/
  preview.html            comparison studio (open /room/characters/preview.html)
  preview.js              the studio's scenes, clip scrubbing and measurements
  src/skeleton.js         standard skeleton contract + rig aliases + coverage report
  src/clips.js            Idle, Walk, Run, Sit, Talk, Typing, Gesture (pure keyframe data)
  src/looks.js            founder and staff appearances (business casual palettes, heights)
  src/lod.js              quality tiers (ultra / high / low / phone), LOD distances, texture budget
  src/character.js        load, dress, animate, swap LOD (ES module r160+/r187 and r128 helper)
  src/assets.js           the asset list and the licences index
  assets/*.glb            the three licensed bases (founder-rpm, staff-michelle, mannequin-xbot)
  assets/lod/*.glb        LOD1 / LOD2 levels written by CI, with manifest.json
  vendor/three/           three.js 0.187.0 (MIT) ES modules, unmodified
```

Documents: [research and decision record](../../docs/character-art/RESEARCH.md),
[licences](../../docs/character-art/LICENSES.md) and
[the real test report](../../docs/character-art/REPORT.md).

## Use it on the new three.js (r160+, tested on r187)

```html
<script type="importmap">
  { "imports": { "three": "/room/characters/vendor/three/three.module.js" } }
</script>
<script type="module">
  import { loadCharacter, pickTier } from '/room/characters/src/index.js';

  const tier = pickTier({ width: innerWidth, height: innerHeight, pixelRatio: devicePixelRatio });
  const founder = await loadCharacter('founder-navy', { tier });
  scene.add(founder.holder);
  founder.play('idle');

  // every frame
  founder.update(dt, camera); // swaps LOD by distance, then steps the mixer
</script>
```

Clips: `idle`, `walk`, `run`, `sit`, `talk`, `typing`, `gesture`. Seated clips (`sit`, `typing`)
lower the hips in the clip itself, so the holder stays on the floor. Every clip is a delta from
the rig's bind pose and the loader writes `q = frame⁻¹ · (delta · offset⁻¹) · frame · rest`, so one
clip plays the same on all three rigs, whose rest orientations differ; `offset` is the founder
base's A-pose arm angle (its arms rest 60° down), which is given back before the delta is applied.
The loader also turns each base to face +Z by its declared `yaw`, so the holder's rotation is free
for the room's own facing. Looks: `founder-navy`, `founder-charcoal`, `founder-teal`, `staff-olive`,
`staff-sand`, `staff-rust`, `staff-michelle`, `staff-michelle-cool`, `staff-fallback`.

## Use it on the room's r128 build

```js
const person = await loadCharacterOn(THREE, {
  loader: new THREE.GLTFLoader(),
  clone: THREE.SkeletonUtils.clone,
}, 'staff-michelle', { tier: 'high' });
scene.add(person.holder);
person.play('walk');
```

The skeleton comes out with bare standard names (`Hips`, `LeftArm`, …), so a room's own
`findBone(root, 'Spine2')` keeps working.

## Tests

- `node --test tests/character-art.test.js` — needs nothing installed: checks the GLBs on disk,
  the skeleton contract, the seven clips, the looks and the tiers.
- `.github/workflows/character-art.yml` — builds the LOD files with `@gltf-transform`, audits every
  GLB, loads and animates the pack in real Chromium (desktop, Pixel 7, iPhone 13), writes the
  comparison images into `docs/character-art/images/` and the measured report into
  `docs/character-art/REPORT.md`.

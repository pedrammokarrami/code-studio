# Startup HQ — AAA character pack

Realistic business-formal people for ONE ROOM's Startup HQ: the Microsoft
Rocketbox **Business** avatars (MIT) converted to GLB with the standard biped
skeleton, 52 ARKit + 15 viseme blendshapes, nine mocap clips, streamed PBR maps
and a facial / finger / posture system. No Ready Player Me or Mixamo asset is
in this folder — the v1 pack stays in `../` for comparison only.

```
public/room/characters/aaa/
  studio.html, studio.js     the AAA studio page (open /room/characters/aaa/studio.html)
  assets/founder.glb         Business_Male_01   (founder)
  assets/staff-male.glb      Business_Male_02   (staff)
  assets/staff-female.glb    Business_Female_01 (staff)
  assets/manifest.json       bytes, triangles, joints, blendshapes, clips
  textures/<person>/         streamed PBR tiers: albedo 512/1024/2048 JPEG,
                             OpenGL normal WebP, roughness JPEG (1 - specular),
                             hair RGBA cutout WebP, textures.json manifest
  src/skeleton-aaa.js        Rocketbox Biped -> standard biped names
  src/facial.js              8 expressions, blink schedule, saccades, gaze,
                             text -> 15 visemes lip sync with co-articulation
  src/motion.js              posture drift (breath, weight shift), finger curl /
                             typing taps / point, world-axis look-at
  src/textures.js            progressive 512 -> 1024 -> 2048 streaming queue
  src/character-aaa.js       load, stream, play clips, drive the face and hands
  src/lighting.js            procedural glass-room PMREM + soft shadow lights
```

## Use it

```html
<script type="importmap">
  { "imports": { "three": "/room/characters/vendor/three/three.module.js" } }
</script>
<script type="module">
  import { loadAaaCharacter } from '/room/characters/aaa/src/index.js';

  const person = await loadAaaCharacter('founder', { tier: 'high' });
  scene.add(person.holder);
  person.play('idle');                      // idle | idle_breathe | idle_look | talk | wave | sit | sit_chair | walk | run
  person.setExpression('friendly');         // neutral | friendly | smile | surprise | thinking | focused | skeptical | concerned
  person.say('Hello team, welcome to Startup HQ.');  // viseme lip sync
  person.setFinger('typing');               // relaxed | curl | typing | point
  person.lookAt(someWorldPoint);            // head and neck turn toward it

  // every frame
  person.update(dt, camera);
</script>
```

Tiers: `ultra` and `high` stream up to 2048 albedo/normal, `low` and `phone`
stop at 1024 with a smaller byte budget and no shadows. `walk` and `run` carry
Rocketbox root motion; the runtime keeps them in place while the room moves the
holder.

## Tests

- `node --test tests/character-art-aaa.test.js` — no dependencies: skeleton
  map, blendshape contract, expressions, blink schedule, lip sync, finger
  layers, streaming plan, and (once built) the GLBs on disk.
- `.github/workflows/character-art-aaa.yml` — fetches Rocketbox, converts in
  Blender, builds textures, runs Chromium on desktop / Pixel 7 / iPhone 13,
  composes before/after sheets and writes `docs/character-art/aaa/REPORT.md`.

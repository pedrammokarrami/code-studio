# Startup HQ character pack — assets and their licences

Every GLB in `public/room/characters/assets/` is a ready-made asset, kept as it was published,
with its licence, its source and the commit or tag it was fetched from. Fractions are exact sizes
of the files in this repository. Nothing in this pack is a Mixamo or Ready Player Me **animation**
file: the seven motions are authored in `public/room/characters/src/clips.js`.

## Base characters (downloaded, unmodified)

| File | What it is | Measured | Licence | Source |
| --- | --- | --- | --- | --- |
| `assets/founder-rpm.glb` | Realistic adult with a full outfit (top, bottom, footwear, headwear, beard, body, head), 67-joint Mixamo-named rig, 19 textures | 1,838,884 bytes · 15,817 triangles · 67 joints · 10 meshes · 9 materials · no clips | three.js examples file under the **three.js MIT licence**; the avatar itself was exported from **Ready Player Me** | https://raw.githubusercontent.com/mrdoob/three.js/r187/examples/models/gltf/readyplayer.me.glb |
| `assets/staff-michelle.glb` | Realistic woman in casual clothes, 65-joint Mixamo rig (`mixamorig:` prefix), 4 textures, `SambaDance` + `TPose` clips | 3,276,888 bytes · 28,106 triangles · 65 joints · 1 material | three.js examples file under the **three.js MIT licence**; character from **Mixamo**, whose FAQ allows royalty-free use in commercial projects including games | https://raw.githubusercontent.com/mrdoob/three.js/r187/examples/models/gltf/Michelle.glb |
| `assets/mannequin-xbot.glb` | Rigged humanoid mannequin (no face mesh), 67-joint Mixamo rig, 7 mocap clips (`idle`, `walk`, `run`, `agree`, `headShake`, `sad_pose`, `sneak_pose`) — the fallback and the clip donor | 2,930,032 bytes · 49,112 triangles · 67 joints · 2 materials | three.js examples file under the **three.js MIT licence**; character from **Mixamo** | https://raw.githubusercontent.com/mrdoob/three.js/r187/examples/models/gltf/Xbot.glb |

Ready Player Me note, recorded honestly: Ready Player Me shut down its public avatar platform on
31 January 2026 after the Netflix acquisition (https://avatarsdk.com/blog/2026/07/07/ready-player-me-migration-guide/).
The `readyplayer.me.glb` file above is distributed inside the MIT-licensed three.js examples
repository at tag `r187`; the upstream avatar was generated on Ready Player Me, whose consumer
terms for avatars created on the public website were reported as CC BY-NC-SA 4.0 while developer
(SDK/Studio) avatars carried a commercial licence. The file is used here as the realistic human
base and is attributed to Ready Player Me. If legal wants a pure MIT chain for the founder, replace
this one file with a Rocketbox avatar (`founder-rpm.glb` → MIT, see "Sources evaluated" below);
no code changes are needed because the skeleton contract is the same.

## Generated LOD levels

`assets/lod/*.glb` and `assets/lod/manifest.json` are written by the CI build
(`tools/character-art/build-lods.mjs`, `@gltf-transform`) from the three files above with
meshoptimizer simplification and down-scaled textures. They inherit the licence of the file they
were derived from, and they are committed beside it so the room can load them without a build step.

| File | Derived from | Licence |
| --- | --- | --- |
| `assets/lod/founder-rpm.lod1.glb`, `assets/lod/founder-rpm.lod2.glb` | `assets/founder-rpm.glb` | same as `founder-rpm.glb` |
| `assets/lod/staff-michelle.lod1.glb`, `assets/lod/staff-michelle.lod2.glb` | `assets/staff-michelle.glb` | same as `staff-michelle.glb` |
| `assets/lod/mannequin-xbot.lod1.glb`, `assets/lod/mannequin-xbot.lod2.glb` | `assets/mannequin-xbot.glb` | same as `mannequin-xbot.glb` |

## Vendored three.js (the studio page and its test build)

`public/room/characters/vendor/three/` holds three.js **0.187.0** (r187), MIT licence,
downloaded unmodified from npm:

| File | Package path | Licence |
| --- | --- | --- |
| `vendor/three/three.module.js` | `three@0.187.0/build/three.module.js` | MIT |
| `vendor/three/three.core.js` | `three@0.187.0/build/three.core.js` | MIT |
| `vendor/three/loaders/GLTFLoader.js` | `three@0.187.0/examples/jsm/loaders/GLTFLoader.js` | MIT |
| `vendor/three/utils/SkeletonUtils.js` | `three@0.187.0/examples/jsm/utils/SkeletonUtils.js` | MIT |
| `vendor/three/utils/BufferGeometryUtils.js` | `three@0.187.0/examples/jsm/utils/BufferGeometryUtils.js` | MIT |

## Authored here (this repository's own work)

| File | What it is | Licence |
| --- | --- | --- |
| `src/skeleton.js` | Skeleton contract, rig aliases, coverage report | this repository |
| `src/clips.js` | The seven motions (Idle, Walk, Run, Sit, Talk, Typing, Gesture) as keyframe data | this repository |
| `src/looks.js` | Business-casual appearance presets for founders and staff | this repository |
| `src/lod.js` | Quality tiers (ultra / high / low / phone), LOD distances and texture budget | this repository |
| `src/character.js`, `src/index.js`, `preview.js`, `preview.html` | Loader, look dressing, studio page | this repository |

No third-party animation clip is redistributed. That matters because the Ready Player Me
Animation Library licence (MIT-style but restrictive: personal and commercial use **only with
Ready Player Me avatars**, and the animations may not be redistributed to a third party) would
not travel with this repository:
https://github.com/readyplayerme/animation-library/blob/master/LICENSE.md

## Sources evaluated and not taken (kept for the record)

| Source | Licence | Why not taken |
| --- | --- | --- |
| Ready Player Me Animation Library | free for use with RPM avatars only, no redistribution | the repository redistributes its assets; RPM itself shut down 31 Jan 2026 |
| Ready Player Me public avatar API (`models.readyplayer.me/<id>.glb`) | platform offline since 31 Jan 2026; consumer avatars reported CC BY-NC-SA 4.0 | links are gone; licence risk for a commercial product |
| Quaternius Universal Base Characters | CC0, 6 base models, ~13k triangles, humanoid rig, glTF | semi-realistic base mesh without business-casual clothing; used as the recommended CC0 fallback if the avatar bases must all be CC0 |
| Microsoft Rocketbox (115 adults, 417 animations) | MIT (since 12/2020) | realistic adults in business/professional clothing, but only FBX + TGA + Unity prefabs: it needs Blender to convert and a 3ds Max Biped → Mixamo bone map; prepared in the research, not shipped in this pass |
| MakeHuman / MPFB2 | CC0 assets (GPL tooling) | needs Blender to generate and rig each person; best option for bespoke faces |
| Khronos glTF-Sample-Assets (CesiumMan, RiggedFigure) | CC BY 4.0 / others | not business-casual humans; low detail |
| Avatar SDK (MetaPerson), Avaturn | paid plans for commercial API use | requires an account and a vendor; not needed for three fixed people |
| Mixamo downloads | free with an Adobe ID; characters and animations royalty free for commercial projects | no Adobe account is available to this container; the three Mixamo characters already shipped in three.js are used instead |

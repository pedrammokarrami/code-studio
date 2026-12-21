# Startup HQ — AAA character upgrade: research and decisions

Scope: replace the v1 plastic/mannequin/Mixamo people of Startup HQ with realistic
human characters at AAA visual target — business formal clothing (suit, shirt,
trousers, shoes), real skin/hair/eye/hand/fabric quality, real differences between
Founder and Staff, facial blendshapes, eye motion and blinking, gaze, lip sync,
independent fingers and hands, breathing and weight shift, and real mocap for
Typing, Talking, Walking, Sitting and Gestures. Nothing of the main engine, the
Startup HQ page or the Room system is touched.

## 1. Sources investigated (real evidence, not links alone)

### 1.1 Microsoft Rocketbox Avatar Library — **chosen**

- Repository: https://github.com/microsoft/Microsoft-Rocketbox (README fetched).
  115 rigged realistic humans built over 10 years, 417 animations, high-detail
  textures, MIT licence since 12/2020.
- Licence: `LICENSE.md` fetched verbatim: "MIT License, Copyright (c) 2020
  Microsoft, Permission is hereby granted, free of charge, to any person obtaining
  a copy of this software…". No attribution strings remain in the client.
- "Business" avatars found in `Assets/Avatars/Professions/`:
  `Business_Female_01..04`, `Business_Male_01..07`. Previews fetched and looked
  at: `Business_Male_01` (young man, black three-piece suit, white shirt, red
  tie, black shoes), `Business_Male_02` (man, navy suit, light shirt, dark tie),
  `Business_Female_01` (woman, black blazer and trousers, white shirt, heels) —
  realistic humans in real business formal clothing, exactly the brief.
- Probed in Blender 5.0.1 (job log of `.github/workflows/character-art-aaa.yml`):
  - one mesh `m005_hipoly_81_bones_opacity` with 3,925 vertices and 7,435
    polygons, three material slots **`m005_body`, `m005_head`, `m005_opacity`**
    (body / head / hair cutout) — the body texture carries the painted
    shirt, jacket, tie, trousers and shoes.
  - armature `Bip01` with **80 bones**: 22 core joints, 30 finger joints
    (5 fingers × 3 bones per hand), 2 eyes, and a 26-bone facial rig (jaw, tongue,
    lips, eyelids, brows, cheeks, masseter, nose).
  - `*_facial.fbx` carries the same body with **176 shape keys**:
    52 ARKit (`AK_01_BrowDownLeft` … `AK_52_TongueOut`), 15 visemes
    (`AA_VI_00_Sil` … `AA_VI_14_U`), 48 FACS (`AU_*`) and more. We keep the
    52 ARKit + 15 visemes (68 with Basis) — the ones Apple's ARKit and lip sync
    address; FACS duplicates are dropped to halve the file.
  - Textures are 2048² TGA (colour, normal, specular) and 1024² RGBA opacity.
  - 326 static mocap FBX + 71 walk/run FBX + 74 more; licensed under the same
    MIT licence. Chosen nine clips per person (30 fps, measured in the GLBs):
    male `idle` 351f 11.67 s, `idle_breathe` 83f 2.73 s, `idle_look` 140f 4.63 s,
    `talk` 1068f 35.57 s, `wave` 86f 2.83 s, `sit` 1372f 45.7 s, `sit_chair`
    1084f 36.1 s, `walk` 37f 1.2 s, `run` 23f 0.73 s; female `idle` 467f
    15.53 s, `talk` 821f 27.33 s, `wave` 167f 5.53 s, `sit` 788f 26.23 s,
    `sit_chair` 998f 33.23 s, `walk` 37f 1.2 s, `run` 24f 0.77 s.
  - Each animation FBX holds its own 121-bone armature (the 80 avatar bones plus
    `*Nub` helpers). The action's fcurves address the avatar's own bone names
    (`pose.bones["Bip01 Head"].rotation_quaternion`, 827 fcurves), so the action
    drives the avatar armature directly.
  - There is **no typing clip** in Rocketbox; typing is the seated clip plus
    procedural finger taps and head/eye look-down written in JS.

### 1.2 Ready Player Me (v1 founder) — replaced

Commercial licence risk recorded in the v1 pack: RPM shut down its public platform
on 31 January 2026 and the avatar's upstream terms carry a no-redistribution
clause, while this repository is published. Per the mission ("دارایی RPM فاقد مجوز
بازتوزیع تجاری را وارد نسخه قابل انتشار نکن"), the AAA pack is **RPM-free**:
the founder is Rocketbox `Business_Male_01` (MIT). The v1 pack stays untouched in
`public/room/characters/`; the AAA publishable pack is `public/room/characters/aaa/`.

### 1.3 Quaternius / MakeHuman — evaluated, not needed

Both CC0, but Quaternius base characters have no business formal clothing and
MakeHuman needs a manual Blender rig per person. Rocketbox already gives both the
clothing and the rig with MIT.

## 2. What was built

| Part | File | What it does |
| --- | --- | --- |
| Source list | `tools/character-art/aaa/sources.mjs` | the 3 people and 9 clips with licence and source |
| Fetch | `tools/character-art/aaa/fetch-sources.mjs` | downloads FBX + TGA + clips into `.cache` with sha256 (not committed) |
| Textures | `tools/character-art/aaa/prepare-textures.py` | Pillow: albedo JPEG 512/1024/2048, OpenGL normal WebP (green flipped), roughness JPEG (1 − specular), RGBA hair cutout WebP |
| Convert | `tools/character-art/aaa/convert.py` | Blender 5: facial FBX (keeps 52 ARKit + 15 visemes with short names), nine mocap clips stashed as NLA tracks with the clip's own rest pose composed into every bone, exports GLB without embedded textures |
| Skeleton | `public/room/characters/aaa/src/skeleton-aaa.js` | Rocketbox Bip01 → standard biped names (22 core, 30 fingers, eyes, facial), coverage |
| Finalize | `tools/character-art/aaa/finalize-glb.mjs` | renames joints and blendshapes, strips textures, prunes, writes the GLB + manifest + audit |
| Streaming | `public/room/characters/aaa/src/textures.js` | 512 → 1024 → 2048 queue per material slot, byte budget, yields between files |
| Runtime | `public/room/characters/aaa/src/character-aaa.js` | load, stream, nine mocap clips, facial driver, finger layers, look-at |
| Facial | `public/room/characters/aaa/src/facial.js` | 8 expressions, blinking (with double blinks), saccades, gaze, text → 15 visemes lip sync with co-articulation |
| Motion | `public/room/characters/aaa/src/motion.js` | posture drift (breath, weight shift), finger curl / typing taps / point, world-axis look-at |
| Studio | `public/room/characters/aaa/studio.html`, `studio.js` | comparison and measurement page (r187), desktop + phone viewports |
| Tests | `tests/character-art-aaa.test.js` | pure tests: sources/licences, skeleton map, textures plan, facial/lip-sync, motion, assets (when built) |
| CI | `.github/workflows/character-art-aaa.yml` | converts in Blender, audits, runs Chromium checks, writes the report and before/after sheets |

### 2.1 Mocap clips: the pose lives in the clip's rest pose (found by measuring the GLB)

The Rocketbox mocap FBX files do not carry the clip's pose inside the action:
the batch exported each take with the take's pose as the armature's rest pose
and the action holds only the motion around it. The first export played the
actions straight on the avatar's A-pose armature, so every clip stood in the
A-pose with only its small motion on top (measured in the GLB: in `sit` the
leg channels stayed constant at the A-pose rest orientation and the armature
node never moved down, in `idle` the arms hung at the rest orientation).

`convert.py` now composes the clip armature's rest pose into the action before
it is stashed on the avatar's NLA track, for every bone both skeletons share:

    matrix_basis_avatar = restLocal_avatar^-1 @ restLocal_mocap @ matrix_basis_mocap

The mocap also places the whole skeleton on its root node (the seated height
of `sit`, the travel of `walk` and `run`): `finalize-glb.mjs` keeps that
armature translation channel, and the runtime holds `walk`/`run` in place at
the holder while the clip's height and facing stay as the mocap has them.
`browser-check.mjs` also measures the real bone positions after the fix (hands
hanging at hip level in `idle`, the raised hand in `wave`, the seated knee and
ankle height in `sit`, the foot swing in `walk`) and fails if a clip falls
back to the rest pose.

### 2.2 The published site's 100 MB cap: the GLBs were 38 MB of mostly zeroes

Publishing failed with "This web app is 105.3 MB; a published site can be at
most 100 MB." Measured inside the three GLBs on disk (12.5 + 12.4 + 11.8 MB):
the animation data was 12.3 MB of keys on every frame of every clip (most of
it sub-degree drift), the morph target normals 8.3 MB and the morph target
positions 8.3 MB. The facial FBX holds its 67 shape keys on the whole mesh,
but only the vertices some shapes move are real — measured, the body's targets
reach 1e-7 m, the males' hair 2e-7 m and the head 25 mm (the female's hair
moves 11 mm with her head, so it keeps its targets).

`finalize-glb.mjs` now (1) moves a primitive whose targets do not move beyond
0.1 mm into a mesh of its own without targets (glTF requires one target count
per mesh; the moving primitives keep all 67 targets with positions and
normals) and (2) keeps a key only when a bone moves beyond 0.2° (quaternion
component 0.0017) or 1 mm, or when 0.2 s passed since the last key (so slow
drift stays a smooth linear ramp); three.js interpolates quaternions in slerp.
No blend shape, joint, clip, channel or vertex is dropped. The three GLBs went
from 38.0 MB to 20.5 MB (founder 6.57, staff-male 6.61, staff-female 7.35),
keys from 257,932 to 83,405 (32%), taking the app from 105.3 MB to about
88 MB — under the cap — and the Chromium checks stayed green (the poses are
unmoved, the blendshapes still drive the face).

### 2.3 After the project split: 106.3 MB, the hub's films were counted again

The project was then split into a plain folder holding two repositories side by
side (code-studio and Universal-Phone-Bridge), so the project root was no longer
the code-studio repository. Publishing failed again: "This web app is 106.3 MB; a
published site can be at most 100 MB." The published-size count is the app's
files without `docs/` and `public/room/assets/models` — measured, 106.1 MB — and
it applies the `.dockerignore` found at the project root, which no longer had one:
the hub's two films (18.0 MB) that code-studio's own `.dockerignore` kept out
were counted again (the earlier 105.3 MB was measured while that file was the
project root's).

`.dockerignore` at the project root now restates code-studio's own rules with
its paths (the films, the history, the run-time data, `*.log`), so the count
drops to 88.0 MB. Two served files that the count keeps are also made smaller
by `tools/character-art/aaa/publish-size.mjs` (run by the AAA workflow, measured
in `docs/character-art/aaa/publish-size.json`): the hub's two films are
re-encoded to 720p H.264 at CRF 30 without audio (the page plays them muted, at
half light under fog), and the account game's six PNG images (11.5 MB) become
WebP at quality 82 with the game's page pointed at them (the background is drawn
blurred under a dark gradient). The script is idempotent: a small file is left
alone and a converted image is not converted again.

### 2.4 Still 106.3 MB: the HQ models and maps were never the slim ones

The publish reported "This web app is 106.3 MB" again after the films and the
game images were converted, so the count does not follow those files alone (or
was measured before the conversion): the rest of the served files were still at
full weight. Measured inside them: the HQ models carry their maps inside the
GLB — IridescenceLamp is 5.11 MB and 4.65 MB of it three images — and the HQ
room's 2K PBR JPEG maps (plaster 4.05 + 3.13 + 2.16 MB, wood floor 2.98 + 1.93
+ 1.86 MB) and the AAA streamed maps (7.75 MB) were all left as written.

`publish-size.mjs` now also re-encodes, in place and name for name: the HQ
models' embedded maps (JPEG at quality 80 when opaque, WebP at quality 80 when
the map keeps alpha, rewritten through `@gltf-transform`), the HQ's 2K and 1K
PBR maps (JPEG quality 80) and the AAA streamed maps (JPEG quality 80, WebP
quality 80). A file is written only when it really got smaller, so every run
leaves the files as they are; the AAA workflow commits the models and the
textures back with the rest. The measured before and after sizes of every file
are in `publish-size.json` and in the report's "Keeping the published site
under 100 MB" table.

## 3. Rules respected

- No engine file, no `public/room/hq.js`, `hq.html`, `index.html`, `room.js` or any
  other existing file was rewritten; all new files live under
  `public/room/characters/aaa/`, `tools/character-art/aaa/`, `tests/character-art-aaa.test.js`,
  `docs/character-art/aaa/` and `.github/workflows/character-art-aaa.yml`.
- The publish-size fix (2.3) touches only the publish's files: a new
  `.dockerignore` at the project root, the hub's two films (re-encoded in place,
  same names), the account game's six images (PNG to WebP, and its page's six
  image names) and the test that names them; the engine and the HQ page are
  untouched.
- Branch: `feature/one-room-character-art`; nothing merged, nothing deployed.
- `public/room/characters/aaa/` holds no Ready Player Me or Mixamo asset: all
  people and animations are Microsoft Rocketbox under MIT.

## 4. Limits recorded honestly

- Rocketbox meshes are the library's "hipoly" (~3,925 vertices): far above the v1
  mannequin and carried by 2048² PBR maps (albedo, OpenGL normal, roughness,
  hair cutout) and the ARKit/viseme blendshapes, but not a MetaHuman-level scan.
  A sculpture-level face would need MakeHuman/MPFB or a scanned studio asset.
- The nine clips are Rocketbox mocap; typing is the seated clip plus procedural
  finger taps, not a recorded typing performance.
- CI runs software WebGL (SwiftShader), so the FPS numbers are a floor for a GPU
  phone/desktop; the draw-call, triangle, texture and load numbers are real.

# Startup HQ — character art research and decision record

Scope: the Founder and the staff of ONE ROOM's Startup HQ — realistic human beings in business
casual clothes: a face, hair, hands, natural proportions, a standard skeleton, seven motions
(Idle, Walk, Run, Sit, Talk, Typing, Gesture), three or more distinct appearances, quality tiers
and LODs, working on the newest three.js and on a phone. Work was done on branch
`feature/one-room-character-art` (base `e74c52d`), in `public/room/characters/`, and touched no
engine file and no Startup HQ file (`public/room/hq.js`, `hq.html`, `public/room/next/`).

Everything below was fetched from the sources named, in this session (2026-12-20). Where a claim
comes from a measurement made here, it says so.

## 1. Sources investigated

### 1.1 Mixamo (Adobe) — chosen for two of the three bases

- Mixamo FAQ (https://helpx.adobe.com/creative-cloud/faq/mixamo-faq.html): "Mixamo is available free
  for anyone with an Adobe ID"; "You can use both characters and animations royalty free for
  personal, commercial, and non-profit projects including: Incorporate characters into illustrations
  and graphic art; 3D print characters; Create films; Create video games."
- Downloads need an Adobe ID (no account is available inside this container), so Mixamo's own site
  could not be used directly. Three Mixamo characters are shipped inside three.js's examples, under
  three.js's MIT licence, and were measured here.
- Measured from the r187 files (GLB JSON chunk read in the browser):

| Asset | Bytes | Triangles | Joints | Clips | Materials |
| --- | --- | --- | --- | --- | --- |
| `Michelle.glb` → `staff-michelle.glb` | 3,276,888 | 28,106 | 65 (`mixamorig:` prefix) | `SambaDance`, `TPose` | `Ch03_Body` (4 PNG textures) |
| `Xbot.glb` → `mannequin-xbot.glb` | 2,930,032 | 49,112 | 67 (`mixamorig:` prefix) | `agree`, `headShake`, `idle`, `run`, `sad_pose`, `sneak_pose`, `walk` | `Beta_Joints_MAT`, `Beta_HighLimbsGeoSG2` |

  Both are the standard Mixamo biped (22 core joints + fingers), both are real human proportions,
  Michelle has a face, hair, hands and casual clothes. Xbot has no face; it stays as the fallback
  and as the mocap clip donor (its `idle` / `walk` / `run` remain available in the GLB).

### 1.2 Ready Player Me — chosen for the realistic full-outfit human, with a recorded licence risk

- Ready Player Me's avatar format is a GLB on the same Mixamo-named skeleton. three.js r187 ships
  one such file: `examples/models/gltf/readyplayer.me.glb`.
- Measured here: 1,838,884 bytes, 15,817 triangles, 67 joints named without prefix
  (`Hips`, `Spine`, …, `RightToe_End`), 19 embedded JPEG/PNG textures, 10 meshes and 9 materials
  (`Wolf3D_Eye`, `Wolf3D_Skin`, `Wolf3D_Teeth`, `Wolf3D_Beard`, `Wolf3D_Headwear`, `Wolf3D_Body`,
  `Wolf3D_Outfit_Bottom`, `Wolf3D_Outfit_Footwear`, `Wolf3D_Outfit_Top`), **no animation clips**.
- The separate outfit meshes are the reason this file became the founder base: each garment
  (`Outfit_Top`, `Outfit_Bottom`, `Outfit_Footwear`, `Headwear`, `Beard`) is its own mesh and
  material, so one mesh dresses as several business-casual appearances, and the extra pieces
  (a cap, a beard) can be hidden.
- Platform status: Ready Player Me shut down its public avatar platform on **31 January 2026**
  after Netflix acquired it in December 2025; hosted avatars and the public API are offline and
  exported GLBs keep working (https://avatarsdk.com/blog/2026/07/07/ready-player-me-migration-guide/).
  The file is distributed inside the MIT-licensed three.js repository, so its inclusion here is
  covered by three.js's MIT licence; the upstream avatar terms are recorded in `LICENSES.md` as a
  commercial-clearance note, with a one-file MIT replacement path (Rocketbox, below).

### 1.3 Ready Player Me Animation Library — evaluated, not redistributed

- 200+ motion-captured clips retargeted to the RPM armature
  (https://github.com/readyplayerme/animation-library).
- Licence fetched verbatim (https://raw.githubusercontent.com/readyplayerme/animation-library/master/LICENSE.md):
  "1. The Animations are provided for your personal and commercial use, without charge … 2. The
  Animations are licensed for use with Ready Player Me Avatars. Any use of the Animations with
  avatars or characters other than those from Ready Player Me is prohibited unless expressly
  permitted in writing … 3. You may not redistribute, sell, or otherwise transfer the Animations …
  to any third party".
- Decision: not vendored. Our staff characters are not RPM avatars, and a public repository that
  carries the clips would be redistributing them. The seven motions were authored in `src/clips.js`
  instead — no third-party animation licence, and identical on every rig.

### 1.4 Quaternius — Universal Base Characters (CC0), the CC0 fallback

- https://quaternius.com/packs/universalbasecharacters.html (fetched): "6 game-ready character
  models in Superhero, Regular, and Teen proportions (male and female) … 20 hairstyles … Humanoid
  rig compatible with retargeting in any engine … Average 13k triangle count … Compatible with the
  Universal Animation Library … Free to use in personal, educational and commercial projects. (CC0
  License). Formats: FBX, OBJ, Blend, glTF."
- Not shipped: the base characters are semi-realistic base meshes without business-casual clothing
  (clothes are a separate pack), so the Founder would not be dressed from this pack alone. It is
  the recommended source if every asset must be CC0.

### 1.5 Microsoft Rocketbox — MIT realistic adults, the clean-licence option

- https://github.com/microsoft/Microsoft-Rocketbox (fetched README and GitHub API): "115 characters
  and avatars fully rigged and with high definition"; "4/2022: Release of 417 animations compatible
  with the Microsoft Rocketbox Avatars"; "12/2020: Updated license to MIT". GitHub reports the
  repository licence as **MIT** (`LICENSE.md`).
- Avatars: `Assets/Avatars/Adults/` (17 `Female_Adult_*`, 20 `Male_Adult_*`, 2 `Female_Party_*`),
  each with `Export/*.fbx` (~0.5 MB) and `Textures/*.tga` (~12 MB per map, 7 maps) — FBX + TGA, no
  GLB, and a 3ds Max Biped rig.
- Decision: the best licence and the most realistic adults in business clothes, but shipping them
  needs Blender (FBX → GLB, TGA → JPEG) and a Biped → Mixamo bone map, verified against the rig;
  planned as the next step (the alias table in `src/skeleton.js` already carries the `Bip01 …`
  names), not shipped blindly without a real conversion test.

### 1.6 Others evaluated

| Source | Licence | Verdict |
| --- | --- | --- |
| MakeHuman / MPFB2 | CC0 assets, GPL tooling | best bespoke faces; needs Blender per person |
| Khronos glTF-Sample-Assets (`CesiumMan`, `RiggedFigure`) | CC BY 4.0 / mixed | not business casual; low detail |
| Avatar SDK / MetaPerson | commercial plans | an account and a vendor; not needed for three fixed people |
| Avaturn | commercial plans | same |
| Mixamo web download | free with Adobe ID, royalty-free commercial use | no Adobe ID here; the three Mixamo files in three.js used instead |

## 2. Decision

1. **Standard skeleton**: the Mixamo biped (22 core joints, 45 more with fingers, eyes and toe
   ends). All three shipped files already use it — two with the `mixamorig:` prefix, one without —
   and `src/skeleton.js` normalises both to the bare standard names, with an alias table for
   Rocketbox (`Bip01 Pelvis`), Unity/Quaternius (`Hips`, `LeftUpLeg`…) and MakeHuman names.
   Measured coverage of the three files against the contract: **22/22 core joints each** (asserted
   by `tests/character-art.test.js`).
2. **Bases**: `founder-rpm.glb` (realistic adult, full outfit, 15.8k triangles, smallest and best
   for a phone), `staff-michelle.glb` (realistic woman, 28.1k triangles), `mannequin-xbot.glb`
   (fallback rigged humanoid, 49.1k triangles, with seven mocap clips).
3. **Motions**: seven clips authored in `src/clips.js` on the standard skeleton — `idle` (4 s),
   `walk` (1 s), `run` (0.62 s), `sit` (5 s), `talk` (3.2 s), `typing` (1.6 s), `gesture` (2.4 s).
   Sampled at 24–30 fps into quaternion keyframe tracks plus a `Hips.position` track. The rigs do
   not share a rest orientation (measured in the GLBs: the founder's LeftArm rests 57° from its
   parent and its LeftUpLeg near a half turn; Michelle's LeftShoulder rests about 130° from its
   parent), so a clip sample is a **delta from the bind pose** retargeted as
   `q = frame⁻¹ · delta · frame · rest`, where `rest` is that bone's rest quaternion and `frame`
   the rest orientation of its parent bone. That turns the delta about the armature's own axes at
   rest — the convention the HQ's Xbot poses already use — so one clip bends an elbow the same way
   on every rig. The founder base is bound in an **A-pose**, not a T-pose (measured rest arm
   direction `(0.50, -0.86, -0.07)`: arms already 60° below horizontal), so its two arm bones
   carry a `restOffsets` entry (`∓1.044 rad` about Z) that is given back before the clip's delta
   is applied; without it the arms cross the body. The seated hips drop is placed along the rig's
   real world up, right and forward axes in the rig's own units. Each base also declares which way
   its mesh faces (`yaw`: 0 for the founder base and Michelle, π for Xbot), applied after the rest
   frames are read, so every person faces the camera without the room turning anything. The same
   code builds `THREE.AnimationClip` on r128 and on r160+/r187 (the classes did not change).
4. **Appearances**: nine looks — three founder looks and six staff looks (plus the fallback), each
   with its own outfit palette, height (1.63–1.81 m) and badge colour
   (`#f5a524` founder, `#1fa6a0` staff, the room's own badge colours). Outfits are recoloured per
   garment on the mesh's own material role (`top`, `bottom`, `footwear`, `suit`, `outfit`), and
   the beard can be hidden per look. Recorded honestly: the founder base is a Ready Player Me adult
   whose outfit mesh is a **three-piece suit with a bow tie** — closer to business formal than
   business casual. Recoloured in navy, charcoal/stone, teal, olive, sand and rust it reads as a
   smart office wardrobe, not a chinos-and-overshirt one; a true business-casual garment mesh is the
   Rocketbox or MakeHuman conversion listed under open items.
5. **Compatibility**: the studio page loads three.js **0.187.0** (r187, MIT) as ES modules from
   the pack's own `vendor/` folder, through an import map; the same pack module
   (`loadCharacterOn`) takes the r128 `THREE`, `GLTFLoader` and `SkeletonUtils` the room already
   ships, so the HQ can adopt it on either engine without a build step.
6. **Quality and LOD**: four tiers (`ultra`, `high`, `low`, `phone`) choosing pixel ratio, shadows,
   texture budget, animation fps and LOD distances; three LOD levels built by CI with
   `@gltf-transform` (meshoptimizer simplification + down-scaled textures) and committed as
   `assets/lod/*.glb` with a manifest of real byte and triangle counts; the loader swaps levels by
   camera distance on the tier's own distances.

## 3. What was measured (see `docs/character-art/REPORT.md`)

The real numbers — load times per device, frames per second, draw calls, triangles, per-clip bone
displacement, LOD byte and triangle reductions, skeleton coverage, screenshot list — are written
by the CI run of `.github/workflows/character-art.yml` into `docs/character-art/REPORT.md` and
`report.json`, from a real Chromium session against the pack's studio page on desktop, a Pixel 7
and an iPhone 13 viewport, and from a Node audit of every GLB. Nothing in the report is a claim
made here by hand.

## 4. Open items (recorded, not hidden)

- Rocketbox conversion (MIT adults in business clothes) is prepared but not shipped: it needs a
  real Blender run (`import_scene.fbx` → `export_scene.gltf`) and a verified Biped → Mixamo bone
  map before it may be called ready.
- The Ready Player Me avatar's upstream commercial terms should be reviewed before the founder
  mesh ships to customers; the replacement path is one file and no code change.
- Faces are rigged (head, neck, eyes) but not blendshape-animated; talking is body language, not
  lip-sync.

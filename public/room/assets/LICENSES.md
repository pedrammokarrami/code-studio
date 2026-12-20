# Startup HQ slice — assets and their licences

Every file here is a ready-made asset, kept as it was published, with its licence and its source.
Nothing in this folder was written by hand.

| File | What it is | Licence | Source |
| --- | --- | --- | --- |
| `models/Xbot.glb` | Rigged humanoid with 14 clips (idle, walk, run, agree, headShake, sneak_pose, sad_pose…) — the founder and both employees | three.js examples r128 (MIT) — character from Mixamo | https://github.com/mrdoob/three.js/tree/r128/examples/models/gltf |
| `models/Michelle.glb` | Human character in casual clothes, from three.js r160 | three.js examples (MIT) — character from Mixamo | https://github.com/mrdoob/three.js/tree/r160/examples/models/gltf |
| `models/Soldier.glb` | Armoured character with Idle / Walk / Run, kept as the last fallback | three.js examples r128 (MIT) — character from Mixamo | https://github.com/mrdoob/three.js/tree/r128/examples/models/gltf |
| `models/SheenChair.glb` | Chair with sheen (three desk chairs and one lounge chair) | Khronos glTF Sample Models, CC BY 4.0 | https://github.com/KhronosGroup/glTF-Sample-Models/tree/master/2.0/SheenChair |
| `models/GlamVelvetSofa.glb` | Velvet sofa (the lounge corner) | Khronos glTF Sample Models, CC BY 4.0 | https://github.com/KhronosGroup/glTF-Sample-Models/tree/master/2.0/GlamVelvetSofa |
| `models/IridescenceLamp.glb` | Desk lamp with iridescence (two desks and the floor lamp) | Khronos glTF Sample Models, CC BY 4.0 | https://github.com/KhronosGroup/glTF-Sample-Models/tree/master/2.0/IridescenceLamp |
| `textures/wood_floor_diff_1k.jpg`, `textures/wood_floor_nor_gl_1k.jpg`, `textures/wood_floor_arm_1k.jpg`, `textures/wood_floor_diff_2k.jpg`, `textures/wood_floor_nor_gl_2k.jpg`, `textures/wood_floor_arm_2k.jpg` | Floor PBR set, 1K and 2K (albedo, normal, AO/roughness/metal packed) | Poly Haven, CC0 | https://polyhaven.com/a/wood_floor |
| `textures/plaster_diff_1k.jpg`, `textures/plaster_nor_gl_1k.jpg`, `textures/plaster_arm_1k.jpg`, `textures/plaster_diff_2k.jpg`, `textures/plaster_nor_gl_2k.jpg`, `textures/plaster_arm_2k.jpg` | Wall PBR set, 1K and 2K | Poly Haven, CC0 | https://polyhaven.com/a/painted_plaster_wall |
| `hdri/studio_small_09_1k.hdr` | Image-based lighting (equirectangular HDRI) | Poly Haven, CC0 | https://polyhaven.com/a/studio_small_09 |

The loaders, the passes and the rect-area-light helper live in `../vendor/three/` and come from
three.js r128 (MIT): `GLTFLoader`, `RGBELoader`, `SkeletonUtils`, `EffectComposer`, `RenderPass`,
`ShaderPass`, `MaskPass`, `UnrealBloomPass`, `Pass`, `CopyShader`, `LuminosityHighPassShader`,
`GammaCorrectionShader`, `RectAreaLightUniformsLib` (loaded, not initialised: its shader patch turned
every glTF material black on r128, so the ceiling lights are point lights instead).

The loaders and the post-processing passes live in `../vendor/three/` and come from three.js r128
(MIT): `GLTFLoader`, `RGBELoader`, `SkeletonUtils`, `EffectComposer`, `RenderPass`, `ShaderPass`,
`MaskPass`, `UnrealBloomPass`, `Pass`, `CopyShader`, `LuminosityHighPassShader`,
`GammaCorrectionShader`.

Textures and screens drawn in the room itself (the code editor screens, the night city window, the
whiteboard, the plan chart) are generated in `../hq.js` on a canvas, so the slice carries no other
image files.

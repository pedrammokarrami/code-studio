# Startup HQ slice — assets and their licences

Every file here is a ready-made asset, kept as it was published, with its licence and its source.
Nothing in this folder was written by hand.

| File | What it is | Licence | Source |
| --- | --- | --- | --- |
| `models/Soldier.glb` | Rigged human with Idle / Walk / Run clips (the founder and the employees) | three.js examples (MIT) — character from Mixamo | https://github.com/mrdoob/three.js/tree/r128/examples/models/gltf |
| `models/SheenChair.glb` | Chair with sheen (the three desk chairs) | Khronos glTF Sample Models, CC BY 4.0 (model by Corbin Stetler / SheenChair) | https://github.com/KhronosGroup/glTF-Sample-Models/tree/master/2.0/SheenChair |
| `models/IridescenceLamp.glb` | Desk lamp with iridescence (two desks) | Khronos glTF Sample Models, CC BY 4.0 | https://github.com/KhronosGroup/glTF-Sample-Models/tree/master/2.0/IridescenceLamp |
| `textures/wood_floor_diff_1k.jpg`, `wood_floor_nor_gl_1k.jpg`, `wood_floor_arm_1k.jpg` | Floor PBR set (albedo, normal, AO/roughness/metal packed) | Poly Haven, CC0 | https://polyhaven.com/a/wood_floor |
| `textures/plaster_diff_1k.jpg`, `plaster_nor_gl_1k.jpg`, `plaster_arm_1k.jpg` | Wall PBR set | Poly Haven, CC0 | https://polyhaven.com/a/painted_plaster_wall |
| `hdri/studio_small_09_1k.hdr` | Image-based lighting (equirectangular HDRI) | Poly Haven, CC0 | https://polyhaven.com/a/studio_small_09 |

The loaders and the post-processing passes live in `../vendor/three/` and come from three.js r128
(MIT): `GLTFLoader`, `RGBELoader`, `SkeletonUtils`, `EffectComposer`, `RenderPass`, `ShaderPass`,
`MaskPass`, `UnrealBloomPass`, `Pass`, `CopyShader`, `LuminosityHighPassShader`,
`GammaCorrectionShader`.

Textures and screens drawn in the room itself (the code editor screens, the night city window, the
whiteboard, the plan chart) are generated in `../hq.js` on a canvas, so the slice carries no other
image files.

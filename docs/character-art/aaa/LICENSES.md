# Startup HQ — AAA character pack: licences

Every file in `public/room/characters/aaa/` is either a Microsoft Rocketbox asset
(MIT) converted in CI, or a derivative made from one by the scripts in
`tools/character-art/aaa/`. No Ready Player Me and no Mixamo asset is included.

## Microsoft Rocketbox Avatar Library — MIT

```
MIT License

Copyright (c) 2020 Microsoft

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

Source: https://github.com/microsoft/Microsoft-Rocketbox (`LICENSE.md`, fetched).
Citation requested by the library's README for research use: Gonzalez-Franco et
al., "The Rocketbox library and the utility of freely available rigged avatars",
Frontiers in Virtual Reality, 2020, DOI 10.3389/frvir.2020.561558.

### Avatars (converted in Blender from the FBX files)

| Pack file | Rocketbox source | Licence |
| --- | --- | --- |
| `assets/founder.glb` (+ `textures/founder/*`) | `Assets/Avatars/Professions/Business_Male_01` (base + facial FBX, 7 TGA maps) | MIT |
| `assets/staff-male.glb` (+ `textures/staff-male/*`) | `Assets/Avatars/Professions/Business_Male_02` | MIT |
| `assets/staff-female.glb` (+ `textures/staff-female/*`) | `Assets/Avatars/Professions/Business_Female_01` | MIT |

### Mocap clips (nine per person, stashed as NLA tracks in the GLB)

| Clip in the GLB | Rocketbox animation (m_/f_ per avatar) | Licence |
| --- | --- | --- |
| `idle` | `all_animations_max_motextr_static/m_idle_neutral_01.max.fbx` | MIT |
| `idle_breathe` | `…_static/m_idle_breathe_01.max.fbx` | MIT |
| `idle_look` | `…_static/m_idle_look_around_01.max.fbx` | MIT |
| `talk` | `…_static/m_gestic_talk_neutral_01.max.fbx` | MIT |
| `wave` | `…_static/m_wave_01.max.fbx` | MIT |
| `sit` | `…_static/m_sit_table_idle_neutral_01.max.fbx` | MIT |
| `sit_chair` | `…_static/m_sit_chair_idle_neutral_01.max.fbx` | MIT |
| `walk` | `all_animations_max_motextr_xy/m_walk_neutral_01.max.fbx` | MIT |
| `run` | `all_animations_max_motextr_xy/m_run_neutral_01.max.fbx` | MIT |

### Streamed textures (derived from the Rocketbox TGA maps by `prepare-textures.py`)

| File pattern | Derived from | Licence |
| --- | --- | --- |
| `textures/<person>/body-albedo-{512,1024,2048}.jpg`, `head-albedo-*.jpg` | `*_body_color.tga`, `*_head_color.tga` (sRGB, resized) | MIT |
| `textures/<person>/body-normal-{512,1024,2048}.webp`, `head-normal-*.webp` | `*_body_normal.tga`, `*_head_normal.tga` (DirectX → OpenGL: green flipped) | MIT |
| `textures/<person>/body-roughness-{512,1024}.jpg`, `head-roughness-*.jpg` | `*_body_specular.tga`, `*_head_specular.tga` (inverted) | MIT |
| `textures/<person>/hair-opacity-{512,1024}.webp` | `*_opacity_color.tga` (RGBA cutout) | MIT |

### Files written by this repository (authored here)

`aaa/src/skeleton-aaa.js`, `facial.js`, `motion.js`, `textures.js`,
`character-aaa.js`, `index.js`, `studio.html`, `studio.js`; the scripts in
`tools/character-art/aaa/`; the tests in `tests/character-art-aaa.test.js`.

# Startup Campus — Material Packages

The material packages below are isolated to the new visual identity layer.
They do not change the PBR maps, HDRI, ACES tone mapping, shadow maps or any
material of `public/room/world.js`. The packages use the restrained
Apple Liquid Glass direction: smoked or clear glass, satin metal, one real
accent colour per department, no glow beyond the existing scene.

| Package | Use | Parameters | Where it is built |
| --- | --- | --- | --- |
| `glass.backplate` | identity backplate | colour `#111720`, roughness 0.28, metalness 0.45 | `visual.js` — one shared `MeshStandardMaterial` |
| `glass.accent` | edge bars and badge ring | white base, per-instance department colour, `toneMapped: true` | `visual.js` — one shared `MeshBasicMaterial` with `InstancedMesh.setColorAt` |
| `spacing` | plaque and bar dimensions | 0.64 × 0.34 × 0.03 plate, 0.024 × 0.03 bar, ring 0.044–0.068 | `visual.js` — shared `BoxGeometry` and `RingGeometry` |

## Per-department material assignment

| Department | Accent | Surface | Trim |
| --- | --- | --- | --- |
| `strategy` | `#e8c66b` | warm glass | brass |
| `research` | `#5bc8c0` | clear glass | teal |
| `product` | `#8fb8f5` | frosted glass | aluminium |
| `engineering` | `#7da7d9` | smoked glass | steel |
| `design` | `#c79bf2` | clear glass | lacquer |
| `marketing` | `#f2994a` | warm glass | copper |
| `sales` | `#f2c14e` | clear glass | brass |
| `finance` | `#9bd37a` | frosted glass | green aluminium |
| `legal` | `#a0aec0` | smoked glass | steel |
| `support` | `#71c7ec` | clear glass | blue aluminium |
| `operations` | `#b6c2cf` | smoked glass | aluminium |
| `creative` | `#f08bb4` | clear glass | lacquer |
| `data` | `#6ee7b7` | frosted glass | emerald aluminium |

## Cost and care

- **Materials:** 2 shared materials and 3 shared geometries for the whole
  thirteen-room campus; no per-room texture is allocated.
- **Draw calls:** plates = 1 instanced call, bars = 1, rings = 1 on High and
  Medium; Low keeps plates and bars only.
- **Lights and shadows:** none added; the existing sun, window key, practicals,
  ceiling panels and shadow map are untouched.
- **Memory:** no canvas, image or font is decoded for the identity layer.
- **Dispose:** changing the quality tier removes the group from the scene and
  disposes its shared geometry and materials before rebuilding.
- **Isolation:** the package is applied only to the new plates, bars and rings;
  the existing world's material objects are never mutated.

The same parameters are the exported `MATERIAL_PACKAGES` in
`public/room/visual.js`, and the visual design is in
[`VISUAL-DESIGN.md`](./VISUAL-DESIGN.md).

"""Convert one Rocketbox Business avatar to GLB with Blender 5.

  blender -b --python tools/character-art/aaa/convert.py -- \
      --avatar .cache/aaa/avatars/founder \
      --id Business_Male_01 --key founder \
      --anims .cache/aaa/anims/m \
      --clips idle,idle_breathe,idle_look,talk,wave,sit,sit_chair,walk,run \
      --out /tmp/aaa/founder.raw.glb --report /tmp/aaa/founder.report.json

- The facial FBX is imported (same mesh with 176 shape keys: 52 ARKit, 15
  visemes and FACS). Only the ARKit and viseme keys are kept, renamed to
  short names the runtime and the lip-sync engine address.
- Nine mocap FBX files are imported one by one; each action is renamed to its
  clip key and stashed on the avatar's own NLA track, so the glTF exporter
  writes nine separate animations on one skeleton.
- No textures are embedded: the PBR maps are streamed separately.
- The report JSON records what really happened (fps, bones, shape keys,
  actions with frame ranges, exporter arguments, output bytes).
"""
import json
import os
import re
import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []


def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default


def curve_list(action):
    """Blender 4.x keeps fcurves on the action; 5.0 uses layers/strips/bags."""
    try:
        return list(action.fcurves)
    except Exception:  # noqa: BLE001
        pass
    curves = []
    try:
        for layer in action.layers:
            for strip in layer.strips:
                for bag in strip.channelbags:
                    curves.extend(list(bag.fcurves))
    except Exception:  # noqa: BLE001
        return []
    return curves


def import_fbx(filepath):
    attempts = [
        ("wm.fbx_import", lambda: bpy.ops.wm.fbx_import(filepath=filepath)),
        ("import_scene.fbx", lambda: bpy.ops.import_scene.fbx(filepath=filepath)),
    ]
    errors = []
    for label, call in attempts:
        try:
            call()
            return label
        except Exception as error:  # noqa: BLE001
            errors.append(f"{label}: {error}")
    raise RuntimeError("no FBX importer worked: " + " | ".join(errors))


def find_dir(root):
    for candidate in (os.path.join(root, "Export"), root):
        if os.path.isdir(candidate):
            return candidate
    raise FileNotFoundError(root)


def short_key_name(raw):
    match = re.match(r"^AK_\d+_(.+)$", raw)
    if match:
        return match.group(1)
    if raw == "AA_VI_00_Sil":
        return "viseme_sil"
    match = re.match(r"^AA_VI_\d+_(.+)$", raw)
    if match:
        return f"viseme_{match.group(1)}"
    return None


avatar_dir = arg("--avatar")
avatar_id = arg("--id")
key = arg("--key")
anims_dir = arg("--anims")
clips = [c for c in (arg("--clips") or "").split(",") if c]
out_path = arg("--out")
report_path = arg("--report")

report = {"key": key, "id": avatar_id, "clips": [], "warnings": [], "missing_clips": []}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

where = find_dir(avatar_dir)
fbx_files = sorted(f for f in os.listdir(where) if f.lower().endswith(".fbx"))
facial = next((f for f in fbx_files if "facial" in f.lower()), None)
base = next((f for f in fbx_files if "facial" not in f.lower()), None)
source_file = facial or base


def biggest_mesh(objects):
    found = [o for o in objects if o.type == "MESH"]
    return max(found, key=lambda o: len(o.data.vertices)) if found else None


# The base FBX carries the real material layout: which polygons wear the body
# material, the head material and the hair cutout material. The facial FBX has
# the same body, topology and blendshapes, but its material assignment can be
# lost on import, so it is copied across polygon by polygon.
base_layout = None
report["importer"] = None
if base:
    before = set(scene.objects)
    report["importer"] = import_fbx(os.path.join(where, base))
    base_mesh = biggest_mesh([o for o in scene.objects if o not in before])
    if base_mesh and base_mesh.material_slots:
        base_layout = {
            "materials": [slot.material for slot in base_mesh.material_slots],
            "names": [slot.material.name if slot.material else None for slot in base_mesh.material_slots],
            "poly_mats": [polygon.material_index for polygon in base_mesh.data.polygons],
        }

report["source_fbx"] = source_file
before = set(scene.objects)
report["importer"] = import_fbx(os.path.join(where, facial or base))
added = [o for o in scene.objects if o not in before]
armatures = [o for o in added if o.type == "ARMATURE"]
meshes = [o for o in added if o.type == "MESH"]
if not armatures or not meshes:
    raise RuntimeError("the avatar FBX held no armature or no mesh")
armature = armatures[0]
mesh = biggest_mesh(added)
for extra in [o for o in scene.objects if o not in (armature, mesh)]:
    bpy.data.objects.remove(extra, do_unlink=True)

if base_layout and len(mesh.data.polygons) == len(base_layout["poly_mats"]):
    while len(mesh.data.materials) < len(base_layout["materials"]):
        mesh.data.materials.append(None)
    for index, material in enumerate(base_layout["materials"]):
        if material is not None:
            mesh.data.materials[index] = material
    for polygon, material_index in zip(mesh.data.polygons, base_layout["poly_mats"]):
        polygon.material_index = material_index
    report["warnings"].append("material layout copied from the base FBX")

armature.name = "Armature"
mesh.name = f"{key}_mesh"
report["bones"] = len(armature.data.bones)
report["verts"] = len(mesh.data.vertices)
report["polys"] = len(mesh.data.polygons)
report["materials"] = [slot.material.name if slot.material else None for slot in mesh.material_slots]
report["fps"] = scene.render.fps
report["unit_scale"] = scene.unit_settings.scale_length
slot_polygons = {}
for polygon in mesh.data.polygons:
    slot_polygons[polygon.material_index] = slot_polygons.get(polygon.material_index, 0) + 1
report["slot_polygons"] = {str(k): v for k, v in sorted(slot_polygons.items())}

# Keep only the ARKit and viseme blendshapes, with short names.
if mesh.data.shape_keys:
    blocks = list(mesh.data.shape_keys.key_blocks)
    keep = {}
    for block in blocks[1:]:
        short = short_key_name(block.name)
        if short:
            keep[block.name] = short
    for block in reversed(blocks[1:]):
        if block.name not in keep:
            mesh.shape_key_remove(block)
    for block in mesh.data.shape_keys.key_blocks:
        if block.name in keep:
            block.name = keep[block.name]
    report["shape_keys"] = [block.name for block in mesh.data.shape_keys.key_blocks]
else:
    report["shape_keys"] = []

if armature.animation_data:
    armature.animation_data_clear()

# Nine mocap clips, one NLA track each, on the avatar's own armature.
armature.animation_data_create()
animation_data = armature.animation_data
existing = set(scene.objects)
for clip in clips:
    file_path = os.path.join(anims_dir, f"{clip}.fbx")
    if not os.path.isfile(file_path):
        report["missing_clips"].append(clip)
        continue
    before_actions = set(bpy.data.actions)
    import_fbx(file_path)
    new_actions = [candidate for candidate in bpy.data.actions if candidate not in before_actions]
    if not new_actions:
        report["missing_clips"].append(clip)
        continue
    action = max(new_actions, key=lambda candidate: len(curve_list(candidate)))
    action.name = clip
    try:
        frame_range = [float(v) for v in action.frame_range]
    except Exception:  # noqa: BLE001
        frame_range = [1.0, 1.0]
    animation_data.action = action
    try:
        if len(action.slots) > 0:
            animation_data.action_slot = action.slots[0]
    except Exception:  # noqa: BLE001
        report["warnings"].append(f"{clip}: could not bind an action slot")
    track = animation_data.nla_tracks.new()
    track.name = clip
    strip = track.strips.new(clip, int(frame_range[0]), action)
    # strips.new leaves a 1-frame strip behind: give it the action's real length
    # so the exporter samples every mocap frame instead of two.
    length = max(1.0, float(frame_range[1] - frame_range[0]))
    try:
        strip.action_frame_start = frame_range[0]
        strip.action_frame_end = frame_range[1]
        strip.frame_start = 0.0
        strip.frame_end = length
        strip.scale = 1.0
        strip.repeat = 1.0
    except Exception as error:  # noqa: BLE001
        report["warnings"].append(f"{clip}: strip range: {error}")
    try:
        if len(action.slots) > 0:
            strip.action_slot = action.slots[0]
    except Exception:  # noqa: BLE001
        pass
    fps_now = max(1, scene.render.fps)
    report["clips"].append(
        {
            "clip": clip,
            "frames": frame_range,
            "seconds": round(length / fps_now, 3),
            "fps": fps_now,
            "strip": [float(strip.frame_start), float(strip.frame_end)],
            "fcurves": len(curve_list(action)),
        }
    )
    for obj in [o for o in scene.objects if o not in existing]:
        bpy.data.objects.remove(obj, do_unlink=True)
    existing = set(scene.objects)

animation_data.action = None

# Export: one GLB with the skin, the blendshapes and the NLA animations.
os.makedirs(os.path.dirname(out_path), exist_ok=True)
export_args = {
    "filepath": out_path,
    "export_format": "GLB",
    "export_animations": True,
    "export_morph": True,
    "export_skins": True,
    "export_yup": True,
    "export_apply": False,
    "export_image_format": "NONE",
    "export_materials": "EXPORT",
    "export_cameras": False,
    "export_lights": False,
    "export_animation_mode": "NLA_TRACKS",
    "export_force_sampling": True,
    "export_optimize_animation_size": True,
    "export_optimize_animation_keep_anim_armature": True,
    "export_sampling_interpolation_fallback": "LINEAR",
}
optional = ["export_animation_mode", "export_image_format", "export_force_sampling", "export_optimize_animation_size", "export_optimize_animation_keep_anim_armature", "export_sampling_interpolation_fallback"]
used = dict(export_args)
while True:
    try:
        bpy.ops.export_scene.gltf(**used)
        break
    except TypeError as error:
        message = str(error)
        dropped = False
        for name in list(used.keys()):
            if name in message and name in optional:
                used.pop(name)
                report["warnings"].append(f"export dropped {name}")
                dropped = True
                break
        if not dropped:
            raise
report["export_args"] = sorted(used.keys())
report["bytes"] = os.path.getsize(out_path) if os.path.isfile(out_path) else 0

if report_path:
    os.makedirs(os.path.dirname(report_path), exist_ok=True)
    with open(report_path, "w") as handle:
        json.dump(report, handle, indent=2)
summary = {k: v for k, v in report.items() if k != "shape_keys"}
summary["shape_key_count"] = len(report.get("shape_keys") or [])
print("ROCKETBOX_CONVERT " + json.dumps(summary))

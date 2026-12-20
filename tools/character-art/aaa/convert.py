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
import math
import os
import re
import sys
from array import array

import bpy

try:
    import numpy as np
except Exception:  # noqa: BLE001 - Blender ships numpy; the array module is the fallback
    np = None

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


def local_rest(bone):
    """The bone's rest transform relative to its parent bone (or the armature)."""
    matrix = bone.matrix_local.copy()
    if bone.parent is not None:
        matrix = bone.parent.matrix_local.inverted() @ matrix
    return matrix


def bone_path(data_path):
    """pose.bones["Bip01 Head"].rotation_quaternion -> ("Bip01 Head", "rotation_quaternion")."""
    match = re.match(r'^pose\.bones\["(.+)"\]\.(\w+)$', data_path)
    return (match.group(1), match.group(2)) if match else (None, None)


def curve_values(curve):
    """Every key's value on one curve (the frames stay where they are)."""
    points = curve.keyframe_points
    count = len(points)
    if count == 0:
        return None
    if np is not None:
        co = np.empty(count * 2, dtype=np.float32)
        points.foreach_get("co", co)
        return co[1::2].astype(np.float64)
    co = array("f", [0.0]) * (count * 2)
    points.foreach_get("co", co)
    return [co[index * 2 + 1] for index in range(count)]


def write_curve(curve, values):
    points = curve.keyframe_points
    count = len(points)
    if count != len(values):
        return False
    if np is not None:
        co = np.empty(count * 2, dtype=np.float32)
        points.foreach_get("co", co)
        co[1::2] = values
        points.foreach_set("co", co)
    else:
        co = array("f", [0.0]) * (count * 2)
        points.foreach_get("co", co)
        for index, value in enumerate(values):
            co[index * 2 + 1] = value
        points.foreach_set("co", co)
    # A linear step between keys: the exporter samples every frame, so the
    # (now stale) Bezier handles are never used on the way out.
    try:
        points.foreach_set("interpolation", np.ones(count, dtype=np.int32) if np is not None else array("i", [1]) * count)
    except Exception:  # noqa: BLE001
        for point in points:
            point.interpolation = "LINEAR"
    curve.update()
    return True


def rotate_quaternions(rotation, quats):
    """Left-multiply every (w, x, y, z) row by one correction rotation."""
    rw, rx, ry, rz = rotation.w, rotation.x, rotation.y, rotation.z
    if np is not None:
        w = rw * quats[:, 0] - rx * quats[:, 1] - ry * quats[:, 2] - rz * quats[:, 3]
        x = rw * quats[:, 1] + rx * quats[:, 0] + ry * quats[:, 3] - rz * quats[:, 2]
        y = rw * quats[:, 2] - rx * quats[:, 3] + ry * quats[:, 0] + rz * quats[:, 1]
        z = rw * quats[:, 3] + rx * quats[:, 2] - ry * quats[:, 1] + rz * quats[:, 0]
        return np.stack((w, x, y, z), axis=1)
    out = []
    for w0, x0, y0, z0 in quats:
        out.append(
            (
                rw * w0 - rx * x0 - ry * y0 - rz * z0,
                rw * x0 + rx * w0 + ry * z0 - rz * y0,
                rw * y0 - rx * z0 + ry * w0 + rz * x0,
                rw * z0 + rx * y0 - ry * x0 + rz * w0,
            )
        )
    return out


def place_points(rotation, offset, points):
    """Rotate every (x, y, z) row by the correction rotation and add its offset."""
    rw, rx, ry, rz = rotation.w, rotation.x, rotation.y, rotation.z
    ox, oy, oz = offset
    if np is not None:
        vx, vy, vz = points[:, 0], points[:, 1], points[:, 2]
        tx = 2 * (ry * vz - rz * vy)
        ty = 2 * (rz * vx - rx * vz)
        tz = 2 * (rx * vy - ry * vx)
        return np.stack(
            (
                vx + rw * tx + (ry * tz - rz * ty) + ox,
                vy + rw * ty + (rz * tx - rx * tz) + oy,
                vz + rw * tz + (rx * ty - ry * tx) + oz,
            ),
            axis=1,
        )
    out = []
    for px, py, pz in points:
        tx = 2 * (ry * pz - rz * py)
        ty = 2 * (rz * px - rx * pz)
        tz = 2 * (rx * py - ry * px)
        out.append(
            (
                px + rw * tx + (ry * tz - rz * ty) + ox,
                py + rw * ty + (rz * tx - rx * tz) + oy,
                pz + rw * tz + (rx * ty - ry * tx) + oz,
            )
        )
    return out


def read_rows(curves, width):
    """The keys of one fcurve group as rows (4 floats for a quaternion, 3 for a position)."""
    columns = []
    for index in range(width):
        curve = curves.get(index)
        if curve is None:
            return None
        values = curve_values(curve)
        if values is None:
            return None
        columns.append(values)
    length = len(columns[0])
    if any(len(column) != length for column in columns):
        return None
    if np is not None:
        return np.stack([np.asarray(column, dtype=np.float64) for column in columns], axis=1)
    return list(zip(*columns))


def write_rows(curves, rows, width):
    columns = list(zip(*rows))
    return all(write_curve(curves[index], columns[index]) for index in range(width))


def align_action(action, remap):
    """Move a mocap action from the clip armature's rest pose onto the avatar's.

    The Rocketbox mocap FBX files carry the pose itself in the armature's rest
    pose (the bind pose of the take) and only the motion in the action, so a
    bone's pose has to be composed with the difference of the two rest poses:

        matrix_basis_avatar = restLocal_avatar^-1 @ restLocal_mocap @ matrix_basis_mocap

    Without it every clip played on the avatar's A-pose rest pose and only the
    small motion on top of it (the sit clip stood up, the wave kept the arm
    down): the rest pose of each clip was lost.
    """
    groups = {}
    for curve in curve_list(action):
        name, prop = bone_path(curve.data_path)
        if name is None or name not in remap:
            continue
        if prop not in ("rotation_quaternion", "location"):
            continue
        groups.setdefault((name, prop), {})[curve.array_index] = curve
    aligned = 0
    skipped = []
    for (name, prop), curves in sorted(groups.items()):
        width = 4 if prop == "rotation_quaternion" else 3
        rows = read_rows(curves, width)
        if rows is None or len(rows) == 0:
            skipped.append(f"{name}.{prop}")
            continue
        correction = remap[name]
        rotation = correction.to_quaternion()
        if prop == "rotation_quaternion":
            rows = rotate_quaternions(rotation, rows)
        else:
            rows = place_points(rotation, correction.to_translation(), rows)
        if write_rows(curves, rows, width):
            aligned += 1
        else:
            skipped.append(f"{name}.{prop}")
    return aligned, skipped


def root_values(action):
    """The object-level curves of a clip (the armature's own motion), first key."""
    sample = {}
    width = {"location": 3, "rotation_euler": 3, "rotation_quaternion": 4, "scale": 3}
    for curve in curve_list(action):
        if curve.data_path not in width or len(curve.keyframe_points) == 0:
            continue
        sample.setdefault(curve.data_path, {})[curve.array_index] = round(float(curve.keyframe_points[0].co[1]), 3)
    return {path: [values.get(index, 0.0) for index in range(width[path])] for path, values in sample.items()}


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

# The avatar's rest pose (its A-pose), bone by bone, before any clip: every
# mocap action is moved from its own armature's rest pose onto this one.
avatar_rest = {bone.name: local_rest(bone) for bone in armature.data.bones}
report["avatar_bones"] = len(avatar_rest)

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
    added = [obj for obj in scene.objects if obj not in existing]
    mocap = next((obj for obj in added if obj.type == "ARMATURE"), None)
    new_actions = [candidate for candidate in bpy.data.actions if candidate not in before_actions]
    if not new_actions:
        report["missing_clips"].append(clip)
        continue
    action = max(new_actions, key=lambda candidate: len(curve_list(candidate)))
    action.name = clip

    # The clip armature's rest pose against the avatar's: restLocal_avatar^-1 @
    # restLocal_mocap for every bone both skeletons share.
    remap = {}
    if mocap is not None:
        for bone in mocap.data.bones:
            avatar_matrix = avatar_rest.get(bone.name)
            if avatar_matrix is not None:
                remap[bone.name] = avatar_matrix.inverted() @ local_rest(bone)
    aligned, skipped = align_action(action, remap)
    if remap and aligned == 0:
        report["warnings"].append(f"{clip}: the rest pose was not composed into any curve")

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
    shifts = []
    for correction in remap.values():
        quaternion = correction.to_quaternion()
        shifts.append(math.degrees(2.0 * math.acos(min(1.0, abs(quaternion.w)))))
    report["clips"].append(
        {
            "clip": clip,
            "frames": frame_range,
            "seconds": round(length / fps_now, 3),
            "fps": fps_now,
            "strip": [float(strip.frame_start), float(strip.frame_end)],
            "fcurves": len(curve_list(action)),
            "aligned": aligned,
            "rest_bones": len(remap),
            "max_rest_shift": round(max(shifts), 1) if shifts else 0.0,
            "moved_bones": sum(1 for value in shifts if value > 1.0),
            "root": root_values(action),
            "skipped_curves": skipped[:6],
            "mocap_object": {
                "location": [round(v, 3) for v in mocap.location] if mocap else None,
                "rotation_mode": mocap.rotation_mode if mocap else None,
                "scale": [round(v, 4) for v in mocap.scale] if mocap else None,
            },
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

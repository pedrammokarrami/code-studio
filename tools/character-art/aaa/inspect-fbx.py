"""Blender diagnostic: read a Rocketbox avatar, its facial file and one mocap
clip, and report what is really inside (objects, bones, shape keys, materials,
actions, units). Run by CI so the conversion is written from facts.

  blender -b --python tools/character-art/aaa/inspect-fbx.py -- <avatar dir> <out json>
"""
import json
import os
import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
avatar_dir = argv[0]
out_path = argv[1] if len(argv) > 1 else None


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def describe(label):
    info = {"label": label, "objects": [], "armatures": [], "actions": [], "images": []}
    for obj in bpy.data.objects:
        record = {
            "name": obj.name,
            "type": obj.type,
            "parent": obj.parent.name if obj.parent else None,
            "scale": [round(v, 4) for v in obj.scale],
            "dimensions": [round(v, 3) for v in obj.dimensions],
        }
        if obj.type == "MESH":
            record["verts"] = len(obj.data.vertices)
            record["polys"] = len(obj.data.polygons)
            record["materials"] = [slot.material.name if slot.material else None for slot in obj.material_slots]
            record["vertexGroups"] = len(obj.vertex_groups)
            keys = obj.data.shape_keys
            if keys:
                names = [k.name for k in keys.key_blocks]
                record["shapeKeys"] = len(names)
                record["shapeKeyNames"] = names[:80]
            else:
                record["shapeKeys"] = 0
        if obj.type == "ARMATURE":
            bones = obj.data.bones
            names = [b.name for b in bones]
            record["bones"] = len(names)
            record["boneNames"] = names[:140]
            roots = [b.name for b in bones if b.parent is None]
            record["roots"] = roots
            info["armatures"].append({"object": obj.name, "bones": len(names), "boneNames": names[:140], "roots": roots})
        info["objects"].append(record)
    for action in bpy.data.actions:
        curves = action.fcurves
        paths = sorted({curve.data_path for curve in curves})
        info["actions"].append(
            {
                "name": action.name,
                "fcurves": len(curves),
                "frameRange": [round(v, 1) for v in action.frame_range],
                "paths": paths[:12],
            }
        )
    for image in bpy.data.images:
        info["images"].append({"name": image.name, "size": list(image.size), "source": image.source})
    return info


report = {"units": {"scale_length": bpy.context.scene.unit_settings.scale_length}, "runs": []}

def fbx_dir(root):
    for candidate in (os.path.join(root, "Export"), root):
        if os.path.isdir(candidate):
            return candidate
    raise FileNotFoundError(root)


where = fbx_dir(avatar_dir)
fbx_files = sorted(f for f in os.listdir(where) if f.lower().endswith(".fbx"))
base_fbx = next(f for f in fbx_files if "facial" not in f.lower())
facial_fbx = next((f for f in fbx_files if "facial" in f.lower()), None)

reset()
bpy.ops.import_scene.fbx(filepath=os.path.join(where, base_fbx))
report["runs"].append(describe("base"))

if facial_fbx:
    reset()
    bpy.ops.import_scene.fbx(filepath=os.path.join(where, facial_fbx))
    report["runs"].append(describe("facial"))

anims_dir = os.path.join(avatar_dir, "anims")
if os.path.isdir(anims_dir):
    for name in sorted(os.listdir(anims_dir))[:2]:
        if not name.endswith(".fbx"):
            continue
        reset()
        bpy.ops.import_scene.fbx(filepath=os.path.join(anims_dir, name))
        report["runs"].append(describe(f"anim:{name}"))

if out_path:
    os.makedirs(os.path.dirname(out_path), exist_ok=True)
    with open(out_path, "w") as handle:
        json.dump(report, handle, indent=2)

summary = []
for run in report["runs"]:
    summary.append(
        {
            "label": run["label"],
            "objects": [(o["name"], o["type"], o.get("verts"), o.get("bones"), o.get("shapeKeys")) for o in run["objects"]][:12],
            "bones": [(a["object"], a["bones"], a["roots"]) for a in run["armatures"]],
            "boneSample": run["armatures"][0]["boneNames"][:90] if run["armatures"] else [],
            "shapeKeyNames": next((o.get("shapeKeyNames") for o in run["objects"] if o.get("shapeKeyNames")), []),
            "actions": run["actions"],
        }
    )
print("ROCKETBOX_INSPECT " + json.dumps(summary))

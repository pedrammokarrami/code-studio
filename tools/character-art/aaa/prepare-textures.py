"""Turn Rocketbox's TGA maps into streamed PBR texture tiers with Pillow.

  python3 prepare-textures.py --in <cache avatar dir> --out <public aaa textures dir> --id <name>

The source maps (3ds Max): <code>_body_color / _head_color (sRGB albedo),
_normal (DirectX, green down), _specular (gloss), opacity_color (RGBA cutout).
The outputs are what three.js streams: albedo JPEG at 2048/1024/512, normal
WebP with the green channel flipped to OpenGL at 1024/512, roughness JPEG
(1 - specular) at 1024/512 and the RGBA cutout at 1024/512. A manifest.json
lists every file with its real bytes for the client's streaming queue.
"""
import argparse
import json
import os
import sys

from PIL import Image, ImageChops, ImageOps


def fit(image, size):
    if max(image.size) <= size:
        return image.copy()
    ratio = size / max(image.size)
    return image.resize((max(1, round(image.width * ratio)), max(1, round(image.height * ratio))), Image.LANCZOS)


def save_jpeg(image, target, quality):
    os.makedirs(os.path.dirname(target), exist_ok=True)
    image.convert("RGB").save(target, "JPEG", quality=quality, optimize=True, progressive=True)
    return os.path.getsize(target)


def save_webp(image, target, quality):
    os.makedirs(os.path.dirname(target), exist_ok=True)
    image.save(target, "WEBP", quality=quality, method=6)
    return os.path.getsize(target)


def flip_green(image):
    r, g, b = image.convert("RGB").split()
    return Image.merge("RGB", (r, ImageChops.invert(g), b))


def classify(name):
    key = name.lower()
    part = "head" if "head" in key else "body" if "body" in key else "hair"
    if "opacity" in key:
        return ("opacity", part)
    if "normal" in key:
        return ("normal", part)
    if "specular" in key:
        return ("roughness", part)
    if "color" in key:
        return ("albedo", part)
    return (None, part)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--in", dest="source", required=True)
    parser.add_argument("--out", dest="target", required=True)
    parser.add_argument("--id", dest="ident", required=True)
    args = parser.parse_args()

    textures_dir = os.path.join(args.source, "Textures")
    files = sorted(os.listdir(textures_dir))
    manifest = {"id": args.ident, "source": sorted(files), "maps": {}, "tiers": {}}
    for tier in (512, 1024, 2048):
        manifest["tiers"][str(tier)] = {}

    for name in files:
        kind, part = classify(name)
        if kind is None:
            continue
        with Image.open(os.path.join(textures_dir, name)) as raw:
            image = raw.convert("RGBA") if raw.mode in ("RGBA", "LA", "P") else raw.convert("RGB")
            size = image.size
            entry = {"source": name, "part": part, "sourceSize": list(size), "files": {}}
            if kind == "albedo":
                for tier in (512, 1024, 2048):
                    out = f"{part}-albedo-{tier}.jpg"
                    entry["files"][str(tier)] = {
                        "file": out,
                        "bytes": save_jpeg(fit(image, tier), os.path.join(args.target, out), 86 if tier == 2048 else 84),
                    }
            elif kind == "normal":
                flipped = flip_green(image)
                for tier in (512, 1024, 2048):
                    out = f"{part}-normal-{tier}.webp"
                    entry["files"][str(tier)] = {
                        "file": out,
                        "bytes": save_webp(fit(flipped, tier), os.path.join(args.target, out), 88),
                    }
            elif kind == "roughness":
                rough = ImageOps.invert(image.convert("L"))
                for tier in (512, 1024):
                    out = f"{part}-roughness-{tier}.jpg"
                    entry["files"][str(tier)] = {
                        "file": out,
                        "bytes": save_jpeg(fit(rough, tier), os.path.join(args.target, out), 82),
                    }
            elif kind == "opacity":
                rgba = image.convert("RGBA")
                for tier in (512, 1024):
                    out = f"{part}-opacity-{tier}.webp"
                    entry["files"][str(tier)] = {
                        "file": out,
                        "bytes": save_webp(fit(rgba, tier), os.path.join(args.target, out), 82),
                    }
            manifest["maps"][f"{kind}:{part}"] = entry
            for tier, info in entry["files"].items():
                manifest["tiers"][tier][info["file"]] = info["bytes"]

    os.makedirs(args.target, exist_ok=True)
    with open(os.path.join(args.target, "textures.json"), "w") as handle:
        json.dump(manifest, handle, indent=2)
    print(json.dumps({"id": args.ident, "maps": list(manifest["maps"].keys()), "tiers": {t: len(v) for t, v in manifest["tiers"].items()}}))
    return 0


if __name__ == "__main__":
    sys.exit(main())

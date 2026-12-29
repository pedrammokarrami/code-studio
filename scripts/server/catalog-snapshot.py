#!/usr/bin/env python3
"""Build AIGAMERIA's own snapshot of the Game Archive.

Reads the archive's four static files from its repository, composes the one
document the console reads at /api/catalog/archive, hashes it and writes it
atomically beside the hub page. Run by the aigameria-catalog-snapshot timer and
once by the deploy; nothing is invented here: a missing file stays missing and
the archive is never fetched from the browser again.
"""
import hashlib
import json
import os
import time
import urllib.request

BASE = "https://raw.githubusercontent.com/pedrammokarrami/AIGAMERIA-HTML5-Game-Archive/main/api/v1"
FILES = {
    "platforms": "platforms.json",
    "games": "games.json",
    "playable": "playable-games.json",
    "genres": "genres.json",
}
TARGET = "/var/www/aigameria-hub/catalog-archive.json"


def read(name):
    request = urllib.request.Request(
        BASE + "/" + name,
        headers={"accept": "application/json", "user-agent": "aigameria-catalog-snapshot"},
    )
    with urllib.request.urlopen(request, timeout=25) as answer:
        return json.loads(answer.read().decode("utf-8"))


def main():
    datasets = {}
    for key, name in FILES.items():
        try:
            datasets[key] = read(name)
        except Exception as error:  # noqa: BLE001 - optional files may be absent
            if key in ("platforms", "games"):
                raise
            print(f"optional {name} not read: {error}")
            datasets[key] = None

    games = (datasets.get("games") or {}).get("games") or []
    platforms = (datasets.get("platforms") or {}).get("platforms") or []
    if not games or not platforms:
        raise SystemExit("the archive answered without its games or platforms")
    if any(not isinstance(one, dict) or not str(one.get("id") or "").strip() for one in games):
        raise SystemExit("a game in the archive has no id")

    payload = json.dumps({"datasets": datasets}, separators=(",", ":"), ensure_ascii=False).encode("utf-8")
    body = {
        "sha256": hashlib.sha256(payload).hexdigest(),
        "fetchedAt": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "ageMs": 0,
        "datasets": datasets,
    }
    os.makedirs(os.path.dirname(TARGET), exist_ok=True)
    # A name of its own per run: the timer and a deploy can both be reading the
    # archive at the same moment, and neither may take the other's file away.
    temporary = f"{TARGET}.{os.getpid()}.tmp"
    try:
        with open(temporary, "w", encoding="utf-8") as handle:
            json.dump(body, handle, separators=(",", ":"), ensure_ascii=False)
        os.replace(temporary, TARGET)
    finally:
        if os.path.exists(temporary):
            os.unlink(temporary)
    print(f"snapshot written: {len(games)} games, {len(platforms)} platforms, sha256 {body['sha256'][:12]}")


if __name__ == "__main__":
    main()

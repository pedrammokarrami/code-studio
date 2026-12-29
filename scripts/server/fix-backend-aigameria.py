#!/usr/bin/env python3
"""Repair the AIGAMERIA user/social backend on the server.

Run by the fix-backend workflow over ssh. Every edit is an exact text
replacement that must match once; files and the database are backed up first,
the edited files are compiled with the service's own interpreter, the database
is cleaned, the service restarted and checked, and any failure puts the
backup back before the service starts again.

The repairs:
  1. message, room, reaction and follow times carry their UTC zone marker
     (they were written as a zone-less local string, so every browser read
     them as its own local time).
  2. a reaction is one row per person: the websocket toggles a reaction
     instead of adding a second one, and the counts are distinct people.
  3. public cards carry the handle before the @, never the login's domain.
  4. the stray "r1" room with no game is removed.
  5. GET /api/v1/games honours ?limit=.
  6. POST /api/v1/users/password changes the password of the email that
     signs in, with the session token.
  7. GET /api/v1/health answers, through nginx too.
  8. every write belongs to the session that sent it: room messages, profile
     edits, follows, club create/join/leave and the websocket.
  9. a club outlives its last member, the first player back owns it, the club
     list says which clubs are the player's own, and a new player card is
     readable at GET /api/v1/users/{id}.
 10. push subscriptions carry the rooms a device asked for.
"""
import os
import shutil
import sqlite3
import subprocess
import sys
import time
import urllib.request

ROOT = "/opt/aigameria/backend-aigameria"
APP = os.path.join(ROOT, "app")
DB = os.path.join(ROOT, ".data", "aigameria_api.sqlite")
PY = os.path.join(ROOT, ".venv", "bin", "python")
STAMP = time.strftime("%Y%m%d-%H%M%S", time.gmtime())
BACKUP = f"/root/aigameria-backups/backend-{STAMP}"

originals = {}
notes = []


def note(text):
    notes.append(text)
    print("  · " + text)


def read_app(name):
    # The first read is kept as the backup's copy; every read after it answers
    # what is on disk now, so two patches of one file in a run build on each
    # other instead of the later one putting the earlier one back.
    if name not in originals:
        with open(os.path.join(APP, name), "rb") as fh:
            originals[name] = fh.read()
    with open(os.path.join(APP, name), "rb") as fh:
        return fh.read().decode("utf-8")


def write_app(name, text):
    with open(os.path.join(APP, name), "w", encoding="utf-8") as fh:
        fh.write(text)


def swap(text, old, new, label, marker=None):
    """Apply one replacement: skip when the new text is already there."""
    if marker and marker in text:
        note(f"{label}: already in place")
        return text
    count = text.count(old)
    if count != 1:
        raise AssertionError(f"{label}: expected one match, found {count}")
    note(f"{label}: patched")
    return text.replace(old, new)


def patch_now(text, label):
    """Make the file's _now() write UTC with its zone marker, whatever its body."""
    i = text.find("def _now() -> str:")
    if i < 0:
        raise AssertionError(label + ": _now not found")
    j = text.find("\ndef ", i + 1)
    if j < 0:
        j = len(text)
    block = text[i:j]
    if "timezone.utc" in block:
        note(label + ": already in place")
        return text
    old = "datetime.datetime.now().isoformat()"
    if block.count(old) != 1:
        raise AssertionError(label + ": unexpected _now body")
    patched = block.replace(
        "def _now() -> str:\n",
        "def _now() -> str:\n"
        "    # UTC with its zone marker: a browser anywhere reads the moment that was written.\n",
        1,
    ).replace(old, "datetime.datetime.now(datetime.timezone.utc).isoformat()")
    note(label + ": patched")
    return text[:i] + patched + text[j:]


def handle_helper():
    return (
        "def _public_handle(username) -> str:\n"
        '    """What public cards show: the login\'s part before the @, never the domain."""\n'
        "    text = str(username or \"\").strip()\n"
        '    return text.split("@", 1)[0] if "@" in text else text\n'
        "\n\n"
    )


HANDLE_HELPER_USES = "def _public_handle(username) -> str:"


def patch_user_routes():
    text = read_app("user_routes.py")

    # 1. UTC with its zone marker.
    text = patch_now(text, "user_routes._now")

    # 3. the public handle helper, placed right after _now.
    if HANDLE_HELPER_USES not in text:
        anchor = "def _secret() -> bytes:\n"
        if text.count(anchor) != 1:
            raise AssertionError("user_routes handle helper: anchor not found once")
        text = text.replace(anchor, handle_helper() + anchor)
        note("user_routes._public_handle: added")

    # 2. the reaction counts are distinct people.
    text = swap(
        text,
        '"SELECT message_id, emoji, COUNT(*) AS n FROM social_reactions "',
        '"SELECT message_id, emoji, COUNT(DISTINCT user_id) AS n FROM social_reactions "',
        "user_routes.reaction count distinct",
        marker="COUNT(DISTINCT user_id) AS n FROM social_reactions",
    )

    # 3. messages list: the handle, not the login address.
    text = swap(
        text,
        '        item = dict(row)\n'
        '        item["metadata"] = _json_field(item.get("metadata"), {})\n'
        '        messages.append(item)\n',
        '        item = dict(row)\n'
        '        item["metadata"] = _json_field(item.get("metadata"), {})\n'
        '        item["username"] = _public_handle(item.get("username"))\n'
        '        messages.append(item)\n',
        "user_routes.messages handle",
        marker='item["username"] = _public_handle(item.get("username"))',
    )

    # 3. the message just written, as it goes over the socket and back.
    text = swap(
        text,
        '        "username": profile.get("username", user_id),\n',
        '        "username": _public_handle(profile.get("username", user_id)),\n',
        "user_routes.outgoing handle",
        marker='"username": _public_handle(profile.get("username", user_id)),',
    )

    # 3. followers list: the same.
    text = swap(
        text,
        '    return {"success": True, "data": {"followers": [dict(r) for r in rows]}}\n',
        '    people = []\n'
        '    for r in rows:\n'
        '        person = dict(r)\n'
        '        person["username"] = _public_handle(person.get("username"))\n'
        '        people.append(person)\n'
        '    return {"success": True, "data": {"followers": people}}\n',
        "user_routes.followers handle",
        marker='person["username"] = _public_handle(person.get("username"))',
    )

    # 3. the public profile of any player: the handle, not the login address.
    if "_public_profile" not in text:
        anchor = "def _identity_payload(db, user_id: str)"
        if text.count(anchor) != 1:
            raise AssertionError("user_routes _public_profile: anchor not found once")
        helper = (
            "def _public_profile(db, user_id: str, username: str) -> Dict[str, Any]:\n"
            '    """A profile for anyone to read: its username is the handle, not the login."""\n'
            "    profile = _serialize_profile(_ensure_profile(db, user_id, username))\n"
            '    profile["username"] = _public_handle(profile.get("username"))\n'
            "    return profile\n"
            "\n\n"
        )
        text = text.replace(anchor, helper + anchor)
        note("user_routes._public_profile: added")
    profile_line = '            "profile": _serialize_profile(_ensure_profile(db, user_id, username)),'
    if "_public_profile(db, user_id, username)" not in text:
        if text.count(profile_line) != 2:
            raise AssertionError("user_routes profile lines: expected 2, found %d" % text.count(profile_line))
        text = text.replace(profile_line, '            "profile": _public_profile(db, user_id, username),')
        note("user_routes.profile routes: the handle instead of the login")

    # 6. changing the password of the email that signs in.
    if '@router.post("/users/password")' not in text:
        anchor = '@router.get("/users/{user_id}/followers")'
        if text.count(anchor) != 1:
            raise AssertionError("user_routes password route: anchor not found once")
        route = '''@router.post("/users/password")
async def change_password(request: Request) -> Dict[str, Any]:
    """Change the password of the email that signs in, with the session token."""
    body = await _json_body(request)
    db = get_db()
    token = str(body.get("token") or _bearer(request) or "").strip()
    user_id = verify_session_token(token) if token else None
    if not user_id or not _user_exists(db, user_id):
        raise HTTPException(status_code=401, detail="Your session has ended. Sign in again.")
    current = str(body.get("current_password") or "")
    fresh = str(body.get("new_password") or "")
    if len(fresh) < 8:
        raise HTTPException(status_code=422, detail="The new password needs at least 8 characters.")
    db.execute("CREATE TABLE IF NOT EXISTS user_secrets (user_id TEXT PRIMARY KEY, password_hash TEXT NOT NULL)")
    secret = db.execute("SELECT password_hash FROM user_secrets WHERE user_id = ?", (user_id,)).fetchone()
    if secret is None:
        raise HTTPException(status_code=409, detail="This account has no password yet.")
    if not _password_matches(current, str(secret["password_hash"])):
        raise HTTPException(status_code=400, detail="The current password is not right.")
    db.execute("UPDATE user_secrets SET password_hash = ? WHERE user_id = ?", (_password_record(fresh), user_id))
    db.commit()
    return {"success": True, "data": {"changed": True}}


'''
        text = text.replace(anchor, route + anchor)
        note("user_routes.password route: added")

    write_app("user_routes.py", text)


def patch_ws_routes():
    text = read_app("ws_routes.py")

    text = patch_now(text, "ws_routes._now")

    if HANDLE_HELPER_USES not in text:
        anchor = "def _ensure_room(db, room_id: str)"
        if text.count(anchor) != 1:
            raise AssertionError("ws_routes handle helper: anchor not found once")
        text = text.replace(anchor, handle_helper() + anchor)
        note("ws_routes._public_handle: added")

    text = swap(
        text,
        '"SELECT message_id, emoji, COUNT(*) AS n FROM social_reactions "',
        '"SELECT message_id, emoji, COUNT(DISTINCT user_id) AS n FROM social_reactions "',
        "ws_routes.reaction count distinct",
        marker="COUNT(DISTINCT user_id) AS n FROM social_reactions",
    )

    # the history sent on connect: the handle, not the login address.
    text = swap(
        text,
        '            m["reactions"] = grouped.get(m["message_id"], [])\n',
        '            m["reactions"] = grouped.get(m["message_id"], [])\n'
        '            if isinstance(m, dict) and "username" in m:\n'
        '                m["username"] = _public_handle(m.get("username"))\n',
        "ws_routes.history handle",
        marker='m["username"] = _public_handle(m.get("username"))',
    )

    # 2. a reaction toggles: one row per person and emoji.
    old = '''                db.execute(
                    "INSERT INTO social_reactions (reaction_id, message_id, user_id, emoji, created_at) "
                    "VALUES (?, ?, ?, ?, ?)",
                    ("rxn_" + uuid.uuid4().hex[:12], message_id, user_id, emoji, _now()),
                )
                db.commit()
                await manager.broadcast_to_room(room_id, {
                    "type": "reaction",
                    "room_id": room_id,
                    "message_id": message_id,
                    "user_id": user_id,
                    "emoji": emoji,
                    "timestampIso": _now(),
                })
                continue
'''
    new = '''                mine = db.execute(
                    "SELECT reaction_id FROM social_reactions "
                    "WHERE message_id = ? AND user_id = ? AND emoji = ?",
                    (message_id, user_id, emoji),
                ).fetchone()
                removed = mine is not None
                if removed:
                    db.execute("DELETE FROM social_reactions WHERE reaction_id = ?", (str(mine["reaction_id"]),))
                else:
                    db.execute(
                        "INSERT INTO social_reactions (reaction_id, message_id, user_id, emoji, created_at) "
                        "VALUES (?, ?, ?, ?, ?)",
                        ("rxn_" + uuid.uuid4().hex[:12], message_id, user_id, emoji, _now()),
                    )
                db.commit()
                await manager.broadcast_to_room(room_id, {
                    "type": "reaction",
                    "room_id": room_id,
                    "message_id": message_id,
                    "user_id": user_id,
                    "emoji": emoji,
                    "removed": removed,
                    "timestampIso": _now(),
                })
                continue
'''
    text = swap(text, old, new, "ws_routes.reaction toggle", marker="removed = mine is not None")

    write_app("ws_routes.py", text)


def patch_routes():
    text = read_app("routes.py")

    # 5. the game list honours ?limit=
    start = text.find("def list_games(")
    if start < 0:
        raise AssertionError("routes.list_games: not found")
    end = text.find("\n@router.", start)
    if end < 0:
        end = len(text)
    block = text[start:end]
    if "limit: int = Query(" not in block:
        block = swap(
            block,
            "    platform: str = Query(default=\"\"),\n) -> dict[str, Any]:\n",
            "    platform: str = Query(default=\"\"),\n    limit: int = Query(default=0, ge=0, le=500),\n) -> dict[str, Any]:\n",
            "routes.list_games limit parameter",
        )
        block = swap(
            block,
            '    return {"success": True, "data": {"games": items, "count": len(items)}}\n',
            '    if limit:\n        items = items[:limit]\n    return {"success": True, "data": {"games": items, "count": len(items)}}\n',
            "routes.list_games limit applied",
            marker="    if limit:\n        items = items[:limit]\n",
        )
        text = text[:start] + block + text[end:]
    else:
        note("routes.list_games limit: already in place")

    # 7. a health route of our own (a missing anchor is noted, never fatal).
    try:
        if '@router.get("/health")' not in text:
            anchor = '@router.get("/games")'
            if text.count(anchor) != 1:
                raise AssertionError("the games decorator was not found once")
            text = text.replace(
                anchor,
                '@router.get("/health")\n'
                "def health() -> dict[str, Any]:\n"
                '    return {"success": True, "service": "aigameria-api"}\n'
                "\n\n" + anchor,
            )
            note("routes.health: added")
    except Exception as error:  # noqa: BLE001 - the rest of the repair goes on
        note("routes.health skipped: " + str(error))

    write_app("routes.py", text)


def patch_clubs_routes():
    text = read_app("clubs_routes.py")

    if HANDLE_HELPER_USES not in text:
        anchor = "def _view(db, club: Dict[str, Any], roster"
        if text.count(anchor) != 1:
            raise AssertionError("clubs_routes handle helper: anchor not found once")
        text = text.replace(anchor, handle_helper() + anchor)
        note("clubs_routes._public_handle: added")

    text = swap(
        text,
        '    item["owner"] = dict(owner) if owner is not None else None\n',
        '    item["owner"] = dict(owner) if owner is not None else None\n'
        '    if item["owner"] is not None:\n'
        '        item["owner"]["username"] = _public_handle(item["owner"].get("username"))\n',
        "clubs_routes.owner handle",
        marker='item["owner"]["username"] = _public_handle(item["owner"].get("username"))',
    )

    text = swap(
        text,
        '    item["roster"] = roster if roster is not None else _roster(db, club["club_id"])\n',
        '    item["roster"] = roster if roster is not None else _roster(db, club["club_id"])\n'
        '    for _member in (item["roster"] or []):\n'
        '        if isinstance(_member, dict) and "username" in _member:\n'
        '            _member["username"] = _public_handle(_member.get("username"))\n',
        "clubs_routes.roster handle",
        marker='_member["username"] = _public_handle(_member.get("username"))',
    )

    text = swap(
        text,
        '            "handle": member.get("username") or member["user_id"],\n',
        '            "handle": _public_handle(member.get("username") or member["user_id"]),\n',
        "clubs_routes.member handle",
        marker='"handle": _public_handle(member.get("username") or member["user_id"]),',
    )

    write_app("clubs_routes.py", text)


def patch_user_routes_round_two():
    """Session auth on the writes, and web push (key, subscriptions, dispatch)."""
    text = read_app("user_routes.py")

    # the session helper, placed before the existence check.
    if "def _session_user(" not in text:
        anchor = "def _user_exists(db, user_id: str) -> bool:"
        if text.count(anchor) != 1:
            raise AssertionError("user_routes _session_user: anchor not found once")
        helper = '''def _session_user(request: Request, claimed: str = "") -> str:
    """The player a write belongs to: the session token's own user.

    The hub and the social page send the session as a bearer. A write with no
    session is refused, and a body that names another player is refused too.
    """
    token = _bearer(request)
    user_id = verify_session_token(token) if token else None
    if not user_id:
        raise HTTPException(status_code=401, detail="Sign in first.")
    if claimed and str(claimed) != str(user_id):
        raise HTTPException(status_code=403, detail="That session belongs to another player.")
    return user_id


'''
        text = text.replace(anchor, helper + anchor)
        note("user_routes._session_user: added")

    # the room message: the writer is the session's own player.
    text = swap(
        text,
        '    body = await _json_body(request)\n'
        '    user_id = str(body.get("user_id") or "").strip()\n'
        '    content = str(body.get("content") or "").strip()\n',
        '    body = await _json_body(request)\n'
        '    user_id = _session_user(request, str(body.get("user_id") or "").strip())\n'
        '    content = str(body.get("content") or "").strip()\n',
        "user_routes.message write needs the session",
        marker="user_id = _session_user(request, str(body.get(\"user_id\") or \"\").strip())",
    )

    # the profile edit: only the account's own player may change it.
    text = swap(
        text,
        'async def update_user_profile(user_id: str, request: Request) -> Dict[str, Any]:\n'
        '    body = await _json_body(request)\n'
        '    db = get_db()\n'
        '    _require_user(db, user_id)\n',
        'async def update_user_profile(user_id: str, request: Request) -> Dict[str, Any]:\n'
        '    body = await _json_body(request)\n'
        '    db = get_db()\n'
        '    _require_user(db, user_id)\n'
        '    _session_user(request, user_id)\n',
        "user_routes.profile edit needs the session",
        marker='    _require_user(db, user_id)\n    _session_user(request, user_id)\n',
    )

    # the push routes and their dispatch.
    if '@router.get("/notifications/push/key")' not in text:
        block = '''

# ---------------------------------------------------------------------------
# web push: the key a browser subscribes with, the subscriptions kept, and the
# quiet note sent to the people who asked for one
# ---------------------------------------------------------------------------

def _push_table(db) -> None:
    db.execute(
        "CREATE TABLE IF NOT EXISTS push_subscriptions ("
        "endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL, p256dh TEXT NOT NULL, "
        "auth TEXT NOT NULL, created_at TEXT NOT NULL)"
    )


def _vapid_keys() -> Optional[Dict[str, Any]]:
    """The VAPID pair kept on this server, written by the deploy beside its DB."""
    path = Path(config.DB_PATH).parent / "vapid.json"
    try:
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return None
    return None


@router.get("/notifications/push/key")
def push_public_key() -> Dict[str, Any]:
    """The key a browser needs to subscribe to notifications."""
    named = os.environ.get("AIGAMERIA_VAPID_PUBLIC_KEY", "").strip()
    if named:
        return {"success": True, "data": {"public_key": named}}
    keys = _vapid_keys()
    public = str((keys or {}).get("public_key") or "").strip()
    if not public:
        raise HTTPException(status_code=404, detail="no push key on this server yet")
    return {"success": True, "data": {"public_key": public}}


@router.post("/notifications/push/subscriptions")
async def push_subscribe(request: Request) -> Dict[str, Any]:
    body = await _json_body(request)
    user_id = _session_user(request, str(body.get("user_id") or "").strip())
    sub = body.get("subscription") if isinstance(body.get("subscription"), dict) else {}
    endpoint = str(sub.get("endpoint") or "").strip()
    keys = sub.get("keys") if isinstance(sub.get("keys"), dict) else {}
    if not endpoint or not keys.get("p256dh") or not keys.get("auth"):
        raise HTTPException(status_code=422, detail="a subscription with an endpoint and keys is required")
    db = get_db()
    _push_table(db)
    db.execute(
        "INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at) "
        "VALUES (?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET "
        "user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at",
        (endpoint[:512], user_id, str(keys.get("p256dh")), str(keys.get("auth")), _now()),
    )
    db.commit()
    return {"success": True, "data": {"subscribed": True}}


@router.delete("/notifications/push/subscriptions")
async def push_unsubscribe(request: Request) -> Dict[str, Any]:
    body = await _json_body(request)
    user_id = _session_user(request, str(body.get("user_id") or "").strip())
    endpoint = str(body.get("endpoint") or "").strip()
    db = get_db()
    _push_table(db)
    if endpoint:
        db.execute("DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?", (user_id, endpoint[:512]))
    else:
        db.execute("DELETE FROM push_subscriptions WHERE user_id = ?", (user_id,))
    db.commit()
    return {"success": True, "data": {"subscribed": False}}


def _push_notify(user_ids: List[str], title: str, line: str, url: str) -> None:
    """Best-effort web push: a missing library or a dead endpoint never breaks a request."""
    try:
        from pywebpush import webpush  # type: ignore

        keys = _vapid_keys()
        if not keys or not keys.get("private_key"):
            return
        ids = [str(one) for one in user_ids if one][:200]
        if not ids:
            return
        db = get_db()
        _push_table(db)
        marks = ",".join("?" for _ in ids)
        rows = db.execute(
            "SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id IN (" + marks + ")",
            tuple(ids),
        ).fetchall()
        payload = json.dumps({"title": title, "body": line, "url": url, "tag": "aigameria"})
        for row in rows:
            try:
                webpush(
                    subscription_info={
                        "endpoint": row["endpoint"],
                        "keys": {"p256dh": row["p256dh"], "auth": row["auth"]},
                    },
                    data=payload,
                    vapid_private_key=str(keys["private_key"]),
                    vapid_claims={"sub": str(keys.get("subject") or "mailto:admin@aigameria.com")},
                )
            except Exception:
                continue
    except Exception:
        return


def _push_subscribers(db) -> List[str]:
    _push_table(db)
    return [str(r["user_id"]) for r in db.execute("SELECT DISTINCT user_id FROM push_subscriptions").fetchall()]
'''
        text = text.rstrip("\n") + "\n" + block
        note("user_routes.push routes: added")

    # the message writes a quiet note to the people who asked for one.
    text = swap(
        text,
        '    await manager.broadcast_to_room(room_id, outgoing)\n'
        '    return {"success": True, "data": outgoing}\n',
        '    await manager.broadcast_to_room(room_id, outgoing)\n'
        '    # A quiet push to the people who asked for one, never to the writer.\n'
        '    try:\n'
        '        _push_notify(\n'
        '            [one for one in _push_subscribers(db) if one != user_id],\n'
        '            "AIGAMERIA",\n'
        '            str(outgoing.get("display_name") or "A player") + " wrote in " + str(_room_name(db, room_id)),\n'
        '            "/social/#lounges",\n'
        '        )\n'
        '    except Exception:\n'
        '        pass\n'
        '    return {"success": True, "data": outgoing}\n',
        "user_routes.message push",
        marker="[one for one in _push_subscribers(db",
    )

    write_app("user_routes.py", text)


def patch_ws_routes_round_two():
    """The socket checks the session before it writes."""
    text = read_app("ws_routes.py")

    text = swap(
        text,
        'async def social_websocket(\n'
        '    websocket: WebSocket,\n'
        '    room_id: str,\n'
        '    user_id: str = Query(default=""),\n'
        ') -> None:\n',
        'async def social_websocket(\n'
        '    websocket: WebSocket,\n'
        '    room_id: str,\n'
        '    user_id: str = Query(default=""),\n'
        '    token: str = Query(default=""),\n'
        ') -> None:\n',
        "ws_routes.token parameter",
        marker='    token: str = Query(default=""),\n',
    )

    text = swap(
        text,
        '        sender = _sender(db, user_id)\n'
        '        if sender is None:\n'
        '            await _send(websocket, {"type": "error", "code": 4001, "message": "user not found"})\n'
        '            await websocket.close(code=4001)\n'
        '            return\n',
        '        sender = _sender(db, user_id)\n'
        '        if sender is None:\n'
        '            await _send(websocket, {"type": "error", "code": 4001, "message": "user not found"})\n'
        '            await websocket.close(code=4001)\n'
        '            return\n'
        '\n'
        '        # A session token, when the page sent one, must be the player\'s own: the\n'
        '        # socket may then write. A socket with no session listens only.\n'
        '        session_user = ""\n'
        '        if token:\n'
        '            from .user_routes import verify_session_token\n'
        '            session_user = verify_session_token(token) or ""\n'
        '            if session_user != str(user_id):\n'
        '                await _send(websocket, {"type": "error", "code": 4003, "message": "session does not match the player"})\n'
        '                await websocket.close(code=4003)\n'
        '                return\n',
        "ws_routes.session check",
        marker="session_user = verify_session_token(token) or \"\"",
    )

    text = swap(
        text,
        '                if exists is None:\n'
        '                    continue\n'
        '                mine = db.execute(\n',
        '                if exists is None:\n'
        '                    continue\n'
        '                if not session_user:\n'
        '                    await _send(websocket, {"type": "error", "code": 4010, "message": "Sign in to react."})\n'
        '                    continue\n'
        '                mine = db.execute(\n',
        "ws_routes.reaction needs the session",
        marker='"Sign in to react."',
    )

    text = swap(
        text,
        '            content = str(data.get("content") or "").strip()\n'
        '            if not content:\n'
        '                continue\n'
        '            msg_type = str(data.get("msg_type") or "text").strip() or "text"\n',
        '            content = str(data.get("content") or "").strip()\n'
        '            if not content:\n'
        '                continue\n'
        '            if not session_user:\n'
        '                await _send(websocket, {"type": "error", "code": 4010, "message": "Sign in to write."})\n'
        '                continue\n'
        '            msg_type = str(data.get("msg_type") or "text").strip() or "text"\n',
        "ws_routes.message needs the session",
        marker='"Sign in to write."',
    )

    write_app("ws_routes.py", text)


def patch_follow_and_club_writes():
    """A follow and a club write are the session's, never an id the body names."""
    text = read_app("user_routes.py")

    follow_head = (
        '@router.post("/users/{user_id}/follow")\n'
        'async def follow_user(user_id: str, request: Request) -> Dict[str, Any]:\n'
        '    body = await _json_body(request)\n'
        '    target = str(body.get("target_user_id") or body.get("user_id") or "").strip()\n'
        '    if not target:\n'
        '        raise HTTPException(status_code=400, detail="target_user_id is required")\n'
        '    if target == user_id:\n'
        '        raise HTTPException(status_code=400, detail="cannot follow yourself")\n'
        '\n'
    )
    follow_tail = (
        '    db = get_db()\n'
        '    _require_user(db, user_id)\n'
        '    _require_user(db, target)\n'
    )
    follow_final = (
        follow_head
        + '    # The session\'s own player is the follower: the route names the follower\n'
        '    # and the body names the one followed. An older page sent the pair the\n'
        '    # other way round, so that pair is read the same way, never refused.\n'
        '    session = _session_user(request)\n'
        '    if session != user_id:\n'
        '        if target != session:\n'
        '            raise HTTPException(status_code=403, detail="That session belongs to another player.")\n'
        '        target, user_id = user_id, session\n'
        '\n'
        + follow_tail
    )
    if follow_final in text:
        note("user_routes.follow needs the session: already in place")
    elif text.count(follow_head + '    _session_user(request, user_id)\n' + follow_tail) == 1:
        text = text.replace(follow_head + '    _session_user(request, user_id)\n' + follow_tail, follow_final)
        note("user_routes.follow needs the session: patched")
    elif text.count(follow_head + follow_tail) == 1:
        text = text.replace(follow_head + follow_tail, follow_final)
        note("user_routes.follow needs the session: patched")
    else:
        raise AssertionError("user_routes.follow: unexpected text")

    text = swap(
        text,
        '@router.delete("/users/{user_id}/follow/{target_user_id}")\n'
        'def unfollow_user(user_id: str, target_user_id: str) -> Dict[str, Any]:\n'
        '    db = get_db()\n'
        '    _require_user(db, user_id)\n',
        '@router.delete("/users/{user_id}/follow/{target_user_id}")\n'
        'def unfollow_user(user_id: str, target_user_id: str, request: Request) -> Dict[str, Any]:\n'
        '    _session_user(request, user_id)\n'
        '    db = get_db()\n'
        '    _require_user(db, user_id)\n',
        "user_routes.unfollow needs the session",
        marker='def unfollow_user(user_id: str, target_user_id: str, request: Request)',
    )

    write_app("user_routes.py", text)

    text = read_app("clubs_routes.py")

    if "def _club_session_user(" not in text:
        anchor = "def _sponsor_rows(db) -> List[Dict[str, Any]]:"
        if text.count(anchor) != 1:
            raise AssertionError("clubs_routes session helper: anchor not found once")
        helper = (
            "def _club_session_user(request: Request, claimed: str = \"\") -> str:\n"
            '    """The player a club write belongs to: the session\'s own user, never the body\'s claim."""\n'
            "    from .user_routes import _session_user\n"
            "    return _session_user(request, claimed)\n"
            "\n\n"
        )
        text = text.replace(anchor, helper + anchor, 1)
        note("clubs_routes._club_session_user: added")

    for name, signature in (
        ("create_club", 'async def create_club(request: Request) -> Dict[str, Any]:\n'),
        ("join_club", 'async def join_club(club_id: str, request: Request) -> Dict[str, Any]:\n'),
        ("leave_club", 'async def leave_club(club_id: str, request: Request) -> Dict[str, Any]:\n'),
    ):
        text = swap(
            text,
            signature
            + '    body = await request.json() if await request.body() else {}\n'
            + '    user_id = resolve_user(request, str(body.get("user_id") or ""))\n',
            signature
            + '    body = await request.json() if await request.body() else {}\n'
            + '    user_id = _club_session_user(request, str(body.get("user_id") or "").strip())\n',
            f"clubs_routes.{name} needs the session",
            marker=signature + '    body = await request.json() if await request.body() else {}\n'
            + '    user_id = _club_session_user(',
        )

    write_app("clubs_routes.py", text)


def patch_gamesub_endpoints():
    """The Game Sub resource routes: published plans, shared packs, and a next-step hint."""
    text = read_app("user_routes.py")
    if '@router.get("/gamesub/plans")' in text:
        note("user_routes.gamesub endpoints: already in place")
        write_app("user_routes.py", text)
        return
    block = '''

# ---------------------------------------------------------------------------
# Game Sub: the plans this product publishes, the packs players share for a
# game, and a next-step hint built from the last lines the screen read
# ---------------------------------------------------------------------------

_GAMESUB_PLANS = [
    {
        "id": "go",
        "name": "Go",
        "monthly": 0,
        "yearly": 0,
        "currency": "$",
        "note": "Every translation path, 50 target languages and the memory on this device.",
    },
    {
        "id": "plus",
        "name": "Plus",
        "monthly": 4.99,
        "yearly": 39.99,
        "currency": "$",
        "note": "Everything in Go plus shared game packs and the relay for the TV display.",
    },
    {
        "id": "pro",
        "name": "Pro",
        "monthly": 9.99,
        "yearly": 79.99,
        "currency": "$",
        "note": "Everything in Plus plus priority translation and character voices.",
    },
]


def _gamesub_pack_table(db) -> None:
    db.execute(
        "CREATE TABLE IF NOT EXISTS gamesub_packs ("
        "game TEXT NOT NULL, target TEXT NOT NULL, entries TEXT NOT NULL, "
        "updated_at TEXT NOT NULL, user_id TEXT NOT NULL, PRIMARY KEY (game, target))"
    )


@router.get("/gamesub/plans")
def gamesub_plans() -> Dict[str, Any]:
    """The plans the product publishes; billing itself is switched on separately."""
    return {"success": True, "plans": _GAMESUB_PLANS}


@router.get("/gamesub/packs/{game}")
def gamesub_pack(game: str, target: str = "fa") -> Dict[str, Any]:
    db = get_db()
    _gamesub_pack_table(db)
    row = db.execute(
        "SELECT entries, updated_at FROM gamesub_packs WHERE game = ? AND target = ?",
        (game.strip()[:120], target.strip()[:16]),
    ).fetchone()
    if row is None:
        raise HTTPException(status_code=404, detail="no pack for this game yet")
    try:
        entries = json.loads(row["entries"])
    except ValueError:
        entries = []
    return {
        "success": True,
        "data": {
            "format": "aigameria.gamesub.pack",
            "version": 1,
            "game": game.strip()[:120],
            "target": target.strip()[:16],
            "updatedAt": row["updated_at"],
            "entries": entries,
        },
    }


@router.post("/gamesub/packs/{game}")
async def gamesub_pack_save(game: str, request: Request) -> Dict[str, Any]:
    body = await _json_body(request)
    user_id = _session_user(request, str(body.get("user_id") or "").strip())
    target = str(body.get("target") or "fa").strip()[:16]
    entries = body.get("entries") if isinstance(body.get("entries"), list) else []
    kept = []
    for one in entries[:2000]:
        if not isinstance(one, dict):
            continue
        source = str(one.get("source") or "").strip()[:500]
        translated = str(one.get("target") or "").strip()[:500]
        if source and translated:
            kept.append({"source": source, "target": translated})
    db = get_db()
    _gamesub_pack_table(db)
    key = game.strip()[:120]
    existing = db.execute(
        "SELECT entries FROM gamesub_packs WHERE game = ? AND target = ?", (key, target)
    ).fetchone()
    merged: Dict[Any, Dict[str, str]] = {}
    if existing is not None:
        try:
            for one in json.loads(existing["entries"]):
                merged[(str(one.get("source") or ""), str(one.get("target") or ""))] = {
                    "source": str(one.get("source") or ""),
                    "target": str(one.get("target") or ""),
                }
        except ValueError:
            merged = {}
    for one in kept:
        merged[(one["source"], one["target"])] = one
    all_entries = list(merged.values())[-3000:]
    db.execute(
        "INSERT INTO gamesub_packs (game, target, entries, updated_at, user_id) VALUES (?, ?, ?, ?, ?) "
        "ON CONFLICT(game, target) DO UPDATE SET entries = excluded.entries, "
        "updated_at = excluded.updated_at, user_id = excluded.user_id",
        (key, target, json.dumps(all_entries, ensure_ascii=False), _now(), user_id),
    )
    db.commit()
    return {"success": True, "data": {"game": key, "target": target, "count": len(all_entries)}}


@router.post("/gamesub/hint")
async def gamesub_hint(request: Request) -> Dict[str, Any]:
    """A next step from the last lines the screen read, never an invented line."""
    body = await _json_body(request)
    lines = body.get("lines") if isinstance(body.get("lines"), list) else []
    recent = [str(one).strip()[:300] for one in lines if str(one).strip()][-5:]
    game = str(body.get("game") or "").strip()[:120]
    if not recent:
        return {"success": True, "hint": "", "note": "no lines yet"}
    last = recent[-1]
    lead = f"In {game}, the game last said: " if game else "The game last said: "
    hint = lead + '"' + last[:180] + '". ' + (
        "It is asking something: look for the answer in the map, the journal or the last thing an NPC told you."
        if last.rstrip().endswith("?")
        else "If that is blocking you, check the objective list and try the action it names."
    )
    return {"success": True, "hint": hint}
'''
    app = text.rstrip("\n") + "\n" + block
    write_app("user_routes.py", app)
    note("user_routes.gamesub endpoints: added")


def patch_club_membership():
    """A club outlives its last member: leaving never deletes the club or its room."""
    text = read_app("clubs_routes.py")

    text = swap(
        text,
        '    if int(club.get("member_count") or 0) >= MAX_CLUB_MEMBERS:\n'
        '        raise HTTPException(status_code=409, detail="club is full")\n'
        '    try:\n'
        '        db.execute(\n'
        '            "INSERT INTO club_members (club_id, user_id, role, joined_at) VALUES (?, ?, \'member\', ?)",\n'
        '            (club_id, user_id, now_iso()),\n'
        '        )\n'
        '        _recount(db, club_id)\n',
        '    if int(club.get("member_count") or 0) >= MAX_CLUB_MEMBERS:\n'
        '        raise HTTPException(status_code=409, detail="club is full")\n'
        '    try:\n'
        '        # A club left empty stays open: the first player back takes it on.\n'
        '        role = "member" if db.execute(\n'
        '            "SELECT 1 FROM club_members WHERE club_id = ?", (club_id,)\n'
        '        ).fetchone() else "owner"\n'
        '        db.execute(\n'
        '            "INSERT INTO club_members (club_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)",\n'
        '            (club_id, user_id, role, now_iso()),\n'
        '        )\n'
        '        if role == "owner":\n'
        '            db.execute("UPDATE clubs SET owner_id = ? WHERE club_id = ?", (user_id, club_id))\n'
        '        _recount(db, club_id)\n',
        "clubs_routes.join keeps an empty club open",
        marker='role = "member" if db.execute(',
    )

    text = swap(
        text,
        '            if successor is None:\n'
        '                db.execute("DELETE FROM clubs WHERE club_id = ?", (club_id,))\n'
        '                db.execute("DELETE FROM social_rooms WHERE room_id = ?", ("club:" + club_id,))\n'
        '                db.commit()\n'
        '                return {"club_id": club_id, "deleted": True}\n'
        '            db.execute("UPDATE club_members SET role = \'owner\' WHERE club_id = ? AND user_id = ?", (club_id, successor["user_id"]))\n'
        '            db.execute("UPDATE clubs SET owner_id = ? WHERE club_id = ?", (successor["user_id"], club_id))\n',
        '            if successor is not None:\n'
        '                db.execute("UPDATE club_members SET role = \'owner\' WHERE club_id = ? AND user_id = ?", (club_id, successor["user_id"]))\n'
        '                db.execute("UPDATE clubs SET owner_id = ? WHERE club_id = ?", (successor["user_id"], club_id))\n'
        '            # The last member leaving leaves the club, its room and its\n'
        '            # messages standing; whoever joins first next becomes owner.\n',
        "clubs_routes.leave keeps the club standing",
        marker="# The last member leaving leaves the club",
    )

    write_app("clubs_routes.py", text)


def patch_hub_club_create():
    """The hub's club create answers the signed-in player and never makes a guest row."""
    text = read_app("clubs_routes.py")

    text = swap(
        text,
        'async def hub_create_club(request: Request) -> Dict[str, Any]:\n'
        '    body = await request.json() if await request.body() else {}\n'
        '    user_id = current_user(request)\n',
        'async def hub_create_club(request: Request) -> Dict[str, Any]:\n'
        '    body = await request.json() if await request.body() else {}\n'
        '    user_id = current_user(request, create=False)\n'
        '    if not user_id:\n'
        '        raise HTTPException(status_code=401, detail="Sign in first.")\n',
        "clubs_routes.hub club create needs the session",
        marker='    user_id = current_user(request, create=False)\n',
    )

    write_app("clubs_routes.py", text)


def patch_public_user_route():
    """GET /api/v1/users/{id}: any player's public card, without the login's domain."""
    text = read_app("user_routes.py")

    if '@router.get("/users/{user_id}")\n' in text:
        note("user_routes.public user route: already in place")
    else:
        anchor = '@router.get("/users/{user_id}/followers")'
        if text.count(anchor) != 1:
            raise AssertionError("user_routes public user route: anchor not found once")
        route = (
            '@router.get("/users/{user_id}")\n'
            'def public_user(user_id: str) -> Dict[str, Any]:\n'
            '    """Any player\'s public card; the login\'s domain is never printed."""\n'
            '    db = get_db()\n'
            '    row = db.execute("SELECT username FROM users WHERE user_id = ?", (user_id,)).fetchone()\n'
            '    if row is None:\n'
            '        raise HTTPException(status_code=404, detail="user not found")\n'
            '    return {"success": True, "data": {"profile": _public_profile(db, user_id, str(row["username"]))}}\n'
            '\n'
            '\n'
        )
        text = text.replace(anchor, route + anchor, 1)
        note("user_routes.public user route: added")

    write_app("user_routes.py", text)


def patch_push_preferences():
    """A device may name the rooms it wants to hear: an empty list hears every room."""
    text = read_app("user_routes.py")

    text = swap(
        text,
        'def _push_table(db) -> None:\n'
        '    db.execute(\n'
        '        "CREATE TABLE IF NOT EXISTS push_subscriptions ("\n'
        '        "endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL, p256dh TEXT NOT NULL, "\n'
        '        "auth TEXT NOT NULL, created_at TEXT NOT NULL)"\n'
        '    )\n',
        'def _push_table(db) -> None:\n'
        '    db.execute(\n'
        '        "CREATE TABLE IF NOT EXISTS push_subscriptions ("\n'
        '        "endpoint TEXT PRIMARY KEY, user_id TEXT NOT NULL, p256dh TEXT NOT NULL, "\n'
        '        "auth TEXT NOT NULL, created_at TEXT NOT NULL, rooms TEXT NOT NULL DEFAULT \'[]\')"\n'
        '    )\n'
        '    columns = [str(row[1]) for row in db.execute("PRAGMA table_info(push_subscriptions)").fetchall()]\n'
        '    if "rooms" not in columns:\n'
        '        # The rooms a device asked for as a JSON list; empty means every room.\n'
        '        db.execute("ALTER TABLE push_subscriptions ADD COLUMN rooms TEXT NOT NULL DEFAULT \'[]\'")\n'
        '\n'
        '\n'
        'def _push_wants(row, room_id: str = "") -> bool:\n'
        '    """A device that named rooms hears only those; one that named none hears all."""\n'
        '    if not room_id:\n'
        '        return True\n'
        '    try:\n'
        '        rooms = json.loads(row["rooms"] or "[]")\n'
        '    except (IndexError, KeyError, TypeError, ValueError):\n'
        '        return True\n'
        '    return not rooms or str(room_id) in [str(one) for one in rooms]\n',
        "user_routes.push rooms column",
        marker='ALTER TABLE push_subscriptions ADD COLUMN rooms',
    )

    text = swap(
        text,
        '    if not endpoint or not keys.get("p256dh") or not keys.get("auth"):\n'
        '        raise HTTPException(status_code=422, detail="a subscription with an endpoint and keys is required")\n'
        '    db = get_db()\n'
        '    _push_table(db)\n'
        '    db.execute(\n'
        '        "INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at) "\n'
        '        "VALUES (?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET "\n'
        '        "user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, created_at = excluded.created_at",\n'
        '        (endpoint[:512], user_id, str(keys.get("p256dh")), str(keys.get("auth")), _now()),\n'
        '    )\n',
        '    if not endpoint or not keys.get("p256dh") or not keys.get("auth"):\n'
        '        raise HTTPException(status_code=422, detail="a subscription with an endpoint and keys is required")\n'
        '    wanted = body.get("rooms") if isinstance(body.get("rooms"), list) else []\n'
        '    rooms = sorted({str(one).strip()[:64] for one in wanted if str(one).strip()})[:50]\n'
        '    db = get_db()\n'
        '    _push_table(db)\n'
        '    db.execute(\n'
        '        "INSERT INTO push_subscriptions (endpoint, user_id, p256dh, auth, created_at, rooms) "\n'
        '        "VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(endpoint) DO UPDATE SET "\n'
        '        "user_id = excluded.user_id, p256dh = excluded.p256dh, auth = excluded.auth, "\n'
        '        "created_at = excluded.created_at, rooms = excluded.rooms",\n'
        '        (endpoint[:512], user_id, str(keys.get("p256dh")), str(keys.get("auth")), _now(),\n'
        '         json.dumps(rooms, separators=(",", ":"))),\n'
        '    )\n',
        "user_routes.push subscribe keeps the rooms",
        marker='wanted = body.get("rooms") if isinstance(body.get("rooms"), list) else []',
    )

    text = swap(
        text,
        'def _push_notify(user_ids: List[str], title: str, line: str, url: str) -> None:',
        'def _push_notify(user_ids: List[str], title: str, line: str, url: str, room_id: str = "") -> None:',
        "user_routes.push notify takes the room",
        marker='url: str, room_id: str = "") -> None:',
    )

    text = swap(
        text,
        '        rows = db.execute(\n'
        '            "SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id IN (" + marks + ")",\n'
        '            tuple(ids),\n'
        '        ).fetchall()\n',
        '        rows = [\n'
        '            row for row in db.execute(\n'
        '                "SELECT endpoint, p256dh, auth, rooms FROM push_subscriptions WHERE user_id IN (" + marks + ")",\n'
        '                tuple(ids),\n'
        '            ).fetchall()\n'
        '            if _push_wants(row, room_id)\n'
        '        ]\n',
        "user_routes.push notify honors the rooms",
        marker='if _push_wants(row, room_id)\n        ]',
    )

    text = swap(
        text,
        'def _push_subscribers(db) -> List[str]:\n'
        '    _push_table(db)\n'
        '    return [str(r["user_id"]) for r in db.execute("SELECT DISTINCT user_id FROM push_subscriptions").fetchall()]\n',
        'def _push_subscribers(db, room_id: str = "") -> List[str]:\n'
        '    _push_table(db)\n'
        '    rows = db.execute("SELECT DISTINCT user_id, rooms FROM push_subscriptions").fetchall()\n'
        '    return sorted({str(r["user_id"]) for r in rows if _push_wants(r, room_id)})\n',
        "user_routes.push subscribers honor the rooms",
        marker='SELECT DISTINCT user_id, rooms FROM push_subscriptions',
    )

    text = swap(
        text,
        '            [one for one in _push_subscribers(db) if one != user_id],\n',
        '            [one for one in _push_subscribers(db, room_id) if one != user_id],\n',
        "user_routes.message push names its room",
        marker='_push_subscribers(db, room_id) if one != user_id',
    )

    text = swap(
        text,
        '            "/social/#lounges",\n        )\n',
        '            "/social/#lounges",\n            room_id,\n        )\n',
        "user_routes.message push passes the room",
        marker='            "/social/#lounges",\n            room_id,\n        )\n',
    )

    write_app("user_routes.py", text)


def patch_club_membership_view():
    """The club list tells the signed-in player which clubs they already belong to."""
    text = read_app("clubs_routes.py")

    text = swap(
        text,
        'def _list(db, game_slug: str, query: str, limit: int, offset: int) -> Dict[str, Any]:\n',
        'def _list(db, game_slug: str, query: str, limit: int, offset: int, viewer_id: str = "") -> Dict[str, Any]:\n',
        "clubs_routes.list takes the viewer",
        marker='def _list(db, game_slug: str, query: str, limit: int, offset: int, viewer_id: str = "") -> Dict[str, Any]:',
    )

    text = swap(
        text,
        '    return {\n'
        '        "clubs": [_view(db, dict(r), roster=[]) for r in rows],\n'
        '        "total": int(total["n"]) if total is not None else 0,\n'
        '    }\n',
        '    # Who the signed-in player already belongs to, so the page never asks a\n'
        '    # member to join a club they are in.\n'
        '    mine = set()\n'
        '    if viewer_id:\n'
        '        mine = {\n'
        '            str(row["club_id"])\n'
        '            for row in db.execute("SELECT club_id FROM club_members WHERE user_id = ?", (str(viewer_id),)).fetchall()\n'
        '        }\n'
        '    clubs = []\n'
        '    for r in rows:\n'
        '        item = _view(db, dict(r), roster=[])\n'
        '        item["joined"] = str(item.get("club_id")) in mine\n'
        '        clubs.append(item)\n'
        '    return {\n'
        '        "clubs": clubs,\n'
        '        "total": int(total["n"]) if total is not None else 0,\n'
        '    }\n',
        "clubs_routes.list marks the player's own clubs",
        marker='item["joined"] = str(item.get("club_id")) in mine',
    )

    text = swap(
        text,
        '    return {"success": True, "data": _list(get_db(), game_slug, q, limit, offset)}\n',
        '    return {"success": True, "data": _list(get_db(), game_slug, q, limit, offset, optional_user(request))}\n',
        "clubs_routes.list passes the viewer",
        marker='_list(get_db(), game_slug, q, limit, offset, optional_user(request))',
    )

    text = swap(
        text,
        '@router.get("/api/v1/clubs/{club_id}")\n'
        'def club_detail(club_id: str) -> Dict[str, Any]:\n'
        '    db = get_db()\n'
        '    club = _row(db, club_id)\n'
        '    if club is None:\n'
        '        raise HTTPException(status_code=404, detail="club not found")\n'
        '    return {"success": True, "data": {"club": _view(db, club)}}\n',
        '@router.get("/api/v1/clubs/{club_id}")\n'
        'def club_detail(club_id: str, request: Request) -> Dict[str, Any]:\n'
        '    db = get_db()\n'
        '    club = _row(db, club_id)\n'
        '    if club is None:\n'
        '        raise HTTPException(status_code=404, detail="club not found")\n'
        '    item = _view(db, club)\n'
        '    viewer = optional_user(request)\n'
        '    item["joined"] = bool(viewer) and db.execute(\n'
        '        "SELECT 1 FROM club_members WHERE club_id = ? AND user_id = ?", (club_id, viewer)\n'
        '    ).fetchone() is not None\n'
        '    return {"success": True, "data": {"club": item}}\n',
        "clubs_routes.detail marks the player's own club",
        marker='    item["joined"] = bool(viewer) and db.execute(',
    )

    write_app("clubs_routes.py", text)


def nginx_health():
    """Add our own routes to every loaded file that holds the menu route.

    nginx is given /etc/nginx/sites-enabled/aigameria, which can be its own
    copy beside sites-available: every matching file is offered the lines, the
    test decides, and a refused file is put back as it was."""
    listing = subprocess.run(
        "grep -rl 'location = /api/v1/menu' /etc/nginx 2>/dev/null | sort -u",
        shell=True,
        capture_output=True,
        text=True,
    ).stdout.split()
    if not listing:
        note("nginx: no file holds the /api/v1/menu location")
        return
    line = "    location = /api/v1/menu { proxy_pass http://127.0.0.1:8090; }"
    extras = [
        ("/api/v1/health", "    location = /api/v1/health { proxy_pass http://127.0.0.1:8090; }"),
        ("/api/v1/notifications/", "    location /api/v1/notifications/ { proxy_pass http://127.0.0.1:8090; }"),
        ("/api/v1/gamesub/", "    location /api/v1/gamesub/ { proxy_pass http://127.0.0.1:8090; }"),
        (
            "/api/catalog/archive",
            "    location = /api/catalog/archive { alias /var/www/aigameria-hub/catalog-archive.json;"
            ' default_type application/json; add_header Cache-Control "no-store"; }',
        ),
    ]
    changed = False
    for conf in listing:
        with open(conf, "r", encoding="utf-8") as fh:
            text = fh.read()
        missing = [entry for entry in extras if entry[0] not in text]
        if not missing:
            note(f"nginx: {conf} already routes our three locations")
            continue
        if line not in text:
            note(f"nginx: the menu line differs in {conf}")
            continue
        backup = os.path.join(BACKUP, "nginx-" + os.path.basename(conf))
        shutil.copy2(conf, backup)
        addition = "".join("\n" + entry[1] for entry in missing)
        patched = text.replace(line, line + addition, 1)
        with open(conf, "w", encoding="utf-8") as fh:
            fh.write(patched)
        test = subprocess.run("nginx -t", shell=True, capture_output=True, text=True)
        if test.returncode != 0:
            shutil.copy2(backup, conf)
            note(f"nginx: {conf} refused by the test, put back: " + (test.stderr or "").strip()[-160:])
            continue
        changed = True
        note(f"nginx: {conf} routes " + ", ".join(entry[0] for entry in missing))
    if changed:
        subprocess.run("systemctl reload nginx", shell=True, check=False)
        note("nginx: reloaded")


def nginx_gamesub_relay():
    """Route /ws/gamesub/ to the Game Sub relay on 8091, ahead of the /ws/ block.

    The relay answers the health check the page reads to know the network display
    works, and the WebSocket itself; both live under the same prefix. Every file
    that holds the /ws/ block is offered the lines, the test decides, and a
    refused file is put back as it was."""
    listing = subprocess.run(
        "grep -rl 'location /ws/ {' /etc/nginx 2>/dev/null | sort -u",
        shell=True,
        capture_output=True,
        text=True,
    ).stdout.split()
    if not listing:
        note("nginx: no file holds the /ws/ location")
        return
    changed = False
    for conf in listing:
        with open(conf, "r", encoding="utf-8") as fh:
            text = fh.read()
        if "location /ws/gamesub/" in text and "127.0.0.1:8191" in text:
            note(f"nginx: {conf} already routes /ws/gamesub/ to 8191")
            continue
        lines = text.split("\n")
        backup = os.path.join(BACKUP, "nginx-relay-" + os.path.basename(conf))
        shutil.copy2(conf, backup)
        if "location /ws/gamesub/" in text:
            # The block was added on another port; point it at the relay's own.
            patched = text.replace("proxy_pass http://127.0.0.1:8091;", "proxy_pass http://127.0.0.1:8191;")
            if patched == text:
                patched = text.replace("proxy_pass http://127.0.0.1:8090;", "proxy_pass http://127.0.0.1:8191;", 1)
            label = f"nginx: {conf} relay port moved to 8191"
        else:
            index = next((i for i, line in enumerate(lines) if line.strip().startswith("location /ws/ {")), -1)
            if index < 0:
                note(f"nginx: {conf} holds /ws/ on a line of an unexpected shape")
                continue
            indent = lines[index][: len(lines[index]) - len(lines[index].lstrip())]
            block = [
                indent + "location /ws/gamesub/ {",
                indent + "    proxy_pass http://127.0.0.1:8191;",
                indent + "    proxy_http_version 1.1;",
                indent + "    proxy_set_header Upgrade $http_upgrade;",
                indent + '    proxy_set_header Connection "upgrade";',
                indent + "    proxy_set_header Host $host;",
                indent + "    proxy_set_header X-Real-IP $remote_addr;",
                indent + "    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;",
                indent + "    proxy_set_header X-Forwarded-Proto $scheme;",
                indent + "    proxy_read_timeout 3600s;",
                indent + "}",
                "",
            ]
            patched = "\n".join(lines[:index] + block + lines[index:])
            label = f"nginx: {conf} routes /ws/gamesub/ to the relay"
        with open(conf, "w", encoding="utf-8") as fh:
            fh.write(patched)
        test = subprocess.run("nginx -t", shell=True, capture_output=True, text=True)
        if test.returncode != 0:
            shutil.copy2(backup, conf)
            note(f"nginx: {conf} refused the relay block, put back: " + (test.stderr or "").strip()[-160:])
            continue
        changed = True
        note(label)
    if changed:
        subprocess.run("systemctl reload nginx", shell=True, check=False)
        note("nginx: reloaded")


def clean_database():
    for suffix in ("", "-wal", "-shm"):
        source = DB + suffix
        if os.path.exists(source):
            target = os.path.join(BACKUP, "aigameria_api.sqlite" + suffix)
            if suffix:
                shutil.copy2(source, target)

    src = sqlite3.connect(DB)
    dst = sqlite3.connect(os.path.join(BACKUP, "aigameria_api.sqlite"))
    src.backup(dst)
    dst.close()

    removed_dupes = src.execute(
        "DELETE FROM social_reactions WHERE rowid NOT IN "
        "(SELECT MIN(rowid) FROM social_reactions GROUP BY message_id, user_id, emoji)"
    ).rowcount
    note(f"db: {removed_dupes} duplicate reaction rows removed")
    src.execute(
        "DELETE FROM social_reactions WHERE message_id IN "
        "(SELECT message_id FROM social_messages WHERE room_id = 'r1')"
    )
    src.execute("DELETE FROM social_messages WHERE room_id = 'r1'")
    gone = src.execute("DELETE FROM social_rooms WHERE room_id = 'r1'").rowcount
    note(f"db: the r1 room removed ({gone} row)")
    src.commit()
    src.close()


def compile_files():
    check = subprocess.run(
        [PY, "-m", "py_compile", os.path.join(APP, "user_routes.py"), os.path.join(APP, "ws_routes.py"), os.path.join(APP, "routes.py"), os.path.join(APP, "clubs_routes.py")],
        capture_output=True,
        text=True,
    )
    if check.returncode != 0:
        raise AssertionError("py_compile failed: " + (check.stderr or check.stdout).strip()[-400:])
    note("py_compile: ok")


def wait_healthy():
    for attempt in range(12):
        try:
            with urllib.request.urlopen("http://127.0.0.1:8090/api/v1/games?limit=1", timeout=5) as answer:
                if answer.status == 200:
                    return True
        except Exception:
            time.sleep(2)
    return False


def restore():
    for name, raw in originals.items():
        with open(os.path.join(APP, name), "wb") as fh:
            fh.write(raw)
    subprocess.run("systemctl restart aigameria-api", shell=True, check=False)


def main():
    os.makedirs(BACKUP, exist_ok=True)
    note(f"backup: {BACKUP}")
    try:
        patch_user_routes()
        patch_ws_routes()
        patch_routes()
        patch_clubs_routes()
        patch_user_routes_round_two()
        patch_ws_routes_round_two()
        patch_follow_and_club_writes()
        patch_club_membership()
        patch_club_membership_view()
        patch_hub_club_create()
        patch_public_user_route()
        patch_gamesub_endpoints()
        patch_push_preferences()
        compile_files()
        clean_database()
    except Exception as error:  # noqa: BLE001 - the report is the point
        print("FAILED before the restart:", error)
        restore()
        return 1

    subprocess.run("systemctl restart aigameria-api", shell=True, check=False)
    if not wait_healthy():
        print("FAILED: the service did not answer after the restart; backups restored")
        restore()
        return 1
    note("the service answers on 8090")
    nginx_health()
    nginx_gamesub_relay()
    print("done")
    return 0


if __name__ == "__main__":
    sys.exit(main())

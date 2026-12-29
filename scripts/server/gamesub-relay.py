"""Game Sub subtitle relay: a line one device sends reaches the others on the same code.

A tiny FastAPI app of its own, run by systemd on 127.0.0.1:8091 with one worker
so every socket of a room lives in the same process. Nothing is stored: a text
frame that arrives is passed to the other sockets in that room and dropped.
"""
from __future__ import annotations

from typing import Dict, Set

from fastapi import FastAPI, WebSocket, WebSocketDisconnect

app = FastAPI(title="AIGAMERIA Game Sub relay")

ROOMS: Dict[str, Set[WebSocket]] = {}
MAX_ROOM = 16
MAX_TEXT = 4096
ALPHABET = set("ABCDEFGHJKLMNPQRSTUVWXYZ23456789")


def valid_code(code: str) -> bool:
    """The same six characters the page's pairing code uses (no 0/O or 1/I)."""
    return len(code) == 6 and all(character in ALPHABET for character in code)


@app.get("/ws/gamesub/health")
def health() -> Dict[str, object]:
    return {"ok": True, "rooms": len(ROOMS), "clients": sum(len(room) for room in ROOMS.values())}


@app.websocket("/ws/gamesub/{code}")
async def relay(websocket: WebSocket, code: str) -> None:
    await websocket.accept()
    room_code = code.upper()
    if not valid_code(room_code):
        await websocket.close(code=4400)
        return
    room = ROOMS.setdefault(room_code, set())
    if len(room) >= MAX_ROOM:
        await websocket.close(code=4429)
        return
    room.add(websocket)
    try:
        while True:
            text = await websocket.receive_text()
            if len(text) > MAX_TEXT:
                continue
            # Relay only: the line goes to the other sockets on this code and is kept nowhere.
            for peer in list(room):
                if peer is websocket:
                    continue
                try:
                    await peer.send_text(text)
                except Exception:  # noqa: BLE001 - a socket that left must not stop the room
                    room.discard(peer)
    except WebSocketDisconnect:
        pass
    except Exception:  # noqa: BLE001 - a closed socket ends its own handler
        pass
    finally:
        room.discard(websocket)
        if not room:
            ROOMS.pop(room_code, None)

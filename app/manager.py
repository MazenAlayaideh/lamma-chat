"""Keeps track of who is connected right now and sends them live events.

One person can be connected from several places (phone + laptop), so each user
has a set of connections.
"""
from collections import defaultdict

from fastapi import WebSocket


class ConnectionManager:
    def __init__(self) -> None:
        self.sockets: dict[int, set[WebSocket]] = defaultdict(set)

    async def connect(self, user_id: int, ws: WebSocket) -> bool:
        """Returns True if this person just came online (their first connection)."""
        await ws.accept()
        first = not self.sockets[user_id]
        self.sockets[user_id].add(ws)
        return first

    def disconnect(self, user_id: int, ws: WebSocket) -> bool:
        """Returns True if this person just went offline (their last connection closed)."""
        self.sockets[user_id].discard(ws)
        if not self.sockets[user_id]:
            self.sockets.pop(user_id, None)
            return True
        return False

    def online_ids(self) -> set[int]:
        return set(self.sockets)

    async def send_to(self, user_ids, event: dict) -> None:
        for uid in set(user_ids):
            for ws in list(self.sockets.get(uid, ())):
                try:
                    await ws.send_json(event)
                except Exception:  # that connection is dead; forget it
                    self.disconnect(uid, ws)

    async def send_to_everyone(self, event: dict) -> None:
        await self.send_to(self.online_ids(), event)

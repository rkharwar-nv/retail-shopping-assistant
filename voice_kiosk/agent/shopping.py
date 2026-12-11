# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""The shopping assistant, as the kiosk sees it: ask a question, get the reply and its spoken brief."""

import json
import secrets
import time
import uuid
from dataclasses import dataclass, field

import httpx

from .spoken import fallback_brief


@dataclass
class Shopper:
    """One person at the kiosk. A new shopper gets a new conversation and an empty cart."""

    user_id: int = field(default_factory=lambda: int(time.time() * 1000) * 1000 + secrets.randbelow(1000))
    session_id: str = field(default_factory=lambda: f"session-{uuid.uuid4()}")
    conversation_id: str = field(default_factory=lambda: f"conversation-{uuid.uuid4()}")
    cart_id: str = field(default_factory=lambda: f"cart-{uuid.uuid4()}")


@dataclass
class Reply:
    text: str = ""
    products: list = field(default_factory=list)
    images: dict = field(default_factory=dict)


def parse_events(lines, reply: Reply) -> Reply:
    """Fill a reply from the /query/stream server-sent events."""
    for line in lines:
        if not line.startswith("data: ") or line == "data: [DONE]":
            continue
        try:
            event = json.loads(line[len("data: "):])
        except json.JSONDecodeError:
            continue
        kind, payload = event.get("type"), event.get("payload")
        if kind == "content" and isinstance(payload, str):
            reply.text += payload
        elif kind == "products" and isinstance(payload, list):
            reply.products = payload
        elif kind == "images" and isinstance(payload, dict):
            reply.images = payload
        elif kind == "error":
            reply.text = reply.text or "I'm sorry, something went wrong. Please ask me again."
    return reply


class ShoppingAssistant:
    def __init__(self, base_url: str, timeout_seconds: float = 90.0):
        self._client = httpx.AsyncClient(base_url=base_url, timeout=timeout_seconds)

    async def ask(self, shopper: Shopper, query: str) -> Reply:
        body = {
            "user_id": shopper.user_id,
            "session_id": shopper.session_id,
            "conversation_id": shopper.conversation_id,
            "cart_id": shopper.cart_id,
            "request_id": f"request-{uuid.uuid4()}",
            "query": query,
        }
        reply = Reply()
        async with self._client.stream(
            "POST", "/query/stream", json=body, headers={"Accept": "text/event-stream"}
        ) as response:
            response.raise_for_status()
            lines = [line async for line in response.aiter_lines()]
        return parse_events(lines, reply)

    async def brief(self, reply: Reply) -> str:
        """The short spoken version of a reply, or a short fallback if the server can't write one."""
        try:
            response = await self._client.post("/speech/brief", json={"text": reply.text}, timeout=15.0)
            if response.status_code == 200:
                spoken = response.json().get("spoken", "").strip()
                if spoken:
                    return spoken
        except httpx.HTTPError:
            pass
        return fallback_brief(reply.text, len(reply.products))

    async def close(self):
        await self._client.aclose()

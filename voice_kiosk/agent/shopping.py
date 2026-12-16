# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""The shopping assistant, as the kiosk sees it: ask a question, get the reply and its spoken brief."""

import asyncio
import json
import secrets
import time
import uuid
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

import httpx

from .spoken import fallback_brief

#: The assistant's answer while it is still working on the conversation's last request.
BUSY_REPLY = "This conversation is still processing another request"
BUSY_RETRY_SECONDS = 2.0
BUSY_WAIT_SECONDS = 40.0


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
    # {"garments": [...], "cycle": bool} when the assistant started a virtual try-on.
    try_on: dict | None = None


def parse_event(line: str, reply: Reply) -> str | None:
    """Add one /query/stream server-sent event to the reply. Returns a progress label, if it is one."""
    if not line.startswith("data: ") or line == "data: [DONE]":
        return None
    try:
        event = json.loads(line[len("data: "):])
    except json.JSONDecodeError:
        return None
    kind, payload = event.get("type"), event.get("payload")
    if kind == "content" and isinstance(payload, str):
        reply.text += payload
    elif kind == "products" and isinstance(payload, list):
        reply.products = payload
    elif kind == "images" and isinstance(payload, dict):
        reply.images = payload
    elif kind == "try_on" and isinstance(payload, dict) and (payload.get("looks") or payload.get("garments")):
        reply.try_on = payload
    elif kind == "error":
        reply.text = reply.text or "I'm sorry, something went wrong. Please ask me again."
    elif kind == "progress" and isinstance(payload, dict) and payload.get("label"):
        return str(payload["label"])
    return None


def parse_events(lines, reply: Reply) -> Reply:
    """Fill a reply from all the /query/stream server-sent events."""
    for line in lines:
        parse_event(line, reply)
    return reply


class ShoppingAssistant:
    def __init__(self, base_url: str, timeout_seconds: float = 90.0):
        self._client = httpx.AsyncClient(base_url=base_url, timeout=timeout_seconds)

    async def ask(
        self,
        shopper: Shopper,
        query: str,
        on_progress: Callable[[str], Awaitable[None]] | None = None,
    ) -> Reply:
        """The reply to a question. on_progress hears each step the assistant reports while it works,
        such as "Searching the catalog". A question asked while the last one is still being
        worked on (the shopper changed their mind) waits for it rather than being turned away."""
        waited = 0.0
        while True:
            reply = await self._ask_once(shopper, query, on_progress)
            if not reply.text.startswith(BUSY_REPLY) or waited >= BUSY_WAIT_SECONDS:
                return reply
            await asyncio.sleep(BUSY_RETRY_SECONDS)
            waited += BUSY_RETRY_SECONDS

    async def _ask_once(
        self,
        shopper: Shopper,
        query: str,
        on_progress: Callable[[str], Awaitable[None]] | None,
    ) -> Reply:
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
            async for line in response.aiter_lines():
                label = parse_event(line, reply)
                if label and on_progress is not None:
                    await on_progress(label)
        return reply

    async def brief(self, reply: Reply, question: str = "") -> str:
        """The short spoken version of a reply, or a short fallback if the server can't write one."""
        try:
            response = await self._client.post(
                "/speech/brief", json={"text": reply.text, "question": question}, timeout=15.0
            )
            if response.status_code == 200:
                spoken = response.json().get("spoken", "").strip()
                if spoken:
                    return spoken
        except httpx.HTTPError:
            pass
        return fallback_brief(reply.text, len(reply.products))

    async def close(self):
        await self._client.aclose()

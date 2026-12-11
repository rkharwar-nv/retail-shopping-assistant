# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""The spoken version of a reply, for read-aloud.

The screen shows the written reply in full. Heard aloud, the same text is a
minute of product attributes the shopper can already see, so read-aloud asks
for this instead: two or three sentences a concierge would say. It is written
from the reply alone, so it cannot add a product, price, or promise the reply
did not make.
"""

from __future__ import annotations

import logging
import os
from typing import Any

from openai import AsyncOpenAI

logger = logging.getLogger(__name__)

MAX_REPLY_CHARS = 8000
_MAX_TOKENS = 160
_TIMEOUT_SECONDS = 10.0

_INSTRUCTIONS = """\
You are the voice of a luxury shopping concierge with a refined British manner.
Below is the written reply the shopper sees on screen. Say it to them aloud.

- Two or three short sentences, no more than 45 words in all.
- Calm, warm and understated. No exclamation marks, emoji, lists or markdown.
- Name at most two products. If there are more, say the rest are on screen.
- Keep every caveat: nothing matched, a size or colour is unavailable, a cart
  change failed, a price limit could not be met.
- Keep any question the reply asks the shopper.
- Add nothing the reply does not say: no new products, prices, facts or offers.

Answer with the spoken words only."""


class SpokenBriefWriter:
    """Writes the spoken version with the app's own language model."""

    def __init__(self, config: Any) -> None:
        self.model_name = getattr(config, "llm_name", None)
        base_url = getattr(config, "llm_port", None)
        api_key_env = getattr(config, "llm_api_key_env", None)
        api_key = os.environ.get(api_key_env, "") if api_key_env else ""
        self.client = (
            AsyncOpenAI(base_url=base_url, api_key=api_key or "not-needed")
            if self.model_name and base_url
            else None
        )

    async def write(self, reply: str) -> str:
        """The spoken version, or "" when it can't be written; the UI then reads a trimmed reply."""

        reply = (reply or "").strip()
        if not reply or self.client is None:
            return ""
        try:
            response = await self.client.chat.completions.create(
                model=self.model_name,
                messages=[
                    {"role": "system", "content": _INSTRUCTIONS},
                    {"role": "user", "content": reply[:MAX_REPLY_CHARS]},
                ],
                temperature=0.4,
                max_tokens=_MAX_TOKENS,
                timeout=_TIMEOUT_SECONDS,
                extra_body={"chat_template_kwargs": {"enable_thinking": False}},
            )
        except Exception as exc:  # noqa: BLE001 - read-aloud has a fallback.
            logger.warning("spoken brief failed: %s", type(exc).__name__)
            return ""
        return _clean(response.choices[0].message.content or "")


def _clean(text: str) -> str:
    """One line of plain speech, even if the model wrapped it in quotes or markdown."""

    text = " ".join(text.replace("*", "").replace("#", "").split())
    return text.strip("“”\"").strip()

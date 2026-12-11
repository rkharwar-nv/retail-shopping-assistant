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
import re
from typing import Any

from openai import AsyncOpenAI

logger = logging.getLogger(__name__)

MAX_REPLY_CHARS = 8000
MAX_QUESTION_CHARS = 1000
MAX_SPOKEN_WORDS = 50
_MAX_TOKENS = 160
_TIMEOUT_SECONDS = 10.0

_INSTRUCTIONS = """\
You are the voice of a luxury shopping concierge with a refined, understated manner.
You are given the shopper's question and your own written reply, which the shopper
sees on screen. Say your reply to the shopper aloud, in your own voice.

- You are the concierge. Never answer the reply, agree with it, or speak as the shopper.
- Two or three short sentences, no more than 50 words in all.
- Calm, warm and understated. No exclamation marks, emoji, lists or markdown.
- If the shopper asked about one product, such as its details, price, sizes or
  availability, say those facts.
- Name at most two products, even when the reply lists more; say how many more
  are on screen. For example: "I have four black dresses for you, including the
  Black Satin Lace-Up Dress at $69.99. The other three are on screen."
- Write prices, sizes and numbers exactly as the reply does, such as $69.99 or
  size 4. Do not spell them out or change the currency.
- Keep every caveat: nothing matched, a size or colour is unavailable, a cart
  change failed, a price limit could not be met.
- Keep any question the reply asks the shopper.
- Add nothing the reply does not say: no new products, prices, facts or offers.

Answer with the spoken words only."""


def _prompt(reply: str, question: str) -> str:
    asked = f"The shopper asked:\n<question>\n{question}\n</question>\n\n" if question else ""
    return f"{asked}Your written reply:\n<reply>\n{reply}\n</reply>"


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

    async def write(self, reply: str, question: str = "") -> str:
        """The spoken version, or "" when it can't be written; the UI then reads a trimmed reply."""

        reply = (reply or "").strip()
        question = (question or "").strip()[:MAX_QUESTION_CHARS]
        if not reply or self.client is None:
            return ""
        try:
            response = await self.client.chat.completions.create(
                model=self.model_name,
                messages=[
                    {"role": "system", "content": _INSTRUCTIONS},
                    {"role": "user", "content": _prompt(reply[:MAX_REPLY_CHARS], question)},
                ],
                temperature=0.4,
                max_tokens=_MAX_TOKENS,
                timeout=_TIMEOUT_SECONDS,
                extra_body={"chat_template_kwargs": {"enable_thinking": False}},
            )
        except Exception as exc:  # noqa: BLE001 - read-aloud has a fallback.
            logger.warning("spoken brief failed: %s", type(exc).__name__)
            return ""
        return _within_limit(_clean(response.choices[0].message.content or ""))


def _clean(text: str) -> str:
    """One line of plain speech, even if the model wrapped it in quotes or markdown."""

    text = " ".join(text.replace("*", "").replace("#", "").split())
    return text.strip("“”\"").strip()


def _within_limit(text: str) -> str:
    """At most MAX_SPOKEN_WORDS, cut at whole sentences, keeping a closing question.

    The model sometimes reads out every product anyway; heard aloud, that is a minute
    of listening to what the screen already shows.
    """

    if len(text.split()) <= MAX_SPOKEN_WORDS:
        return text
    sentences = re.split(r"(?<=[.!?])\s+", text)
    question = sentences.pop() if len(sentences) > 1 and sentences[-1].endswith("?") else ""
    budget = MAX_SPOKEN_WORDS - len(question.split())
    kept: list[str] = []
    for sentence in sentences:
        if kept and len(" ".join([*kept, sentence]).split()) > budget:
            break
        kept.append(sentence)
    return " ".join([*kept, question]).strip()

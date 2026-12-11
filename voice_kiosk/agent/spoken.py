# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""A short spoken fallback for when the server cannot write a spoken brief."""

import re

MAX_WORDS = 40
MARKDOWN = re.compile(r"[*_`#>|]+|!?\[([^\]]*)\]\([^)]*\)")
SENTENCE_END = re.compile(r"(?<=[.!?])\s+")


def plain(text: str) -> str:
    """Speakable text: no markdown, and each line (such as a list item) its own sentence."""
    text = MARKDOWN.sub(lambda m: m.group(1) or " ", text)
    lines = []
    for line in text.splitlines():
        line = re.sub(r"^\s*(?:[-+]|\d+\.)\s+", "", line).strip()
        if line:
            lines.append(line if line[-1] in ".!?:" else f"{line}.")
    return re.sub(r"\s+", " ", " ".join(lines)).strip()


def first_sentences(text: str, count: int = 2, max_words: int = MAX_WORDS) -> str:
    """The first sentences of a reply, without markdown, cut to about max_words."""
    sentences = SENTENCE_END.split(plain(text))[:count]
    words = " ".join(sentences).split()
    if len(words) <= max_words:
        return " ".join(words)
    return " ".join(words[:max_words]).rstrip(",;:") + "."

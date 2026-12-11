# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Split a reply into short phrases that can be spoken one at a time."""

import re

PHRASE_WORDS = 12
MIN_WORDS = 3
SENTENCE_END = re.compile(r"(?<=[.!?])\s+")
CLAUSE_END = re.compile(r"(?<=[,;:])\s+")
BREAK_BEFORE = {"and", "but", "or", "so", "because", "which", "while", "that", "with", "then"}


def phrases(text: str, max_words: int = PHRASE_WORDS) -> list[str]:
    """Sentences; long ones are split at commas, semicolons and colons, then before
    joining words such as "and", then after max_words words."""
    out = []
    for sentence in SENTENCE_END.split(text.strip()):
        current = ""
        for clause in CLAUSE_END.split(sentence):
            joined = f"{current} {clause}".strip()
            if current and len(joined.split()) > max_words:
                out.extend(_split_long(current.split(), max_words))
                joined = clause
            current = joined
        out.extend(_split_long(current.split(), max_words))
    return [p for p in out if p]


def _split_long(words: list[str], max_words: int) -> list[str]:
    pieces = []
    while len(words) > max_words:
        candidates = [
            i
            for i in range(MIN_WORDS, max_words + 1)
            if words[i].lower() in BREAK_BEFORE and len(words) - i >= MIN_WORDS
        ]
        middle = min(len(words), max_words) / 2
        cut = min(candidates, key=lambda i: abs(i - middle)) if candidates else max_words
        pieces.append(" ".join(words[:cut]))
        words = words[cut:]
    pieces.append(" ".join(words))
    return pieces

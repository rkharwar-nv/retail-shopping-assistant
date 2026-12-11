# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Split a reply into short phrases that can be spoken one at a time."""

import re

PHRASE_WORDS = 12
SENTENCE_END = re.compile(r"(?<=[.!?])\s+")
CLAUSE_END = re.compile(r"(?<=[,;:])\s+")


def phrases(text: str, max_words: int = PHRASE_WORDS) -> list[str]:
    """Sentences, with long ones split at commas, semicolons and colons."""
    out = []
    for sentence in SENTENCE_END.split(text.strip()):
        if len(sentence.split()) <= max_words:
            out.append(sentence)
            continue
        current = ""
        for clause in CLAUSE_END.split(sentence):
            joined = f"{current} {clause}".strip()
            if current and len(joined.split()) > max_words:
                out.append(current)
                joined = clause
            current = joined
        out.append(current)
    return [p for p in out if p]

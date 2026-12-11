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


LIST_ITEM = re.compile(r"^\s*(?:[-*+]|\d+\.)\s+", re.MULTILINE)
NUMBERS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]
FALLBACK_WORDS = 25


SIZE_WORDS = {
    word: str(number)
    for number, word in enumerate(
        "zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen "
        "fifteen sixteen seventeen eighteen nineteen twenty".split()
    )
}
SPOKEN_SIZE = re.compile(rf"\b(sizes?\s+)({'|'.join(SIZE_WORDS)})\b", re.IGNORECASE)


def written_sizes(text: str) -> str:
    """'size four' as the shop writes it, 'size 4'. The recognizer spells small numbers out."""
    return SPOKEN_SIZE.sub(lambda m: m.group(1) + SIZE_WORDS[m.group(2).lower()], text)


def fallback_brief(text: str, product_count: int = 0) -> str:
    """Something short to say aloud: the opening sentence before any list, then a pointer
    to the screen instead of reading the list."""
    intro = LIST_ITEM.split(text, maxsplit=1)[0]
    spoken = first_sentences(intro, count=1, max_words=FALLBACK_WORDS).rstrip(":;,")
    if spoken and spoken[-1] not in ".!?":
        spoken += "."
    if product_count:
        count = NUMBERS[product_count] if product_count < len(NUMBERS) else str(product_count)
        noun = "option" if product_count == 1 else "options"
        spoken = f"{spoken} I've put {count} {noun} on the screen.".strip()
    return spoken


def first_sentences(text: str, count: int = 2, max_words: int = MAX_WORDS) -> str:
    """The first sentences of a reply, without markdown, cut to about max_words."""
    sentences = SENTENCE_END.split(plain(text))[:count]
    words = " ".join(sentences).split()
    if len(words) <= max_words:
        return " ".join(words)
    return " ".join(words[:max_words]).rstrip(",;:") + "."

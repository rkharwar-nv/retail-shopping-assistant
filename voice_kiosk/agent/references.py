# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""'Number two', 'the second one': the numbered cards on the kiosk screen, by name.

The shopping assistant never sees the screen's numbering, and with four products in play it
guesses what 'that one' means. Naming the product before the question is sent removes the guess.
"""

import re

COUNTING = ["one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten"]
ORDINALS = ["first", "second", "third", "fourth", "fifth", "sixth", "seventh", "eighth", "ninth", "tenth"]
# Recognisers write "number two" as "number 2", "#2" or "no. 2".
NUMBERED = re.compile(
    rf"(?:\bthe\s+)?(?:\b(?:number|option|item|card|no\.)\s*|#)(?P<n>\d{{1,2}}|{'|'.join(COUNTING)})\b",
    re.IGNORECASE,
)
ORDINAL = re.compile(
    rf"\bthe\s+(?P<n>{'|'.join(ORDINALS)}|last)(?:\s+one)?\b(?!\s+(?:time|thing|place|size))",
    re.IGNORECASE,
)


#: "This one", "add it": during a try-on, the garment the shopper is wearing on screen.
WORN = re.compile(r"\b(?:this|it|that one|that dress)\b", re.IGNORECASE)


def name_worn_product(text: str, worn: str | None) -> str:
    """Say which garment 'this one' is, when the shopper is wearing it in the try-on.

    The screen cycles and steps through the rack by itself, so only it knows which garment is
    on; without the name, the assistant has the whole rack to choose from and has to ask.
    """
    if not worn or not WORN.search(text):
        return text
    return f"{text.rstrip()} (I mean the {worn}, which I'm trying on now.)"


def _position(word: str, count: int) -> int | None:
    word = word.lower()
    if word == "last":
        return count - 1 if count else None
    if word.isdigit():
        index = int(word) - 1
    elif word in COUNTING:
        index = COUNTING.index(word)
    else:
        index = ORDINALS.index(word)
    return index if 0 <= index < count else None


def name_numbered_products(text: str, shown: list[str]) -> str:
    """Replace each reference to a numbered card with 'the <product name>'.

    References past the end of what is shown are left alone, so the assistant can say so.
    """
    if not shown:
        return text

    def name(match: re.Match) -> str:
        index = _position(match.group("n"), len(shown))
        return match.group(0) if index is None else f"the {shown[index]}"

    return ORDINAL.sub(name, NUMBERED.sub(name, text))

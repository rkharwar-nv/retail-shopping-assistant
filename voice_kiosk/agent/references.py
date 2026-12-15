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


#: Pointing at something on screen: "this", "the", "these black". A new request says "an
#: outfit for a beach wedding" or "show me shoes", which must reach the assistant as said.
_SHOWN = r"(?:this|that|these|those|the|my|whole|current)\s+(?:\w+\s+)?"


def _pointed_at(words: str) -> re.Pattern:
    return re.compile(rf"\b{_SHOWN}(?:{words})\b", re.IGNORECASE)


#: "This outfit", "the whole look", "add both": every piece worn at once.
OUTFIT = re.compile(
    rf"\b(?:{_SHOWN}(?:outfit|look|set|thing)\b|both\b(?=\s*(?:$|[.,?!]|pieces|of them|in size|to\b|too\b)))",
    re.IGNORECASE,
)
#: Words for one piece of an outfit, by the role the screen gives it.
PIECE_WORDS = {
    "top": _pointed_at(r"top|blouse|sweater|jumper|shirt|camisole|cami"),
    "bottom": _pointed_at(r"skirt|bottoms?"),
}
#: Words for the accessories shown beside a look, by the catalog categories they cover.
ACCESSORY_WORDS = [
    (_pointed_at(r"shoes?|heels?|flats?|boots?|sandals?|pumps?"),
     ("heels", "flats", "boots", "sandals", "sneakers", "shoes")),
    (_pointed_at(r"bag|purse|handbag|clutch|tote|satchel"), ("bags", "clutches", "satchels")),
    (_pointed_at(r"earrings?"), ("earrings",)),
    (_pointed_at(r"necklace"), ("necklaces",)),
    (_pointed_at(r"jewe(?:l)?l?ry"), ("earrings", "necklaces", "bracelets", "rings")),
]


_NOTHING = re.compile(r"(?!)")


def _the(names: list[str]) -> str:
    return " and the ".join(names)


_PIECE = r"(?P<piece>skirts?|bottoms?|tops?|blouses?|sweaters?|jumpers?|shirts?|cami(?:sole)?s?)"
#: "Keep this skirt", "I'll stick with the top": that piece stays on while the other half changes.
KEEP = re.compile(
    rf"\b(?:keep|keeping|stick with|stay with|hold on to|hang on to)\s+(?:this|the|that|my|these)\s+{_PIECE}\b",
    re.IGNORECASE,
)
#: "Let go of the skirt": both halves change again.
LET_GO = re.compile(
    rf"\b(?:let go of|drop|forget|stop keeping|don'?t keep|do not keep|lose)\s+(?:this|the|that|my)\s+{_PIECE}\b",
    re.IGNORECASE,
)
#: What is left once the keep is said, when the shopper asked for nothing else.
_FILLER = re.compile(
    r"\b(?:ok(?:ay)?|so|please|and|but|just|now|on|i|i'll|i will|want|to|let's|lets|you|can|could|"
    r"see|how|it|goes|go|looks?|with|what|show|me|the|a|some|other|others|different|instead|one|ones)\b",
    re.IGNORECASE,
)


def role_of_word(word: str) -> str:
    return "bottom" if re.match(r"skirt|bottom", word, re.IGNORECASE) else "top"


def keep_request(text: str) -> tuple[str, str] | None:
    """("keep", role) for "keep this skirt", ("let_go", role) for "let go of the skirt", else None."""
    for action, words in (("let_go", LET_GO), ("keep", KEEP)):
        match = words.search(text)
        if match:
            return action, role_of_word(match.group("piece"))
    return None


def asks_for_more(text: str) -> bool:
    """Whether a keep or let-go also asked for something ("...and show me red tops")."""
    rest = LET_GO.sub(" ", KEEP.sub(" ", text))
    rest = re.sub(r"[^\w' ]+", " ", _FILLER.sub(" ", rest))
    words = [word for word in rest.split() if not re.fullmatch(r"tops?|skirts?|bottoms?|this|that|too", word, re.I)]
    return len(words) > 0


#: "Add it to my bag" is the cart, not a handbag.
CART_BAG = re.compile(r"\b(?:my|your|shopping|to|in|into|the shopping)\s+(?:bag|cart|basket)\b", re.IGNORECASE)


def name_worn_look(text: str, worn: list[dict], accessories: list[dict]) -> str:
    """Say what 'this outfit', 'the skirt' or 'the bag' is, from what the screen shows now.

    `worn` is the pieces on the shopper, each {name, role}; `accessories` the shoes, bag and
    jewelry shown beside them, each {name, category}. Anything else is left alone.
    """
    asked = CART_BAG.sub(" ", text)
    shown = [item for item in accessories if item.get("name")]
    extras: list[str] = []
    for words, categories in ACCESSORY_WORDS:
        if words.search(asked):
            extras += [
                str(item["name"])
                for item in shown
                if any(str(item.get("category") or "").lower().endswith(category) for category in categories)
                and str(item["name"]) not in extras
            ]
    pieces = [str(item["name"]) for item in worn if item.get("name")]
    named = [
        str(item["name"])
        for item in worn
        if item.get("name") and PIECE_WORDS.get(str(item.get("role")), _NOTHING).search(asked)
    ]
    if OUTFIT.search(asked) and len(pieces) > 1:
        garments, what = pieces, "the outfit I'm trying on now"
    elif named:
        garments, what = named, "which I'm trying on now"
    elif WORN.search(asked) and not extras:
        garments, what = pieces, ("the outfit I'm trying on now" if len(pieces) > 1 else "which I'm trying on now")
    else:
        garments, what = [], ""
    if garments and extras:
        meant = f"the {_the(garments)}, {what}, and the {_the(extras)} shown with it"
    elif garments:
        meant = f"the {_the(garments)}, {what}"
    elif extras:
        meant = f"the {_the(extras)}, shown with what I'm trying on"
    else:
        return text
    return f"{text.rstrip()} (I mean {meant}.)"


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

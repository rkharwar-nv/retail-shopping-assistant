#!/usr/bin/env python3
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Write the voice kiosk's curated looks and wardrobe, shown beside its mirror.

A look is a dress, or a top and a skirt worn together, plus shoes, a bag and a piece of
jewelry that go with it by colour. The wardrobe is a few of those tops, skirts and
dresses, laid out light to dark beside the mirror for the shopper to put outfits together
by touch. The same catalog always gives the same looks, so the
file can be reviewed and committed:

    python scripts/build_kiosk_looks.py            # writes shared/data/kiosk_looks.json
    python scripts/build_kiosk_looks.py --check    # exits 1 if the file is out of date

The kiosk combines a top and a skirt into one reference image for WearAct
(ui/src/features/tryOn/outfit.ts). The first pairs below were tried on WearAct's example
clips and came out well; the rest are matched the same way.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
CATALOG = ROOT / "shared/data/enriched_products.jsonl"
OUTPUT = ROOT / "shared/data/kiosk_looks.json"

DRESS_LOOKS = 8
PAIR_LOOKS = 8
WARDROBE_SHELF = 6
TESTED_PAIRS = [
    ("Navy Lace-Up Sweater Blouse", "Crisp Cotton Midi Skirt"),
    ("Dulce Merlot Sweater Blouse", "Qara Velvet Skirt"),
    ("Woven Lace Blouse Sweater", "Lavender Lace Midi Skirt"),
    ("Classic Silk Camisole in Black", "Satin Effect Midi Skirt in Blush Pink"),
]
TOPS = {"sweaters", "blouses", "camisoles"}
BOTTOMS = {"skirts"}
DRESSES = {"dresses"}
SLOTS = {
    "shoes": {"heels", "sandals", "flats", "boots"},
    "bag": {"crossbody_bags", "tote_bags", "satchels", "clutches", "shoulder_bags"},
    "jewelry": {"earrings", "necklaces"},
}
# Light to dark, the way a rail in a shop is hung.
SHADES = [
    "white", "cream", "beige", "yellow", "gold", "orange", "pink", "red", "burgundy",
    "purple", "lavender", "green", "blue", "navy", "gray", "silver", "brown", "black", "multicolor",
]
NEUTRALS = {"black", "white", "beige", "gray", "navy", "brown"}
METALS = {"gold", "silver"}
# Colours that sit well together beyond the neutrals.
FRIENDS = {
    "red": {"pink", "burgundy"},
    "pink": {"red", "purple", "white"},
    "purple": {"pink", "lavender"},
    "green": {"yellow", "gold"},
    "yellow": {"green", "orange"},
    "orange": {"yellow", "brown"},
    "blue": {"navy", "white"},
    "navy": {"blue", "white"},
}


def load_catalog(path: Path = CATALOG) -> list[dict]:
    with path.open() as lines:
        return [json.loads(line) for line in lines if line.strip()]


def colour(product: dict) -> str | None:
    return product.get("primary_color") or None


def patterned(product: dict) -> bool:
    return colour(product) == "multicolor" or (product.get("pattern") or "solid") not in ("solid", "plain")


def goes_with(a: str | None, b: str | None) -> float:
    """How well two colours sit together: 2 same, 1.5 friends, 1 neutral, 0 clash."""
    if a is None or b is None:
        return 0.5
    if a == b:
        return 2.0
    if b in FRIENDS.get(a, ()) or a in FRIENDS.get(b, ()):
        return 1.5
    if a in NEUTRALS or b in NEUTRALS:
        return 1.0
    if a in METALS or b in METALS:
        return 0.75
    return 0.0


def piece(product: dict, role: str) -> dict:
    return {
        "product_id": product["record_id"],
        "display_name": product["name"],
        "category": product["subcategory"],
        "role": role,
        "image_url": product["image"],
        "price": float(product["price"]) if product.get("price") else None,
    }


def pick_dresses(catalog: list[dict]) -> list[dict]:
    """Different colours first, so the loop doesn't show four black dresses in a row."""
    dresses = sorted((p for p in catalog if p.get("subcategory") in DRESSES), key=lambda p: p["name"])
    chosen: list[dict] = []
    seen: set[str | None] = set()
    for allow_repeat in (False, True):
        for dress in dresses:
            if len(chosen) == DRESS_LOOKS:
                return chosen
            if dress in chosen or (not allow_repeat and colour(dress) in seen):
                continue
            chosen.append(dress)
            seen.add(colour(dress))
    return chosen


def pick_pairs(catalog: list[dict]) -> list[tuple[dict, dict]]:
    by_name = {p["name"]: p for p in catalog}
    pairs = [(by_name[top], by_name[skirt]) for top, skirt in TESTED_PAIRS if top in by_name and skirt in by_name]
    used = {p["name"] for pair in pairs for p in pair}
    tops = sorted((p for p in catalog if p.get("subcategory") in TOPS), key=lambda p: p["name"])
    skirts = sorted((p for p in catalog if p.get("subcategory") in BOTTOMS), key=lambda p: p["name"])
    for top in tops:
        if len(pairs) == PAIR_LOOKS:
            break
        if top["name"] in used:
            continue
        candidates = [
            (goes_with(colour(top), colour(skirt)), skirt["name"], skirt)
            for skirt in skirts
            if skirt["name"] not in used and not (patterned(top) and patterned(skirt))
        ]
        candidates = [c for c in candidates if c[0] >= 1.0]
        if not candidates:
            continue
        # Best colour match; a contrast (neutral with a colour) beats two of the same.
        _, _, skirt = max(candidates, key=lambda c: (c[0] if c[0] < 2 else 1.25, c[1]))
        pairs.append((top, skirt))
        used.update((top["name"], skirt["name"]))
    return pairs


def pick_accessories(catalog: list[dict], garments: list[dict], uses: dict[str, int]) -> list[dict]:
    """The best-matching shoes, bag and jewelry, spread across the looks."""
    chosen = []
    for slot, categories in SLOTS.items():
        options = [p for p in catalog if p.get("subcategory") in categories]
        if not options:
            continue

        def score(item: dict) -> tuple[float, str]:
            match = max(goes_with(colour(item), colour(garment)) for garment in garments)
            return (match - 0.6 * uses.get(item["name"], 0), item["name"])

        best = max(options, key=score)
        if score(best)[0] < 0.5:
            continue
        uses[best["name"]] = uses.get(best["name"], 0) + 1
        chosen.append(piece(best, "accessory") | {"slot": slot})
    return chosen


def build_looks(catalog: list[dict]) -> list[dict]:
    uses: dict[str, int] = {}
    pair_looks = [
        {
            "key": f"pair:{top['record_id']}+{skirt['record_id']}",
            "garments": [piece(top, "top"), piece(skirt, "bottom")],
            "accessories": pick_accessories(catalog, [top, skirt], uses),
        }
        for top, skirt in pick_pairs(catalog)
    ]
    dress_looks = [
        {
            "key": f"dress:{dress['record_id']}",
            "garments": [piece(dress, "dress")],
            "accessories": pick_accessories(catalog, [dress], uses),
        }
        for dress in pick_dresses(catalog)
    ]
    # Outfit, dress, outfit, dress: the loop shows both kinds early.
    looks = []
    for index in range(max(len(pair_looks), len(dress_looks))):
        looks.extend(group[index] for group in (pair_looks, dress_looks) if index < len(group))
    return looks


def build_wardrobe(catalog: list[dict], looks: list[dict]) -> dict[str, list[dict]]:
    """The first few tops, skirts and dresses of the looks, so the pairs tried on WearAct are there."""
    colours = {p["record_id"]: colour(p) for p in catalog}
    shelves: dict[str, list[dict]] = {"tops": [], "skirts": [], "dresses": []}
    shelf_of = {"top": "tops", "bottom": "skirts", "dress": "dresses"}
    for look in looks:
        for garment in look["garments"]:
            shelf = shelves[shelf_of[garment["role"]]]
            if len(shelf) < WARDROBE_SHELF and garment not in shelf:
                shelf.append(garment)

    def shade(garment: dict) -> tuple[int, str]:
        name = colours.get(garment["product_id"])
        return (SHADES.index(name) if name in SHADES else len(SHADES), garment["display_name"])

    return {name: sorted(shelf, key=shade) for name, shelf in shelves.items()}


def render(catalog: list[dict]) -> str:
    looks = build_looks(catalog)
    body = {
        "generated_by": "scripts/build_kiosk_looks.py",
        "looks": looks,
        "wardrobe": build_wardrobe(catalog, looks),
    }
    return json.dumps(body, indent=2, ensure_ascii=False) + "\n"


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--check", action="store_true", help="exit 1 if the file is out of date")
    args = parser.parse_args(argv)
    text = render(load_catalog())
    if args.check:
        current = OUTPUT.read_text() if OUTPUT.exists() else ""
        if current != text:
            print(f"{OUTPUT.relative_to(ROOT)} is out of date: run scripts/build_kiosk_looks.py", file=sys.stderr)
            return 1
        return 0
    OUTPUT.write_text(text)
    looks = json.loads(text)["looks"]
    pairs = sum(1 for look in looks if len(look["garments"]) == 2)
    shelves = ", ".join(f"{len(items)} {name}" for name, items in json.loads(text)["wardrobe"].items())
    print(f"wrote {OUTPUT.relative_to(ROOT)}: {len(looks)} looks ({pairs} outfits, {len(looks) - pairs} dresses); wardrobe: {shelves}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

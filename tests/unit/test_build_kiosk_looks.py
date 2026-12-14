# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""The kiosk's curated looks: wearable, styled by colour, and in step with the catalog."""

import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location("build_kiosk_looks", ROOT / "scripts/build_kiosk_looks.py")
looks_script = importlib.util.module_from_spec(spec)
spec.loader.exec_module(looks_script)

CATALOG = looks_script.load_catalog()
LOOKS = looks_script.build_looks(CATALOG)
BY_ID = {product["record_id"]: product for product in CATALOG}


def test_the_committed_file_matches_the_catalog():
    assert looks_script.main(["--check"]) == 0


def test_outfits_and_dresses_alternate_and_start_with_the_pairs_tried_on_wearact():
    kinds = [len(look["garments"]) for look in LOOKS]
    assert kinds[:4] == [2, 1, 2, 1]
    assert kinds.count(2) == looks_script.PAIR_LOOKS and kinds.count(1) == looks_script.DRESS_LOOKS
    first = [tuple(g["display_name"] for g in look["garments"]) for look in LOOKS if len(look["garments"]) == 2]
    assert first[: len(looks_script.TESTED_PAIRS)] == looks_script.TESTED_PAIRS


def test_every_garment_is_wearable_and_every_accessory_is_not():
    wearable = {"dresses", "sweaters", "blouses", "camisoles", "skirts"}
    for look in LOOKS:
        assert {g["category"] for g in look["garments"]} <= wearable
        roles = [g["role"] for g in look["garments"]]
        assert roles in (["dress"], ["top", "bottom"])
        assert all(a["category"] not in wearable for a in look["accessories"])


def test_each_look_has_shoes_a_bag_and_jewelry_that_go_with_it():
    for look in LOOKS:
        assert [a["slot"] for a in look["accessories"]] == ["shoes", "bag", "jewelry"]
        colours = [BY_ID[g["product_id"]].get("primary_color") for g in look["garments"]]
        for accessory in look["accessories"]:
            accessory_colour = BY_ID[accessory["product_id"]].get("primary_color")
            assert max(looks_script.goes_with(accessory_colour, c) for c in colours) >= 0.5


def test_pieces_carry_what_the_kiosk_and_the_assistant_need():
    for look in LOOKS:
        for item in look["garments"] + look["accessories"]:
            product = BY_ID[item["product_id"]]
            assert item["display_name"] == product["name"]
            assert item["image_url"].startswith("/images/")
            assert (ROOT / "shared" / item["image_url"].lstrip("/")).exists()


def test_two_patterned_pieces_are_never_paired():
    for look in LOOKS:
        if len(look["garments"]) == 2 and tuple(g["display_name"] for g in look["garments"]) not in looks_script.TESTED_PAIRS:
            assert not all(looks_script.patterned(BY_ID[g["product_id"]]) for g in look["garments"])


def test_the_file_is_what_the_kiosk_reads():
    body = json.loads((ROOT / "shared/data/kiosk_looks.json").read_text())
    assert body["looks"] == LOOKS


WARDROBE = looks_script.build_wardrobe(CATALOG, LOOKS)


def test_the_wardrobe_has_a_few_of_each_kind_hung_light_to_dark():
    roles = {"tops": "top", "skirts": "bottom", "dresses": "dress"}
    for shelf, role in roles.items():
        garments = WARDROBE[shelf]
        assert len(garments) == looks_script.WARDROBE_SHELF
        assert {g["role"] for g in garments} == {role}
        colours = [looks_script.colour(BY_ID[g["product_id"]]) for g in garments]
        shades = [looks_script.SHADES.index(c) if c in looks_script.SHADES else len(looks_script.SHADES) for c in colours]
        assert shades == sorted(shades)


def test_the_wardrobe_holds_the_pairs_tried_on_wearact():
    names = {g["display_name"] for shelf in WARDROBE.values() for g in shelf}
    for top, skirt in looks_script.TESTED_PAIRS:
        assert top in names and skirt in names

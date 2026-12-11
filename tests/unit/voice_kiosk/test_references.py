# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from voice_kiosk.agent.references import name_numbered_products  # noqa: E402

SHOWN = ["Black Satin Lace-Up Dress", "Vivacious Velvet Dress", "Black Polka-Dotted Slip Dress"]


@pytest.mark.parametrize(
    ("said", "sent"),
    [
        ("Add number two in size 4.", "Add the Vivacious Velvet Dress in size 4."),
        ("add number 2 in size 4", "add the Vivacious Velvet Dress in size 4"),
        ("Tell me about the number one.", "Tell me about the Black Satin Lace-Up Dress."),
        ("Option 3 please", "the Black Polka-Dotted Slip Dress please"),
        ("I'll take #1", "I'll take the Black Satin Lace-Up Dress"),
        ("Show me the second one.", "Show me the Vivacious Velvet Dress."),
        ("Compare the first and the last.", "Compare the Black Satin Lace-Up Dress and the Black Polka-Dotted Slip Dress."),
    ],
)
def test_numbered_cards_become_product_names(said, sent):
    assert name_numbered_products(said, SHOWN) == sent


@pytest.mark.parametrize(
    "said",
    [
        "Add it in size 2.",
        "I want two of them.",
        "Is this the first time you have it?",
        "Add number seven.",
        "The second size is fine.",
    ],
)
def test_other_numbers_are_left_alone(said):
    assert name_numbered_products(said, SHOWN) == said


def test_nothing_shown_changes_nothing():
    assert name_numbered_products("Add number two.", []) == "Add number two."

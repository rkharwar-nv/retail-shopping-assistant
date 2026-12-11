# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

import pytest

pytest.importorskip("pipecat")

from voice_kiosk.agent.kiosk import command_of  # noqa: E402
from voice_kiosk.agent.shopping import Reply, parse_events  # noqa: E402
from voice_kiosk.agent.spoken import first_sentences  # noqa: E402


@pytest.mark.parametrize(
    "said, command",
    [
        ("Stop.", "stop"),
        ("Never mind.", "stop"),
        ("Start over, please.", "start_over"),
        ("Okay goodbye", "goodbye"),
        ("What can you do?", "help"),
        ("Show me red dresses.", None),
        ("Stop showing me red dresses.", None),
    ],
)
def test_local_commands(said, command):
    assert command_of(said) == command


def test_first_sentences_reads_a_list_as_sentences():
    reply = "Here are **two** options:\n\n1. **Red Wrap Dress** - $89.00\n2. Wool coat\n\nWant more?"
    assert first_sentences(reply, count=2) == "Here are two options: Red Wrap Dress - $89.00. Wool coat."


def test_first_sentences_is_cut_short():
    assert first_sentences("word " * 100 + ".", max_words=5) == "word word word word word."


def test_parse_events_collects_reply():
    lines = [
        'data: {"type": "products", "payload": [{"product_id": "dress-1"}]}',
        "",
        'data: {"type": "images", "payload": {"Red Wrap Dress": "https://x/1.jpg"}}',
        'data: {"type": "content", "payload": "I found "}',
        'data: {"type": "content", "payload": "a dress."}',
        "data: not json",
        "data: [DONE]",
    ]
    reply = parse_events(lines, Reply())
    assert reply.text == "I found a dress."
    assert reply.products == [{"product_id": "dress-1"}]
    assert reply.images == {"Red Wrap Dress": "https://x/1.jpg"}

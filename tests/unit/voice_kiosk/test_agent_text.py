# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

import pytest

pytest.importorskip("pipecat")

from voice_kiosk.agent.kiosk import KioskSettings, WaitingWords, command_of  # noqa: E402
from voice_kiosk.agent.shopping import Reply, parse_event, parse_events  # noqa: E402
from voice_kiosk.agent.spoken import (  # noqa: E402
    fallback_brief,
    first_sentences,
    spoken_prices,
    written_sizes,
)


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


def test_fallback_brief_points_to_the_screen_instead_of_reading_the_list():
    reply = (
        "Assuming you're looking for women's dresses, yes, we have black dresses. Here are four:\n\n"
        "1. **Black Satin Lace-Up Dress** - $89.00\n2. **Little Black Dress** - $59.00\n"
    )
    assert fallback_brief(reply, product_count=4) == (
        "Assuming you're looking for women's dresses, yes, we have black dresses. "
        "I've put four options on the screen."
    )


def test_fallback_brief_without_products():
    assert fallback_brief("I couldn't find jackets. Want me to try coats?") == "I couldn't find jackets."


@pytest.mark.parametrize(
    "heard, sent",
    [
        ("Can you add size four to my cart?", "Can you add size 4 to my cart?"),
        ("Do you have it in sizes Twelve?", "Do you have it in sizes 12?"),
        ("I want four dresses in size ten.", "I want four dresses in size 10."),
        ("Size fourteen, please.", "Size 14, please."),
    ],
)
def test_written_sizes(heard, sent):
    assert written_sizes(heard) == sent


def test_first_sentences_is_cut_short():
    assert first_sentences("word " * 100 + ".", max_words=5) == "word word word word word."


def test_waiting_words_speak_the_progress_then_nearly_there():
    waiting = WaitingWords(KioskSettings())
    assert waiting.progress("Searching the catalog", now=0.2) is None
    assert waiting.first_moment_over(now=1.5) == "Let me look through the collection."
    assert waiting.progress("Writing your reply", now=6.0) == "Nearly there."
    assert waiting.progress("Writing your reply", now=12.0) is None


def test_waiting_words_stay_quiet_when_the_reply_is_written_soon_after():
    waiting = WaitingWords(KioskSettings())
    assert waiting.first_moment_over(now=1.5) == "One moment."
    assert waiting.progress("Writing your reply", now=3.0) is None


def test_parse_event_returns_progress_labels():
    reply = Reply()
    line = 'data: {"type": "progress", "payload": {"stage": "activity", "label": "Searching the catalog"}}'
    assert parse_event(line, reply) == "Searching the catalog"
    assert reply.text == ""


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


@pytest.mark.parametrize(
    ("written", "spoken"),
    [
        ("It is $69.99.", "It is 69 dollars and 99 cents."),
        ("Your total is $1,249.50.", "Your total is 1,249 dollars and 50 cents."),
        ("The belt is $45 or $45.00.", "The belt is 45 dollars or 45 dollars."),
        ("Only $1.01", "Only 1 dollar and 1 cent"),
        ("Ships in 3-5 days, sizes 2–12.", "Ships in 3 to 5 days, sizes 2 to 12."),
        ("Size 4, no price.", "Size 4, no price."),
    ],
)
def test_prices_are_written_out_for_elevenlabs(written, spoken):
    assert spoken_prices(written) == spoken

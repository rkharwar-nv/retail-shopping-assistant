# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

from voice_kiosk.speech_server.phrases import phrases


def test_short_sentences_stay_whole():
    assert phrases("Good evening. Shall I add it to your bag?") == [
        "Good evening.",
        "Shall I add it to your bag?",
    ]


def test_long_sentence_splits_at_commas():
    text = (
        "I found three lovely options for you, starting with the cashmere scarf at $69.99, "
        "then the wool coat at $1,249."
    )
    assert phrases(text, max_words=8) == [
        "I found three lovely options for you,",
        "starting with the cashmere scarf at $69.99,",
        "then the wool coat at $1,249.",
    ]


def test_prices_are_not_split():
    assert phrases("It is $69.99. It ships today.") == ["It is $69.99.", "It ships today."]


def test_short_clauses_are_joined():
    assert phrases("Yes, of course, right away, madam, the blue one.", max_words=6) == [
        "Yes, of course, right away, madam,",
        "the blue one.",
    ]


def test_long_sentence_without_commas_splits_before_a_joining_word():
    text = (
        "I looked for red dresses in the apparel section and found nothing "
        "that matched both at once."
    )
    assert phrases(text) == [
        "I looked for red dresses in the apparel section",
        "and found nothing that matched both at once.",
    ]


def test_long_run_without_joining_words_is_cut_by_length():
    assert phrases("one two three four five six seven", max_words=3) == [
        "one two three",
        "four five six",
        "seven",
    ]


def test_empty_text():
    assert phrases("   ") == []

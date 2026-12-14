# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

import pytest

from voice_kiosk.agent.wake import strip_wake


@pytest.mark.parametrize(
    "heard, rest",
    [
        ("Hey Avi.", ""),
        ("Yeah, Avi", ""),
        ("Hey Ivy.", ""),
        ("Hey, Ivy.", ""),
        ("Hiyavi.", ""),
        ("Hi A V.", ""),
        ("Hi Avie.", ""),
        ("Hey Abbey.", ""),
        ("Hey Avi, show me red dresses.", "show me red dresses."),
        ("Hey Ave, show me red dresses.", "show me red dresses."),
        ("Hey Avi. Stop.", "Stop."),
        ("Okay. AV start over.", "start over."),
        ("Okay, Abby, start over.", "start over."),
        ("Okay, Abe, start over.", "start over."),
        ("Okay, Av, start over.", "start over."),
    ],
)
def test_heard_wake_phrases(heard, rest):
    assert strip_wake(heard) == rest


@pytest.mark.parametrize(
    "heard",
    [
        "Hey Eva.",
        "Have a nice day.",
        "Hey, have you got this in blue?",
        "Hey, a very nice coat.",
        "Show me red dresses, hey Avi.",
        "Avenue shoes",
        "",
    ],
)
def test_other_speech_is_not_a_wake_phrase(heard):
    assert strip_wake(heard) is None

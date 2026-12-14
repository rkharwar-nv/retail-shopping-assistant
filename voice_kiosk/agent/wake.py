# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Find the wake phrase "Hey Avi" at the start of what the speech recognizer heard.

The recognizer spells the name many ways. These are the spellings Parakeet produced for
"Hey Avi", "Hi Avi" and "Okay Avi" in all five Magpie voices; "Hey Ava" (heard as "Hey Eva"),
"Have a nice day" and "Hey, have you got this in blue?" do not match.
"""

import re

GREETING = r"(?:hey|hi|hiya|okay|ok|yeah)"
NAME = r"(?:avi|avie|avy|avvy|avey|ivy|ave|av|a\.? ?v\.?|abby|abbey|abbie|abi|abe)"
WAKE = re.compile(rf"^\W*(?:{GREETING}\W*{NAME}|hiyavi|heyavi)\b\W*(?P<rest>.*)$", re.IGNORECASE)


def strip_wake(text: str) -> str | None:
    """What was said after the wake phrase ("" for the phrase alone), or None without it."""
    match = WAKE.match(text.strip())
    return None if match is None else match.group("rest").strip()

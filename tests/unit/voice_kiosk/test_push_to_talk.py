# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Push to talk: the screen keeps the microphone off unless its key or button is held."""

import asyncio

import pytest

pytest.importorskip("pipecat")

from voice_kiosk.agent.kiosk import HELP_PUSH_TO_TALK, KioskConversation, KioskSettings  # noqa: E402
from voice_kiosk.agent.shopping import Reply  # noqa: E402


class _Assistant:
    def __init__(self):
        self.asked: list[str] = []

    async def ask(self, shopper, query, on_progress=None):
        self.asked.append(query)
        return Reply(text="Here you are.")

    async def brief(self, reply, question=""):
        return "Here you are."


def _kiosk(push_to_talk: bool = True):
    assistant = _Assistant()
    kiosk = KioskConversation(assistant, KioskSettings(push_to_talk=push_to_talk))
    told: list[dict] = []
    said: list[str] = []
    interrupted: list[bool] = []

    async def tell(data):
        told.append(data)

    async def say(text):
        said.append(text)

    async def tell_state(state):
        told.append({"kind": "state", "state": state})

    async def interrupt():
        interrupted.append(True)

    async def cancel_task(task, timeout=None):
        task.cancel()

    kiosk.create_task = lambda coroutine, name=None: asyncio.get_running_loop().create_task(coroutine)
    kiosk.cancel_task = cancel_task
    kiosk._tell, kiosk._say, kiosk._tell_state, kiosk._interrupt = tell, say, tell_state, interrupt
    return kiosk, told, said, assistant, interrupted


async def _heard_after_press(kiosk, text, release_first=True):
    await kiosk.push_to_talk(True)
    if release_first:
        # The transcript arrives a moment after the shopper lets go.
        await kiosk.push_to_talk(False)
    await kiosk._heard(text)
    await asyncio.sleep(0)


def test_speech_after_a_press_needs_no_wake_phrase():
    kiosk, told, _, assistant, _ = _kiosk()
    asyncio.run(_heard_after_press(kiosk, "Show me black skirts"))
    assert {"kind": "heard", "text": "Show me black skirts", "accepted": True} in told
    assert assistant.asked == ["Show me black skirts"]


def test_speech_without_a_press_is_not_taken_even_with_the_wake_phrase():
    kiosk, told, _, assistant, _ = _kiosk()
    asyncio.run(kiosk._heard("Hey Avi, show me skirts"))
    assert told[-1]["accepted"] is False and assistant.asked == []


def test_one_press_is_one_turn():
    kiosk, told, _, assistant, _ = _kiosk()

    async def run():
        await _heard_after_press(kiosk, "Show me skirts")
        await kiosk._heard("and some dresses")

    asyncio.run(run())
    assert [m["accepted"] for m in told if m["kind"] == "heard"] == [True, False]


def test_holding_through_two_sentences_takes_both():
    kiosk, _, _, assistant, _ = _kiosk()

    async def run():
        await kiosk.push_to_talk(True)
        await kiosk._heard("Show me skirts")
        await asyncio.sleep(0)
        await kiosk._heard("in black")
        await asyncio.sleep(0)

    asyncio.run(run())
    assert assistant.asked[-1] == "in black"


def test_a_press_cuts_the_kiosk_off():
    kiosk, _, _, _, interrupted = _kiosk()
    kiosk._speaking = True
    asyncio.run(kiosk.push_to_talk(True))
    assert interrupted == [True]


def test_try_on_commands_still_go_to_the_screen():
    kiosk, told, said, assistant, _ = _kiosk()
    kiosk._trying_on, kiosk._rack = True, ["a", "b"]
    asyncio.run(_heard_after_press(kiosk, "Next"))
    assert [m["action"] for m in told if m["kind"] == "try_on_control"] == ["next"]
    assert assistant.asked == [] and said == []


def test_after_its_turn_the_kiosk_waits_for_the_next_press():
    kiosk, told, _, _, _ = _kiosk()
    asyncio.run(kiosk._open_follow_up())
    assert told[-1] == {"kind": "state", "state": "idle"}
    assert not kiosk._listening


def test_help_says_how_to_talk():
    kiosk, _, said, _, _ = _kiosk()
    asyncio.run(_heard_after_press(kiosk, "Help"))
    assert said == [HELP_PUSH_TO_TALK]


def test_with_an_open_mic_the_wake_phrase_still_rules():
    kiosk, told, _, assistant, _ = _kiosk(push_to_talk=False)

    async def run():
        await kiosk._heard("show me skirts")
        await kiosk._heard("Hey Avi, show me skirts")
        await asyncio.sleep(0)

    asyncio.run(run())
    assert [m["accepted"] for m in told if m["kind"] == "heard"] == [False, True]
    assert assistant.asked == ["show me skirts"]

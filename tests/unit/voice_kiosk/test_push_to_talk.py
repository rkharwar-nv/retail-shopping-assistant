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
    kiosk.broadcast_interruption = interrupt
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


def test_a_tap_while_thinking_keeps_the_question_and_says_so():
    kiosk, told, said, assistant, interrupted = _kiosk()
    looked_up = asyncio.Event()

    async def slow_ask(shopper, query, on_progress=None):
        assistant.asked.append(query)
        await looked_up.wait()
        return Reply(text="Here you are.")

    assistant.ask = slow_ask

    async def run():
        await _heard_after_press(kiosk, "An outfit for a beach wedding")
        await kiosk.push_to_talk(True)
        await kiosk.push_to_talk(False)
        looked_up.set()
        await kiosk._answer_task

    asyncio.run(run())
    assert interrupted == []
    assert {"kind": "state", "state": "thinking"} in told
    assert said[-1] == "Here you are."


def test_a_new_question_replaces_the_one_being_looked_up():
    kiosk, _, _, assistant, interrupted = _kiosk()
    never = asyncio.Event()

    async def slow_ask(shopper, query, on_progress=None):
        assistant.asked.append(query)
        await never.wait()

    assistant.ask = slow_ask

    async def run():
        await _heard_after_press(kiosk, "Show me skirts")
        await _heard_after_press(kiosk, "Actually, dresses")

    asyncio.run(run())
    assert assistant.asked == ["Show me skirts", "Actually, dresses"]
    assert interrupted == [True]


def test_try_on_commands_still_go_to_the_screen():
    kiosk, told, said, assistant, _ = _kiosk()
    kiosk._trying_on, kiosk._rack = True, ["a", "b"]
    asyncio.run(_heard_after_press(kiosk, "Next"))
    assert [m["action"] for m in told if m["kind"] == "try_on_control"] == ["hold", "next"]
    assert assistant.asked == [] and said == []


def test_a_press_stops_the_mirror_on_the_look_being_looked_at():
    kiosk, told, _, assistant, _ = _kiosk()
    kiosk._trying_on, kiosk._rack = True, ["a", "b"]
    asyncio.run(_heard_after_press(kiosk, "I like this one. Can you stay on this one? And tell me why it works"))
    assert [m["action"] for m in told if m["kind"] == "try_on_control"] == ["hold"]
    assert len(assistant.asked) == 1


def test_a_press_with_the_mirror_closed_changes_nothing_on_it():
    kiosk, told, _, _, _ = _kiosk()
    asyncio.run(_heard_after_press(kiosk, "Show me dresses"))
    assert not [m for m in told if m["kind"] == "try_on_control"]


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


def test_one_press_said_with_a_pause_is_one_request():
    kiosk, _, said, assistant, _ = _kiosk()
    kiosk._settings.press_settle_seconds = 0.01

    async def run():
        await kiosk.push_to_talk(True)
        await kiosk._transcribed("I have a beach wedding in Cancun next week")
        await kiosk.push_to_talk(False)
        await kiosk._transcribed("Can you help me find a dress?")
        await asyncio.sleep(0.1)
        await kiosk._answer_task

    asyncio.run(run())
    assert assistant.asked == ["I have a beach wedding in Cancun next week Can you help me find a dress?"]
    assert said[-1] == "Here you are."


def test_a_question_while_the_last_is_still_worked_on_waits_for_it(monkeypatch):
    from voice_kiosk.agent import shopping

    monkeypatch.setattr(shopping, "BUSY_RETRY_SECONDS", 0.01)
    assistant = shopping.ShoppingAssistant.__new__(shopping.ShoppingAssistant)
    answers = iter([shopping.BUSY_REPLY + ". Please retry shortly.", shopping.BUSY_REPLY + ".", "Here are dresses."])
    tries: list[str] = []

    async def ask_once(shopper, query, on_progress):
        tries.append(query)
        return Reply(text=next(answers))

    assistant._ask_once = ask_once
    reply = asyncio.run(assistant.ask(None, "Show me dresses"))
    assert reply.text == "Here are dresses." and len(tries) == 3

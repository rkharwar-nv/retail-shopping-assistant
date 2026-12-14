# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""The kiosk's half of the virtual try-on: show what the assistant chose, then step through it by voice."""

import asyncio

import pytest

pytest.importorskip("pipecat")

from voice_kiosk.agent.kiosk import (  # noqa: E402
    ONLY_ONE_ON,
    TRY_ON_CLOSED,
    KioskConversation,
    command_of,
    try_on_command_of,
)
from voice_kiosk.agent.shopping import Reply, parse_events  # noqa: E402

GARMENTS = [{"product_id": "dress-1", "display_name": "Black Wrap Dress", "image_url": "/images/d.jpg"}]


def test_the_try_on_event_is_kept_on_the_reply():
    lines = [
        'data: {"type": "products", "payload": []}',
        'data: {"type": "try_on", "payload": {"garments": [{"product_id": "dress-1"}], "cycle": true}}',
        'data: {"type": "content", "payload": "Putting it on."}',
    ]
    reply = parse_events(lines, Reply())
    assert reply.try_on == {"garments": [{"product_id": "dress-1"}], "cycle": True}


def test_a_try_on_with_no_garments_is_ignored():
    reply = parse_events(['data: {"type": "try_on", "payload": {"garments": []}}'], Reply())
    assert reply.try_on is None


@pytest.mark.parametrize(
    "said, action",
    [
        ("Next.", "next"),
        ("Next one, please.", "next"),
        ("Go back", "previous"),
        ("Show previous.", "previous"),
        ("Stay on this.", "hold"),
        ("Stay on this one, please.", "hold"),
        ("Keep going", "cycle"),
        ("Stop trying on.", "stop"),
        ("Take it off", "stop"),
        ("Stop.", None),
        ("Next, show me skirts.", None),
    ],
)
def test_try_on_commands(said, action):
    assert try_on_command_of(said) == action


def test_a_bare_stop_still_means_stop_talking():
    assert command_of("Stop.") == "stop"
    assert try_on_command_of("Stop.") is None


class _Assistant:
    def __init__(self, reply: Reply):
        self.reply = reply
        self.asked: list[str] = []

    async def ask(self, shopper, query, on_progress=None):
        self.asked.append(query)
        return self.reply

    async def brief(self, reply, question=""):
        return "Here it is on you."


def _kiosk(reply: Reply) -> tuple[KioskConversation, list[dict], list[str], _Assistant]:
    assistant = _Assistant(reply)
    kiosk = KioskConversation(assistant)
    told: list[dict] = []
    said: list[str] = []

    async def tell(data):
        told.append(data)

    async def say(text):
        said.append(text)

    async def tell_state(state):
        told.append({"kind": "state", "state": state})

    async def cancel_task(task, timeout=None):
        task.cancel()

    # Pipecat's task manager exists only inside a running pipeline.
    kiosk.create_task = lambda coroutine, name=None: asyncio.get_running_loop().create_task(coroutine)
    kiosk.cancel_task = cancel_task
    kiosk._tell, kiosk._say, kiosk._tell_state = tell, say, tell_state
    return kiosk, told, said, assistant


def test_a_reply_that_starts_a_try_on_tells_the_screen_after_the_reply():
    kiosk, told, said, _ = _kiosk(Reply(text="Putting it on.", try_on={"garments": GARMENTS, "cycle": False}))

    asyncio.run(kiosk._answer("try on number one"))

    kinds = [message["kind"] for message in told if message["kind"] != "state"]
    assert kinds[-2:] == ["reply", "try_on"]
    assert told[-1] == {"kind": "try_on", "garments": GARMENTS, "cycle": False}
    assert kiosk._trying_on
    assert said[-1] == "Here it is on you."


def _controls(told):
    return [message["action"] for message in told if message["kind"] == "try_on_control"]


def test_next_and_stop_are_handled_here_while_trying_on():
    kiosk, told, said, assistant = _kiosk(Reply(text="unused"))
    kiosk._trying_on, kiosk._garments_on = True, 3

    asyncio.run(kiosk._heard("Hey Avi, next"))
    asyncio.run(kiosk._heard("Hey Avi, stop trying on"))

    assert _controls(told) == ["next", "stop"]
    assert not kiosk._trying_on
    assert said == [TRY_ON_CLOSED]
    assert assistant.asked == []


def test_try_on_commands_need_no_wake_phrase():
    kiosk, told, said, assistant = _kiosk(Reply(text="unused"))
    kiosk._trying_on, kiosk._garments_on = True, 4

    for heard in ("Stay on this.", "Next", "Show previous", "Keep going"):
        asyncio.run(kiosk._heard(heard))

    assert _controls(told) == ["hold", "next", "previous", "cycle"]
    assert said == [] and assistant.asked == []


def test_other_speech_still_needs_the_wake_phrase_while_trying_on():
    kiosk, told, _, assistant = _kiosk(Reply(text="unused"))
    kiosk._trying_on, kiosk._garments_on = True, 4

    asyncio.run(kiosk._heard("I love this one"))

    assert _controls(told) == [] and assistant.asked == []
    assert told[-1] == {"kind": "heard", "text": "I love this one", "accepted": False}


def test_a_command_heard_over_the_kiosk_voice_is_not_taken():
    kiosk, told, _, _ = _kiosk(Reply(text="unused"))
    kiosk._trying_on, kiosk._garments_on = True, 4
    kiosk._speaking = True

    asyncio.run(kiosk._heard("Next"))

    assert _controls(told) == []


def test_next_with_one_garment_on_says_how_to_see_more():
    kiosk, told, said, _ = _kiosk(Reply(text="unused"))
    kiosk._trying_on, kiosk._garments_on = True, 1

    asyncio.run(kiosk._heard("Next"))

    assert _controls(told) == []
    assert said == [ONLY_ONE_ON]


def test_next_without_a_try_on_goes_to_the_assistant():
    kiosk, told, _, _ = _kiosk(Reply(text="Here is the next page."))

    async def heard():
        await kiosk._heard("Hey Avi, next")
        await kiosk._answer_task

    asyncio.run(heard())

    assert not [message for message in told if message["kind"] == "try_on_control"]


def test_a_new_shopper_ends_the_try_on():
    kiosk, _, _, _ = _kiosk(Reply())
    kiosk._trying_on = True

    asyncio.run(kiosk._new_shopper())

    assert not kiosk._trying_on

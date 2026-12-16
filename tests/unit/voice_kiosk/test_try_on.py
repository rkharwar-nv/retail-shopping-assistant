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
from voice_kiosk.agent.references import name_worn_look, name_worn_product  # noqa: E402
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
        ("Show me skirts.", None),
    ],
)
def test_try_on_commands(said, action):
    assert try_on_command_of(said) == action


@pytest.mark.parametrize(
    "said, action",
    [
        # Heard at the kiosk on 2026-12-14; each went to the assistant, which replaced the rack.
        ("Wait, can you stay on this one?", "hold"),
        ("Can you stay on this one?", "hold"),
        ("Can you see on this one?", "hold"),
        ("Okay, cool. I'm done. Can you go to the next one?", "next"),
        ("Could you go back to the last one?", "previous"),
        ("Can you keep going?", "cycle"),
        ("Can you stop trying on now?", "stop"),
        ("Please stop cycling", "hold"),
        ("I love this dress", None),
        ("What sizes does it come in?", None),
        # Heard on 2026-12-15: requests that only contain a command's word.
        ("Hi, I have a wedding to go to, um, in Cancun next week", None),
        ("I have a wedding to go to in Cancun next week. Can you help me put an outfit together?", None),
        ("I'd like to see this in red", None),
        ("Show me all the dresses", None),
        ("Go back to the dresses", None),
        ("What was the last one called?", None),
        ("Can you show me another one?", "next"),
        ("Can you stay on that dress?", "hold"),
        ("Keep this dress", "hold"),
        ("Try the next look", "next"),
    ],
)
def test_try_on_commands_said_in_a_sentence(said, action):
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
    assert told[-1] == {"kind": "try_on", "looks": [{"garments": GARMENTS, "accessories": []}], "cycle": False}
    assert kiosk._trying_on
    assert said[-1] == "Here it is on you."


def _controls(told):
    return [message["action"] for message in told if message["kind"] == "try_on_control"]


def test_next_and_stop_are_handled_here_while_trying_on():
    kiosk, told, said, assistant = _kiosk(Reply(text="unused"))
    kiosk._trying_on, kiosk._rack = True, ["a", "b", "c"]

    asyncio.run(kiosk._heard("Hey Avi, next"))
    asyncio.run(kiosk._heard("Hey Avi, stop trying on"))

    assert _controls(told) == ["next", "stop"]
    assert not kiosk._trying_on
    assert said == [TRY_ON_CLOSED]
    assert assistant.asked == []


def test_try_on_commands_need_no_wake_phrase():
    kiosk, told, said, assistant = _kiosk(Reply(text="unused"))
    kiosk._trying_on, kiosk._rack = True, ["a", "b", "c", "d"]

    for heard in ("Stay on this.", "Next", "Show previous", "Keep going"):
        asyncio.run(kiosk._heard(heard))

    assert _controls(told) == ["hold", "next", "previous", "cycle"]
    assert said == [] and assistant.asked == []


def test_other_speech_still_needs_the_wake_phrase_while_trying_on():
    kiosk, told, _, assistant = _kiosk(Reply(text="unused"))
    kiosk._trying_on, kiosk._rack = True, ["a", "b", "c", "d"]

    asyncio.run(kiosk._heard("I love this one"))

    assert _controls(told) == [] and assistant.asked == []
    assert told[-1] == {"kind": "heard", "text": "I love this one", "accepted": False}


def test_a_command_heard_over_the_kiosk_voice_is_not_taken():
    kiosk, told, _, _ = _kiosk(Reply(text="unused"))
    kiosk._trying_on, kiosk._rack = True, ["a", "b", "c", "d"]
    kiosk._speaking = True

    asyncio.run(kiosk._heard("Next"))

    assert _controls(told) == []


def test_next_with_one_garment_on_says_how_to_see_more():
    kiosk, told, said, _ = _kiosk(Reply(text="unused"))
    kiosk._trying_on, kiosk._rack = True, ["a"]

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


def test_the_assistant_putting_on_one_garment_from_the_rack_keeps_the_rack():
    rack = [dict(GARMENTS[0], product_id=f"dress-{n}") for n in range(1, 5)]
    kiosk, told, said, _ = _kiosk(Reply(text="On now.", try_on={"garments": [rack[2]], "cycle": False}))
    kiosk._trying_on, kiosk._rack = True, [garment["product_id"] for garment in rack]

    asyncio.run(kiosk._answer("put the third one on"))
    asyncio.run(kiosk._heard("Next"))

    assert kiosk._rack == ["dress-1", "dress-2", "dress-3", "dress-4"]
    assert _controls(told) == ["next"]
    assert ONLY_ONE_ON not in said


@pytest.mark.parametrize(
    "said, sent",
    [
        # Heard at the kiosk on 2026-12-14; the assistant asked which of four dresses.
        (
            "Okay, can we add this one to cart?",
            "Okay, can we add this one to cart? (I mean the Black Wrap Dress, which I'm trying on now.)",
        ),
        ("Add it in size 6", "Add it in size 6 (I mean the Black Wrap Dress, which I'm trying on now.)"),
        ("Show me skirts", "Show me skirts"),
    ],
)
def test_this_one_means_the_garment_being_worn(said, sent):
    assert name_worn_product(said, "Black Wrap Dress") == sent
    assert name_worn_product(said, None) == said


def _asked_while_wearing(query: str, trying_on: bool = True) -> str:
    kiosk, _, _, assistant = _kiosk(Reply(text="Added."))
    kiosk._shown = ["Black Satin Lace-Up Dress", "Vivacious Velvet Dress"]
    kiosk._rack = ["dress-1", "dress-2"]
    kiosk.screen_wearing("Vivacious Velvet Dress" if trying_on else None, rack_size=2)
    asyncio.run(kiosk._answer(query))
    return assistant.asked[-1]


def test_the_assistant_is_told_which_garment_this_one_is():
    assert _asked_while_wearing("add this one to my bag").endswith(
        "(I mean the Vivacious Velvet Dress, which I'm trying on now.)"
    )


def test_a_numbered_card_wins_over_the_worn_garment():
    assert _asked_while_wearing("add number one to my bag") == "add the Black Satin Lace-Up Dress to my bag"


def test_this_one_is_left_alone_once_the_try_on_is_closed():
    assert _asked_while_wearing("add this one to my bag", trying_on=False) == "add this one to my bag"


def test_the_screen_says_when_the_mirror_is_open_and_how_many_looks_it_has():
    kiosk, told, said, _ = _kiosk(Reply(text="unused"))
    kiosk.screen_wearing("Navy Blouse with the White Skirt", [{"name": "Strappy Heels", "category": "heels"}], 6)
    assert kiosk._trying_on and kiosk._rack_size == 6

    asyncio.run(kiosk._heard("Hey Avi, next"))
    assert _controls(told) == ["next"] and said == []

    kiosk.screen_wearing(None, [], 0)
    assert not kiosk._trying_on


def test_numbers_on_screen_come_from_the_screen():
    kiosk, _, _, assistant = _kiosk(Reply(text="Added."))
    kiosk.screen_numbers(["Navy Blouse with the White Skirt", "Velvet Dress"])
    asyncio.run(kiosk._answer("add number one in size 6"))
    assert assistant.asked[-1] == "add the Navy Blouse with the White Skirt in size 6"


def test_a_new_shopper_ends_the_try_on():
    kiosk, _, _, _ = _kiosk(Reply())
    kiosk._trying_on = True

    asyncio.run(kiosk._new_shopper())

    assert not kiosk._trying_on


TOP = {"product_id": "top-1", "display_name": "Cream Cable Sweater"}
SKIRT = {"product_id": "skirt-1", "display_name": "Black Midi Skirt"}
HEELS = {"product_id": "shoes-1", "display_name": "Black Heels"}


def test_an_outfit_reaches_the_screen_as_one_look_with_its_accessories():
    looks = [{"garments": [TOP, SKIRT], "accessories": [HEELS]}, {"garments": GARMENTS, "accessories": []}]
    kiosk, told, _, _ = _kiosk(Reply(text="On now.", try_on={"looks": looks, "garments": [TOP, GARMENTS[0]], "cycle": True}))

    asyncio.run(kiosk._answer("try the cream sweater with a black skirt, or the wrap dress"))

    assert told[-1] == {"kind": "try_on", "looks": looks, "cycle": True}
    assert kiosk._rack == ["top-1+skirt-1", "dress-1"]


def test_a_try_on_of_only_looks_is_kept_on_the_reply():
    payload = {"looks": [{"garments": [TOP, SKIRT], "accessories": []}], "cycle": False}
    reply = parse_events([f'data: {{"type": "try_on", "payload": {__import__("json").dumps(payload)}}}'], Reply())
    assert reply.try_on == payload


OUTFIT_WORN = [{"name": "Navy Lace-Up Sweater Blouse", "role": "top"}, {"name": "Crisp Cotton Midi Skirt", "role": "bottom"}]
SHOWN_WITH = [
    {"name": "Sleek Stiletto Heels in Navy", "category": "heels"},
    {"name": "Navy Leather Envelope Bag", "category": "crossbody_bags"},
    {"name": "Solo Pearl Necklace", "category": "necklaces"},
]


@pytest.mark.parametrize(
    "said, meant",
    [
        ("Add this outfit in size 6", "the Navy Lace-Up Sweater Blouse and the Crisp Cotton Midi Skirt, the outfit"),
        ("I'll take it", "the Navy Lace-Up Sweater Blouse and the Crisp Cotton Midi Skirt, the outfit"),
        ("Add the whole look to my bag", "the Navy Lace-Up Sweater Blouse and the Crisp Cotton Midi Skirt, the outfit"),
        ("Just the skirt, in size 4", "the Crisp Cotton Midi Skirt, which"),
        ("What sizes does this top come in?", "the Navy Lace-Up Sweater Blouse, which"),
        ("Add the shoes too", "the Sleek Stiletto Heels in Navy, shown with"),
        ("How much is the bag?", "the Navy Leather Envelope Bag, shown with"),
        ("Is the necklace real pearl?", "the Solo Pearl Necklace, shown with"),
    ],
)
def test_this_outfit_the_skirt_and_the_bag_mean_what_is_on_screen(said, meant):
    assert f"(I mean {meant}" in name_worn_look(said, OUTFIT_WORN, SHOWN_WITH)


def test_words_for_what_is_not_on_screen_are_left_alone():
    assert name_worn_look("Show me skirts", OUTFIT_WORN, SHOWN_WITH) == "Show me skirts"
    assert name_worn_look("Do you have boots?", OUTFIT_WORN, []) == "Do you have boots?"
    assert name_worn_look("Add it", [], []) == "Add it"


def test_one_garment_on_reads_as_before():
    worn = [{"name": "Black Wrap Dress", "role": "dress"}]
    assert name_worn_look("Add it in size 6", worn, []) == name_worn_product("Add it in size 6", "Black Wrap Dress")


def test_the_agent_names_the_outfit_from_the_screen_report():
    kiosk, _, _, assistant = _kiosk(Reply(text="Added."))
    kiosk.screen_wearing("Navy Lace-Up Sweater Blouse with the Crisp Cotton Midi Skirt", SHOWN_WITH, 16, OUTFIT_WORN)

    asyncio.run(kiosk._answer("add this outfit in size 6"))

    assert assistant.asked[-1].endswith(
        "(I mean the Navy Lace-Up Sweater Blouse and the Crisp Cotton Midi Skirt, the outfit I'm trying on now.)"
    )


def test_the_outfit_and_an_accessory_together_are_both_named():
    sent = name_worn_look("Add the outfit and the shoes to my bag", OUTFIT_WORN, SHOWN_WITH)
    assert sent.endswith(
        "(I mean the Navy Lace-Up Sweater Blouse and the Crisp Cotton Midi Skirt, the outfit I'm trying on now,"
        " and the Sleek Stiletto Heels in Navy shown with it.)"
    )


def test_looking_for_something_is_not_this_look():
    assert name_worn_look("Look for black boots", OUTFIT_WORN, []) == "Look for black boots"


@pytest.mark.parametrize(
    "said",
    [
        "Hi, I have a beach wedding to go to. Can you help me figure out an outfit?",
        "I need outfits for a trip to Italy",
        "Find me a blouse in green",
        "Let's look at shoes",
        "Do you have a bag that goes with everything?",
        "Show me both dresses and skirts",
    ],
)
def test_a_new_request_reaches_the_assistant_as_said(said):
    assert name_worn_look(said, OUTFIT_WORN, SHOWN_WITH) == said


@pytest.mark.parametrize(
    "said, expected",
    [
        ("Keep this skirt", ("keep", "bottom")),
        ("Okay, keep the skirt and let's see how it goes with other tops", ("keep", "bottom")),
        ("I'll stick with this top, show me skirts", ("keep", "top")),
        ("Keep the bottom", ("keep", "bottom")),
        ("Let go of the skirt", ("let_go", "bottom")),
        ("Keep this one", None),
        ("Keep going", None),
    ],
)
def test_keep_requests(said, expected):
    from voice_kiosk.agent.references import keep_request

    assert keep_request(said) == expected


def test_keep_this_skirt_is_not_stay_on_this():
    assert try_on_command_of("Keep this skirt") is None
    assert try_on_command_of("Keep this one") == "hold"


def _wearing_outfit():
    kiosk, told, said, assistant = _kiosk(Reply(text="Here are some tops."))
    kiosk.screen_wearing("Navy Lace-Up Sweater Blouse with the Crisp Cotton Midi Skirt", SHOWN_WITH, 16, OUTFIT_WORN)
    return kiosk, told, said, assistant


def test_keep_this_skirt_keeps_it_on_screen_and_asks_for_tops_to_wear_with_it():
    kiosk, told, _, assistant = _wearing_outfit()

    asyncio.run(kiosk._answer("Keep this skirt"))

    assert {"kind": "keep", "role": "bottom"} in told
    assert assistant.asked[-1] == "Show me tops to wear with the Crisp Cotton Midi Skirt."


def test_keep_this_top_with_more_said_passes_it_on_with_the_top_named():
    kiosk, told, _, assistant = _wearing_outfit()

    asyncio.run(kiosk._answer("Keep this top and show me something in black"))

    assert {"kind": "keep", "role": "top"} in told
    assert assistant.asked[-1] == (
        "Keep this top and show me something in black"
        " (I'm keeping the Navy Lace-Up Sweater Blouse on; show me skirts to wear with it.)"
    )


def test_nothing_to_keep_in_a_dress():
    kiosk, told, said, assistant = _kiosk(Reply(text="unused"))
    kiosk.screen_wearing("Black Wrap Dress", [], 3, [{"name": "Black Wrap Dress", "role": "dress"}])

    asyncio.run(kiosk._answer("Keep this skirt"))

    assert assistant.asked == [] and not [m for m in told if m["kind"] == "keep"]
    assert "no skirt to keep" in said[-1]


def test_let_go_of_the_skirt_frees_it_without_asking_the_assistant():
    kiosk, told, said, assistant = _wearing_outfit()

    asyncio.run(kiosk._answer("Let go of the skirt"))

    assert told[-1] == {"kind": "keep", "role": None}
    assert assistant.asked == [] and "skirt can change" in said[-1]


def test_keep_needs_no_wake_phrase_while_trying_on():
    kiosk, told, _, _ = _wearing_outfit()

    asyncio.run(kiosk._heard("Keep this skirt"))

    assert told[0] == {"kind": "heard", "text": "Keep this skirt", "accepted": True}

# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""The virtual try-on tool puts clothes the turn already holds on the kiosk's camera.

"Try on number two" is one garment; "this top with that skirt" is one look of
two; "which of these looks best" is several, cycled. The tool picks what can be worn and leaves the request on the state;
the stream carries it to the kiosk as one `try_on` event. Off, a deployment
offers neither the tool nor the skill, so a screen without a camera is never
promised a try-on.
"""

from __future__ import annotations

import json
from unittest.mock import patch

import pytest
from shared.commerce_contracts import ProductSummary

from orchestrator.src.agenttypes import State
from orchestrator.src.runtime.identity import RequestIdentity
from orchestrator.src.runtime.runtime import DeepAgentsRuntime
from orchestrator.src.runtime.turn_scope import TurnScope
from orchestrator.src.tools.try_on import (
    TRY_ON_CATEGORIES,
    build_try_on_tool,
    can_be_tried_on,
)

IDENTITY = RequestIdentity(
    request_id="r1",
    session_id="s1",
    conversation_id="c1",
    cart_id="cart1",
    context_user_id=1,
    cart_user_id=1,
)


def _product(product_id: str, name: str, category: str, image: str | None = "/images/x.jpg"):
    return ProductSummary(
        product_id=product_id,
        display_name=name,
        category=category,
        image_url=image,
    )


BLACK_DRESS = _product("generated:dress-1", "Black Wrap Dress", "dresses")
RED_SKIRT = _product("generated:skirt-1", "Red Midi Skirt", "skirts")
TOTE = _product("generated:bag-1", "Leather Tote", "bags")
CREAM_SWEATER = _product("generated:sweater-1", "Cream Cable Sweater", "sweaters")
HEELS = _product("generated:shoes-1", "Black Heels", "shoes")


def _tool_with(*products: ProductSummary):
    state = State(user_id=1, query="try these on")
    scope = TurnScope()
    scope.product_evidence.add(products)
    return state, build_try_on_tool(state, scope)


def test_one_garment_is_put_on_without_cycling() -> None:
    state, tool = _tool_with(BLACK_DRESS, RED_SKIRT)

    reply = tool.invoke({"items": [{"product_ref": BLACK_DRESS.product_id}]})

    dress = {
        "product_id": BLACK_DRESS.product_id,
        "display_name": "Black Wrap Dress",
        "image_url": "/images/x.jpg",
        "category": "dresses",
    }
    assert state.try_on == {
        "looks": [{"garments": [dress], "accessories": []}],
        "garments": [dress],
        "cycle": False,
    }
    assert "TRY-ON STARTED: 1 look(s)" in reply
    assert "Black Wrap Dress" in reply


def test_which_looks_best_cycles_every_candidate_in_the_order_given() -> None:
    state, tool = _tool_with(BLACK_DRESS, RED_SKIRT)

    reply = tool.invoke(
        {
            "items": [
                {"product_ref": RED_SKIRT.product_id},
                {"product_ref": BLACK_DRESS.product_id},
            ],
            "compare": True,
        }
    )

    assert [garment["display_name"] for garment in state.try_on["garments"]] == [
        "Red Midi Skirt",
        "Black Wrap Dress",
    ]
    assert state.try_on["cycle"] is True
    assert "MODE: compare" in reply


def test_compare_with_one_wearable_garment_does_not_cycle() -> None:
    state, tool = _tool_with(BLACK_DRESS, TOTE)

    tool.invoke(
        {
            "items": [
                {"product_ref": BLACK_DRESS.product_id},
                {"product_ref": TOTE.product_id},
            ],
            "compare": True,
        }
    )

    assert state.try_on["cycle"] is False


def test_what_cannot_be_worn_is_named_not_dropped() -> None:
    state, tool = _tool_with(BLACK_DRESS, TOTE)

    reply = tool.invoke(
        {
            "items": [
                {"product_ref": BLACK_DRESS.product_id},
                {"product_ref": TOTE.product_id},
            ]
        }
    )

    assert [garment["product_id"] for garment in state.try_on["garments"]] == [
        BLACK_DRESS.product_id
    ]
    assert "CANNOT BE WORN" in reply and "Leather Tote" in reply


def test_nothing_wearable_starts_nothing() -> None:
    state, tool = _tool_with(TOTE)

    reply = tool.invoke({"items": [{"product_ref": TOTE.product_id}]})

    assert state.try_on is None
    assert "TRY-ON NOT STARTED" in reply


def test_an_unknown_ref_is_reported_and_starts_nothing() -> None:
    state, tool = _tool_with(BLACK_DRESS)

    reply = tool.invoke({"items": [{"product_ref": "generated:never-shown"}]})

    assert state.try_on is None
    assert "'generated:never-shown' is unknown" in reply


def test_the_same_product_twice_is_put_on_once() -> None:
    state, tool = _tool_with(BLACK_DRESS)

    tool.invoke(
        {
            "items": [
                {"product_ref": BLACK_DRESS.product_id},
                {"product_ref": BLACK_DRESS.product_id},
            ],
            "compare": True,
        }
    )

    assert len(state.try_on["garments"]) == 1
    assert state.try_on["cycle"] is False


def test_a_top_with_a_skirt_is_one_look_top_first() -> None:
    state, tool = _tool_with(CREAM_SWEATER, RED_SKIRT)

    reply = tool.invoke(
        {"items": [{"product_ref": RED_SKIRT.product_id, "with_ref": CREAM_SWEATER.product_id}]}
    )

    [look] = state.try_on["looks"]
    assert [g["display_name"] for g in look["garments"]] == ["Cream Cable Sweater", "Red Midi Skirt"]
    assert state.try_on["garments"] == [look["garments"][0]]
    assert "Cream Cable Sweater with the Red Midi Skirt" in reply


def test_accessories_ride_along_beside_the_look_and_are_not_worn() -> None:
    state, tool = _tool_with(BLACK_DRESS, HEELS, TOTE)

    reply = tool.invoke(
        {
            "items": [
                {
                    "product_ref": BLACK_DRESS.product_id,
                    "accessory_refs": [HEELS.product_id, TOTE.product_id, BLACK_DRESS.product_id],
                }
            ]
        }
    )

    [look] = state.try_on["looks"]
    assert [g["display_name"] for g in look["garments"]] == ["Black Wrap Dress"]
    assert [a["display_name"] for a in look["accessories"]] == ["Black Heels", "Leather Tote"]
    assert "styled with Black Heels; Leather Tote" in reply
    assert "CANNOT BE WORN" not in reply


def test_two_garments_that_are_not_an_outfit_become_two_looks() -> None:
    state, tool = _tool_with(BLACK_DRESS, RED_SKIRT)

    reply = tool.invoke(
        {"items": [{"product_ref": BLACK_DRESS.product_id, "with_ref": RED_SKIRT.product_id}]}
    )

    assert [[g["display_name"] for g in look["garments"]] for look in state.try_on["looks"]] == [
        ["Black Wrap Dress"],
        ["Red Midi Skirt"],
    ]
    assert "NOT WORN TOGETHER" in reply and "Black Wrap Dress and Red Midi Skirt" in reply


def test_the_same_outfit_twice_is_one_look_but_its_pieces_alone_are_others() -> None:
    state, tool = _tool_with(CREAM_SWEATER, RED_SKIRT)

    tool.invoke(
        {
            "items": [
                {"product_ref": CREAM_SWEATER.product_id, "with_ref": RED_SKIRT.product_id},
                {"product_ref": RED_SKIRT.product_id, "with_ref": CREAM_SWEATER.product_id},
                {"product_ref": RED_SKIRT.product_id},
            ],
            "compare": True,
        }
    )

    assert len(state.try_on["looks"]) == 2
    assert state.try_on["cycle"] is True


def test_a_garment_without_a_photo_cannot_be_tried_on() -> None:
    assert can_be_tried_on(BLACK_DRESS)
    assert not can_be_tried_on(_product("generated:d2", "Plain Dress", "dresses", image=None))
    assert not can_be_tried_on(_product("generated:s1", "Sneaker", "shoes"))


def test_categories_match_the_web_try_on_buttons() -> None:
    """The kiosk and the chat's try-on buttons must agree on what can be worn."""

    from pathlib import Path

    config_ts = (
        Path(__file__).resolve().parents[3] / "ui" / "src" / "features" / "tryOn" / "config.ts"
    ).read_text()
    for category in TRY_ON_CATEGORIES:
        assert f'"{category}"' in config_ts


def _registered(base_config, enabled: bool) -> tuple[set[str], list[str]]:
    base_config.try_on_enabled = enabled
    runtime = DeepAgentsRuntime(base_config)
    captured: dict = {}
    with patch("deepagents.create_deep_agent", lambda **kw: captured.update(kw)):
        runtime._create_agent(State(user_id=1, query="try it on"), IDENTITY)
    tools = {tool.name: tool for tool in captured["tools"]}
    skills = tools["activate_shopper_skills_tool"].args_schema.model_json_schema()
    return set(tools), json.dumps(skills)


def test_off_offers_neither_the_tool_nor_the_skill(base_config) -> None:
    tools, activation_schema = _registered(base_config, enabled=False)

    assert "start_try_on_tool" not in tools
    assert "virtual-try-on" not in activation_schema


def test_on_offers_both(base_config) -> None:
    tools, activation_schema = _registered(base_config, enabled=True)

    assert "start_try_on_tool" in tools
    assert "virtual-try-on" in activation_schema


@pytest.mark.asyncio
async def test_the_stream_sends_the_try_on_after_the_products(
    base_config,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    runtime = DeepAgentsRuntime(base_config)
    state = State(user_id=1, query="try on the black dress")
    state.response = "Putting it on now."
    state.product_results = [BLACK_DRESS.model_dump(mode="json")]
    dress = {"product_id": BLACK_DRESS.product_id, "display_name": "Black Wrap Dress"}
    state.try_on = {
        "looks": [{"garments": [dress], "accessories": []}],
        "garments": [dress],
        "cycle": False,
    }

    async def fake_run_turn(*args, **kwargs):
        return state

    monkeypatch.setattr(runtime, "_run_turn", fake_run_turn)

    chunks = [json.loads(chunk) async for chunk in runtime.astream(state, IDENTITY)]
    kinds = [chunk["type"] for chunk in chunks]

    assert kinds.index("products") < kinds.index("try_on") < kinds.index("content")
    assert chunks[kinds.index("try_on")]["payload"] == state.try_on


@pytest.mark.asyncio
async def test_a_turn_without_a_try_on_sends_no_try_on_event(
    base_config,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    runtime = DeepAgentsRuntime(base_config)
    state = State(user_id=1, query="show me dresses")
    state.response = "Here are some."

    async def fake_run_turn(*args, **kwargs):
        return state

    monkeypatch.setattr(runtime, "_run_turn", fake_run_turn)

    chunks = [json.loads(chunk) async for chunk in runtime.astream(state, IDENTITY)]

    assert "try_on" not in [chunk["type"] for chunk in chunks]

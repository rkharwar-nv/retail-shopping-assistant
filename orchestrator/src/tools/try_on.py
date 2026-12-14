# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""The virtual try-on tool: dresses the shopper, on the kiosk's camera, in products already shown.

The tool decides nothing about the video. It picks which products can be worn, in
what order, and whether to cycle through them, and leaves that on `state.try_on`
for the end of the turn, where it is sent to the screen as one `try_on` event.
"""

from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field
from shared.commerce_contracts import ProductSummary

from ..agenttypes import State
from ..runtime.control_signals import normalize_tool_result
from ..runtime.turn_scope import TurnScope

#: Categories WearAct can dress. Mirrors `TRY_ON.categories` in
#: ui/src/features/tryOn/config.ts, so the voice kiosk and the chat's try-on
#: buttons agree on what can be worn.
TRY_ON_CATEGORIES: frozenset[str] = frozenset(
    {"apparel", "blouses", "camisoles", "dresses", "jumpsuits", "skirts", "sweaters"}
)

#: One rack on screen; more than this is too many to compare by eye.
MAX_TRY_ON_ITEMS: int = 6


class _TryOnItemInput(BaseModel):
    product_ref: str = Field(
        description=(
            "PRODUCT_REF established by current-turn search or historical-product "
            "resolution."
        )
    )


class _StartTryOnInput(BaseModel):
    items: list[_TryOnItemInput] = Field(
        ...,
        min_length=1,
        max_length=MAX_TRY_ON_ITEMS,
        description=(
            "The products to put on, in the order the shopper should see them. "
            "One product for 'try this on'; every candidate for 'which looks best'."
        ),
    )
    compare: bool = Field(
        default=False,
        description=(
            "True when the shopper wants to see several on to choose between "
            "them: the screen then changes garment every few seconds."
        ),
    )


def can_be_tried_on(product: ProductSummary) -> bool:
    """Clothing with a photo. Shoes, bags, jewelry and eyewear are not worn by WearAct."""

    return bool(product.image_url) and (product.category or "").lower() in TRY_ON_CATEGORIES


def _garment(product: ProductSummary) -> dict[str, Any]:
    return {
        "product_id": product.product_id,
        "display_name": product.display_name,
        "image_url": product.image_url,
        "category": product.category,
    }


def _summary(
    garments: list[dict[str, Any]],
    not_wearable: list[str],
    unknown: list[str],
    cycle: bool,
) -> str:
    lines: list[str] = []
    if garments:
        names = "; ".join(garment["display_name"] for garment in garments)
        lines.append(f"TRY-ON STARTED: {len(garments)} garment(s), in this order: {names}.")
        lines.append(
            "MODE: compare, the screen changes garment every few seconds."
            if cycle
            else "MODE: one at a time; the shopper says 'next' or 'previous' to change."
        )
    else:
        lines.append("TRY-ON NOT STARTED: none of these products can be tried on.")
    if not_wearable:
        lines.append(
            "CANNOT BE TRIED ON (only clothing such as dresses, skirts and tops): "
            + "; ".join(not_wearable)
            + "."
        )
    for product_ref in unknown:
        lines.append(
            f"PRODUCT_REF '{product_ref}' is unknown in this conversation. "
            "Search this turn or resolve the earlier product first."
        )
    return "\n".join(lines)


def build_try_on_tool(state: State, scope: TurnScope):
    """The `start_try_on_tool` for one turn, writing its request to `state.try_on`."""

    from langchain_core.tools import tool

    # ``content_and_artifact`` so the result is normalised like every other
    # product-reference tool, control signals included.
    @tool(
        args_schema=_StartTryOnInput,
        return_direct=False,
        response_format="content_and_artifact",
    )
    def start_try_on_tool(items, compare=False):
        """Put products on the shopper with the kiosk's live virtual try-on,
        which shows them on camera wearing the garment. Use ONLY when the
        shopper asks to try something on, see it on, or see several on to
        choose between them. Requires a PRODUCT_REF established by search or
        historical-product resolution. Pass every product to try in one call,
        in the order to show them; set compare for 'which looks best'. Only
        clothing can be tried on; the result names anything that cannot.
        """

        garments: list[dict[str, Any]] = []
        not_wearable: list[str] = []
        unknown: list[str] = []
        seen: set[str] = set()
        for item in items:
            product_ref = (item if isinstance(item, dict) else item.model_dump()).get(
                "product_ref"
            ) or ""
            product = scope.product_evidence.get(product_ref)
            if product is None:
                unknown.append(product_ref)
            elif product.product_id in seen:
                continue
            elif can_be_tried_on(product):
                seen.add(product.product_id)
                garments.append(_garment(product))
            else:
                seen.add(product.product_id)
                not_wearable.append(product.display_name)

        cycle = bool(compare) and len(garments) > 1
        state.try_on = {"garments": garments, "cycle": cycle} if garments else None
        return normalize_tool_result(_summary(garments, not_wearable, unknown, cycle))

    return start_try_on_tool

# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""The virtual try-on tool: dresses the shopper, on the kiosk's camera, in products already shown.

The tool decides nothing about the video. It picks which looks can be worn (one
garment, or a top with a skirt, plus accessories shown beside it), in what order,
and whether to cycle through them, and leaves that on `state.try_on` for the end
of the turn, where it is sent to the screen as one `try_on` event.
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

#: Worn together as one outfit: a top from the first set with a bottom from the second.
TOP_CATEGORIES: frozenset[str] = frozenset({"apparel", "blouses", "camisoles", "sweaters"})
BOTTOM_CATEGORIES: frozenset[str] = frozenset({"skirts"})

#: One rack on screen; more than this is too many to compare by eye.
MAX_TRY_ON_ITEMS: int = 6
#: Shoes, a bag and jewelry: shown beside a look, not worn.
MAX_ACCESSORIES: int = 3


class _TryOnItemInput(BaseModel):
    product_ref: str = Field(
        description=(
            "PRODUCT_REF established by current-turn search or historical-product "
            "resolution."
        )
    )
    with_ref: str | None = Field(
        default=None,
        description=(
            "PRODUCT_REF of a skirt to wear with this top, or a top to wear with "
            "this skirt, as one outfit."
        ),
    )
    accessory_refs: list[str] = Field(
        default_factory=list,
        max_length=MAX_ACCESSORIES,
        description=(
            "PRODUCT_REFs of shoes, bags or jewelry to show beside this look."
        ),
    )


class _StartTryOnInput(BaseModel):
    items: list[_TryOnItemInput] = Field(
        ...,
        min_length=1,
        max_length=MAX_TRY_ON_ITEMS,
        description=(
            "The looks to put on, in the order the shopper should see them. "
            "One look for 'try this on'; every candidate for 'which looks best'."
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


def _category(product: ProductSummary) -> str:
    return (product.category or "").lower()


def is_accessory(product: ProductSummary) -> bool:
    """Shoes, bags, jewelry and the like: shown beside a look on the kiosk, never worn."""

    return bool(product.image_url) and not can_be_tried_on(product) and _category(product) != ""


def outfit_of(first: ProductSummary, second: ProductSummary) -> list[ProductSummary] | None:
    """A top and a skirt, top first, or None when the two are not worn as one outfit."""

    for top, bottom in ((first, second), (second, first)):
        if _category(top) in TOP_CATEGORIES and _category(bottom) in BOTTOM_CATEGORIES:
            return [top, bottom]
    return None


def _look_name(look: dict[str, Any]) -> str:
    name = " with the ".join(garment["display_name"] for garment in look["garments"])
    if look["accessories"]:
        name += " (styled with " + "; ".join(a["display_name"] for a in look["accessories"]) + ")"
    return name


def _summary(
    looks: list[dict[str, Any]],
    not_wearable: list[str],
    not_together: list[str],
    unknown: list[str],
    cycle: bool,
) -> str:
    lines: list[str] = []
    if looks:
        names = "; ".join(_look_name(look) for look in looks)
        lines.append(f"TRY-ON STARTED: {len(looks)} look(s), in this order: {names}.")
        lines.append(
            "MODE: compare, the screen changes look every few seconds."
            if cycle
            else "MODE: one at a time; the shopper says 'next' or 'previous' to change."
        )
    else:
        lines.append("TRY-ON NOT STARTED: none of these products can be tried on.")
    if not_wearable:
        lines.append(
            "CANNOT BE WORN (only clothing such as dresses, skirts and tops): "
            + "; ".join(not_wearable)
            + ". Shoes, bags and jewelry can be shown beside a look as its accessories."
        )
    if not_together:
        lines.append(
            "NOT WORN TOGETHER (an outfit is one top with one skirt), so each is "
            "its own look: " + "; ".join(not_together) + "."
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
        """Put looks on the shopper with the kiosk's live virtual try-on,
        which shows them on camera wearing the clothes. Use ONLY when the
        shopper asks to try something on, see it on, or see several on to
        choose between them. Requires a PRODUCT_REF established by search or
        historical-product resolution. Pass every look to try in one call,
        in the order to show them; set compare for 'which looks best'. A look
        is one garment, or a top with a skirt (with_ref), plus any shoes, bag
        or jewelry to show beside it (accessory_refs). Only clothing is worn;
        the result names anything that cannot be.
        """

        looks: list[dict[str, Any]] = []
        not_wearable: list[str] = []
        not_together: list[str] = []
        unknown: list[str] = []
        seen_looks: set[tuple[str, ...]] = set()
        named: set[str] = set()

        def lookup(product_ref: str) -> ProductSummary | None:
            product = scope.product_evidence.get(product_ref)
            if product is None and product_ref not in unknown:
                unknown.append(product_ref)
            return product

        def add(worn: list[ProductSummary], accessories: list[ProductSummary]) -> None:
            key = tuple(product.product_id for product in worn)
            if key in seen_looks:
                return
            seen_looks.add(key)
            looks.append(
                {
                    "garments": [_garment(product) for product in worn],
                    "accessories": [_garment(product) for product in accessories],
                }
            )

        for item in items:
            fields = item if isinstance(item, dict) else item.model_dump()
            product = lookup(fields.get("product_ref") or "")
            if product is None:
                continue
            if not can_be_tried_on(product):
                if product.product_id not in named:
                    named.add(product.product_id)
                    not_wearable.append(product.display_name)
                continue
            accessories: list[ProductSummary] = []
            for accessory_ref in (fields.get("accessory_refs") or [])[:MAX_ACCESSORIES]:
                accessory = lookup(accessory_ref)
                if accessory is not None and is_accessory(accessory) and accessory not in accessories:
                    accessories.append(accessory)
            partner = lookup(fields["with_ref"]) if fields.get("with_ref") else None
            outfit = outfit_of(product, partner) if partner is not None else None
            if outfit:
                add(outfit, accessories)
                continue
            add([product], accessories)
            if partner is not None:
                not_together.append(f"{product.display_name} and {partner.display_name}")
                if can_be_tried_on(partner):
                    add([partner], accessories)

        looks = looks[:MAX_TRY_ON_ITEMS]
        cycle = bool(compare) and len(looks) > 1
        state.try_on = (
            {
                "looks": looks,
                # One garment per look, for screens that predate outfits.
                "garments": [look["garments"][0] for look in looks],
                "cycle": cycle,
            }
            if looks
            else None
        )
        return normalize_tool_result(_summary(looks, not_wearable, not_together, unknown, cycle))

    return start_try_on_tool

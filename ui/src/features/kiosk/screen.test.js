// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { applyMessage, cardsFrom, initialScreen, sizeRange } from "./screen";

const PRODUCTS = [
  {
    display_name: "Black Satin Lace-Up Dress",
    price: { amount: 69.99, currency: "USD" },
    image_url: "/images/Black_Satin_Lace-Up_Dress.jpg",
    attributes: { sizes: ["2", "4", "6", "8", "10", "12"] },
  },
  { display_name: "Vivacious Velvet Dress", price: null, attributes: {} },
];

const run = (...messages) => messages.reduce(applyMessage, initialScreen);

describe("kiosk screen", () => {
  it("numbers the cards in the order the reply lists them", () => {
    const cards = cardsFrom(PRODUCTS, { "Vivacious Velvet Dress": "/images/velvet.jpg" });
    expect(cards.map((card) => [card.number, card.name, card.price, card.imageUrl])).toEqual([
      [1, "Black Satin Lace-Up Dress", 69.99, "/images/Black_Satin_Lace-Up_Dress.jpg"],
      [2, "Vivacious Velvet Dress", null, "/images/velvet.jpg"],
    ]);
  });

  it("shows accepted speech and ignores what the kiosk did not take as a question", () => {
    const screen = run(
      { kind: "heard", text: "Hey Avi, black dresses", accepted: true },
      { kind: "heard", text: "the TV in the corner", accepted: false }
    );
    expect(screen.heard).toBe("Hey Avi, black dresses");
  });

  it("keeps the cards when a reply has no products, so 'number two' still means the same card", () => {
    const screen = run(
      { kind: "reply", spoken: "Here are two.", products: PRODUCTS, images: {} },
      { kind: "reply", spoken: "It comes in sizes 2 to 12.", products: [], images: {} }
    );
    expect(screen.cards).toHaveLength(2);
    expect(screen.spoken).toBe("It comes in sizes 2 to 12.");
    expect(screen.cartVersion).toBe(2);
  });

  it("clears everything for a new shopper", () => {
    const screen = run(
      { kind: "shopper", cart_id: "cart-1" },
      { kind: "state", state: "listening" },
      { kind: "heard", text: "Hey Avi, dresses", accepted: true },
      { kind: "reply", spoken: "Here are two.", products: PRODUCTS, images: {} },
      { kind: "shopper", cart_id: "cart-2" }
    );
    expect(screen).toMatchObject({ cartId: "cart-2", cards: [], heard: null, spoken: null, state: "listening" });
  });

  it("does not clear the screen when the same shopper is repeated", () => {
    const screen = run(
      { kind: "shopper", cart_id: "cart-1" },
      { kind: "reply", spoken: "Here are two.", products: PRODUCTS, images: {} },
      { kind: "shopper", cart_id: "cart-1" }
    );
    expect(screen.cards).toHaveLength(2);
  });

  const TRY_ON = {
    kind: "try_on",
    garments: [
      {
        product_id: "dress-1",
        display_name: "Black Satin Lace-Up Dress",
        image_url: "/images/Black_Satin_Lace-Up_Dress.jpg",
      },
      { product_id: "dress-2", display_name: "Velvet Midi", image_url: "/images/velvet-midi.jpg" },
    ],
    cycle: true,
  };

  it("opens the try-on numbered like the cards on screen, cycling when there are several", () => {
    const screen = run({ kind: "reply", spoken: "Here are two.", products: PRODUCTS, images: {} }, TRY_ON);
    expect(screen.tryOn.garments.map((garment) => [garment.key, garment.number])).toEqual([
      ["dress-1", 1],
      ["dress-2", null],
    ]);
    expect(screen.tryOn).toMatchObject({ index: 0, cycling: true });
    expect(screen.cards).toHaveLength(2);
  });

  it("cycles several garments even when the assistant did not ask to compare", () => {
    expect(run({ ...TRY_ON, cycle: false }).tryOn.cycling).toBe(true);
  });

  it("does not cycle one garment, and ignores a try-on with nothing to wear", () => {
    const one = run({ ...TRY_ON, garments: TRY_ON.garments.slice(0, 1) });
    expect(one.tryOn.cycling).toBe(false);
    expect(applyMessage(one, { kind: "try_on_tick" }).tryOn.index).toBe(0);
    expect(applyMessage(one, { kind: "try_on_control", action: "next" }).tryOn.index).toBe(0);
    expect(run({ kind: "try_on", garments: [{ display_name: "No photo" }] }).tryOn).toBeNull();
  });

  it("moves on by itself while cycling, and stays put after 'stay on this'", () => {
    const ticked = run(TRY_ON, { kind: "try_on_tick" });
    expect(ticked.tryOn.index).toBe(1);
    expect(applyMessage(ticked, { kind: "try_on_tick" }).tryOn.index).toBe(0);

    const held = applyMessage(ticked, { kind: "try_on_control", action: "hold" });
    expect(held.tryOn).toMatchObject({ index: 1, cycling: false });
    expect(applyMessage(held, { kind: "try_on_tick" }).tryOn.index).toBe(1);

    expect(applyMessage(held, { kind: "try_on_control", action: "cycle" }).tryOn.cycling).toBe(true);
  });

  it("steps with next and previous, wrapping round, and stops cycling", () => {
    const next = run(TRY_ON, { kind: "try_on_control", action: "next" });
    expect(next.tryOn).toMatchObject({ index: 1, cycling: false });
    expect(applyMessage(next, { kind: "try_on_control", action: "next" }).tryOn.index).toBe(0);
    expect(run(TRY_ON, { kind: "try_on_control", action: "previous" }).tryOn.index).toBe(1);
  });

  it("keeps the rack when one garment already on it is asked for, and holds on it", () => {
    const cycling = run(TRY_ON);
    const jumped = applyMessage(cycling, { kind: "try_on", garments: [TRY_ON.garments[1]], cycle: false });
    expect(jumped.tryOn.garments).toHaveLength(2);
    expect(jumped.tryOn).toMatchObject({ index: 1, cycling: false });
    expect(applyMessage(jumped, { kind: "try_on_control", action: "next" }).tryOn.index).toBe(0);
  });

  it("replaces the rack with one garment that is not on it", () => {
    const other = { product_id: "dress-9", display_name: "Other Dress", image_url: "/images/other.jpg" };
    const replaced = applyMessage(run(TRY_ON), { kind: "try_on", garments: [other] });
    expect(replaced.tryOn.garments.map((garment) => garment.key)).toEqual(["dress-9"]);
  });

  it("starts a new request from its first garment", () => {
    const stepped = run(TRY_ON, { kind: "try_on_control", action: "next" });
    expect(applyMessage(stepped, TRY_ON).tryOn).toMatchObject({ index: 0, cycling: true });
  });

  it("closes the try-on when asked, or when a new shopper arrives", () => {
    expect(run(TRY_ON, { kind: "try_on_control", action: "stop" }).tryOn).toBeNull();
    expect(run({ kind: "shopper", cart_id: "cart-1" }, TRY_ON, { kind: "shopper", cart_id: "cart-2" }).tryOn).toBeNull();
    expect(run({ kind: "try_on_control", action: "next" }).tryOn).toBeNull();
    expect(run({ kind: "try_on_tick" }).tryOn).toBeNull();
  });

  it("says sizes as a range", () => {
    expect(sizeRange(["2", "4", "6", "8", "10", "12"])).toBe("Sizes 2 to 12");
    expect(sizeRange(["S", "M"])).toBe("Sizes S, M");
    expect(sizeRange(["onesize"])).toBe("");
  });
});

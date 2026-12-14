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

  it("opens the try-on numbered like the cards on screen", () => {
    const screen = run({ kind: "reply", spoken: "Here are two.", products: PRODUCTS, images: {} }, TRY_ON);
    expect(screen.tryOn.garments.map((garment) => [garment.key, garment.number])).toEqual([
      ["dress-1", 1],
      ["dress-2", null],
    ]);
    expect(screen.tryOn.cycle).toBe(true);
    expect(screen.cards).toHaveLength(2);
  });

  it("does not cycle one garment, and ignores a try-on with nothing to wear", () => {
    const one = run({ ...TRY_ON, garments: TRY_ON.garments.slice(0, 1) });
    expect(one.tryOn.cycle).toBe(false);
    expect(run({ kind: "try_on", garments: [{ display_name: "No photo" }] }).tryOn).toBeNull();
  });

  it("counts each spoken step, and starts each new request afresh", () => {
    const stepped = run(
      TRY_ON,
      { kind: "try_on_control", action: "next" },
      { kind: "try_on_control", action: "next" }
    );
    expect(stepped.tryOnStep).toEqual({ action: "next", seq: 2 });

    const again = applyMessage(stepped, TRY_ON);
    expect(again.tryOn.id).toBe(stepped.tryOn.id + 1);
    expect(again.tryOnStep).toBeNull();
  });

  it("closes the try-on when asked, or when a new shopper arrives", () => {
    expect(run(TRY_ON, { kind: "try_on_control", action: "stop" }).tryOn).toBeNull();
    expect(run({ kind: "shopper", cart_id: "cart-1" }, TRY_ON, { kind: "shopper", cart_id: "cart-2" }).tryOn).toBeNull();
    expect(run({ kind: "try_on_control", action: "next" }).tryOnStep).toBeNull();
  });

  it("says sizes as a range", () => {
    expect(sizeRange(["2", "4", "6", "8", "10", "12"])).toBe("Sizes 2 to 12");
    expect(sizeRange(["S", "M"])).toBe("Sizes S, M");
    expect(sizeRange(["onesize"])).toBe("");
  });
});

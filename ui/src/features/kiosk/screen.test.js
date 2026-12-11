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

  it("says sizes as a range", () => {
    expect(sizeRange(["2", "4", "6", "8", "10", "12"])).toBe("Sizes 2 to 12");
    expect(sizeRange(["S", "M"])).toBe("Sizes S, M");
    expect(sizeRange(["onesize"])).toBe("");
  });
});

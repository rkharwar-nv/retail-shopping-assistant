// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { applyMessage, cardsFrom, currentLook, initialScreen, lookName, roleOf, sizeRange, withPiece } from "./screen";

const product = (name, category, extra = {}) => ({
  product_id: name.toLowerCase().replace(/\W+/g, "-"),
  display_name: name,
  category,
  image_url: `/images/${name.replace(/\W+/g, "_")}.jpg`,
  price: { amount: 59.9, currency: "USD" },
  attributes: { sizes: ["2", "4", "6"] },
  ...extra,
});

const DRESS = product("Black Satin Lace-Up Dress", "dresses");
const VELVET = product("Vivacious Velvet Dress", "dresses");
const HEELS = product("Noir Strappy Heels", "heels");
const BAG = product("Quilted Crossbody", "crossbody_bags");
const BLOUSE = product("Navy Lace-Up Sweater Blouse", "blouses");
const SKIRT = product("Crisp Cotton Midi Skirt", "skirts");

const reply = (...products) => ({ kind: "reply", spoken: "Here you are.", products, images: {} });
const run = (...messages) => messages.reduce(applyMessage, initialScreen);
const CURATED = {
  kind: "curated",
  looks: [
    { key: "look-1", garments: [{ ...BLOUSE, role: "top" }, { ...SKIRT, role: "bottom" }], accessories: [HEELS] },
    { key: "look-2", garments: [VELVET], accessories: [BAG] },
  ],
};

describe("kiosk screen", () => {
  it("numbers the cards in the order the reply lists them", () => {
    const cards = cardsFrom([DRESS, { display_name: "No photo", price: null }], { "No photo": "/images/x.jpg" });
    expect(cards.map((card) => [card.number, card.name, card.imageUrl])).toEqual([
      [1, "Black Satin Lace-Up Dress", DRESS.image_url],
      [2, "No photo", "/images/x.jpg"],
    ]);
  });

  it("knows what is worn where, and what can only be shown", () => {
    expect(["dresses", "blouses", "sweaters", "skirts", "heels", "earrings"].map(roleOf)).toEqual([
      "dress",
      "top",
      "top",
      "bottom",
      "accessory",
      "accessory",
    ]);
  });

  it("shows accepted speech and ignores what the kiosk did not take as a question", () => {
    const screen = run(
      { kind: "heard", text: "black dresses", accepted: true },
      { kind: "heard", text: "the TV in the corner", accepted: false }
    );
    expect(screen.heard).toBe("black dresses");
  });

  it("opens the mirror on the curated looks, cycling, before anyone asks", () => {
    const screen = run(CURATED);
    expect(screen.rack).toMatchObject({ source: "curated", index: 0, cycling: true });
    const [outfit, dress] = screen.rack.looks;
    expect(outfit.worn.map((piece) => piece.role)).toEqual(["top", "bottom"]);
    expect(outfit.accessories.map((piece) => piece.name)).toEqual(["Noir Strappy Heels"]);
    expect([outfit.number, dress.number]).toEqual([1, 2]);
    expect(lookName(outfit)).toBe("Navy Lace-Up Sweater Blouse with the Crisp Cotton Midi Skirt");
  });

  it("puts every garment the assistant finds on, numbered like its card, styled with the accessories", () => {
    const screen = run(CURATED, reply(DRESS, HEELS, VELVET));
    expect(screen.rack.source).toBe("assistant");
    expect(screen.rack.looks.map((look) => [look.number, look.worn[0].name])).toEqual([
      [1, "Black Satin Lace-Up Dress"],
      [3, "Vivacious Velvet Dress"],
    ]);
    expect(screen.rack.looks[0].accessories.map((piece) => piece.name)).toEqual(["Noir Strappy Heels"]);
    expect(screen.cards).toHaveLength(3);
  });

  it("restyles the looks on screen when only accessories are found", () => {
    const screen = run(CURATED, { kind: "try_on_control", action: "next" }, reply(BAG));
    expect(screen.rack.source).toBe("curated");
    expect(screen.rack.index).toBe(1);
    expect(screen.rack.looks.every((look) => look.accessories[0]?.name === "Quilted Crossbody")).toBe(true);
    expect(screen.found.map((piece) => [piece.number, piece.name])).toEqual([[1, "Quilted Crossbody"]]);
  });

  it("shows the shoes found along the bottom until clothing is asked for again", () => {
    const dresses = run(CURATED, reply(DRESS, VELVET), { kind: "try_on_control", action: "hold" });
    const shoes = applyMessage(dresses, reply(HEELS, BAG));
    expect(shoes.found.map((piece) => piece.name)).toEqual(["Noir Strappy Heels", "Quilted Crossbody"]);
    expect(currentLook(shoes).worn[0].name).toBe("Black Satin Lace-Up Dress");
    expect(shoes.rack.cycling).toBe(false);
    expect(applyMessage(shoes, reply(BLOUSE)).found).toEqual([]);
  });

  it("keeps the cards and the looks when a reply has no products, so 'number two' still means the same", () => {
    const screen = run(reply(DRESS, VELVET), { kind: "reply", spoken: "Sizes 2 to 12.", products: [], images: {} });
    expect(screen.cards).toHaveLength(2);
    expect(screen.rack.looks).toHaveLength(2);
    expect(screen.cartVersion).toBe(2);
  });

  it("wears a top and a bottom together when the assistant sends them as one look", () => {
    const screen = run(reply(BLOUSE, SKIRT), {
      kind: "try_on",
      looks: [{ garments: [BLOUSE, SKIRT], accessories: [HEELS] }],
      cycle: false,
    });
    const look = currentLook(screen);
    expect(look.worn.map((piece) => [piece.name, piece.role, piece.number])).toEqual([
      ["Navy Lace-Up Sweater Blouse", "top", 1],
      ["Crisp Cotton Midi Skirt", "bottom", 2],
    ]);
    expect(screen.rack.looks).toHaveLength(1);
  });

  it("still takes the older try-on of single garments, one look each", () => {
    const screen = run({ kind: "try_on", garments: [DRESS, VELVET], cycle: true });
    expect(screen.rack.looks.map((look) => look.worn.length)).toEqual([1, 1]);
    expect(screen.rack.cycling).toBe(true);
    expect(run({ kind: "try_on", garments: [{ display_name: "No photo" }] }).rack).toBeNull();
  });

  it("moves on by itself while cycling, and stays put after 'stay on this'", () => {
    const ticked = run(CURATED, { kind: "try_on_tick" });
    expect(ticked.rack.index).toBe(1);
    expect(applyMessage(ticked, { kind: "try_on_tick" }).rack.index).toBe(0);

    const held = applyMessage(ticked, { kind: "try_on_control", action: "hold" });
    expect(held.rack).toMatchObject({ index: 1, cycling: false });
    expect(applyMessage(held, { kind: "try_on_tick" }).rack.index).toBe(1);
    expect(applyMessage(held, { kind: "try_on_control", action: "cycle" }).rack.cycling).toBe(true);
  });

  it("steps with next and previous, wrapping round, and stops cycling", () => {
    const next = run(CURATED, { kind: "try_on_control", action: "next" });
    expect(next.rack).toMatchObject({ index: 1, cycling: false });
    expect(applyMessage(next, { kind: "try_on_control", action: "next" }).rack.index).toBe(0);
    expect(run(CURATED, { kind: "try_on_control", action: "previous" }).rack.index).toBe(1);
  });

  it("does not cycle one look", () => {
    const one = run(reply(DRESS));
    expect(one.rack.cycling).toBe(false);
    expect(applyMessage(one, { kind: "try_on_control", action: "next" }).rack.index).toBe(0);
  });

  it("jumps to a look already on the rack instead of replacing it, and holds there", () => {
    const jumped = applyMessage(run(reply(DRESS, VELVET)), { kind: "try_on", garments: [VELVET], cycle: false });
    expect(jumped.rack.looks).toHaveLength(2);
    expect(jumped.rack).toMatchObject({ index: 1, cycling: false });
  });

  it("closes the mirror on 'stop trying on' and keeps it closed until clothing is asked for", () => {
    const closed = run(CURATED, { kind: "try_on_control", action: "stop" });
    expect(closed.rack).toBeNull();
    expect(applyMessage(closed, CURATED).rack).toBeNull();
    expect(applyMessage(closed, reply(BAG)).rack).toBeNull();
    expect(applyMessage(closed, reply(DRESS)).rack.looks).toHaveLength(1);
  });

  it("goes back to the curated looks for a new shopper, with nothing of the last one left", () => {
    const screen = run(
      CURATED,
      { kind: "shopper", cart_id: "cart-1" },
      { kind: "heard", text: "dresses", accepted: true },
      reply(DRESS),
      { kind: "try_on_control", action: "stop" },
      { kind: "shopper", cart_id: "cart-2" }
    );
    expect(screen).toMatchObject({ cartId: "cart-2", cards: [], heard: null, mirrorClosed: false });
    expect(screen.rack.source).toBe("curated");
  });

  it("does not clear the screen when the same shopper is repeated", () => {
    const screen = run({ kind: "shopper", cart_id: "cart-1" }, reply(DRESS), { kind: "shopper", cart_id: "cart-1" });
    expect(screen.cards).toHaveLength(1);
  });

  it("says sizes as a range", () => {
    expect(sizeRange(["2", "4", "6", "8", "10", "12"])).toBe("Sizes 2 to 12");
    expect(sizeRange(["S", "M"])).toBe("Sizes S, M");
    expect(sizeRange(["onesize"])).toBe("");
  });

  describe("keep this skirt", () => {
    const CREAM = product("Cream Cable Sweater", "sweaters");
    const SATIN = product("Satin Effect Midi Skirt", "skirts");
    const outfitOn = () => run({ kind: "curated", looks: CURATED.looks }, { kind: "try_on_control", action: "hold" });

    it("keeps the skirt on and wears each top found with it", () => {
      const kept = applyMessage(outfitOn(), { kind: "keep", role: "bottom" });
      expect(kept.kept.name).toBe("Crisp Cotton Midi Skirt");

      const screen = applyMessage(kept, reply(CREAM, BLOUSE, DRESS, SATIN, HEELS));
      expect(screen.rack.looks.map((look) => look.worn.map((piece) => piece.name))).toEqual([
        ["Cream Cable Sweater", "Crisp Cotton Midi Skirt"],
        ["Navy Lace-Up Sweater Blouse", "Crisp Cotton Midi Skirt"],
      ]);
      expect(screen.rack.looks[0].accessories.map((piece) => piece.name)).toEqual(["Noir Strappy Heels"]);
      expect(screen.kept.name).toBe("Crisp Cotton Midi Skirt");
    });

    it("keeps the top and wears each skirt with it, also from the assistant's try-on", () => {
      const kept = applyMessage(outfitOn(), { kind: "keep", role: "top" });
      const screen = applyMessage(kept, { kind: "try_on", looks: [{ garments: [SATIN] }, { garments: [CREAM, SKIRT] }] });
      expect(screen.rack.looks.map((look) => look.worn.map((piece) => piece.name))).toEqual([
        ["Navy Lace-Up Sweater Blouse", "Satin Effect Midi Skirt"],
        ["Navy Lace-Up Sweater Blouse", "Crisp Cotton Midi Skirt"],
      ]);
    });

    it("lets go when the shopper moves on to something that does not pair", () => {
      const kept = applyMessage(outfitOn(), { kind: "keep", role: "bottom" });
      const screen = applyMessage(kept, reply(DRESS, VELVET));
      expect(screen.kept).toBeNull();
      expect(screen.rack.looks.map((look) => look.worn[0].name)).toEqual(["Black Satin Lace-Up Dress", "Vivacious Velvet Dress"]);
    });

    describe("with tops on screen", () => {
      const CAMI = product("Floral Camisole in White", "camisoles");
      const YONDER = product("Yonder Lace Trim Blouse", "blouses");
      const RUFFLE = product("Ruffled Silk Skirt", "skirts");
      const PINK = product("Satin Effect Midi Skirt in Blush Pink", "skirts");
      const worn = (screen) => screen.rack.looks.map((look) => look.worn.map((piece) => piece.name).join(" + "));
      const babyShower = () => run(CURATED, reply(CAMI, YONDER, BLOUSE, RUFFLE, PINK), { kind: "try_on_control", action: "hold" });

      it("cycles every top on screen over the skirt kept, at once", () => {
        const screen = applyMessage(babyShower(), { kind: "keep", role: "bottom" });
        expect(screen.kept.name).toBe("Ruffled Silk Skirt");
        expect(screen.rack.cycling).toBe(true);
        expect(worn(screen)).toEqual([
          "Floral Camisole in White + Ruffled Silk Skirt",
          "Yonder Lace Trim Blouse + Ruffled Silk Skirt",
          "Navy Lace-Up Sweater Blouse + Ruffled Silk Skirt",
        ]);
      });

      it("keeps a skirt the assistant tries on alone, with the tops on screen cycling over it", () => {
        const onPink = applyMessage(babyShower(), { kind: "try_on_control", action: "next" });
        const screen = applyMessage(onPink, { kind: "try_on", looks: [{ garments: [RUFFLE] }] });
        expect(screen.kept.name).toBe("Ruffled Silk Skirt");
        expect(worn(screen)).toEqual([
          "Yonder Lace Trim Blouse + Ruffled Silk Skirt",
          "Navy Lace-Up Sweater Blouse + Ruffled Silk Skirt",
          "Floral Camisole in White + Ruffled Silk Skirt",
        ]);
      });
    });

    it("lets go on request, on stop, and keeps nothing from a dress", () => {
      const kept = applyMessage(outfitOn(), { kind: "keep", role: "bottom" });
      expect(applyMessage(kept, { kind: "keep", role: null }).kept).toBeNull();
      expect(applyMessage(kept, { kind: "try_on_control", action: "stop" }).kept).toBeNull();
      const dress = run({ kind: "curated", looks: [{ key: "d", garments: [VELVET] }] });
      expect(applyMessage(dress, { kind: "keep", role: "bottom" }).kept).toBeNull();
    });
  });

  describe("the wardrobe", () => {
    const CAMISOLE = product("Classic Silk Camisole in Black", "camisoles");
    const VELVET_SKIRT = product("Qara Velvet Skirt", "skirts");
    const WARDROBE = { ...CURATED, wardrobe: { tops: [BLOUSE, CAMISOLE], skirts: [SKIRT, VELVET_SKIRT], dresses: [VELVET] } };
    const shelves = run(WARDROBE).wardrobe;
    const wear = (screen, piece) => applyMessage(screen, { kind: "wear_piece", piece });
    const worn = (screen) => currentLook(screen).worn.map((piece) => piece.name);

    it("hangs the tops, skirts and dresses from the curated file", () => {
      expect(shelves.tops.map((piece) => piece.role)).toEqual(["top", "top"]);
      expect(shelves.bottoms.map((piece) => piece.name)).toEqual(["Crisp Cotton Midi Skirt", "Qara Velvet Skirt"]);
      expect(shelves.dresses[0].role).toBe("dress");
      expect(run(CURATED).wardrobe).toBeNull();
    });

    it("swaps a top and leaves the skirt on, stopping the cycle", () => {
      const screen = wear(run(WARDROBE), shelves.tops[1]);
      expect(worn(screen)).toEqual(["Classic Silk Camisole in Black", "Crisp Cotton Midi Skirt"]);
      expect(screen.rack).toMatchObject({ source: "wardrobe", cycling: false, index: 0 });
    });

    it("puts a dress on in place of both, and a top on alone over it", () => {
      const dress = wear(run(WARDROBE), shelves.dresses[0]);
      expect(worn(dress)).toEqual(["Vivacious Velvet Dress"]);
      expect(worn(wear(dress, shelves.bottoms[1]))).toEqual(["Qara Velvet Skirt"]);
    });

    it("takes one half of an outfit off when it is touched again, but never the last piece", () => {
      const outfit = run(WARDROBE);
      expect(worn(outfit)).toEqual(["Navy Lace-Up Sweater Blouse", "Crisp Cotton Midi Skirt"]);
      expect(worn(wear(outfit, shelves.tops[0]))).toEqual(["Crisp Cotton Midi Skirt"]);
      expect(withPiece([shelves.dresses[0]], shelves.dresses[0])).toBeNull();
    });

    it("ends a keep and stays for a new shopper", () => {
      const kept = applyMessage(run(WARDROBE), { kind: "keep", role: "bottom" });
      expect(wear(kept, shelves.tops[1]).kept).toBeNull();
      const next = applyMessage(run(WARDROBE, { kind: "shopper", cart_id: "a" }), { kind: "shopper", cart_id: "b" });
      expect(next.wardrobe).toEqual(shelves);
    });
  });

  describe("tops and skirts found one by one", () => {
    const CAMI = product("Floral Camisole in White", "camisoles");
    const PINK = product("Satin Effect Midi Skirt in Blush Pink", "skirts");
    const RUFFLE = product("Ruffled Silk Skirt", "skirts");
    const worn = (screen) => screen.rack.looks.map((look) => look.worn.map((piece) => piece.name).join(" + "));
    const wearingDress = () => applyMessage(run(CURATED), { kind: "try_on_control", action: "next" });

    it("pairs the tops with the skirts of the same reply, so a dress worn before comes off", () => {
      const screen = applyMessage(wearingDress(), reply(BLOUSE, CAMI, PINK, RUFFLE));
      expect(worn(screen)).toEqual([
        "Navy Lace-Up Sweater Blouse + Satin Effect Midi Skirt in Blush Pink",
        "Floral Camisole in White + Ruffled Silk Skirt",
      ]);
    });

    it("wears skirts found alone with the top on, and tops with the skirt on", () => {
      const inCami = applyMessage(run(CURATED), reply(CAMI));
      expect(worn(inCami)).toEqual(["Floral Camisole in White + Crisp Cotton Midi Skirt"]);
      const skirts = applyMessage(inCami, { kind: "try_on", looks: [{ garments: [PINK] }, { garments: [RUFFLE] }] });
      expect(worn(skirts)).toEqual([
        "Floral Camisole in White + Satin Effect Midi Skirt in Blush Pink",
        "Floral Camisole in White + Ruffled Silk Skirt",
      ]);
    });

    it("leaves dresses, and a top with nothing to pair, as they are", () => {
      expect(worn(applyMessage(wearingDress(), reply(DRESS, VELVET)))).toEqual(["Black Satin Lace-Up Dress", "Vivacious Velvet Dress"]);
      expect(worn(applyMessage(wearingDress(), reply(CAMI)))).toEqual(["Floral Camisole in White"]);
    });
  });

  it("marks which cards can be tried on and which are shown only", () => {
    expect(cardsFrom([DRESS, SKIRT, HEELS, BAG], {}).map((card) => card.wearable)).toEqual([true, true, false, false]);
  });
});

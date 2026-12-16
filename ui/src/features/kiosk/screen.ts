// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * What the kiosk screen shows, driven by the voice agent's messages
 * (voice_kiosk/agent/kiosk.py documents them).
 *
 * The try-on is the screen: the shopper wears one look after another, and the strip along
 * the bottom shows the looks. A look is a dress, or a top and a bottom, worn together, plus
 * the shoes, bag and jewelry that go with it, which are shown but cannot be worn. Until the
 * shopper asks for something, curated looks cycle; whatever clothing the assistant finds
 * goes on next. "Keep this skirt" keeps one piece on while the other half changes: the tops
 * the assistant finds next are each worn with it.
 *
 * Beside the mirror hangs a wardrobe of a few tops, skirts and dresses. Touching one puts it
 * on in place of what it replaces: a top swaps the top and leaves the skirt on, a dress
 * replaces both, and touching a piece of a two-piece outfit again takes it off.
 */

import { TRY_ON } from "../tryOn/config";
import type { PieceRole } from "../tryOn/outfit";

export type KioskState = "offline" | "connecting" | "idle" | "listening" | "thinking" | "speaking";

export interface KioskCard {
  number: number;
  name: string;
  price: number | null;
  imageUrl: string | null;
  sizes: string[];
  /** Clothing WearAct can put on; shoes, bags, jewelry and eyewear are shown only. */
  wearable: boolean;
}

export interface KioskPiece {
  key: string;
  name: string;
  imageUrl: string;
  price: number | null;
  /** The catalog subcategory: "dresses", "skirts", "heels", "crossbody_bags". */
  category: string;
  role: PieceRole | "accessory";
  /** The number of its card in the assistant's last reply, if it was in it. */
  number: number | null;
}

export interface KioskLook {
  key: string;
  /** What the shopper says to pick it: "number two". */
  number: number;
  /** One garment, or a top and a bottom. */
  worn: KioskPiece[];
  /** Shown beside the look, never worn. */
  accessories: KioskPiece[];
}

export interface KioskRack {
  looks: KioskLook[];
  /** The look being worn. */
  index: number;
  /** Changing look every few seconds: on with several, off after "stay on this". */
  cycling: boolean;
  source: "curated" | "assistant" | "wardrobe";
}

export interface KioskWardrobe {
  tops: KioskPiece[];
  bottoms: KioskPiece[];
  dresses: KioskPiece[];
}

export interface KioskScreen {
  state: KioskState;
  /** What the shopper said, once the kiosk has accepted it. */
  heard: string | null;
  progress: string | null;
  /** What the kiosk said aloud. */
  spoken: string | null;
  /** The assistant's last products, numbered; shown as cards when the mirror is closed. */
  cards: KioskCard[];
  cartId: string | null;
  /** Bumped after every reply, since any reply may have changed the cart. */
  cartVersion: number;
  /** The mirror's looks, or null when it is closed. */
  rack: KioskRack | null;
  /** The looks shown before a shopper asks for anything. */
  curated: KioskLook[];
  /** "Stop trying on": the mirror stays closed until clothing is asked for again. */
  mirrorClosed: boolean;
  /** "Keep this skirt": the piece that stays on while the other half of the outfit changes. */
  kept: KioskPiece | null;
  /** The tops, skirts and dresses beside the mirror, to put outfits together by touch. */
  wardrobe: KioskWardrobe | null;
  /** The last search when it found no clothing (shoes, bags): shown along the bottom, not worn. */
  found: KioskPiece[];
}

export const initialScreen: KioskScreen = {
  state: "offline",
  heard: null,
  progress: null,
  spoken: null,
  cards: [],
  cartId: null,
  cartVersion: 0,
  rack: null,
  curated: [],
  mirrorClosed: false,
  kept: null,
  wardrobe: null,
  found: [],
};

type Message = Record<string, unknown>;

const AGENT_STATES = new Set(["idle", "listening", "thinking", "speaking"]);
const ONE_PIECE = new Set(["dresses", "jumpsuits"]);
const BOTTOMS = new Set(["skirts", "pants", "trousers", "shorts"]);

const isObject = (value: unknown): value is Message => !!value && typeof value === "object";

export const roleOf = (category: string): KioskPiece["role"] => {
  const name = category.toLowerCase();
  if (!(TRY_ON.categories as readonly string[]).includes(name)) return "accessory";
  if (ONE_PIECE.has(name)) return "dress";
  if (BOTTOMS.has(name)) return "bottom";
  return name === "apparel" ? "dress" : "top";
};

export const cardsFrom = (products: unknown, images: unknown): KioskCard[] => {
  if (!Array.isArray(products)) return [];
  const imageByName = (isObject(images) ? images : {}) as Record<string, unknown>;
  return products
    .filter(isObject)
    .map((product, index) => {
      const name = String(product.display_name ?? product.productName ?? "");
      const price = product.price as { amount?: unknown } | null | undefined;
      const attributes = (product.attributes ?? {}) as { sizes?: unknown };
      const image = product.image_url ?? product.productUrl ?? imageByName[name];
      const category = String(product.category ?? (isObject(product.attributes) ? product.attributes.subcategory : "") ?? "");
      return {
        number: index + 1,
        name,
        price: typeof price?.amount === "number" ? price.amount : null,
        imageUrl: typeof image === "string" && image ? image : null,
        sizes: Array.isArray(attributes.sizes) ? attributes.sizes.map(String) : [],
        wearable: roleOf(category) !== "accessory",
      };
    })
    .filter((card) => card.name);
};

/** A product from a reply or a try-on, or a piece of a curated look. */
export const pieceFrom = (product: unknown, cards: KioskCard[] = []): KioskPiece | null => {
  if (!isObject(product)) return null;
  const name = String(product.display_name ?? product.name ?? "");
  const card = cards.find((item) => item.name === name);
  const image = product.image_url ?? card?.imageUrl;
  if (!name || typeof image !== "string" || !image) return null;
  const attributes = isObject(product.attributes) ? product.attributes : {};
  const category = String(product.category ?? attributes.subcategory ?? "");
  const price = isObject(product.price) ? product.price.amount : product.price;
  return {
    key: String(product.product_id ?? name),
    name,
    imageUrl: image,
    price: typeof price === "number" ? price : (card?.price ?? null),
    category,
    role: product.role === "top" || product.role === "bottom" || product.role === "dress" ? product.role : roleOf(category),
    number: card?.number ?? null,
  };
};

/** "the Navy Blouse with the White Skirt": how the agent names a look aloud and to the assistant. */
export const lookName = (look: KioskLook): string => look.worn.map((piece) => piece.name).join(" with the ");

const piecesFrom = (items: unknown, cards: KioskCard[]): KioskPiece[] =>
  Array.isArray(items) ? items.map((item) => pieceFrom(item, cards)).filter((piece): piece is KioskPiece => !!piece) : [];

/** A dress alone, or the first top and bottom together; anything else worn is dropped. */
const wearable = (pieces: KioskPiece[]): KioskPiece[] => {
  const garments = pieces.filter((piece) => piece.role !== "accessory");
  const top = garments.find((piece) => piece.role === "top");
  const bottom = garments.find((piece) => piece.role === "bottom");
  return top && bottom ? [top, bottom] : garments.slice(0, 1);
};

const numbered = (looks: Omit<KioskLook, "number">[]): KioskLook[] =>
  looks.map((look, index) => ({ ...look, number: look.worn[0]?.number ?? index + 1 }));

/** Every garment in a reply as a look of its own, styled with the reply's accessories. */
export const looksFromProducts = (products: unknown, cards: KioskCard[]): KioskLook[] => {
  const pieces = piecesFrom(products, cards);
  const accessories = pieces.filter((piece) => piece.role === "accessory");
  return numbered(
    pieces
      .filter((piece) => piece.role !== "accessory")
      .map((piece) => ({ key: piece.key, worn: [piece], accessories }))
  );
};

/** Looks as the assistant (try_on) or the curated file sends them: {garments, accessories}. */
export const looksFrom = (looks: unknown, cards: KioskCard[]): KioskLook[] =>
  numbered(
    (Array.isArray(looks) ? looks : [])
      .filter(isObject)
      .map((look) => {
        const worn = wearable(piecesFrom(look.garments, cards));
        return {
          key: String(look.key ?? worn.map((piece) => piece.key).join("+")),
          worn,
          accessories: piecesFrom(look.accessories, cards).filter((piece) => piece.role === "accessory"),
        };
      })
      .filter((look) => look.worn.length > 0)
  );

const rackOf = (looks: KioskLook[], source: KioskRack["source"]): KioskRack | null =>
  looks.length ? { looks, index: 0, cycling: looks.length > 1, source } : null;

const step = (rack: KioskRack, delta: number): KioskRack => {
  const count = rack.looks.length;
  return { ...rack, index: (rack.index + delta + count) % count };
};

/** "next", "previous", "hold" (stay on this), "cycle" (keep going) or "stop". */
const controlRack = (rack: KioskRack | null, action: string): KioskRack | null => {
  if (!rack) return null;
  switch (action) {
    case "stop":
      return null;
    case "next":
      return { ...step(rack, 1), cycling: false };
    case "previous":
      return { ...step(rack, -1), cycling: false };
    case "hold":
      return { ...rack, cycling: false };
    case "cycle":
      return { ...rack, cycling: rack.looks.length > 1 };
    default:
      return rack;
  }
};

/**
 * Each look worn with the kept piece in place of its own half: with a skirt kept, every top
 * found goes on above it. Looks with nothing to pair (a dress) are left out; null when none
 * pair, so the shopper has moved on and the looks go on as they are.
 */
export const keepingPiece = (looks: KioskLook[], kept: KioskPiece): KioskLook[] | null => {
  const other = kept.role === "top" ? "bottom" : "top";
  const seen = new Set<string>();
  const paired: KioskLook[] = [];
  for (const look of looks) {
    const partner = look.worn.find((piece) => piece.role === other);
    if (!partner) continue;
    const worn = kept.role === "top" ? [kept, partner] : [partner, kept];
    const key = worn.map((piece) => piece.key).join("+");
    if (seen.has(key)) continue;
    seen.add(key);
    paired.push({ ...look, key, worn, number: partner.number ?? paired.length + 1 });
  }
  return paired.length ? paired : null;
};

/**
 * The rack again with the piece kept and every other half on it worn with it, starting from
 * the look being worn: "keep this skirt" cycles the tops on screen over the skirt at once,
 * without waiting for a new search. Null when the rack has nothing to pair it with.
 */
export const keptOnRack = (rack: KioskRack | null, kept: KioskPiece): KioskRack | null => {
  if (!rack || kept.role === "dress" || kept.role === "accessory") return null;
  const looks = [...rack.looks.slice(rack.index), ...rack.looks.slice(0, rack.index)];
  const paired = keepingPiece(looks, kept);
  return paired && paired.length > 1 ? { looks: paired, index: 0, cycling: true, source: "assistant" } : null;
};

const wardrobeFrom = (wardrobe: unknown): KioskWardrobe | null => {
  if (!isObject(wardrobe)) return null;
  const shelf = (items: unknown) => piecesFrom(items, []).filter((piece) => piece.role !== "accessory");
  const tops = shelf(wardrobe.tops);
  const bottoms = shelf(wardrobe.skirts);
  const dresses = shelf(wardrobe.dresses);
  return tops.length || bottoms.length || dresses.length ? { tops, bottoms, dresses } : null;
};

/**
 * What is worn after touching a piece in the wardrobe: it replaces what it covers and
 * keeps the rest, or comes off if it is one half of what is worn. Null leaves things as they are.
 */
export const withPiece = (worn: KioskPiece[], piece: KioskPiece): KioskPiece[] | null => {
  if (worn.some((item) => item.key === piece.key)) {
    return worn.length > 1 ? worn.filter((item) => item.key !== piece.key) : null;
  }
  if (piece.role === "dress" || piece.role === "accessory") return [piece];
  const top = piece.role === "top" ? piece : worn.find((item) => item.role === "top");
  const bottom = piece.role === "bottom" ? piece : worn.find((item) => item.role === "bottom");
  return [top, bottom].filter((item): item is KioskPiece => !!item);
};

/** The assistant's looks, with the kept piece in them when they pair; the keep ends when not. */
/**
 * Tops and skirts found one by one, worn as outfits. A top alone leaves on whatever the
 * shopper wore before, a dress included, so "a white top and a pink skirt" pairs the tops with
 * the skirts found, and tops found alone go on with the skirt being worn (skirts with the top).
 * Dresses, and looks the assistant already paired, are left as they are.
 */
export const pairHalves = (looks: KioskLook[], wearing: KioskLook | null): KioskLook[] => {
  const single = (role: KioskPiece["role"]) =>
    looks.filter((look) => look.worn.length === 1 && look.worn[0].role === role);
  const tops = single("top");
  const bottoms = single("bottom");
  const rest = looks.filter((look) => !tops.includes(look) && !bottoms.includes(look));
  const pair = (top: KioskLook, bottom: KioskLook, number: number): KioskLook => ({
    key: `${top.worn[0].key}+${bottom.worn[0].key}`,
    number,
    worn: [top.worn[0], bottom.worn[0]],
    accessories: top.accessories.length ? top.accessories : bottom.accessories,
  });
  let paired: KioskLook[];
  if (tops.length && bottoms.length) {
    const count = Math.max(tops.length, bottoms.length);
    paired = Array.from({ length: count }, (_, i) => pair(tops[i % tops.length], bottoms[i % bottoms.length], i + 1));
  } else {
    const otherHalf = (role: KioskPiece["role"]) => wearing?.worn.find((piece) => piece.role === role);
    const bottom = otherHalf("bottom");
    const top = otherHalf("top");
    const halfLook = (piece: KioskPiece): KioskLook => ({ key: piece.key, number: 0, worn: [piece], accessories: [] });
    if (tops.length && bottom) paired = tops.map((look) => pair(look, halfLook(bottom), look.number));
    else if (bottoms.length && top) paired = bottoms.map((look) => pair(halfLook(top), look, look.number));
    else return looks;
  }
  return [...paired, ...rest];
};

const assistantLooks = (screen: KioskScreen, looks: KioskLook[]): Pick<KioskScreen, "rack" | "kept" | "mirrorClosed"> => {
  const kept = screen.kept ? keepingPiece(looks, screen.kept) : null;
  const rack = kept ?? pairHalves(looks, currentLook(screen));
  return { rack: rackOf(rack, "assistant"), kept: kept ? screen.kept : null, mirrorClosed: false };
};

const sameWorn = (a: KioskLook, b: KioskLook) =>
  a.worn.length === b.worn.length && a.worn.every((piece, index) => piece.key === b.worn[index].key);

export const applyMessage = (screen: KioskScreen, message: Message): KioskScreen => {
  switch (message.kind) {
    case "state": {
      const state = String(message.state);
      return AGENT_STATES.has(state) ? { ...screen, state: state as KioskState } : screen;
    }
    case "heard":
      // Speech the kiosk ignored, such as a conversation nearby, is not shown.
      return message.accepted
        ? { ...screen, heard: String(message.text ?? ""), spoken: null, progress: null }
        : screen;
    case "progress":
      return { ...screen, progress: String(message.label ?? "") };
    case "reply": {
      const cards = cardsFrom(message.products, message.images);
      const next: KioskScreen = {
        ...screen,
        spoken: String(message.spoken ?? ""),
        progress: null,
        cards: cards.length ? cards : screen.cards,
        cartVersion: screen.cartVersion + 1,
      };
      if (!cards.length) return next;
      // Clothing found goes on; shoes, bags and jewelry alone restyle the looks on screen
      // and take the bottom of the screen, since they are what the shopper asked for last.
      const looks = looksFromProducts(message.products, cards);
      if (looks.length) return { ...next, found: [], ...assistantLooks(screen, looks) };
      const accessories = piecesFrom(message.products, cards).filter((piece) => piece.role === "accessory");
      if (!accessories.length) return next;
      if (!screen.rack) return { ...next, found: accessories };
      return {
        ...next,
        found: accessories,
        rack: { ...screen.rack, looks: screen.rack.looks.map((look) => ({ ...look, accessories })) },
      };
    }
    case "shopper": {
      const cartId = message.cart_id ? String(message.cart_id) : null;
      if (cartId === screen.cartId) return screen;
      // A new shopper: nothing of the last one stays on screen, and the curated looks return.
      return {
        ...initialScreen,
        state: screen.state,
        cartId,
        cartVersion: screen.cartVersion + 1,
        curated: screen.curated,
        wardrobe: screen.wardrobe,
        rack: rackOf(screen.curated, "curated"),
      };
    }
    case "curated": {
      const curated = looksFrom(message.looks, []);
      const showNow = !screen.rack && !screen.mirrorClosed;
      return {
        ...screen,
        curated,
        wardrobe: wardrobeFrom(message.wardrobe),
        rack: showNow ? rackOf(curated, "curated") : screen.rack,
      };
    }
    case "wear_piece": {
      // Touched in the wardrobe: {piece}, a KioskPiece from screen.wardrobe.
      if (!isObject(message.piece)) return screen;
      const worn = withPiece(currentLook(screen)?.worn ?? [], message.piece as unknown as KioskPiece);
      if (!worn) return screen;
      const look = { key: worn.map((piece) => piece.key).join("+"), number: 1, worn, accessories: [] };
      return {
        ...screen,
        mirrorClosed: false,
        kept: null,
        found: [],
        rack: { looks: [look], index: 0, cycling: false, source: "wardrobe" },
      };
    }
    case "try_on": {
      // The assistant's choice: {looks: [{garments, accessories}]}, or {garments} one per look.
      let looks = Array.isArray(message.looks)
        ? looksFrom(message.looks, screen.cards)
        : looksFrom(
            (Array.isArray(message.garments) ? message.garments : []).map((garment) => ({ garments: [garment] })),
            screen.cards
          );
      if (!looks.length) return screen;
      if (screen.kept) return { ...screen, found: [], ...assistantLooks(screen, looks) };
      // "Try the ruffled skirt, then all the tops": a skirt (or top) alone, with the other
      // halves on screen, is kept on while they cycle over it.
      const alone = looks.length === 1 && looks[0].worn.length === 1 ? looks[0].worn[0] : null;
      const kept = alone ? keptOnRack(screen.rack, alone) : null;
      if (alone && kept) return { ...screen, mirrorClosed: false, found: [], kept: alone, rack: kept };
      looks = pairHalves(looks, currentLook(screen));
      // One look already on the rack ("stay on the polka-dot one") is a jump to it and a
      // hold; replacing the rack would take the others away.
      const onRack = looks.length === 1 ? (screen.rack?.looks.findIndex((look) => sameWorn(look, looks[0])) ?? -1) : -1;
      if (screen.rack && onRack >= 0) {
        return { ...screen, mirrorClosed: false, rack: { ...screen.rack, index: onRack, cycling: false } };
      }
      return { ...screen, mirrorClosed: false, found: [], rack: rackOf(looks, "assistant") };
    }
    case "keep": {
      // {role: "top" | "bottom"} keeps that piece of the look on; {role: null} lets it go.
      const piece = currentLook(screen)?.worn.find((item) => item.role === message.role) ?? null;
      const rack = piece ? keptOnRack(screen.rack, piece) : null;
      return { ...screen, kept: piece, rack: rack ?? screen.rack };
    }
    case "try_on_control": {
      const action = String(message.action);
      return {
        ...screen,
        rack: controlRack(screen.rack, action),
        mirrorClosed: screen.mirrorClosed || action === "stop",
        kept: action === "stop" ? null : screen.kept,
      };
    }
    case "try_on_tick": {
      const rack = screen.rack;
      return rack?.cycling ? { ...screen, rack: step(rack, 1) } : screen;
    }
    default:
      return screen;
  }
};

/** The look being worn, if the mirror is open. */
export const currentLook = (screen: KioskScreen): KioskLook | null =>
  screen.rack ? (screen.rack.looks[screen.rack.index] ?? null) : null;

export const formatPrice = (amount: number): string =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);

/** "Sizes 2 to 12" from ["2", "4", ..., "12"], or the list when it is short or not numeric. */
export const sizeRange = (sizes: string[]): string => {
  const real = sizes.filter((size) => size.toLowerCase() !== "onesize");
  if (!real.length) return "";
  if (real.length <= 3) return `Sizes ${real.join(", ")}`;
  return `Sizes ${real[0]} to ${real[real.length - 1]}`;
};

// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * What the kiosk screen shows, driven by the voice agent's messages
 * (voice_kiosk/agent/kiosk.py documents them).
 */

export type KioskState = "offline" | "connecting" | "idle" | "listening" | "thinking" | "speaking";

export interface KioskCard {
  number: number;
  name: string;
  price: number | null;
  imageUrl: string | null;
  sizes: string[];
}

/** A garment on the try-on rack, with the number of its card when it is on screen. */
export interface KioskGarment {
  key: string;
  name: string;
  imageUrl: string;
  number: number | null;
}

export interface KioskTryOn {
  garments: KioskGarment[];
  /** The garment being worn. */
  index: number;
  /** Changing garment every few seconds: on by default with several, off after "stay on this". */
  cycling: boolean;
}

export interface KioskScreen {
  state: KioskState;
  /** What the shopper said, once the kiosk has accepted it. */
  heard: string | null;
  progress: string | null;
  /** What the kiosk said aloud. */
  spoken: string | null;
  cards: KioskCard[];
  cartId: string | null;
  /** Bumped after every reply, since any reply may have changed the cart. */
  cartVersion: number;
  tryOn: KioskTryOn | null;
}

export const initialScreen: KioskScreen = {
  state: "offline",
  heard: null,
  progress: null,
  spoken: null,
  cards: [],
  cartId: null,
  cartVersion: 0,
  tryOn: null,
};

type Message = Record<string, unknown>;

const AGENT_STATES = new Set(["idle", "listening", "thinking", "speaking"]);

export const cardsFrom = (products: unknown, images: unknown): KioskCard[] => {
  if (!Array.isArray(products)) return [];
  const imageByName = (images && typeof images === "object" ? images : {}) as Record<string, unknown>;
  return products
    .filter((product): product is Message => !!product && typeof product === "object")
    .map((product, index) => {
      const name = String(product.display_name ?? product.productName ?? "");
      const price = product.price as { amount?: unknown } | null | undefined;
      const attributes = (product.attributes ?? {}) as { sizes?: unknown };
      const image = product.image_url ?? product.productUrl ?? imageByName[name];
      return {
        number: index + 1,
        name,
        price: typeof price?.amount === "number" ? price.amount : null,
        imageUrl: typeof image === "string" && image ? image : null,
        sizes: Array.isArray(attributes.sizes) ? attributes.sizes.map(String) : [],
      };
    })
    .filter((card) => card.name);
};

export const garmentsFrom = (garments: unknown, cards: KioskCard[]): KioskGarment[] => {
  if (!Array.isArray(garments)) return [];
  return garments
    .filter((garment): garment is Message => !!garment && typeof garment === "object")
    .map((garment) => {
      const name = String(garment.display_name ?? "");
      return {
        key: String(garment.product_id ?? name),
        name,
        imageUrl: typeof garment.image_url === "string" ? garment.image_url : "",
        number: cards.find((card) => card.name === name)?.number ?? null,
      };
    })
    .filter((garment) => garment.name && garment.imageUrl);
};

const step = (tryOn: KioskTryOn, delta: number): KioskTryOn => {
  const count = tryOn.garments.length;
  return { ...tryOn, index: (tryOn.index + delta + count) % count };
};

/** "next", "previous", "hold" (stay on this), "cycle" (keep going) or "stop". */
const controlTryOn = (tryOn: KioskTryOn | null, action: string): KioskTryOn | null => {
  if (!tryOn) return null;
  switch (action) {
    case "stop":
      return null;
    case "next":
      return { ...step(tryOn, 1), cycling: false };
    case "previous":
      return { ...step(tryOn, -1), cycling: false };
    case "hold":
      return { ...tryOn, cycling: false };
    case "cycle":
      return { ...tryOn, cycling: tryOn.garments.length > 1 };
    default:
      return tryOn;
  }
};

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
      return {
        ...screen,
        spoken: String(message.spoken ?? ""),
        progress: null,
        cards: cards.length ? cards : screen.cards,
        cartVersion: screen.cartVersion + 1,
      };
    }
    case "shopper": {
      const cartId = message.cart_id ? String(message.cart_id) : null;
      if (cartId === screen.cartId) return screen;
      // A new shopper: nothing of the last one stays on screen.
      return { ...initialScreen, state: screen.state, cartId, cartVersion: screen.cartVersion + 1 };
    }
    case "try_on": {
      const garments = garmentsFrom(message.garments, screen.cards);
      if (!garments.length) return screen;
      // One garment already on the rack ("stay on the polka-dot one") is a jump to it and a
      // hold; replacing the rack would take the others away.
      const onRack = garments.length === 1 ? (screen.tryOn?.garments.findIndex((g) => g.key === garments[0].key) ?? -1) : -1;
      if (screen.tryOn && onRack >= 0) return { ...screen, tryOn: { ...screen.tryOn, index: onRack, cycling: false } };
      return { ...screen, tryOn: { garments, index: 0, cycling: garments.length > 1 } };
    }
    case "try_on_control":
      return { ...screen, tryOn: controlTryOn(screen.tryOn, String(message.action)) };
    case "try_on_tick": {
      const tryOn = screen.tryOn;
      return tryOn?.cycling ? { ...screen, tryOn: step(tryOn, 1) } : screen;
    }
    default:
      return screen;
  }
};

export const formatPrice = (amount: number): string =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(amount);

/** "Sizes 2 to 12" from ["2", "4", ..., "12"], or the list when it is short or not numeric. */
export const sizeRange = (sizes: string[]): string => {
  const real = sizes.filter((size) => size.toLowerCase() !== "onesize");
  if (!real.length) return "";
  if (real.length <= 3) return `Sizes ${real.join(", ")}`;
  return `Sizes ${real[0]} to ${real[real.length - 1]}`;
};

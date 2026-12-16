// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * The in-store voice kiosk, at /voice: a mirror first. The shopper sees themselves wearing
 * one look after another, with a wardrobe of tops, skirts and dresses beside the mirror to
 * put outfits together by touch, and talks while holding the talk button. The assistant's
 * looks run along the bottom. Everything is read from a step away, and looks are numbered so the shopper can
 * say "number two". With the mirror closed, the assistant's products show as cards.
 */

import React, { useEffect, useState } from "react";

import { fetchCart } from "../../api/cart";
import type { CartSnapshot } from "../../types";
import { KIOSK } from "./config";
import KioskGpu from "./KioskGpu";
import KioskTalk, { invitation } from "./KioskTalk";
import KioskTryOn from "./KioskTryOn";
import KioskStrip, { KioskFoundStrip } from "./KioskStrip";
import KioskWardrobe from "./KioskWardrobe";
import {
  currentLook,
  formatPrice,
  sizeRange,
  type KioskCard,
  type KioskPiece,
  type KioskRack,
  type KioskScreen,
  type KioskState,
} from "./screen";
import { useKioskAgent } from "./useKioskAgent";
import "./kiosk.css";

const STATE_LABEL: Record<KioskState, string> = {
  offline: "Reconnecting",
  connecting: "Connecting",
  idle: "",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking",
};

const Card: React.FC<{ card: KioskCard }> = ({ card }) => (
  <article className="kiosk-card">
    <span className="kiosk-card__number" aria-label={`Number ${card.number}`}>
      {card.number}
    </span>
    {card.imageUrl && <img className="kiosk-card__image" src={card.imageUrl} alt="" />}
    <div className="kiosk-card__body">
      <h2 className="kiosk-card__name">{card.name}</h2>
      <p className="kiosk-card__meta">
        {card.price !== null && <span className="kiosk-card__price">{formatPrice(card.price)}</span>}
        {sizeRange(card.sizes) && <span>{sizeRange(card.sizes)}</span>}
      </p>
      <p className={`kiosk-card__try-on${card.wearable ? "" : " kiosk-card__try-on--no"}`}>
        {card.wearable ? "Can be tried on" : "Shown only: can't be tried on"}
      </p>
    </div>
  </article>
);

const useCart = (cartId: string | null, version: number): CartSnapshot | null => {
  const [cart, setCart] = useState<CartSnapshot | null>(null);
  useEffect(() => {
    setCart(null);
    if (!cartId) return;
    const abort = new AbortController();
    fetchCart(cartId, abort.signal)
      .then(setCart)
      .catch(() => undefined);
    return () => abort.abort();
  }, [cartId, version]);
  return cart;
};

const Bag: React.FC<{ cart: CartSnapshot | null }> = ({ cart }) => {
  const count = cart?.lines.reduce((total, line) => total + line.quantity, 0) ?? 0;
  if (!cart || !count) return <div className="kiosk-bag kiosk-bag--empty">Your bag is empty</div>;
  return (
    <div className="kiosk-bag">
      <span className="kiosk-bag__title">
        Your bag · {count} {count === 1 ? "item" : "items"}
        {cart.subtotal !== null && ` · ${formatPrice(cart.subtotal)}`}
      </span>
      <ul className="kiosk-bag__lines">
        {cart.lines.map((line) => (
          <li key={line.cart_line_id}>
            {line.quantity > 1 && `${line.quantity} × `}
            {line.display_name}
            {line.size && line.size.toLowerCase() !== "onesize" && `, size ${line.size}`}
          </li>
        ))}
      </ul>
    </div>
  );
};

const Captions: React.FC<{ screen: KioskScreen; hint: string | null }> = ({ screen, hint }) => (
  <div className="kiosk-captions" aria-live="polite">
    <span className="kiosk-captions__state">{screen.progress || STATE_LABEL[screen.state] || invitation()}</span>
    {screen.heard && <p className="kiosk-captions__heard">“{screen.heard}”</p>}
    {screen.spoken && <p className="kiosk-captions__spoken">{screen.spoken}</p>}
    {!screen.heard && hint && screen.state === "idle" && <p className="kiosk-captions__hint">{hint}</p>}
  </div>
);

/** What the shopper can say about the mirror right now. */
const mirrorHint = (rack: KioskRack, kept: KioskPiece | null, wardrobe: boolean): string => {
  if (wardrobe && rack.source === "curated") return "Touch a top and a skirt on the right, or say “try a black dress”";
  if (rack.source === "wardrobe") {
    return (rack.looks[rack.index]?.worn.length ?? 0) > 1
      ? "“Add this outfit in size 6”, “show me more tops like this”"
      : "“Add this to my bag in size 6”, “show me more like this”";
  }
  const twoPiece = (rack.looks[rack.index]?.worn.length ?? 0) > 1;
  if (kept) return `“Next”, “add this outfit”, “let go of the ${kept.role === "top" ? "top" : "skirt"}”`;
  if (twoPiece && !rack.cycling) return "“Keep this skirt”, “keep this top”, “add this outfit in size 6”";
  if (rack.looks.length < 2) return "“Add this to my bag”, “show me something else”, “stop trying on”";
  return rack.cycling
    ? "“Stay on this”, “next”, “try a cream sweater with a black skirt”"
    : "“Next”, “previous”, “keep this skirt”, “add this outfit in size 6”";
};

const KioskPage: React.FC = () => {
  const { screen, started, start, error, audioRef, advanceTryOn, wearPiece, talk } = useKioskAgent();
  const cart = useCart(screen.cartId, screen.cartVersion);
  const welcoming = !screen.cards.length && !screen.heard;
  // The camera opens only after the operator's click allows it.
  const rack = started ? screen.rack : null;
  const strip = rack?.source === "assistant" && rack.looks.length > 1;

  return (
    <div className={`kiosk kiosk--${screen.state}${rack ? " kiosk--mirror" : ""}`}>
      <audio ref={audioRef} autoPlay />
      <header className="kiosk__header">
        <span className="kiosk__brand">Shopping Assistant</span>
        <KioskGpu />
        <Bag cart={cart} />
      </header>

      {rack ? (
        <div className={`kiosk__dressing${screen.wardrobe ? " kiosk__dressing--wardrobe" : ""}`}>
          <main className="kiosk__main kiosk__main--mirror">
            <KioskTryOn rack={rack} onCycle={advanceTryOn}>
              {screen.kept && (
                <div className="kiosk-mirror__kept">
                  <img src={screen.kept.imageUrl} alt="" />
                  <span>Keeping the {screen.kept.name}</span>
                </div>
              )}
            </KioskTryOn>
          </main>
          {/* Under the mirror, never over it: the shopper has to see themselves. */}
          <div className="kiosk-mirror__bar">
            <Captions screen={screen} hint={mirrorHint(rack, screen.kept, Boolean(screen.wardrobe))} />
            <KioskTalk {...talk} />
          </div>
          {screen.found.length > 0 ? (
            <KioskFoundStrip pieces={screen.found} />
          ) : (
            (strip || !screen.wardrobe) && <KioskStrip rack={rack} />
          )}
          {screen.wardrobe && <KioskWardrobe wardrobe={screen.wardrobe} look={currentLook(screen)} onWear={wearPiece} />}
        </div>
      ) : (
        <>
          <main className="kiosk__main">
            {welcoming ? (
              <section className="kiosk-welcome">
                <p className="kiosk-welcome__invite">{invitation()} to begin</p>
                <ul className="kiosk-welcome__examples">
                  {KIOSK.examples.map((example) => (
                    <li key={example}>“{example}”</li>
                  ))}
                </ul>
              </section>
            ) : (
              <section className="kiosk-cards" aria-live="polite">
                {screen.cards.map((card) => (
                  <Card key={`${card.number}-${card.name}`} card={card} />
                ))}
              </section>
            )}
          </main>
          <footer className="kiosk__footer">
            <div className="kiosk-orb" aria-hidden="true" />
            <Captions screen={screen} hint={welcoming ? null : `${invitation()}, then say a number, such as “number two”.`} />
            <KioskTalk {...talk} />
          </footer>
        </>
      )}

      {error && <div className="kiosk__error">{error}</div>}
      {!started && (
        <button type="button" className="kiosk__start" onClick={start}>
          Start kiosk
          <small>Allows the microphone, the camera and the kiosk's voice</small>
        </button>
      )}
    </div>
  );
};

export default KioskPage;

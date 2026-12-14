// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * The in-store voice kiosk, at /voice: no keyboard or touch, so everything on screen is
 * there to be read from a step away. Products are numbered so the shopper can say
 * "number two" instead of describing one.
 */

import React, { useEffect, useState } from "react";

import { fetchCart } from "../../api/cart";
import type { CartSnapshot } from "../../types";
import { KIOSK } from "./config";
import KioskTalk, { invitation } from "./KioskTalk";
import KioskTryOn from "./KioskTryOn";
import { formatPrice, sizeRange, type KioskCard, type KioskState } from "./screen";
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

const KioskPage: React.FC = () => {
  const { screen, started, start, error, audioRef, advanceTryOn, talk } = useKioskAgent();
  const cart = useCart(screen.cartId, screen.cartVersion);
  const welcoming = !screen.cards.length && !screen.heard;

  return (
    <div className={`kiosk kiosk--${screen.state}`}>
      <audio ref={audioRef} autoPlay />
      <header className="kiosk__header">
        <span className="kiosk__brand">Shopping Assistant</span>
        <Bag cart={cart} />
      </header>

      <main className="kiosk__main">
        {screen.tryOn ? (
          <KioskTryOn tryOn={screen.tryOn} onCycle={advanceTryOn} />
        ) : welcoming ? (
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
        <div className="kiosk-captions" aria-live="polite">
          <span className="kiosk-captions__state">{screen.progress || STATE_LABEL[screen.state] || invitation()}</span>
          {screen.heard && <p className="kiosk-captions__heard">“{screen.heard}”</p>}
          {screen.spoken && <p className="kiosk-captions__spoken">{screen.spoken}</p>}
          {!screen.heard && !welcoming && screen.state === "idle" && (
            <p className="kiosk-captions__hint">{invitation()}, then say a number, such as “number two”.</p>
          )}
        </div>
        <KioskTalk {...talk} />
      </footer>

      {error && <div className="kiosk__error">{error}</div>}
      {!started && (
        <button type="button" className="kiosk__start" onClick={start}>
          Start kiosk
          <small>Allows the microphone and the kiosk's voice</small>
        </button>
      )}
    </div>
  );
};

export default KioskPage;

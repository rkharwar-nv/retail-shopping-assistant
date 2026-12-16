// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * The strip along the bottom: the look being worn, opened up to show each piece with its
 * price and what to style it with, then the other looks as numbered thumbnails. It follows
 * the mirror as it cycles; nothing here is touched.
 */

import React, { useEffect, useRef } from "react";

import { formatPrice, type KioskLook, type KioskPiece, type KioskRack } from "./screen";

const Piece: React.FC<{ piece: KioskPiece; numbered?: boolean }> = ({ piece, numbered = false }) => (
  <li className={`kiosk-strip__piece kiosk-strip__piece--${piece.role}`}>
    <img src={piece.imageUrl} alt="" />
    <span className="kiosk-strip__piece-name">
      {numbered && piece.number !== null && `${piece.number} · `}
      {piece.name}
    </span>
    {piece.price !== null && <span className="kiosk-strip__price">{formatPrice(piece.price)}</span>}
  </li>
);

const Look: React.FC<{ look: KioskLook; current: boolean }> = ({ look, current }) => (
  <li className={`kiosk-strip__look${current ? " is-current" : ""}`} aria-current={current}>
    <span className="kiosk-card__number" aria-label={`Number ${look.number}`}>
      {look.number}
    </span>
    {current ? (
      <ul className="kiosk-strip__pieces">
        {look.worn.map((piece) => (
          <Piece key={piece.key} piece={piece} />
        ))}
        {look.accessories.length > 0 && (
          <li className="kiosk-strip__styling">
            <span className="kiosk-strip__styling-label">Style it with · shown, not tried on</span>
            <ul className="kiosk-strip__styling-pieces">
              {look.accessories.map((piece) => (
                <Piece key={piece.key} piece={piece} />
              ))}
            </ul>
          </li>
        )}
      </ul>
    ) : (
      <div className="kiosk-strip__thumb">
        {look.worn.map((piece) => (
          <img key={piece.key} src={piece.imageUrl} alt="" />
        ))}
      </div>
    )}
  </li>
);

const KioskStrip: React.FC<{ rack: KioskRack }> = ({ rack }) => {
  const listRef = useRef<HTMLOListElement | null>(null);

  useEffect(() => {
    const current = listRef.current?.querySelector(".is-current");
    current?.scrollIntoView?.({ behavior: "smooth", inline: "start", block: "nearest" });
  }, [rack.index, rack.looks]);

  return (
    <nav className="kiosk-strip" aria-label="Looks">
      <ol className="kiosk-strip__looks" ref={listRef}>
        {rack.looks.map((look, index) => (
          <Look key={look.key} look={look} current={index === rack.index} />
        ))}
      </ol>
    </nav>
  );
};

/** The last search when it found shoes or bags, not clothing: numbered, so "tell me about number 2" works. */
export const KioskFoundStrip: React.FC<{ pieces: KioskPiece[] }> = ({ pieces }) => (
  <nav className="kiosk-strip" aria-label="Found">
    <ol className="kiosk-strip__looks">
      <li className="kiosk-strip__look is-current">
        <ul className="kiosk-strip__pieces">
          <li className="kiosk-strip__styling">
            <span className="kiosk-strip__styling-label">Found for you · shown, not tried on</span>
            <ul className="kiosk-strip__styling-pieces">
              {pieces.map((piece) => (
                <Piece key={piece.key} piece={piece} numbered />
              ))}
            </ul>
          </li>
        </ul>
      </li>
    </ol>
  </nav>
);

export default KioskStrip;

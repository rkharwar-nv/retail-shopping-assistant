// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * The wardrobe beside the mirror: what is on, then a few tops, skirts and dresses hung
 * light to dark. Touching a piece puts it on (screen.ts, withPiece); what is worn is marked,
 * so the shopper sees the outfit both in the mirror and on the rail.
 */

import React from "react";

import { formatPrice, type KioskLook, type KioskPiece, type KioskWardrobe } from "./screen";

const SHELVES: { name: string; pick: (wardrobe: KioskWardrobe) => KioskPiece[] }[] = [
  { name: "Tops", pick: (wardrobe) => wardrobe.tops },
  { name: "Skirts", pick: (wardrobe) => wardrobe.bottoms },
  { name: "Dresses", pick: (wardrobe) => wardrobe.dresses },
];

interface KioskWardrobeProps {
  wardrobe: KioskWardrobe;
  look: KioskLook | null;
  onWear: (piece: KioskPiece) => void;
}

const KioskWardrobe: React.FC<KioskWardrobeProps> = ({ wardrobe, look, onWear }) => {
  const worn = look?.worn ?? [];
  const isWorn = (piece: KioskPiece) => worn.some((item) => item.key === piece.key);
  const total = worn.reduce<number | null>((sum, piece) => (sum === null || piece.price === null ? null : sum + piece.price), 0);

  return (
    <aside className="kiosk-wardrobe" aria-label="Wardrobe">
      <section className="kiosk-wardrobe__outfit" aria-live="polite">
        <span className="kiosk-wardrobe__label">On you</span>
        {worn.length ? (
          <>
            <ul className="kiosk-wardrobe__worn">
              {worn.map((piece) => (
                <li key={piece.key}>
                  <img src={piece.imageUrl} alt="" />
                  <span>{piece.name}</span>
                </li>
              ))}
            </ul>
            {total !== null && total > 0 && <span className="kiosk-wardrobe__total">{formatPrice(total)}</span>}
          </>
        ) : (
          <p className="kiosk-wardrobe__empty">Touch a top and a skirt, or a dress</p>
        )}
      </section>

      {SHELVES.map(({ name, pick }) => {
        const pieces = pick(wardrobe);
        if (!pieces.length) return null;
        return (
          <section key={name} className="kiosk-wardrobe__shelf">
            <h2 className="kiosk-wardrobe__label">{name}</h2>
            <ul className="kiosk-wardrobe__pieces">
              {pieces.map((piece) => (
                <li key={piece.key}>
                  <button
                    type="button"
                    className={`kiosk-wardrobe__piece${isWorn(piece) ? " is-worn" : ""}`}
                    aria-pressed={isWorn(piece)}
                    // Never focused, or the talk key (Space) would press it too.
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => onWear(piece)}
                  >
                    <img src={piece.imageUrl} alt="" />
                    <span className="kiosk-wardrobe__name">{piece.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        );
      })}

      {look && look.accessories.length > 0 && (
        <section className="kiosk-wardrobe__styling">
          <h2 className="kiosk-wardrobe__label">Style it with · shown, not tried on</h2>
          <ul className="kiosk-wardrobe__accessories">
            {look.accessories.map((piece) => (
              <li key={piece.key}>
                <img src={piece.imageUrl} alt="" />
                <span>{piece.name}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
};

export default KioskWardrobe;

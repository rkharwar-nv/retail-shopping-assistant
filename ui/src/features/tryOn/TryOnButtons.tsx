// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Try-on entry points for a reply's product cards. Both render nothing unless
 * the try-on server is up and the products include something WearAct can dress.
 */

import React, { useMemo, useState } from "react";
import { ProductSummary } from "../../types";
import { garmentRack, isTryOnGarment } from "./garments";
import TryOnPanel from "./TryOnPanel";
import { useTryOnAvailable } from "./useTryOnAvailable";
import "./tryOn.css";

interface TryOnCardButtonProps {
  product: ProductSummary;
  /** The reply's products, to cycle through after this one. */
  products: ProductSummary[];
}

/** A small "Try on" button for one product card. */
export const TryOnCardButton: React.FC<TryOnCardButtonProps> = ({ product, products }) => {
  const available = useTryOnAvailable();
  const [open, setOpen] = useState(false);
  const rack = useMemo(() => garmentRack(products, product), [products, product]);

  if (!available || !isTryOnGarment(product)) return null;

  return (
    <>
      <button
        type="button"
        className="try-on-card-button"
        onClick={() => setOpen(true)}
        aria-label={`Try on ${product.productName}`}
      >
        Try on
      </button>
      {open && <TryOnPanel rack={rack} onClose={() => setOpen(false)} />}
    </>
  );
};

interface TryOnAllButtonProps {
  products: ProductSummary[];
}

/** "Try on all": every garment in the reply, to step through or cycle. */
export const TryOnAllButton: React.FC<TryOnAllButtonProps> = ({ products }) => {
  const available = useTryOnAvailable();
  const [open, setOpen] = useState(false);
  const rack = useMemo(() => garmentRack(products, null), [products]);

  if (!available || rack.length === 0) return null;

  return (
    <>
      <button type="button" className="try-on-all-button" onClick={() => setOpen(true)}>
        {rack.length === 1 ? "Try it on" : `Try on all (${rack.length})`}
      </button>
      {open && <TryOnPanel rack={rack} onClose={() => setOpen(false)} cycle />}
    </>
  );
};

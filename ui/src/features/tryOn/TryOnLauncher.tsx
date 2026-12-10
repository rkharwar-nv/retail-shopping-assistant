// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * The "Try on live" entry point. Renders nothing unless the try-on server is
 * up and the selected product is something WearAct can dress.
 */

import React, { useMemo, useState } from "react";
import { ProductSummary } from "../../types";
import { garmentRack, isTryOnGarment } from "./garments";
import TryOnPanel from "./TryOnPanel";
import { useTryOnAvailable } from "./useTryOnAvailable";
import "./tryOn.css";

interface TryOnLauncherProps {
  selectedProduct: ProductSummary | null;
  products: ProductSummary[];
}

const TryOnLauncher: React.FC<TryOnLauncherProps> = ({ selectedProduct, products }) => {
  const available = useTryOnAvailable();
  const [open, setOpen] = useState(false);
  const rack = useMemo(() => garmentRack(products, selectedProduct), [products, selectedProduct]);

  if (!available || !isTryOnGarment(selectedProduct)) return null;

  return (
    <>
      <button type="button" className="try-on-launcher" onClick={() => setOpen(true)}>
        Try on live
      </button>
      {open && <TryOnPanel rack={rack} onClose={() => setOpen(false)} />}
    </>
  );
};

export default TryOnLauncher;

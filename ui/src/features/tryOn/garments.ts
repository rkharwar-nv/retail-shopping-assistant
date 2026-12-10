// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Which products can be tried on, and how a product becomes a garment request.
 */

import { ProductSummary } from "../../types";
import { TRY_ON } from "./config";

export interface Garment {
  key: string;
  name: string;
  imageUrl: string;
}

export const isTryOnGarment = (product: ProductSummary | null | undefined): boolean =>
  Boolean(
    product?.productUrl &&
      (TRY_ON.categories as readonly string[]).includes((product.category || "").toLowerCase())
  );

const toGarment = (product: ProductSummary): Garment => ({
  key: product.productId || product.productName,
  name: product.productName,
  imageUrl: product.productUrl || "",
});

/** The garments the assistant has shown, starting with the selected one. */
export const garmentRack = (
  products: ProductSummary[],
  selected: ProductSummary | null
): Garment[] => {
  const rack: Garment[] = [];
  const seen = new Set<string>();
  for (const product of [selected, ...products]) {
    if (!product || !isTryOnGarment(product)) continue;
    const garment = toGarment(product);
    if (seen.has(garment.key)) continue;
    seen.add(garment.key);
    rack.push(garment);
  }
  return rack;
};

/** WearAct's prompt form; `[image1]` is the garment image sent with it. */
export const promptFor = (name: string): string => {
  const garment = name.split(/\s+/).filter(Boolean).join(" ") || "garment";
  return (
    `Replace the person's clothing with the ${garment} in [image1], keeping the person's ` +
    "face, hairstyle, movements and background unchanged."
  );
};

/** The product photo as the data URL WearAct expects. */
export const loadGarmentImage = async (imageUrl: string): Promise<string> => {
  const response = await fetch(imageUrl);
  if (!response.ok) throw new Error(`Could not load the product image (${response.status}).`);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Could not read the product image."));
    reader.readAsDataURL(blob);
  });
};

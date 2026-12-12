// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "vitest";
import { ProductSummary } from "../../types";
import { garmentRack, isTryOnGarment, promptFor } from "./garments";

const product = (productName: string, category: string, productUrl = `/images/${productName}.jpg`) =>
  ({ productId: productName, productName, productUrl, category }) as ProductSummary;

const dress = product("Black Satin Lace-Up Dress", "dresses");
const skirt = product("Linen Skirt", "Skirts");
const boots = product("Suede Boots", "boots");

test("Only clothing with a photo can be tried on", () => {
  expect(isTryOnGarment(dress)).toBe(true);
  expect(isTryOnGarment(skirt)).toBe(true);
  expect(isTryOnGarment(product("Navy Blouse", "blouses"))).toBe(true);
  expect(isTryOnGarment(product("Any Top", "apparel"))).toBe(true);
  expect(isTryOnGarment(boots)).toBe(false);
  expect(isTryOnGarment(product("Red Sunglasses", "sunglasses"))).toBe(false);
  expect(isTryOnGarment(product("No Photo Top", "blouses", ""))).toBe(false);
  expect(isTryOnGarment(null)).toBe(false);
});

test("The rack starts with the selected garment and lists each garment once", () => {
  const rack = garmentRack([boots, dress, skirt], skirt);
  expect(rack.map((garment) => garment.name)).toEqual(["Linen Skirt", "Black Satin Lace-Up Dress"]);
  expect(rack[1].imageUrl).toBe("/images/Black Satin Lace-Up Dress.jpg");
});

test("The prompt names the garment and keeps the person", () => {
  const prompt = promptFor("  Black   Satin\nDress ");
  expect(prompt).toContain("the Black Satin Dress in [image1]");
  expect(prompt).toContain("face");
  expect(promptFor(" ")).toContain("the garment in [image1]");
});

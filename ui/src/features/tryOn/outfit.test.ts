// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "vitest";

import { fitInto, OUTFIT_CANVAS, outfitLayout, promptForOutfit, TOP_CROP } from "./outfit";

test("A photo is scaled to fit its box and centred", () => {
  expect(fitInto(1000, 500, { x: 0, y: 0, width: 480, height: 416 })).toEqual({ x: 0, y: 88, width: 480, height: 240 });
  expect(fitInto(500, 1000, { x: 0, y: 416, width: 480, height: 416 })).toEqual({ x: 136, y: 416, width: 208, height: 416 });
});

test("The top's upper part goes in the upper half, the bottom in the lower, never overlapping", () => {
  const { topSource, topPlace, bottomPlace } = outfitLayout({ width: 800, height: 1200 }, { width: 800, height: 1200 });
  expect(topSource).toEqual({ x: 0, y: 0, width: 800, height: 1200 * TOP_CROP });
  expect(topPlace.y + topPlace.height).toBeLessThanOrEqual(OUTFIT_CANVAS.height / 2);
  expect(bottomPlace.y).toBeGreaterThanOrEqual(OUTFIT_CANVAS.height / 2);
  expect(bottomPlace.y + bottomPlace.height).toBeLessThanOrEqual(OUTFIT_CANVAS.height);
});

test("The prompt names both pieces and where each goes", () => {
  const prompt = promptForOutfit("Navy Lace-Up Sweater Blouse", "Crisp Cotton Midi Skirt");
  expect(prompt).toContain("the Navy Lace-Up Sweater Blouse and the Crisp Cotton Midi Skirt in [image1]");
  expect(prompt).toContain("the top above and the bottom below");
});

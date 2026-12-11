// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { listItemSpoken, spokenSummary } from "./spokenSummary";
import { spokenText } from "./spokenText";

const heard = (markdown) => spokenText(spokenSummary(markdown));

const realReply =
  "Assuming you're looking for women's dresses, here are four summer dresses I found:\n\n" +
  "1. **Wavy Embroidered Dress** — $69.99\n" +
  "   - 100% cotton, maxi length, square neckline, floral pattern, long sleeves, A-line silhouette. Sizes 2–12.\n\n" +
  "2. **Ocean Breeze Maxi Dress** — $189.99\n" +
  "   - 100% cotton, maxi length, V-neck, floral pattern, sleeveless, fit-and-flare silhouette. Sizes 4–12.\n\n" +
  "3. **Coral Silk Maxi Dress** — $99.99\n" +
  "   - Silk, maxi length, solid pink, sleeveless, fit-and-flare silhouette. Zip closure. Sizes 2–10.\n\n" +
  "4. **Gazelle Gingham Dress** — $149.99\n" +
  "   - 100% cotton, knee length, blue checked pattern, V-neck, short sleeves. Wrap closure. Sizes 4–10.\n\n" +
  "The first two are long and flowing; the Gazelle is a knee-length cotton option if you prefer something shorter. " +
  "Would you like to see more details on any of these, or check availability in a particular size?";

test("a product list is heard as names and prices, with every other sentence kept", () => {
  expect(heard(realReply)).toBe(
    "Assuming you're looking for women's dresses, here are four summer dresses I found: " +
      "Wavy Embroidered Dress, $69.99; Ocean Breeze Maxi Dress, $189.99; Coral Silk Maxi Dress, $99.99; " +
      "and Gazelle Gingham Dress, $149.99. " +
      "The first two are long and flowing; the Gazelle is a knee-length cotton option if you prefer something shorter. " +
      "Would you like to see more details on any of these, or check availability in a particular size?"
  );
  expect(heard(realReply).length).toBeLessThan(spokenText(realReply).length * 0.6);
});

test("a caveat outside the list is never dropped", () => {
  const reply =
    "I found nothing red under $80.\n\n- **Wavy Embroidered Dress** — $69.99, white\n- **Coral Silk Maxi** — $99.99\n\n" +
    "None are red, and only the first is under $80.";
  expect(heard(reply)).toBe(
    "I found nothing red under $80. Wavy Embroidered Dress, $69.99; and Coral Silk Maxi, $99.99. " +
      "None are red, and only the first is under $80."
  );
});

test("a reply without a list is heard in full", () => {
  const reply = "Added the **Coral Silk Maxi Dress** in size 4 to your cart. Your total is $99.99.";
  expect(heard(reply)).toBe(spokenText(reply));
});

test("list items without bold names fall back to the text before the details", () => {
  expect(listItemSpoken("Leather tote — $120, brown, fits a laptop")).toBe("Leather tote, $120");
  expect(listItemSpoken("**Cashmere Coat** — $1,250.00, camel")).toBe("Cashmere Coat, $1,250.00");
  expect(listItemSpoken("**Wool Coat** — $1250")).toBe("Wool Coat, $1250");
  expect(listItemSpoken("Tell me your size")).toBe("Tell me your size");
  expect(listItemSpoken("**Gift card $50**")).toBe("Gift card $50");
});

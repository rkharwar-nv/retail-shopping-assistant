// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import React from "react";
import { createRoot } from "react-dom/client";

import ProductResultGrid from "../../components/chatbox/ProductResultGrid";
import { resetTryOnAvailable } from "./useTryOnAvailable";

global.IS_REACT_ACT_ENVIRONMENT = true;

const item = (productName, category) => ({
  productId: productName,
  productName,
  productUrl: `/images/${productName}.jpg`,
  category,
});
const dress = item("Black Satin Lace-Up Dress", "dresses");
const blouse = item("Navy Lace Blouse", "blouses");
const boots = item("Suede Boots", "boots");
const sunglasses = item("Red Sunglasses", "sunglasses");

const health = (body) => vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve(body) }));

let container;
let root;

beforeEach(() => {
  resetTryOnAvailable();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  React.act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const renderReply = async (images) => {
  await React.act(async () => {
    root.render(<ProductResultGrid images={images} />);
  });
  await React.act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

const cardButtons = () => [...container.querySelectorAll(".try-on-card-button")];
const allButton = () => container.querySelector(".try-on-all-button");
const panel = () => document.querySelector(".try-on");

test("Only clothing cards in a reply get a try-on button", async () => {
  vi.stubGlobal("fetch", health({ ok: true, runtime_loaded: true }));
  await renderReply([dress, boots, blouse, sunglasses]);

  expect(cardButtons().map((button) => button.getAttribute("aria-label"))).toEqual([
    "Try on Black Satin Lace-Up Dress",
    "Try on Navy Lace Blouse",
  ]);
  expect(allButton().textContent).toBe("Try on all (2)");
});

test("A card's button opens the pop-out on that item, with the reply's clothing to cycle", async () => {
  vi.stubGlobal("fetch", health({ ok: true, runtime_loaded: true }));
  await renderReply([dress, boots, blouse]);

  React.act(() => cardButtons()[1].click());
  expect(panel().querySelector("h2").textContent).toBe("Try on: Navy Lace Blouse");
  const rack = [...panel().querySelectorAll(".try-on__rack-items button")];
  expect(rack.map((button) => button.title)).toEqual(["Navy Lace Blouse", "Black Satin Lace-Up Dress"]);
  expect(panel().querySelector("input[type=checkbox]").checked).toBe(false);

  React.act(() => panel().querySelector(".try-on__close").click());
  expect(panel()).toBeNull();
});

test("Try on all starts with the first item and auto-cycle on", async () => {
  vi.stubGlobal("fetch", health({ ok: true, runtime_loaded: true }));
  await renderReply([boots, dress, blouse]);

  React.act(() => allButton().click());
  expect(panel().querySelector("h2").textContent).toBe("Try on: Black Satin Lace-Up Dress");
  expect(panel().querySelector("input[type=checkbox]").checked).toBe(true);
});

test("A reply with no clothing gets no try-on buttons", async () => {
  vi.stubGlobal("fetch", health({ ok: true, runtime_loaded: true }));
  await renderReply([boots, sunglasses]);
  expect(cardButtons()).toHaveLength(0);
  expect(allButton()).toBeNull();
});

test("No buttons while the try-on server is down or still loading, and it is asked once", async () => {
  const fetchMock = health({ ok: true, runtime_loaded: false });
  vi.stubGlobal("fetch", fetchMock);
  await renderReply([dress, blouse]);
  expect(cardButtons()).toHaveLength(0);
  expect(allButton()).toBeNull();
  expect(fetchMock).toHaveBeenCalledTimes(1);
  expect(fetchMock).toHaveBeenCalledWith("/tryon/health", { cache: "no-store" });

  resetTryOnAvailable();
  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("502"))));
  React.act(() => root.unmount());
  root = createRoot(container);
  await renderReply([dress]);
  expect(cardButtons()).toHaveLength(0);
});

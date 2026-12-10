// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import React from "react";
import { createRoot } from "react-dom/client";

import TryOnLauncher from "./TryOnLauncher";

global.IS_REACT_ACT_ENVIRONMENT = true;

const dress = {
  productId: "dress-1",
  productName: "Black Satin Lace-Up Dress",
  productUrl: "/images/Black_Satin_Lace-Up_Dress.jpg",
  category: "apparel",
};
const boots = { ...dress, productId: "boots-1", productName: "Suede Boots", category: "footwear" };

const health = (body, ok = true) =>
  vi.fn(() => Promise.resolve({ ok, json: () => Promise.resolve(body) }));

let container;
let root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  React.act(() => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

const render = async (props) => {
  await React.act(async () => {
    root.render(<TryOnLauncher {...props} />);
  });
  await React.act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
};

const button = () => container.querySelector(".try-on-launcher");

test("Shown for apparel when the try-on server is up, and opens the panel", async () => {
  const fetchMock = health({ ok: true, runtime_loaded: true });
  vi.stubGlobal("fetch", fetchMock);
  await render({ selectedProduct: dress, products: [dress, boots] });

  expect(fetchMock).toHaveBeenCalledWith("/tryon/health", { cache: "no-store" });
  expect(button()?.textContent).toBe("Try on live");

  React.act(() => button().click());
  const panel = document.querySelector(".try-on");
  expect(panel?.getAttribute("aria-label")).toBe("Live try-on");
  expect(panel.querySelectorAll(".try-on__rack-items button")).toHaveLength(1);
});

test("Hidden for products WearAct cannot dress", async () => {
  vi.stubGlobal("fetch", health({ ok: true, runtime_loaded: true }));
  await render({ selectedProduct: boots, products: [boots] });
  expect(button()).toBeNull();
});

test("Hidden while the try-on server is down or still loading", async () => {
  vi.stubGlobal("fetch", health({ ok: true, runtime_loaded: false }));
  await render({ selectedProduct: dress, products: [dress] });
  expect(button()).toBeNull();

  vi.stubGlobal("fetch", vi.fn(() => Promise.reject(new Error("502"))));
  React.act(() => root.unmount());
  root = createRoot(container);
  await render({ selectedProduct: dress, products: [dress] });
  expect(button()).toBeNull();
});

// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Settings for the optional live try-on. The feature is reachable only when
 * the try-on server answers at `basePath` (see virtual_try_on/README.md).
 */
export const TRY_ON = {
  /** nginx route to WearAct's streaming server. */
  basePath: "/tryon",
  /** Portrait 480p, the size WearAct-480p is trained on. */
  width: 480,
  height: 832,
  /** One GPU dresses roughly 10-13 frames a second; extra frames are dropped by the server. */
  fps: 15,
  jpegQuality: 0.85,
  /** Skip a camera frame while this much is still waiting to be sent. */
  maxBufferedBytes: 1024 * 1024,
  /** Results acknowledged every this many frames, as WearAct's own client does. */
  ackEvery: 4,
  autoCycleSeconds: 10,
  /**
   * Product categories WearAct can dress (tops, coats, pants, skirts, dresses).
   * Search results carry the catalog subcategory ("dresses"); "apparel" is the
   * top-level name.
   */
  categories: ["apparel", "blouses", "camisoles", "dresses", "jumpsuits", "skirts", "sweaters"],
} as const;

export interface FrameSize {
  width: number;
  height: number;
}

/** WearAct-480p's 9:16 bucket, the default and the product page's size. */
export const PORTRAIT_FRAME: FrameSize = { width: TRY_ON.width, height: TRY_ON.height };
/** Its 16:9 bucket: the same pixels, so the same speed, filling a landscape screen. */
export const LANDSCAPE_FRAME: FrameSize = { width: TRY_ON.height, height: TRY_ON.width };

export const frameSizeFor = (screenWidth: number, screenHeight: number): FrameSize =>
  screenWidth > screenHeight ? LANDSCAPE_FRAME : PORTRAIT_FRAME;

export const tryOnHealthUrl = (): string => `${TRY_ON.basePath}/health`;

export const tryOnSocketUrl = (location: Location = window.location): string => {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${location.host}${TRY_ON.basePath}/ws`;
};

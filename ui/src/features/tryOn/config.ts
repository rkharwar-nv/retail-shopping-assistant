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

/**
 * Every shape WearAct-480p is trained on (its ASPECT_RATIO_BUCKETS_480), all about the same
 * number of pixels. Other sizes are snapped by the server to a grid, not to these.
 */
export const TRY_ON_FRAMES: readonly FrameSize[] = [
  LANDSCAPE_FRAME, // 16:9
  { width: 736, height: 544 }, // 4:3
  { width: 640, height: 640 }, // square
  { width: 544, height: 736 }, // 3:4
  PORTRAIT_FRAME, // 9:16
];

/** The trained shape closest to a box, so the dressed shopper fills as much of it as possible. */
export const frameSizeFor = (boxWidth: number, boxHeight: number): FrameSize => {
  if (!(boxWidth > 0 && boxHeight > 0)) return PORTRAIT_FRAME;
  const distance = (frame: FrameSize) => Math.abs(Math.log(frame.width / frame.height / (boxWidth / boxHeight)));
  return TRY_ON_FRAMES.reduce((best, frame) => (distance(frame) < distance(best) ? frame : best));
};

/** "auto", or one of TRY_ON_FRAMES written as WIDTHxHEIGHT ("832x480"); anything else is null. */
export const parseFrameSetting = (value: string | null | undefined): FrameSize | "auto" | null => {
  const text = (value ?? "").trim().toLowerCase();
  if (text === "" || text === "auto") return "auto";
  const match = /^(\d+)x(\d+)$/.exec(text);
  if (!match) return null;
  const [width, height] = [Number(match[1]), Number(match[2])];
  return TRY_ON_FRAMES.find((frame) => frame.width === width && frame.height === height) ?? null;
};

export const tryOnHealthUrl = (): string => `${TRY_ON.basePath}/health`;

export const tryOnSocketUrl = (location: Location = window.location): string => {
  const protocol = location.protocol === "https:" ? "wss:" : "ws:";
  return `${protocol}//${location.host}${TRY_ON.basePath}/ws`;
};

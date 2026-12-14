// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * A top and a bottom worn together. WearAct takes one garment image per session, so the two
 * product photos are put on one canvas, top above and bottom below, and the prompt names
 * both. Tried on WearAct's example clips: the pieces land where they belong. A top's photo
 * often shows the model's jeans too, which WearAct then puts on as well, so only its upper
 * part is used.
 */

import { loadGarmentImage, promptFor } from "./garments";
import type { GarmentRequest } from "./tryOnStream";

export type PieceRole = "dress" | "top" | "bottom";

export interface WornPiece {
  name: string;
  imageUrl: string;
  role: PieceRole;
}

/** What one try-on wears: a dress (or any single garment), or a top and a bottom. */
export interface TryOnLook {
  key: string;
  pieces: WornPiece[];
}

export const OUTFIT_CANVAS = { width: 480, height: 832 } as const;
/** The share of a top's photo kept, from the top edge. */
export const TOP_CROP = 0.7;

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A picture of `width` x `height` scaled to fit `box`, centred in it. */
export const fitInto = (width: number, height: number, box: Rect): Rect => {
  const scale = Math.min(box.width / width, box.height / height);
  const fitted = { width: Math.round(width * scale), height: Math.round(height * scale) };
  return {
    x: box.x + Math.round((box.width - fitted.width) / 2),
    y: box.y + Math.round((box.height - fitted.height) / 2),
    ...fitted,
  };
};

/** Where each photo goes: the top's upper part in the upper half, the bottom in the lower. */
export const outfitLayout = (
  top: { width: number; height: number },
  bottom: { width: number; height: number },
  canvas: { width: number; height: number } = OUTFIT_CANVAS
): { topSource: Rect; topPlace: Rect; bottomPlace: Rect } => {
  const half = Math.floor(canvas.height / 2);
  const topSource = { x: 0, y: 0, width: top.width, height: Math.round(top.height * TOP_CROP) };
  return {
    topSource,
    topPlace: fitInto(topSource.width, topSource.height, { x: 0, y: 0, width: canvas.width, height: half }),
    bottomPlace: fitInto(bottom.width, bottom.height, {
      x: 0,
      y: half,
      width: canvas.width,
      height: canvas.height - half,
    }),
  };
};

export const promptForOutfit = (top: string, bottom: string): string =>
  `Replace the person's top and bottom with the ${top} and the ${bottom} in [image1], ` +
  "the top above and the bottom below, keeping the person's face, hairstyle, movements " +
  "and background unchanged.";

const loadImage = (dataUrl: string): Promise<HTMLImageElement> =>
  new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error("Could not read a product image."));
    image.src = dataUrl;
  });

export const composeOutfitImage = async (topUrl: string, bottomUrl: string): Promise<string> => {
  const [top, bottom] = await Promise.all(
    [topUrl, bottomUrl].map(async (url) => loadImage(await loadGarmentImage(url)))
  );
  const canvas = document.createElement("canvas");
  canvas.width = OUTFIT_CANVAS.width;
  canvas.height = OUTFIT_CANVAS.height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("This browser cannot combine the outfit's photos.");
  const size = (image: HTMLImageElement) => ({ width: image.naturalWidth, height: image.naturalHeight });
  const { topSource, topPlace, bottomPlace } = outfitLayout(size(top), size(bottom));
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(
    top,
    topSource.x,
    topSource.y,
    topSource.width,
    topSource.height,
    topPlace.x,
    topPlace.y,
    topPlace.width,
    topPlace.height
  );
  context.drawImage(bottom, bottomPlace.x, bottomPlace.y, bottomPlace.width, bottomPlace.height);
  return canvas.toDataURL("image/jpeg", 0.92);
};

/** The request that dresses the shopper in a look. */
export const lookRequest = async (look: TryOnLook): Promise<GarmentRequest> => {
  const top = look.pieces.find((piece) => piece.role === "top");
  const bottom = look.pieces.find((piece) => piece.role === "bottom");
  if (top && bottom) {
    return { prompt: promptForOutfit(top.name, bottom.name), refImage: await composeOutfitImage(top.imageUrl, bottom.imageUrl) };
  }
  const only = look.pieces[0];
  if (!only) throw new Error("Nothing to try on.");
  return { prompt: promptFor(only.name), refImage: await loadGarmentImage(only.imageUrl) };
};

// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Webcam access and frame grabbing for the live try-on.
 */

import { PORTRAIT_FRAME, TRY_ON, type FrameSize } from "./config";

/** Browsers only offer the camera on https or localhost pages. */
export const openCamera = async (): Promise<MediaStream> => {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("This page cannot use the camera. Open it over https or as localhost.");
  }
  return navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: "user", height: { ideal: 720 }, frameRate: { ideal: TRY_ON.fps } },
  });
};

export const closeCamera = (stream: MediaStream | null): void => {
  stream?.getTracks().forEach((track) => track.stop());
};

/** The centre of the video, cropped to fill the try-on frame, as JPEG. */
export const grabFrame = (
  video: HTMLVideoElement,
  canvas: HTMLCanvasElement,
  size: FrameSize = PORTRAIT_FRAME
): Promise<Blob | null> => {
  const { width, height } = size;
  const sourceWidth = video.videoWidth;
  const sourceHeight = video.videoHeight;
  const context = canvas.getContext("2d");
  if (!context || !sourceWidth || !sourceHeight) return Promise.resolve(null);

  canvas.width = width;
  canvas.height = height;
  const scale = Math.max(width / sourceWidth, height / sourceHeight);
  const cropWidth = width / scale;
  const cropHeight = height / scale;
  context.drawImage(
    video,
    (sourceWidth - cropWidth) / 2,
    (sourceHeight - cropHeight) / 2,
    cropWidth,
    cropHeight,
    0,
    0,
    width,
    height
  );
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", TRY_ON.jpegQuality));
};

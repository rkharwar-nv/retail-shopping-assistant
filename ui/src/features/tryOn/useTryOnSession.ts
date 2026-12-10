// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * One live try-on session: camera in, dressed frames out, and the garment
 * the shopper is wearing, which can be stepped through or auto-cycled.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { closeCamera, grabFrame, openCamera } from "./camera";
import { TRY_ON, tryOnSocketUrl } from "./config";
import { Garment, loadGarmentImage, promptFor } from "./garments";
import { GarmentRequest, TryOnStatus, TryOnStream } from "./tryOnStream";

export interface TryOnSession {
  status: TryOnStatus | "idle";
  notice: string;
  garmentIndex: number;
  resultUrl: string | null;
  autoCycle: boolean;
  videoRef: React.RefObject<HTMLVideoElement | null>;
  start: () => Promise<void>;
  stop: () => void;
  selectGarment: (index: number) => void;
  step: (delta: number) => void;
  setAutoCycle: (on: boolean) => void;
}

const garmentRequest = async (garment: Garment): Promise<GarmentRequest> => ({
  prompt: promptFor(garment.name),
  refImage: await loadGarmentImage(garment.imageUrl),
});

export const useTryOnSession = (rack: Garment[], cycleFromStart = false): TryOnSession => {
  const [status, setStatus] = useState<TryOnStatus | "idle">("idle");
  const [notice, setNotice] = useState("");
  const [garmentIndex, setGarmentIndex] = useState(0);
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [autoCycle, setAutoCycle] = useState(cycleFromStart);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<TryOnStream | null>(null);
  const cameraRef = useRef<MediaStream | null>(null);
  const frameTimer = useRef<number | null>(null);
  const resultUrlRef = useRef<string | null>(null);

  const showResult = useCallback((jpeg: Blob) => {
    const url = URL.createObjectURL(jpeg);
    if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    resultUrlRef.current = url;
    setResultUrl(url);
  }, []);

  /** Bumped by stop(), so a start still waiting on the camera gives up. */
  const sessionRef = useRef(0);

  const stop = useCallback(() => {
    sessionRef.current += 1;
    if (frameTimer.current !== null) window.clearInterval(frameTimer.current);
    frameTimer.current = null;
    streamRef.current?.stop();
    streamRef.current = null;
    closeCamera(cameraRef.current);
    cameraRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    setAutoCycle(false);
    setStatus("idle");
  }, []);

  const start = useCallback(async () => {
    const garment = rack[garmentIndex];
    if (!garment || streamRef.current) return;
    const session = sessionRef.current;
    setNotice("");
    setStatus("connecting");
    try {
      const camera = await openCamera();
      if (session !== sessionRef.current) return closeCamera(camera);
      cameraRef.current = camera;
      if (videoRef.current) {
        videoRef.current.srcObject = camera;
        await videoRef.current.play().catch(() => undefined);
      }
      const request = await garmentRequest(garment);
      if (session !== sessionRef.current) return;
      const stream = new TryOnStream(tryOnSocketUrl(), request, {
        onStatus: (next) => (next === "closed" ? stop() : setStatus(next)),
        onFrame: showResult,
        onNotice: setNotice,
      });
      streamRef.current = stream;
      canvasRef.current = canvasRef.current || document.createElement("canvas");
      frameTimer.current = window.setInterval(async () => {
        const video = videoRef.current;
        if (!video || !canvasRef.current || !stream.canSendFrame()) return;
        const jpeg = await grabFrame(video, canvasRef.current);
        if (jpeg) stream.sendFrame(jpeg);
      }, 1000 / TRY_ON.fps);
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Could not start the try-on.");
      stop();
    }
  }, [garmentIndex, rack, showResult, stop]);

  const selectGarment = useCallback(
    (index: number) => {
      const garment = rack[index];
      if (!garment || index === garmentIndex) return;
      setGarmentIndex(index);
      const stream = streamRef.current;
      if (!stream) return;
      garmentRequest(garment)
        .then((request) => stream.changeGarment(request))
        .catch((error) => setNotice(error instanceof Error ? error.message : String(error)));
    },
    [garmentIndex, rack]
  );

  const step = useCallback(
    (delta: number) => {
      if (rack.length === 0) return;
      selectGarment((garmentIndex + delta + rack.length) % rack.length);
    },
    [garmentIndex, rack.length, selectGarment]
  );

  useEffect(() => {
    if (!autoCycle || status !== "streaming" || rack.length < 2) return;
    const timer = window.setTimeout(() => step(1), TRY_ON.autoCycleSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [autoCycle, status, rack.length, step]);

  useEffect(
    () => () => {
      stop();
      if (resultUrlRef.current) URL.revokeObjectURL(resultUrlRef.current);
    },
    [stop]
  );

  return {
    status,
    notice,
    garmentIndex,
    resultUrl,
    autoCycle,
    videoRef,
    start,
    stop,
    selectGarment,
    step,
    setAutoCycle,
  };
};

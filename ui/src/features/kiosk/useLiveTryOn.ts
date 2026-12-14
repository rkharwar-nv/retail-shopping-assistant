// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * One live try-on for as long as the kiosk shows it: the camera and the WearAct session
 * open once, and every garment after the first is changed inside that session rather
 * than by starting again, which would mean waiting for the camera and the server anew.
 * Which garment is worn is decided by the screen state; this only follows it.
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { closeCamera, grabFrame, openCamera } from "../tryOn/camera";
import { frameSizeFor, parseFrameSetting, TRY_ON, tryOnSocketUrl, type FrameSize } from "../tryOn/config";
import { KIOSK } from "./config";
import { lookRequest, type TryOnLook } from "../tryOn/outfit";
import { TryOnStream, type GarmentRequest, type TryOnStatus } from "../tryOn/tryOnStream";

/**
 * The frame for this session, fixed until it ends: WearAct refuses a garment change that
 * alters it. A portrait frame on a landscape screen fills only a fifth of it.
 */
const chooseFrame = (box: Element | null): FrameSize => {
  const setting = new URLSearchParams(window.location.search).get(KIOSK.tryOnFrameParam) ?? KIOSK.tryOnFrame;
  const chosen = parseFrameSetting(setting);
  if (chosen === null) console.warn(`Try-on frame "${setting}" is not one WearAct is trained on; using auto.`);
  if (chosen && chosen !== "auto") return chosen;
  const rect = box?.getBoundingClientRect();
  return rect?.width && rect.height
    ? frameSizeFor(rect.width, rect.height)
    : frameSizeFor(window.innerWidth, window.innerHeight);
};

export interface LiveTryOn {
  status: TryOnStatus;
  notice: string;
  resultUrl: string | null;
  /** The look in `resultUrl`, which lags the one asked for while it changes. */
  resultKey: string | null;
  videoRef: React.RefObject<HTMLVideoElement | null>;
}

export const useLiveTryOn = (garment: TryOnLook | null): LiveTryOn => {
  const [status, setStatus] = useState<TryOnStatus>("connecting");
  const [notice, setNotice] = useState("");
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const [resultKey, setResultKey] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<TryOnStream | null>(null);
  const garmentRef = useRef(garment);
  /** The garment the session was last asked to wear. */
  const sentKeyRef = useRef<string | null>(null);
  const lookOfRequest = useRef(new WeakMap<GarmentRequest, string>());

  const requestFor = useCallback(async (look: TryOnLook) => {
    const request = await lookRequest(look);
    lookOfRequest.current.set(request, look.key);
    return request;
  }, []);

  const followGarment = useCallback(() => {
    const stream = streamRef.current;
    const wanted = garmentRef.current;
    if (!stream || !wanted || sentKeyRef.current === wanted.key) return;
    sentKeyRef.current = wanted.key;
    requestFor(wanted)
      .then((request) => {
        // A later garment may have been asked for while this photo loaded; it sends itself.
        if (garmentRef.current?.key === wanted.key) stream.changeGarment(request);
      })
      .catch((error) => setNotice(error instanceof Error ? error.message : String(error)));
  }, [requestFor]);

  useEffect(() => {
    garmentRef.current = garment;
    followGarment();
  }, [garment, followGarment]);

  useEffect(() => {
    let ended = false;
    let camera: MediaStream | null = null;
    let stream: TryOnStream | null = null;
    let frameTimer: number | null = null;
    let shownUrl: string | null = null;
    const canvas = document.createElement("canvas");
    const video = videoRef.current;

    const show = (jpeg: Blob) => {
      const url = URL.createObjectURL(jpeg);
      if (shownUrl) URL.revokeObjectURL(shownUrl);
      shownUrl = url;
      setResultUrl(url);
      const worn = stream?.wearing;
      setResultKey(worn ? lookOfRequest.current.get(worn) ?? null : null);
    };

    void (async () => {
      try {
        camera = await openCamera();
        if (ended) return;
        if (video) {
          video.srcObject = camera;
          await video.play().catch(() => undefined);
        }
        const first = garmentRef.current;
        if (!first) return;
        const request = await requestFor(first);
        if (ended) return;
        const size = chooseFrame(video?.parentElement ?? null);
        stream = new TryOnStream(
          tryOnSocketUrl(),
          request,
          { onStatus: setStatus, onFrame: show, onNotice: setNotice },
          undefined,
          size
        );
        streamRef.current = stream;
        sentKeyRef.current = first.key;
        frameTimer = window.setInterval(async () => {
          if (!video || !stream?.canSendFrame()) return;
          const jpeg = await grabFrame(video, canvas, size);
          if (jpeg) stream.sendFrame(jpeg);
        }, 1000 / TRY_ON.fps);
        followGarment();
      } catch (error) {
        setNotice(error instanceof Error ? error.message : "Could not start the try-on.");
      }
    })();

    return () => {
      ended = true;
      if (frameTimer !== null) window.clearInterval(frameTimer);
      stream?.stop();
      streamRef.current = null;
      sentKeyRef.current = null;
      closeCamera(camera);
      if (video) video.srcObject = null;
      if (shownUrl) URL.revokeObjectURL(shownUrl);
    };
  }, [followGarment, requestFor]);

  return { status, notice, resultUrl, resultKey, videoRef };
};

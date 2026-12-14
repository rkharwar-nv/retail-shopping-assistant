// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * The kiosk's hands-free try-on: the shopper, dressed, filling the screen, and the rack
 * beside it numbered like the cards. Several garments change by themselves every few
 * seconds until the shopper says "stay on this"; "next", "previous" and "stop trying on"
 * are heard by the voice agent and arrive as screen state. Nothing here is touched.
 */

import React, { useEffect } from "react";

import { TRY_ON } from "../tryOn/config";
import type { KioskTryOn as KioskTryOnState } from "./screen";
import { useLiveTryOn } from "./useLiveTryOn";

const STATUS_TEXT: Record<string, string> = {
  connecting: "Starting the camera…",
  queued: "Another shopper is trying on. Waiting for a turn…",
  starting: "Dressing you…",
  streaming: "",
  switching: "Changing garment…",
  closed: "The try-on has stopped.",
};

interface KioskTryOnProps {
  tryOn: KioskTryOnState;
  /** The next garment, while cycling. */
  onCycle: () => void;
}

const KioskTryOn: React.FC<KioskTryOnProps> = ({ tryOn, onCycle }) => {
  const garment = tryOn.garments[tryOn.index] ?? null;
  const live = useLiveTryOn(garment);

  // Counted from when the garment is actually on, so a slow change still gets its full turn.
  useEffect(() => {
    if (!tryOn.cycling || live.status !== "streaming") return;
    const timer = window.setTimeout(onCycle, TRY_ON.autoCycleSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [tryOn.cycling, tryOn.index, live.status, onCycle]);

  const status = live.notice || STATUS_TEXT[live.status] || "";
  const several = tryOn.garments.length > 1;
  const hint = !several
    ? "Say “stop trying on” when you’re done."
    : tryOn.cycling
      ? "Changing every few seconds. Say “stay on this”, “next” or “previous”."
      : "Say “next”, “previous”, “keep going” or “stop trying on”.";

  return (
    <section className="kiosk-try-on" aria-label="Virtual try-on">
      <figure className="kiosk-try-on__mirror">
        {live.resultUrl ? (
          <>
            {/* The frame, blurred, fills whatever of the box its shape leaves, without cropping the garment. */}
            <img className="kiosk-try-on__backdrop" src={live.resultUrl} alt="" aria-hidden="true" />
            <img
              className="kiosk-try-on__result"
              src={live.resultUrl}
              alt={`You wearing ${garment?.name ?? "the garment"}`}
            />
          </>
        ) : (
          <div className="kiosk-try-on__waiting">{status || "Dressing you…"}</div>
        )}
        {/* Always mounted: the camera frames sent to the try-on are read from it. */}
        <video ref={live.videoRef} className="kiosk-try-on__camera" muted playsInline aria-label="Your camera" />
        <figcaption>
          <span className="kiosk-try-on__wearing">{garment?.name}</span>
          {live.resultUrl && status && <span className="kiosk-try-on__status">{status}</span>}
        </figcaption>
      </figure>

      <aside className="kiosk-try-on__side">
        {several && (
          <ol className="kiosk-try-on__rack">
            {tryOn.garments.map((item, index) => (
              <li key={item.key} className={index === tryOn.index ? "is-current" : ""}>
                {item.number !== null && <span className="kiosk-card__number">{item.number}</span>}
                <img src={item.imageUrl} alt="" />
                <span>{item.name}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="kiosk-try-on__hint">{hint}</p>
      </aside>
    </section>
  );
};

export default KioskTryOn;

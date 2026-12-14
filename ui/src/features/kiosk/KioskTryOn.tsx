// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * The mirror: the shopper, wearing the current look, filling the screen. Several looks
 * change by themselves every few seconds until the shopper says "stay on this"; "next",
 * "previous" and "stop trying on" are heard by the voice agent and arrive as screen state.
 * Until the first dressed frame arrives, the look's product photos stand in.
 */

import React, { useEffect, useMemo } from "react";

import { TRY_ON } from "../tryOn/config";
import type { TryOnLook } from "../tryOn/outfit";
import type { KioskLook, KioskRack } from "./screen";
import { useLiveTryOn } from "./useLiveTryOn";

const STATUS_TEXT: Record<string, string> = {
  connecting: "Starting the camera…",
  queued: "Another shopper is trying on. Waiting for a turn…",
  starting: "Dressing you…",
  streaming: "",
  switching: "Changing outfit…",
  closed: "The try-on has stopped.",
};

const tryOnLookOf = (look: KioskLook | null): TryOnLook | null =>
  look
    ? {
        key: look.key,
        pieces: look.worn.map((piece) => ({
          name: piece.name,
          imageUrl: piece.imageUrl,
          role: piece.role === "accessory" ? "dress" : piece.role,
        })),
      }
    : null;

interface KioskTryOnProps {
  rack: KioskRack;
  /** The next look, while cycling. */
  onCycle: () => void;
  /** Captions and the talk button, laid over the mirror. */
  children?: React.ReactNode;
}

const KioskTryOn: React.FC<KioskTryOnProps> = ({ rack, onCycle, children }) => {
  const look = rack.looks[rack.index] ?? null;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const wearing = useMemo(() => tryOnLookOf(look), [look?.key]);
  const live = useLiveTryOn(wearing);
  const changing = Boolean(live.resultUrl && look && live.resultKey !== look.key);

  // Counted from when the look is actually on, so a slow change still gets its full turn.
  useEffect(() => {
    if (!rack.cycling || live.status !== "streaming" || changing) return;
    const timer = window.setTimeout(onCycle, TRY_ON.autoCycleSeconds * 1000);
    return () => window.clearTimeout(timer);
  }, [rack.cycling, rack.index, live.status, changing, onCycle]);

  const status = live.notice || STATUS_TEXT[live.status] || "";

  return (
    <section className="kiosk-mirror" aria-label="Virtual try-on">
      {live.resultUrl ? (
        <>
          {/* The frame, blurred, fills whatever of the box its shape leaves, without cropping the outfit. */}
          <img className="kiosk-mirror__backdrop" src={live.resultUrl} alt="" aria-hidden="true" />
          <img
            className={`kiosk-mirror__result${changing ? " kiosk-mirror__result--old" : ""}`}
            src={live.resultUrl}
            alt={changing ? "" : `You wearing the ${look ? look.worn.map((p) => p.name).join(" and the ") : "outfit"}`}
          />
          {/* The last look stays until the next is on, so the label never names what isn't worn. */}
          {changing && look && (
            <div className="kiosk-mirror__changing">
              <div className="kiosk-mirror__photos">
                {look.worn.map((piece) => <img key={piece.key} src={piece.imageUrl} alt="" />)}
              </div>
              <p>{live.notice || "Changing outfit…"}</p>
            </div>
          )}
        </>
      ) : (
        <div className="kiosk-mirror__waiting">
          <div className="kiosk-mirror__photos">
            {look?.worn.map((piece) => <img key={piece.key} src={piece.imageUrl} alt="" />)}
          </div>
          <p>{status || "Dressing you…"}</p>
        </div>
      )}
      {/* Never shown, always mounted: the camera frames sent to the try-on are read from it. */}
      <video ref={live.videoRef} className="kiosk-mirror__camera" muted playsInline aria-hidden="true" />
      {look && (
        <div className="kiosk-mirror__wearing">
          <span className="kiosk-mirror__number">{look.number}</span>
          <span>{look.worn.map((piece) => piece.name).join(" + ")}</span>
          {live.resultUrl && !changing && status && <small>{status}</small>}
        </div>
      )}
      {children}
    </section>
  );
};

export default KioskTryOn;

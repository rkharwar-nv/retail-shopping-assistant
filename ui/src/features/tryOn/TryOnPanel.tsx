// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Live try-on: the shopper's camera beside the dressed stream, with the
 * garments the assistant has shown to step through.
 */

import React, { useEffect } from "react";
import { createPortal } from "react-dom";
import { Garment } from "./garments";
import { useTryOnSession } from "./useTryOnSession";
import { TRY_ON } from "./config";

interface TryOnPanelProps {
  rack: Garment[];
  onClose: () => void;
  /** Start with auto-cycle on, for "Try on all". */
  cycle?: boolean;
}

const STATUS_TEXT: Record<string, string> = {
  idle: "Ready. Stand back so the camera sees your upper body.",
  connecting: "Connecting to the try-on server...",
  queued: "Another shopper is trying on. Waiting for a turn...",
  starting: "Dressing you...",
  streaming: "Live",
  switching: "Changing garment...",
  closed: "Stopped.",
};

const TryOnPanel: React.FC<TryOnPanelProps> = ({ rack, onClose, cycle = false }) => {
  const session = useTryOnSession(rack, cycle && rack.length > 1);
  const { status, stop } = session;
  const live = status !== "idle" && status !== "closed";
  const garment = rack[session.garmentIndex];

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return createPortal(
    <div className="try-on" role="dialog" aria-modal="true" aria-label="Live try-on">
      <div className="try-on__card">
        <header className="try-on__header">
          <h2>Try on: {garment?.name}</h2>
          <button type="button" className="try-on__close" onClick={onClose} aria-label="Close try-on">
            ×
          </button>
        </header>

        <div className="try-on__views">
          <figure>
            <video ref={session.videoRef} muted playsInline aria-label="Your camera" />
            <figcaption>You</figcaption>
          </figure>
          <figure>
            {session.resultUrl ? (
              <img src={session.resultUrl} alt={`You wearing ${garment?.name ?? "the garment"}`} />
            ) : (
              <div className="try-on__placeholder">Your try-on appears here</div>
            )}
            <figcaption>Wearing {garment?.name}</figcaption>
          </figure>
        </div>

        <p className="try-on__status" role="status">
          {session.notice || STATUS_TEXT[status]}
        </p>

        <div className="try-on__rack" aria-label="Garments to try">
          <button type="button" onClick={() => session.step(-1)} disabled={rack.length < 2}>
            ‹ Previous
          </button>
          <div className="try-on__rack-items">
            {rack.map((item, index) => (
              <button
                key={item.key}
                type="button"
                className={index === session.garmentIndex ? "is-selected" : ""}
                onClick={() => session.selectGarment(index)}
                title={item.name}
                aria-label={`Try ${item.name}`}
                aria-pressed={index === session.garmentIndex}
              >
                <img src={item.imageUrl} alt="" aria-hidden="true" />
              </button>
            ))}
          </div>
          <button type="button" onClick={() => session.step(1)} disabled={rack.length < 2}>
            Next ›
          </button>
        </div>

        <footer className="try-on__controls">
          <label>
            <input
              type="checkbox"
              checked={session.autoCycle}
              disabled={!live || rack.length < 2}
              onChange={(event) => session.setAutoCycle(event.target.checked)}
            />
            Change every {TRY_ON.autoCycleSeconds} s
          </label>
          {live ? (
            <button type="button" className="try-on__primary" onClick={stop}>
              Stop
            </button>
          ) : (
            <button type="button" className="try-on__primary" onClick={session.start}>
              Start camera
            </button>
          )}
        </footer>
      </div>
    </div>,
    document.body
  );
};

export default TryOnPanel;

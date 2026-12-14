// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * The kiosk's hands-free try-on: the shopper, dressed, as large as the screen allows, and
 * the rack beside it numbered like the cards. It starts as soon as the assistant asks for
 * it and is driven by voice ("next", "previous", "stop trying on"), never by touch.
 * KioskPage keys it by request, so each request is a fresh session.
 */

import React, { useEffect, useRef } from "react";

import { useTryOnSession } from "../tryOn/useTryOnSession";
import type { KioskScreen, KioskTryOn as KioskTryOnRequest } from "./screen";

const STATUS_TEXT: Record<string, string> = {
  idle: "Starting the camera…",
  connecting: "Starting the camera…",
  queued: "Another shopper is trying on. Waiting for a turn…",
  starting: "Dressing you…",
  streaming: "",
  switching: "Changing garment…",
  closed: "The try-on has stopped.",
};

interface KioskTryOnProps {
  tryOn: KioskTryOnRequest;
  step: KioskScreen["tryOnStep"];
}

const KioskTryOn: React.FC<KioskTryOnProps> = ({ tryOn, step }) => {
  const session = useTryOnSession(tryOn.garments, tryOn.cycle);
  const { start, step: move, setAutoCycle } = session;
  const garment = tryOn.garments[session.garmentIndex];

  useEffect(() => {
    void start();
    // Once per mount: a new request remounts this component.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handledStep = useRef(step?.seq ?? 0);
  useEffect(() => {
    if (!step || step.seq === handledStep.current) return;
    handledStep.current = step.seq;
    // A shopper who asks for the next one has taken over from the cycle.
    setAutoCycle(false);
    move(step.action === "next" ? 1 : -1);
  }, [step, move, setAutoCycle]);

  const status = session.notice || STATUS_TEXT[session.status] || "";
  const several = tryOn.garments.length > 1;

  return (
    <section className="kiosk-try-on" aria-label="Virtual try-on">
      <figure className="kiosk-try-on__mirror">
        {session.resultUrl ? (
          <img src={session.resultUrl} alt={`You wearing ${garment?.name ?? "the garment"}`} />
        ) : (
          <div className="kiosk-try-on__waiting">{status || "Dressing you…"}</div>
        )}
        {/* Always mounted: the camera frames sent to the try-on are read from it. */}
        <video ref={session.videoRef} className="kiosk-try-on__camera" muted playsInline aria-label="Your camera" />
        <figcaption>
          <span className="kiosk-try-on__wearing">{garment?.name}</span>
          {session.resultUrl && status && <span className="kiosk-try-on__status">{status}</span>}
        </figcaption>
      </figure>

      <aside className="kiosk-try-on__side">
        {several && (
          <ol className="kiosk-try-on__rack">
            {tryOn.garments.map((item, index) => (
              <li key={item.key} className={index === session.garmentIndex ? "is-current" : ""}>
                {item.number !== null && <span className="kiosk-card__number">{item.number}</span>}
                <img src={item.imageUrl} alt="" />
                <span>{item.name}</span>
              </li>
            ))}
          </ol>
        )}
        <p className="kiosk-try-on__hint">
          {several
            ? session.autoCycle
              ? "Changing every few seconds. Say “next”, “previous” or “stop trying on”."
              : "Say “next”, “previous” or “stop trying on”."
            : "Say “stop trying on” when you’re done."}
        </p>
      </aside>
    </section>
  );
};

export default KioskTryOn;

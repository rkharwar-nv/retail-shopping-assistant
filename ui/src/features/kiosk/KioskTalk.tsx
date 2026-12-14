// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/** The hold-to-talk button, and how the screen invites the shopper to speak. */

import React from "react";

import { KIOSK } from "./config";
import { talkKey, talkKeyLabel } from "./usePushToTalk";

/** "Hold Space to talk", or the wake phrase with an open microphone. */
export const invitation = (): string =>
  KIOSK.pushToTalk ? `Hold ${talkKeyLabel(talkKey())} to talk` : `Say “${KIOSK.wakePhrase}”`;

interface KioskTalkProps {
  held: boolean;
  press: () => void;
  release: () => void;
}

const KioskTalk: React.FC<KioskTalkProps> = ({ held, press, release }) => {
  if (!KIOSK.pushToTalk) return null;
  return (
    <button
      type="button"
      className={`kiosk-talk${held ? " is-held" : ""}`}
      aria-pressed={held}
      onPointerDown={(event) => {
        event.currentTarget.setPointerCapture?.(event.pointerId);
        press();
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onContextMenu={(event) => event.preventDefault()}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Zm5-3a5 5 0 0 1-10 0H5a7 7 0 0 0 6 6.92V21h2v-2.08A7 7 0 0 0 19 12h-2Z" />
      </svg>
      <span>{held ? "Listening…" : invitation()}</span>
    </button>
  );
};

export default KioskTalk;

// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Push to talk: the microphone is on only while the talk key or the on-screen button is
 * held. A foot pedal or a push-to-talk microphone that types a key works the same way.
 * Each press and release is told to the voice agent, which then takes what it hears
 * without "Hey Avi" (voice_kiosk/agent/kiosk.py).
 */

import { useCallback, useEffect, useRef, useState } from "react";

import { KIOSK } from "./config";

/** The part of PipecatClient this needs, so tests can pass a fake. */
export interface TalkClient {
  enableMic: (enable: boolean) => void;
  sendClientMessage: (type: string, data?: unknown) => void;
}

/** The talk key as a KeyboardEvent.code: ?ptt_key=F13 wins over the setting. */
export const talkKey = (search: string = window.location.search): string =>
  new URLSearchParams(search).get(KIOSK.pushToTalkKeyParam) || KIOSK.pushToTalkKey;

/** "Space", "F13", "KeyT" as the shopper would name it: "Space", "F13", "T". */
export const talkKeyLabel = (code: string): string => code.replace(/^Key|^Digit/, "");

export const usePushToTalk = (client: () => TalkClient | null, enabled: boolean) => {
  const [held, setHeld] = useState(false);
  const heldRef = useRef(false);
  const releaseTimer = useRef<number | null>(null);
  const clientRef = useRef(client);
  useEffect(() => {
    clientRef.current = client;
  }, [client]);

  const tell = useCallback((on: boolean) => {
    const current = clientRef.current();
    if (!current) return;
    try {
      current.enableMic(on);
      current.sendClientMessage("push_to_talk", { held: on });
    } catch {
      // Not connected yet; nothing can be heard anyway.
    }
  }, []);

  const press = useCallback(() => {
    if (!enabled) return;
    setHeld(true);
    if (releaseTimer.current !== null) {
      // Pressed again within the tail: the microphone never went off.
      window.clearTimeout(releaseTimer.current);
      releaseTimer.current = null;
    }
    if (heldRef.current) return;
    heldRef.current = true;
    tell(true);
  }, [enabled, tell]);

  const release = useCallback(() => {
    if (!enabled || !heldRef.current || releaseTimer.current !== null) return;
    setHeld(false);
    // The last word is still on its way when the key comes up.
    releaseTimer.current = window.setTimeout(() => {
      releaseTimer.current = null;
      heldRef.current = false;
      tell(false);
    }, KIOSK.releaseTailMs);
  }, [enabled, tell]);

  useEffect(() => {
    if (!enabled) return;
    const code = talkKey();
    const down = (event: KeyboardEvent) => {
      if (event.code !== code) return;
      event.preventDefault();
      if (!event.repeat) press();
    };
    const up = (event: KeyboardEvent) => {
      if (event.code !== code) return;
      event.preventDefault();
      release();
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    // A key let go while the window was not focused never sends keyup.
    window.addEventListener("blur", release);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", release);
    };
  }, [enabled, press, release]);

  useEffect(
    () => () => {
      if (releaseTimer.current !== null) window.clearTimeout(releaseTimer.current);
    },
    []
  );

  /**
   * On (re)connecting: the microphone and the agent follow the key as it is now. A press
   * made while connecting reached neither, and turning the microphone off then would cut
   * off a shopper already talking.
   */
  const sync = useCallback(() => tell(heldRef.current), [tell]);

  return { held, press, release, sync };
};

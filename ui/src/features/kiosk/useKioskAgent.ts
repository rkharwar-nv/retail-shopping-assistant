// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * The kiosk's connection to the voice agent: microphone up, voice down, and the agent's
 * messages folded into what the screen shows. Reconnects whenever the connection drops.
 */

import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { PipecatClient, type Participant } from "@pipecat-ai/client-js";
import { SmallWebRTCTransport } from "@pipecat-ai/small-webrtc-transport";

import { KIOSK } from "./config";
import {
  applyMessage,
  currentLook,
  initialScreen,
  lookName,
  type KioskPiece,
  type KioskScreen,
  type KioskState,
} from "./screen";
import { usePushToTalk } from "./usePushToTalk";

type Action = { type: "message"; message: Record<string, unknown> } | { type: "connection"; state: KioskState };

const reducer = (screen: KioskScreen, action: Action): KioskScreen =>
  action.type === "message" ? applyMessage(screen, action.message) : { ...screen, state: action.state };

export const useKioskAgent = () => {
  const [screen, dispatch] = useReducer(reducer, initialScreen);
  const [started, setStarted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const clientRef = useRef<PipecatClient | null>(null);
  const retryRef = useRef<number | null>(null);
  const stoppedRef = useRef(false);
  const syncTalkRef = useRef<(() => void) | null>(null);

  const connect = useCallback(async function connect(): Promise<void> {
    const scheduleReconnect = () => {
      if (stoppedRef.current || retryRef.current !== null) return;
      retryRef.current = window.setTimeout(() => {
        retryRef.current = null;
        void connect();
      }, KIOSK.reconnectSeconds * 1000);
    };

    if (stoppedRef.current) return;
    dispatch({ type: "connection", state: "connecting" });
    const client = new PipecatClient({
      transport: new SmallWebRTCTransport(),
      enableMic: true,
      enableCam: false,
      callbacks: {
        onServerMessage: (data: unknown) => {
          if (data && typeof data === "object") dispatch({ type: "message", message: data as Record<string, unknown> });
        },
        onTrackStarted: (track: MediaStreamTrack, participant?: Participant) => {
          if (participant?.local || track.kind !== "audio" || !audioRef.current) return;
          audioRef.current.srcObject = new MediaStream([track]);
          void audioRef.current.play().catch(() => setError("The browser blocked the kiosk's voice."));
        },
        onDisconnected: () => {
          dispatch({ type: "connection", state: "offline" });
          if (clientRef.current === client) scheduleReconnect();
        },
      },
    });
    clientRef.current = client;
    try {
      await client.startBotAndConnect({ endpoint: `${KIOSK.agentUrl}/start`, requestData: {} });
      // Asked for on the operator's click, then on only while the talk key is held.
      if (KIOSK.pushToTalk) syncTalkRef.current?.();
      setError(null);
    } catch (reason) {
      setError(`Cannot reach the voice agent: ${reason instanceof Error ? reason.message : String(reason)}`);
      dispatch({ type: "connection", state: "offline" });
      if (clientRef.current === client) scheduleReconnect();
    }
  }, []);

  const start = useCallback(() => {
    setStarted(true);
    // Called from the operator's click, so the browser lets the voice play.
    void audioRef.current?.play().catch(() => undefined);
    void connect();
  }, [connect]);

  useEffect(() => {
    stoppedRef.current = false;
    if (new URLSearchParams(window.location.search).has(KIOSK.autostartParam)) start();
    return () => {
      stoppedRef.current = true;
      if (retryRef.current !== null) window.clearTimeout(retryRef.current);
      const client = clientRef.current;
      clientRef.current = null;
      void client?.disconnect();
    };
  }, [start]);

  // Reported again on every (re)connection, since a new agent session knows nothing yet.
  const connected = screen.state !== "offline" && screen.state !== "connecting";

  /** The try-on's cycle timer: the next look, if it is still cycling. */
  const advanceTryOn = useCallback(() => dispatch({ type: "message", message: { kind: "try_on_tick" } }), []);

  /** A piece touched in the wardrobe goes on. */
  const wearPiece = useCallback(
    (piece: KioskPiece) => dispatch({ type: "message", message: { kind: "wear_piece", piece } }),
    []
  );

  useEffect(() => {
    if (KIOSK.looks === "off") return;
    const abort = new AbortController();
    fetch(KIOSK.looksUrl, { signal: abort.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((body) => body && dispatch({ type: "message", message: { kind: "curated", looks: body.looks, wardrobe: body.wardrobe } }))
      .catch(() => undefined);
    return () => abort.abort();
  }, []);

  const tell = useCallback((type: string, data: Record<string, unknown>) => {
    try {
      clientRef.current?.sendClientMessage(type, data);
    } catch {
      // Not connected; the next change reports again.
    }
  }, []);

  // The screen alone knows which look the mirror shows, since it cycles and steps by itself;
  // the agent needs it to know what "add this outfit" means.
  const look = currentLook(screen);
  const lookKey = look?.key ?? null;
  const rackSize = screen.rack?.looks.length ?? 0;
  useEffect(() => {
    tell("try_on_wearing", {
      product_id: look?.worn[0]?.key ?? null,
      name: look ? lookName(look) : null,
      worn: look?.worn.map((piece) => ({ name: piece.name, role: piece.role })) ?? [],
      accessories: look?.accessories.map((piece) => ({ name: piece.name, category: piece.category })) ?? [],
      rack_size: rackSize,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lookKey, rackSize, look?.accessories.length, tell, connected]);

  // What "number two" means: the looks' numbers before a search, the cards' after one.
  const numbers = screen.rack?.source === "curated" ? screen.rack.looks.map(lookName) : screen.cards.map((card) => card.name);
  const numbersKey = numbers.join("|");
  useEffect(() => {
    tell("screen_numbers", { names: numbers });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [numbersKey, tell, connected]);

  const talkClient = useCallback(() => clientRef.current, []);
  const talk = usePushToTalk(talkClient, KIOSK.pushToTalk && started);
  syncTalkRef.current = talk.sync;

  return { screen, started, start, error, audioRef, advanceTryOn, wearPiece, talk };
};

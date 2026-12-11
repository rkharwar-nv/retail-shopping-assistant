// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useCallback, useEffect, useRef, useState } from "react";
import { SPEECH, speechLang } from "./config";
import { noteVoiceInput } from "./readAloud";
import { RecognitionLike, messageForError, recognitionCtor, transcriptOf } from "./recognition";

export interface SpeechInputHandlers {
  /** Called as words arrive, with everything heard so far. */
  onText: (text: string) => void;
  /** Called once when the shopper stops talking, if anything was heard. */
  onDone: (text: string) => void;
  onError: (message: string) => void;
}

/** One utterance per start(): listens until a pause, then reports the text. */
export const useSpeechInput = (handlers: SpeechInputHandlers) => {
  const supported = SPEECH.input.enabled && recognitionCtor() !== null;
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  const start = useCallback(() => {
    const Recognition = recognitionCtor();
    if (!Recognition || recognitionRef.current) return;

    const recognition = new Recognition();
    recognition.lang = speechLang();
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    let heard = "";
    let failed = false;
    recognition.onresult = (event) => {
      heard = transcriptOf(event);
      handlersRef.current.onText(heard);
    };
    recognition.onerror = (event) => {
      failed = true;
      const message = messageForError(event.error);
      if (message) handlersRef.current.onError(message);
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      setListening(false);
      if (!failed && heard) handlersRef.current.onDone(heard);
    };

    noteVoiceInput();
    recognitionRef.current = recognition;
    setListening(true);
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      setListening(false);
      handlersRef.current.onError("Speech recognition could not start.");
    }
  }, []);

  /** Stop listening and keep what was heard. */
  const stop = useCallback(() => recognitionRef.current?.stop(), []);

  useEffect(() => () => recognitionRef.current?.abort(), []);

  return { supported, listening, start, stop };
};

// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useSyncExternalStore } from "react";
import { SPEECH, speechLang } from "./config";
import { spokenSummary } from "./spokenSummary";
import { speechChunks, spokenText } from "./spokenText";

const STORAGE_KEY = "shopping-assistant.readAloud";

type Choice = "on" | "off" | null;

const storedChoice = (): Choice => {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value === "on" || value === "off" ? value : null;
  } catch {
    return null;
  }
};

let choice: Choice = typeof window === "undefined" ? null : storedChoice();
let voiceUsed = false;
const listeners = new Set<() => void>();

const notify = () => listeners.forEach((listener) => listener());

export const speechOutputSupported = (): boolean =>
  SPEECH.output.enabled &&
  typeof window !== "undefined" &&
  "speechSynthesis" in window &&
  typeof window.SpeechSynthesisUtterance === "function";

/** The shopper's own choice wins; otherwise on once they have used the microphone. */
export const readAloudEnabled = (): boolean =>
  choice === "on" || (choice === null && voiceUsed && SPEECH.output.onAfterVoiceInput);

export const stopSpeaking = (): void => {
  if (speechOutputSupported()) window.speechSynthesis.cancel();
};

export const setReadAloud = (on: boolean): void => {
  choice = on ? "on" : "off";
  try {
    window.localStorage.setItem(STORAGE_KEY, choice);
  } catch {
    // Private browsing: the choice lasts for this page only.
  }
  if (!on) stopSpeaking();
  notify();
};

/** Called when the shopper starts talking: stop any reply being read, and turn read-aloud on. */
export const noteVoiceInput = (): void => {
  stopSpeaking();
  if (!voiceUsed) {
    voiceUsed = true;
    notify();
  }
};

const pickVoice = (lang: string): SpeechSynthesisVoice | undefined => {
  const voices = window.speechSynthesis.getVoices();
  const base = lang.split("-")[0].toLowerCase();
  const matching = voices.filter((voice) => voice.lang.toLowerCase().startsWith(base));
  const exact = matching.filter((voice) => voice.lang.toLowerCase() === lang.toLowerCase());
  const ranked = [...exact, ...matching];
  return (
    (SPEECH.output.preferLocalVoice ? ranked.find((voice) => voice.localService) : undefined) ??
    ranked.find((voice) => voice.default) ??
    ranked[0]
  );
};

/** Read a finished reply aloud, if read-aloud is on. Replaces anything still being read. */
export const speakReply = (markdown: string): void => {
  if (!speechOutputSupported() || !readAloudEnabled()) return;
  const heard = SPEECH.output.summarize ? spokenSummary(markdown) : markdown;
  const chunks = speechChunks(spokenText(heard));
  if (chunks.length === 0) return;

  const synth = window.speechSynthesis;
  synth.cancel();
  const lang = speechLang();
  const voice = pickVoice(lang);
  for (const chunk of chunks) {
    const utterance = new window.SpeechSynthesisUtterance(chunk);
    utterance.lang = voice?.lang ?? lang;
    if (voice) utterance.voice = voice;
    utterance.rate = SPEECH.output.rate;
    synth.speak(utterance);
  }
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const useReadAloud = (): boolean => useSyncExternalStore(subscribe, readAloudEnabled, readAloudEnabled);

/** For tests: forget the choice and the microphone use. */
export const resetReadAloud = (): void => {
  choice = null;
  voiceUsed = false;
  notify();
};

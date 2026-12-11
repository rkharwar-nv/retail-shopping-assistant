// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { useSyncExternalStore } from "react";
import { config } from "../../config/config";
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

// Chrome loads its voice list lazily; asking early means it is ready by the first reply.
if (speechOutputSupported()) window.speechSynthesis.getVoices();

/** The shopper's own choice wins; otherwise on once they have used the microphone. */
export const readAloudEnabled = (): boolean =>
  choice === "on" || (choice === null && voiceUsed && SPEECH.output.onAfterVoiceInput);

/** Bumped by every new reply and every stop, so a spoken version that arrives late is dropped. */
let generation = 0;

export const stopSpeaking = (): void => {
  generation += 1;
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

export const pickVoice = (
  voices: SpeechSynthesisVoice[],
  lang: string
): SpeechSynthesisVoice | undefined => {
  const base = lang.split("-")[0].toLowerCase();
  const matching = voices.filter((voice) => voice.lang.toLowerCase().startsWith(base));
  for (const name of SPEECH.output.voices) {
    const preferred = matching.find((voice) => voice.name.startsWith(name));
    if (preferred) return preferred;
  }
  const exact = matching.filter((voice) => voice.lang.toLowerCase() === lang.toLowerCase());
  const ranked = [...exact, ...matching];
  return (
    (SPEECH.output.preferLocalVoice ? ranked.find((voice) => voice.localService) : undefined) ??
    ranked.find((voice) => voice.default) ??
    ranked[0]
  );
};

const fetchBrief = async (markdown: string): Promise<string> => {
  try {
    const response = await fetch(`${config.api.baseUrl}${SPEECH.output.briefPath}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text: markdown }),
    });
    if (!response.ok) return "";
    const body = await response.json();
    return typeof body?.spoken === "string" ? body.spoken : "";
  } catch {
    return "";
  }
};

/** What to say for a reply: the server's spoken version, else a trimmed reply. */
const textToSpeak = async (markdown: string): Promise<string> => {
  if (SPEECH.output.verbatim) return spokenText(markdown);
  const brief = SPEECH.output.brief ? await fetchBrief(markdown) : "";
  return spokenText(brief || spokenSummary(markdown));
};

const speak = (text: string): void => {
  const synth = window.speechSynthesis;
  synth.cancel();
  const lang = speechLang();
  const voice = pickVoice(synth.getVoices(), lang);
  for (const chunk of speechChunks(text)) {
    const utterance = new window.SpeechSynthesisUtterance(chunk);
    utterance.lang = voice?.lang ?? lang;
    if (voice) utterance.voice = voice;
    utterance.rate = SPEECH.output.rate;
    utterance.pitch = SPEECH.output.pitch;
    synth.speak(utterance);
  }
};

/** Read a finished reply aloud, if read-aloud is on. Replaces anything still being read. */
export const speakReply = async (markdown: string): Promise<void> => {
  if (!speechOutputSupported() || !readAloudEnabled() || !markdown.trim()) return;
  stopSpeaking();
  const mine = generation;
  const text = await textToSpeak(markdown);
  if (mine !== generation || !text || !readAloudEnabled()) return;
  speak(text);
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

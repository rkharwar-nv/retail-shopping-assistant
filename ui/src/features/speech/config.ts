// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

export const SPEECH = {
  /** BCP 47 language tag for listening and speaking; empty uses the browser's language. */
  lang: "",
  input: {
    /** Show the microphone button in browsers that support speech recognition. */
    enabled: true,
    /** Send the message as soon as the shopper stops talking; false leaves it in the box to edit. */
    autoSend: true,
  },
  output: {
    /** Show the read-aloud button in browsers that support speech synthesis. */
    enabled: true,
    /** Start reading replies aloud once the shopper speaks, unless they have turned it off. */
    onAfterVoiceInput: true,
    /** Prefer voices that run on the device over ones the browser streams from a server. */
    preferLocalVoice: true,
    /** Read product lists as names and prices only; false reads the reply exactly as shown. */
    summarize: true,
    rate: 1,
  },
};

export const speechLang = (): string => SPEECH.lang || navigator.language;

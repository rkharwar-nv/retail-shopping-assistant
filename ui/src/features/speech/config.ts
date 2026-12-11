// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

export const SPEECH = {
  /** BCP 47 language tag for listening; empty uses the browser's language. */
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
    /**
     * Ask the server for a short spoken version of each reply (one small model call).
     * Without it, or if it fails, product lists are read as names and prices only.
     */
    brief: true,
    /** Relative to the API base URL. */
    briefPath: "/speech/brief",
    /** Read the reply exactly as shown, ignoring both shortenings. */
    verbatim: false,
    /**
     * Voices to use, best first, matched by name. The first two are natural voices
     * Edge and Chrome stream from Microsoft and Google; Daniel is Apple's, on device.
     */
    voices: ["Microsoft Ryan Online (Natural)", "Microsoft Thomas Online (Natural)", "Google UK English Male", "Daniel"],
    /** With none of those, prefer a voice that runs on the device. */
    preferLocalVoice: true,
    rate: 0.95,
    pitch: 0.9,
  },
};

export const speechLang = (): string => SPEECH.lang || navigator.language;

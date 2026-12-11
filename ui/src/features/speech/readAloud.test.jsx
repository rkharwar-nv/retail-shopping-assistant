// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import React, { act } from "react";
import { createRoot } from "react-dom/client";

import { ReadAloudButton } from "./ReadAloudButton";
import { noteVoiceInput, readAloudEnabled, resetReadAloud, setReadAloud, speakReply } from "./readAloud";
import { speechChunks, spokenText } from "./spokenText";

global.IS_REACT_ACT_ENVIRONMENT = true;

class FakeUtterance {
  constructor(text) {
    this.text = text;
  }
}

const voices = [
  { name: "Cloud", lang: "en-US", localService: false, default: true },
  { name: "Device", lang: "en-US", localService: true, default: false },
  { name: "French", lang: "fr-FR", localService: true, default: false },
];

let synth;
let container;
let root;

beforeEach(() => {
  synth = { speak: vi.fn(), cancel: vi.fn(), getVoices: () => voices };
  window.speechSynthesis = synth;
  window.SpeechSynthesisUtterance = FakeUtterance;
  window.localStorage.clear();
  resetReadAloud();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete window.speechSynthesis;
  delete window.SpeechSynthesisUtterance;
});

const spoken = () => synth.speak.mock.calls.map(([utterance]) => utterance.text);

test("off until turned on, and then a finished reply is read in sentences", () => {
  speakReply("Hello there.");
  expect(synth.speak).not.toHaveBeenCalled();

  setReadAloud(true);
  speakReply("Here are **two** dresses. Both are under $80!");
  expect(synth.cancel).toHaveBeenCalled();
  expect(spoken()).toEqual(["Here are two dresses. Both are under $80!"]);
  expect(synth.speak.mock.calls[0][0].voice.name).toBe("Device");
});

test("using the microphone turns it on, unless the shopper turned it off", () => {
  noteVoiceInput();
  expect(readAloudEnabled()).toBe(true);

  setReadAloud(false);
  noteVoiceInput();
  expect(readAloudEnabled()).toBe(false);
  expect(window.localStorage.getItem("shopping-assistant.readAloud")).toBe("off");
});

test("starting to talk stops a reply being read", () => {
  setReadAloud(true);
  synth.cancel.mockClear();
  noteVoiceInput();
  expect(synth.cancel).toHaveBeenCalled();
});

test("the button shows and flips the setting", () => {
  act(() => root.render(<ReadAloudButton />));
  const button = container.querySelector("button");
  expect(button.getAttribute("aria-pressed")).toBe("false");

  act(() => button.click());
  expect(readAloudEnabled()).toBe(true);
  expect(button.getAttribute("aria-label")).toBe("Stop reading replies aloud");

  act(() => button.click());
  expect(readAloudEnabled()).toBe(false);
  expect(synth.cancel).toHaveBeenCalled();
});

test("the button is hidden where the browser can't speak", () => {
  delete window.speechSynthesis;
  act(() => root.render(<ReadAloudButton />));
  expect(container.querySelector("button")).toBeNull();
});

test("markdown, links and emoji are not read out", () => {
  const reply = [
    "## Top picks 👗",
    "",
    "- **Wavy Embroidered Dress** — $69.99",
    "- [Coral Silk Maxi](https://shop.example/coral) — $99.99",
    "",
    "Want me to add one to your cart? 😊",
  ].join("\n");
  expect(spokenText(reply)).toBe(
    "Top picks. Wavy Embroidered Dress — $69.99, Coral Silk Maxi — $99.99. Want me to add one to your cart?"
  );
});

test("long text is split at sentence ends", () => {
  const sentence = "This sentence is about forty characters. ";
  const chunks = speechChunks(sentence.repeat(10), 100);
  expect(chunks.length).toBeGreaterThan(3);
  chunks.forEach((chunk) => {
    expect(chunk.length).toBeLessThanOrEqual(100);
    expect(chunk.endsWith(".")).toBe(true);
  });
});

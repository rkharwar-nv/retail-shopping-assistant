// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import React, { act } from "react";
import { createRoot } from "react-dom/client";

import { ReadAloudButton } from "./ReadAloudButton";
import {
  noteVoiceInput,
  pickVoice,
  readAloudEnabled,
  resetReadAloud,
  setReadAloud,
  speakReply,
  stopSpeaking,
} from "./readAloud";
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
let brief;
let container;
let root;

beforeEach(() => {
  synth = { speak: vi.fn(), cancel: vi.fn(), getVoices: () => voices };
  window.speechSynthesis = synth;
  window.SpeechSynthesisUtterance = FakeUtterance;
  brief = { spoken: "" };
  global.fetch = vi.fn(() => Promise.resolve({ ok: true, json: () => Promise.resolve(brief) }));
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

test("off until turned on, and then the server's spoken version is read", async () => {
  await speakReply("Hello there.");
  expect(synth.speak).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();

  setReadAloud(true);
  brief = { spoken: "Good evening. Two dresses for you, both under eighty dollars." };
  await speakReply("Here are **two** dresses. Both are under $80!");
  expect(fetch).toHaveBeenCalledWith("/api/speech/brief", expect.objectContaining({ method: "POST" }));
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual({ text: "Here are **two** dresses. Both are under $80!" });
  expect(spoken()).toEqual(["Good evening. Two dresses for you, both under eighty dollars."]);
  expect(synth.speak.mock.calls[0][0].pitch).toBeLessThan(1);
});

test("without a spoken version from the server, a trimmed reply is read", async () => {
  setReadAloud(true);
  global.fetch = vi.fn(() => Promise.reject(new Error("offline")));
  await speakReply("Two picks:\n\n1. **Wavy Dress** — $69.99\n   - cotton\n2. **Coral Maxi** — $99.99");
  expect(spoken()).toEqual(["Two picks: Wavy Dress, $69.99; and Coral Maxi, $99.99."]);
});

test("a spoken version that arrives after the shopper moved on is dropped", async () => {
  setReadAloud(true);
  let answer;
  global.fetch = vi.fn(() => new Promise((resolve) => (answer = resolve)));
  const pending = speakReply("A reply.");
  stopSpeaking();
  answer({ ok: true, json: () => Promise.resolve({ spoken: "Too late." }) });
  await pending;
  expect(synth.speak).not.toHaveBeenCalled();
});

test("a British male voice is preferred, then one on the device", () => {
  const british = { name: "Google UK English Male", lang: "en-GB", localService: false, default: false };
  expect(pickVoice([...voices, british], "en-US").name).toBe("Google UK English Male");
  expect(pickVoice(voices, "en-US").name).toBe("Device");
  expect(pickVoice([british, ...voices], "fr-FR").name).toBe("French");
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

test("a real numbered reply: no list numbers, and prices stay whole", () => {
  const reply =
    "Here are two summer dresses:\n\n" +
    "1. **Wavy Embroidered Dress** — $69.99\n   - 100% cotton, maxi length. Sizes 2–12.\n\n" +
    "2. **Ocean Breeze Maxi Dress** — $189.99\n   - Sleeveless, V-neck.\n\n" +
    "Would you like more details?";
  const text = spokenText(reply);
  expect(text).toBe(
    "Here are two summer dresses: Wavy Embroidered Dress — $69.99, 100% cotton, maxi length. Sizes 2–12. " +
      "Ocean Breeze Maxi Dress — $189.99, Sleeveless, V-neck. Would you like more details?"
  );
  const chunks = speechChunks(text, 60);
  expect(chunks.join(" ")).toBe(text);
  chunks.forEach((chunk) => expect(chunk).not.toMatch(/\$\d+\.$/));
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

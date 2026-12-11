// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { toast } from "react-toastify";

import { MicButton } from "./MicButton";
import { readAloudEnabled, resetReadAloud } from "./readAloud";
import { messageForError, transcriptOf } from "./recognition";

global.IS_REACT_ACT_ENVIRONMENT = true;

let instances;

class FakeRecognition {
  constructor() {
    this.start = vi.fn();
    this.stop = vi.fn(() => this.onend?.());
    this.abort = vi.fn();
    instances.push(this);
  }

  hear(...phrases) {
    const results = phrases.map((transcript, index) => ({
      isFinal: index < phrases.length - 1,
      0: { transcript },
    }));
    this.onresult?.({ results });
  }
}

let container;
let root;

beforeEach(() => {
  instances = [];
  window.localStorage.clear();
  resetReadAloud();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  delete window.SpeechRecognition;
  delete window.webkitSpeechRecognition;
  vi.restoreAllMocks();
});

const render = (props) => act(() => root.render(<MicButton onText={vi.fn()} onSend={vi.fn()} {...props} />));
const button = () => container.querySelector("button");

test("renders nothing when the browser has no speech recognition", () => {
  render();
  expect(button()).toBeNull();
});

test("shows words as they arrive and sends the message when the shopper stops", () => {
  window.webkitSpeechRecognition = FakeRecognition;
  const onText = vi.fn();
  const onSend = vi.fn();
  render({ onText, onSend });

  act(() => button().click());
  const recognition = instances[0];
  expect(recognition.start).toHaveBeenCalled();
  expect(recognition.interimResults).toBe(true);
  expect(button().getAttribute("aria-label")).toBe("Stop listening");

  act(() => recognition.hear("show me "));
  act(() => recognition.hear("show me ", "red dresses"));
  expect(onText).toHaveBeenLastCalledWith("show me red dresses");
  expect(onSend).not.toHaveBeenCalled();

  act(() => recognition.onend());
  expect(onSend).toHaveBeenCalledWith("show me red dresses");
  expect(readAloudEnabled()).toBe(true);
  expect(button().getAttribute("aria-label")).toBe("Speak your message");
});

test("clicking while listening stops and keeps what was heard", () => {
  window.SpeechRecognition = FakeRecognition;
  const onSend = vi.fn();
  render({ onSend });

  act(() => button().click());
  act(() => instances[0].hear("boots"));
  act(() => button().click());

  expect(instances[0].stop).toHaveBeenCalled();
  expect(onSend).toHaveBeenCalledWith("boots");
});

test("an error is reported and nothing is sent", () => {
  window.SpeechRecognition = FakeRecognition;
  const error = vi.spyOn(toast, "error").mockImplementation(() => "");
  const onSend = vi.fn();
  render({ onSend });

  act(() => button().click());
  act(() => instances[0].hear("half a sent"));
  act(() => instances[0].onerror({ error: "network" }));
  act(() => instances[0].onend());

  expect(error).toHaveBeenCalledWith(messageForError("network"));
  expect(onSend).not.toHaveBeenCalled();
});

test("silence sends nothing", () => {
  window.SpeechRecognition = FakeRecognition;
  const onSend = vi.fn();
  render({ onSend });

  act(() => button().click());
  act(() => instances[0].onend());

  expect(onSend).not.toHaveBeenCalled();
});

test("disabled while the assistant is answering, but never stuck listening", () => {
  window.SpeechRecognition = FakeRecognition;
  render({ disabled: true });
  expect(button().disabled).toBe(true);

  render({ disabled: false });
  act(() => button().click());
  render({ disabled: true });
  expect(button().disabled).toBe(false);
});

test("helpers", () => {
  expect(transcriptOf({ results: [{ 0: { transcript: " a " } }, { 0: { transcript: "b " } }] })).toBe("a b");
  expect(messageForError("aborted")).toBeNull();
  expect(messageForError("not-allowed")).toMatch(/blocked/);
});

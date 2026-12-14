// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";

import { KIOSK } from "./config";
import { talkKey, talkKeyLabel, usePushToTalk } from "./usePushToTalk";

global.IS_REACT_ACT_ENVIRONMENT = true;

let container;
let root;
let talk;
let client;

const Probe = ({ enabled = true }) => {
  talk = usePushToTalk(() => client, enabled);
  return null;
};

const key = (type, code = "Space", repeat = false) =>
  act(() => {
    window.dispatchEvent(new KeyboardEvent(type, { code, repeat }));
  });

beforeEach(() => {
  vi.useFakeTimers();
  client = { mic: [], sent: [], enableMic(on) { this.mic.push(on); }, sendClientMessage(type, data) { this.sent.push([type, data]); } };
  container = document.createElement("div");
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  vi.useRealTimers();
});

test("Holding the talk key turns the mic on and tells the agent; letting go turns it off after the tail", () => {
  act(() => root.render(<Probe />));
  key("keydown");
  expect(talk.held).toBe(true);
  expect(client.mic).toEqual([true]);
  expect(client.sent).toEqual([["push_to_talk", { held: true }]]);

  key("keyup");
  expect(talk.held).toBe(false);
  expect(client.mic).toEqual([true]);
  act(() => vi.advanceTimersByTime(KIOSK.releaseTailMs));
  expect(client.mic).toEqual([true, false]);
  expect(client.sent.at(-1)).toEqual(["push_to_talk", { held: false }]);
});

test("Key repeat while held, and other keys, change nothing", () => {
  act(() => root.render(<Probe />));
  key("keydown");
  key("keydown", "Space", true);
  key("keydown", "KeyA");
  expect(client.mic).toEqual([true]);
});

test("Pressing again within the tail keeps the mic on, with no gap", () => {
  act(() => root.render(<Probe />));
  key("keydown");
  key("keyup");
  key("keydown");
  act(() => vi.advanceTimersByTime(KIOSK.releaseTailMs * 2));
  expect(client.mic).toEqual([true]);
  expect(talk.held).toBe(true);
});

test("The on-screen button works the same way", () => {
  act(() => root.render(<Probe />));
  act(() => talk.press());
  act(() => talk.release());
  act(() => vi.advanceTimersByTime(KIOSK.releaseTailMs));
  expect(client.mic).toEqual([true, false]);
});

test("Off, nothing is heard from the key", () => {
  act(() => root.render(<Probe enabled={false} />));
  key("keydown");
  expect(client.mic).toEqual([]);
});

test("The key can come from the address, for a pedal that types another key", () => {
  expect(talkKey("?ptt_key=F13")).toBe("F13");
  expect(talkKey("")).toBe(KIOSK.pushToTalkKey);
  expect(talkKeyLabel("KeyT")).toBe("T");
  expect(talkKeyLabel("Space")).toBe("Space");
});

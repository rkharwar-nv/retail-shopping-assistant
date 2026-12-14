// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

import { expect, test } from "vitest";
import { frameSizeFor, LANDSCAPE_FRAME, parseFrameSetting, PORTRAIT_FRAME, TRY_ON } from "./config";
import { SocketLike, TryOnStatus, TryOnStream } from "./tryOnStream";

class FakeSocket implements SocketLike {
  binaryType = "blob";
  readyState = 1;
  bufferedAmount = 0;
  sent: (string | Blob)[] = [];
  onmessage: SocketLike["onmessage"] = null;
  onclose: SocketLike["onclose"] = null;
  onerror: SocketLike["onerror"] = null;
  send(data: string | Blob) {
    this.sent.push(data);
  }
  close() {
    this.readyState = 3;
    this.onclose?.({});
  }
  server(message: Record<string, unknown> | ArrayBuffer) {
    this.onmessage?.({ data: message instanceof ArrayBuffer ? message : JSON.stringify(message) });
  }
  json(): Record<string, unknown>[] {
    return this.sent.filter((item): item is string => typeof item === "string").map((item) => JSON.parse(item));
  }
}

const garment = { prompt: "Replace ... the dress in [image1]", refImage: "data:image/jpeg;base64,AAAA" };

const open = () => {
  const socket = new FakeSocket();
  const statuses: TryOnStatus[] = [];
  const frames: Blob[] = [];
  const notices: string[] = [];
  const stream = new TryOnStream(
    "ws://host/tryon/ws",
    garment,
    {
      onStatus: (status) => statuses.push(status),
      onFrame: (frame) => frames.push(frame),
      onNotice: (notice) => notices.push(notice),
    },
    () => socket
  );
  return { socket, stream, statuses, frames, notices };
};

const streaming = () => {
  const session = open();
  session.socket.server({ type: "session_granted" });
  session.socket.server({ type: "started", width: TRY_ON.width, height: TRY_ON.height });
  session.socket.sent = [];
  return session;
};

test("Nothing is sent until the server grants the session, then start carries the garment", () => {
  const { socket, statuses } = open();
  socket.server({ type: "queue_position", ahead: 1 });
  expect(socket.sent).toEqual([]);

  socket.server({ type: "session_granted" });
  const [start] = socket.json();
  expect(start).toMatchObject({
    type: "start",
    prompt: garment.prompt,
    ref_image: garment.refImage,
    width: 480,
    height: 832,
    input_codec: "mjpeg",
    output_codec: "mjpeg",
  });
  socket.server({ type: "started" });
  expect(statuses).toEqual(["connecting", "queued", "starting", "streaming"]);
});

test("Frames are sent only while streaming, as metadata then JPEG bytes", () => {
  const { socket, stream } = open();
  stream.sendFrame(new Blob(["early"]));
  expect(socket.sent).toEqual([]);

  socket.server({ type: "session_granted" });
  socket.server({ type: "started" });
  socket.sent = [];
  const jpeg = new Blob(["frame"], { type: "image/jpeg" });
  stream.sendFrame(jpeg, 1234);
  expect(JSON.parse(socket.sent[0] as string)).toEqual({ type: "frame_meta", seq: 1, t_capture_ms: 1234 });
  expect(socket.sent[1]).toBe(jpeg);
});

test("A backed-up connection skips frames instead of queueing them", () => {
  const { socket, stream } = streaming();
  socket.bufferedAmount = TRY_ON.maxBufferedBytes;
  expect(stream.canSendFrame()).toBe(false);
  stream.sendFrame(new Blob(["frame"]));
  expect(socket.sent).toEqual([]);
});

test("Dressed frames are shown and acknowledged every few frames", () => {
  const { socket, frames } = streaming();
  for (let i = 0; i < TRY_ON.ackEvery; i += 1) {
    socket.server({ type: "output_frame", source_seq: i + 1 });
    socket.server(new ArrayBuffer(8));
  }
  expect(frames).toHaveLength(TRY_ON.ackEvery);
  expect(frames[0].type).toBe("image/jpeg");
  expect(socket.json()).toEqual([{ type: "ack", recv: TRY_ON.ackEvery }]);

  socket.server({ type: "chunk_done" });
  expect(socket.json()).toHaveLength(2);
});

test("Changing garment pauses frames until the server restarts with the new garment", () => {
  const { socket, stream, statuses } = streaming();
  const next = { prompt: "the blouse in [image1]", refImage: "data:image/jpeg;base64,BBBB" };
  stream.changeGarment(next);
  expect(socket.json()[0]).toMatchObject({ type: "change_garment", prompt: next.prompt, ref_image: next.refImage });
  expect(stream.canSendFrame()).toBe(false);

  socket.server({ type: "started" });
  expect(stream.canSendFrame()).toBe(true);
  expect(statuses.slice(-2)).toEqual(["switching", "streaming"]);
});

test("Frames still of the old garment are known as such until the server confirms the change", () => {
  const { socket, stream } = streaming();
  expect(stream.wearing).toBe(garment);
  const next = { prompt: "the blouse in [image1]", refImage: "data:image/jpeg;base64,BBBB" };
  stream.changeGarment(next);
  expect(stream.wearing).toBe(garment);

  socket.server({ type: "garment_change_rejected", message: "Previous garment is still draining." });
  expect(stream.wearing).toBe(garment);
  stream.changeGarment(next);
  socket.server({ type: "started" });
  expect(stream.wearing).toBe(next);
});

test("A garment asked for mid-switch is sent once the server is streaming again, latest first", () => {
  const { socket, stream } = streaming();
  const second = { prompt: "second", refImage: "data:image/jpeg;base64,BBBB" };
  const third = { prompt: "third", refImage: "data:image/jpeg;base64,CCCC" };
  stream.changeGarment(second);
  stream.changeGarment(garment);
  stream.changeGarment(third);
  expect(socket.json().filter((m) => m.type === "change_garment")).toHaveLength(1);

  socket.server({ type: "started", width: TRY_ON.width, height: TRY_ON.height });
  const changes = socket.json().filter((m) => m.type === "change_garment");
  expect(changes).toHaveLength(2);
  expect(changes[1]).toMatchObject({ prompt: "third" });
  expect(stream.currentStatus).toBe("switching");
});

test("A garment asked for while starting follows the start", () => {
  const { socket, stream } = open();
  socket.server({ type: "session_granted" });
  stream.changeGarment({ prompt: "second", refImage: "data:image/jpeg;base64,BBBB" });
  socket.server({ type: "started", width: TRY_ON.width, height: TRY_ON.height });
  expect(socket.json().map((m) => m.type)).toEqual(["start", "change_garment"]);
});

test("A refused garment change keeps the stream running and tells the shopper", () => {
  const { socket, stream, notices } = streaming();
  stream.changeGarment(garment);
  socket.server({ type: "garment_change_rejected", message: "Previous garment is still draining. Try again." });
  expect(stream.currentStatus).toBe("streaming");
  expect(notices).toEqual(["Previous garment is still draining. Try again."]);
});

test("A server error or timeout ends the session", () => {
  const { socket, stream, notices } = streaming();
  socket.server({ type: "session_timeout", message: "released after 120s idle" });
  expect(stream.currentStatus).toBe("closed");
  expect(socket.readyState).toBe(3);
  expect(notices).toEqual(["released after 120s idle"]);
});

test("Stop tells the server and closes the socket", () => {
  const { socket, stream } = streaming();
  stream.stop();
  expect(socket.json()).toEqual([{ type: "stop" }]);
  expect(stream.currentStatus).toBe("closed");
});

test("A landscape session starts and changes garments at 832x480, the size WearAct requires to stay put", () => {
  const socket = new FakeSocket();
  const noop = () => undefined;
  const stream = new TryOnStream(
    "ws://host/tryon/ws",
    garment,
    { onStatus: noop, onFrame: noop, onNotice: noop },
    () => socket,
    LANDSCAPE_FRAME
  );
  socket.server({ type: "session_granted" });
  socket.server({ type: "started" });
  stream.changeGarment({ prompt: "second", refImage: "data:image/jpeg;base64,BBBB" });
  const [start, change] = socket.json();
  expect(start).toMatchObject({ type: "start", width: 832, height: 480 });
  expect(change).toMatchObject({ type: "change_garment", width: 832, height: 480 });
});

test("Auto picks WearAct's trained shape closest to the try-on box", () => {
  expect(frameSizeFor(1520, 830)).toEqual({ width: 832, height: 480 }); // 16:9 screen, rack beside
  expect(frameSizeFor(1100, 800)).toEqual({ width: 736, height: 544 }); // 4:3 screen
  expect(frameSizeFor(1000, 1000)).toEqual({ width: 640, height: 640 });
  expect(frameSizeFor(1080, 1500)).toEqual({ width: 544, height: 736 });
  expect(frameSizeFor(1080, 1700)).toEqual(PORTRAIT_FRAME); // portrait kiosk
  expect(frameSizeFor(0, 0)).toEqual(PORTRAIT_FRAME);
});

test("The frame setting is auto or a trained shape; anything else is refused", () => {
  expect(parseFrameSetting(undefined)).toBe("auto");
  expect(parseFrameSetting(" Auto ")).toBe("auto");
  expect(parseFrameSetting("832x480")).toEqual(LANDSCAPE_FRAME);
  expect(parseFrameSetting("736X544")).toEqual({ width: 736, height: 544 });
  expect(parseFrameSetting("1920x1080")).toBeNull();
  expect(parseFrameSetting("landscape")).toBeNull();
});

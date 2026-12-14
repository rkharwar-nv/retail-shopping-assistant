// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * Client for WearAct's live camera session (`/ws`). This is the only module
 * that knows its message format:
 *
 *   server: queue_position? -> session_granted
 *   client: start {prompt, ref_image, width, height, fps, codecs}
 *   server: started {width, height}
 *   client: frame_meta {seq, t_capture_ms}, then the frame as JPEG bytes
 *   server: output_frame {...}, then the dressed frame as JPEG bytes
 *   client: ack {recv} every few frames and on chunk_done
 *   client: change_garment (same fields as start) -> started | garment_change_rejected
 *   client: stop
 */

import { PORTRAIT_FRAME, TRY_ON, type FrameSize } from "./config";

export type TryOnStatus = "connecting" | "queued" | "starting" | "streaming" | "switching" | "closed";

export interface GarmentRequest {
  prompt: string;
  /** Data URL of the garment photo. */
  refImage: string;
}

export interface TryOnStreamHandlers {
  onStatus: (status: TryOnStatus, detail?: string) => void;
  onFrame: (jpeg: Blob) => void;
  /** Something the shopper should see; the session may still be running. */
  onNotice: (message: string) => void;
}

/** The subset of WebSocket used here, so tests can pass a fake. */
export interface SocketLike {
  binaryType: string;
  readyState: number;
  bufferedAmount: number;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: unknown) => void) | null;
  onerror: ((event: unknown) => void) | null;
  send: (data: string | Blob) => void;
  close: () => void;
}

const OPEN = 1;

export class TryOnStream {
  private socket: SocketLike;
  private status: TryOnStatus = "connecting";
  private garment: GarmentRequest;
  private sentFrames = 0;
  private receivedFrames = 0;
  /** A garment asked for while the server was still starting or switching. */
  private changePending = false;
  private asked: GarmentRequest | null = null;
  private worn: GarmentRequest | null = null;

  constructor(
    url: string,
    garment: GarmentRequest,
    private handlers: TryOnStreamHandlers,
    createSocket: (url: string) => SocketLike = (target) =>
      new WebSocket(target) as unknown as SocketLike,
    /** Fixed for the session: WearAct rejects a garment change that alters it. */
    private size: FrameSize = PORTRAIT_FRAME
  ) {
    this.garment = garment;
    this.socket = createSocket(url);
    this.socket.binaryType = "arraybuffer";
    this.socket.onmessage = (event) => this.receive(event.data);
    this.socket.onclose = () => this.setStatus("closed");
    this.socket.onerror = () => this.handlers.onNotice("Lost the connection to the try-on server.");
    this.handlers.onStatus(this.status);
  }

  get currentStatus(): TryOnStatus {
    return this.status;
  }

  /**
   * The garment in the frames arriving now. Until the server confirms a change, they are
   * still of the one before; it drains those before it confirms.
   */
  get wearing(): GarmentRequest | null {
    return this.worn;
  }

  /** True when a camera frame can be sent now; frames are skipped otherwise. */
  canSendFrame(): boolean {
    return (
      this.status === "streaming" &&
      this.socket.readyState === OPEN &&
      this.socket.bufferedAmount < TRY_ON.maxBufferedBytes
    );
  }

  sendFrame(jpeg: Blob, capturedAtMs: number = Date.now()): void {
    if (!this.canSendFrame()) return;
    this.sentFrames += 1;
    this.sendJson({ type: "frame_meta", seq: this.sentFrames, t_capture_ms: capturedAtMs });
    this.socket.send(jpeg);
  }

  /**
   * Before `start` is sent, the start itself carries the latest garment. Once it is sent,
   * a change waits for the server to be streaming again and then sends the latest one.
   */
  changeGarment(garment: GarmentRequest): void {
    this.garment = garment;
    if (this.status === "starting" || this.status === "switching") {
      this.changePending = true;
      return;
    }
    if (this.status !== "streaming") return;
    this.sendChange();
  }

  private sendChange(): void {
    this.changePending = false;
    this.setStatus("switching");
    this.sendJson(this.sessionMessage("change_garment"));
  }

  stop(): void {
    if (this.socket.readyState === OPEN) this.sendJson({ type: "stop" });
    this.socket.close();
    this.setStatus("closed");
  }

  private receive(data: unknown): void {
    if (typeof data !== "string") {
      this.receivedFrames += 1;
      if (this.receivedFrames % TRY_ON.ackEvery === 0) this.ack();
      this.handlers.onFrame(new Blob([data as ArrayBuffer], { type: "image/jpeg" }));
      return;
    }
    let message: Record<string, unknown>;
    try {
      message = JSON.parse(data);
    } catch {
      return;
    }
    switch (message.type) {
      case "queue_position":
        this.setStatus("queued", `${Number(message.ahead) || 0} ahead`);
        break;
      case "session_granted":
        this.setStatus("starting");
        this.sendJson(this.sessionMessage("start"));
        break;
      case "started":
        this.worn = this.asked;
        this.setStatus("streaming");
        if (this.changePending) this.sendChange();
        break;
      case "chunk_done":
        this.ack();
        break;
      case "garment_change_rejected":
        this.setStatus("streaming");
        this.handlers.onNotice(String(message.message || "The garment could not be changed yet."));
        if (this.changePending) this.sendChange();
        break;
      case "session_timeout":
      case "error":
        this.handlers.onNotice(String(message.message || "The try-on session ended."));
        this.socket.close();
        this.setStatus("closed");
        break;
      default:
        break;
    }
  }

  private sessionMessage(type: "start" | "change_garment"): Record<string, unknown> {
    this.asked = this.garment;
    return {
      type,
      prompt: this.garment.prompt,
      ref_image: this.garment.refImage,
      width: this.size.width,
      height: this.size.height,
      fps: TRY_ON.fps,
      input_codec: "mjpeg",
      output_codec: "mjpeg",
      gate_enabled: false,
    };
  }

  private ack(): void {
    this.sendJson({ type: "ack", recv: this.receivedFrames });
  }

  private sendJson(message: Record<string, unknown>): void {
    if (this.socket.readyState === OPEN) this.socket.send(JSON.stringify(message));
  }

  private setStatus(status: TryOnStatus, detail?: string): void {
    if (this.status === "closed" && status !== "closed") return;
    if (this.status === status && detail === undefined) return;
    this.status = status;
    this.handlers.onStatus(status, detail);
  }
}

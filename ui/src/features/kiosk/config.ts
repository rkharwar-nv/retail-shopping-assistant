// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

export const KIOSK = {
  /**
   * The voice agent (voice_kiosk/agent), reached through this server so one forwarded
   * port serves the page, the API and the agent's WebRTC signalling.
   */
  agentUrl: import.meta.env.VITE_KIOSK_AGENT_URL || "/kiosk-agent",
  wakePhrase: "Hey Avi",
  /** Seconds between attempts to reconnect to the agent. */
  reconnectSeconds: 3,
  /**
   * Start without the operator's click, as a kiosk browser does when allowed to use the
   * microphone and play sound unprompted. Set with ?autostart=1.
   */
  autostartParam: "autostart",
  /**
   * The shape of the try-on video: "auto" picks WearAct's trained shape closest to the
   * try-on box when it opens; "832x480", "736x544", "640x640", "544x736" or "480x832" fixes
   * it. Set KIOSK_TRY_ON_FRAME in one_machine/wearact.env (start_all.sh passes it here), or
   * ?tryon_frame=832x480 on one screen's URL, which wins.
   */
  tryOnFrame: import.meta.env.VITE_KIOSK_TRY_ON_FRAME || "auto",
  tryOnFrameParam: "tryon_frame",
  examples: ["Do you have any black dresses?", "Tell me about number two.", "Add number one in size 4."],
};

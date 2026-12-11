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
  examples: ["Do you have any black dresses?", "Tell me about number two.", "Add number one in size 4."],
};

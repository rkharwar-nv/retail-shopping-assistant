// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

export const KIOSK = {
  /**
   * The voice agent (voice_kiosk/agent), reached through this server so one forwarded
   * port serves the page, the API and the agent's WebRTC signalling.
   */
  agentUrl: import.meta.env.VITE_KIOSK_AGENT_URL || "/kiosk-agent",
  wakePhrase: "Hey Avi",
  /**
   * The microphone is on only while the talk key or on-screen button is held. "off" gives an
   * open microphone woken by the wake phrase. KIOSK_PUSH_TO_TALK in one_machine/wearact.env
   * sets it here and in the voice agent, which must agree.
   */
  pushToTalk: (import.meta.env.VITE_KIOSK_PUSH_TO_TALK || "on") !== "off",
  /** A KeyboardEvent.code; ?ptt_key=F13 on the address wins, for a pedal that types F13. */
  pushToTalkKey: "Space",
  pushToTalkKeyParam: "ptt_key",
  /** The microphone stays on this long after the release, so the last word gets through. */
  releaseTailMs: 400,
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
  /**
   * "curated": the mirror opens with the looks in kiosk_looks.json (scripts/build_kiosk_looks.py)
   * cycling until a shopper asks for something; "off": it opens with the first search.
   * KIOSK_LOOKS in one_machine/wearact.env sets it.
   */
  looks: import.meta.env.VITE_KIOSK_LOOKS || "curated",
  looksUrl: "/kiosk_looks.json",
  /**
   * The GPU's load in the top bar, from one_machine/gpu_stats.py (start_all.sh runs it).
   * KIOSK_GPU_STATS="off" in one_machine/wearact.env hides it; so does ?gpu=0 on the address.
   */
  gpuStats: (import.meta.env.VITE_KIOSK_GPU_STATS || "on") !== "off",
  gpuStatsParam: "gpu",
  gpuStatsUrl: "/gpu-stats/gpu",
  gpuStatsSeconds: 1,
  examples: ["Try a cream sweater with a black skirt", "Keep this skirt, show me tops", "Add this outfit in size 6"],
};

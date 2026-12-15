// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/// <reference types="vitest/config" />
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

const ORCHESTRATOR = process.env.ORCHESTRATOR_URL || "http://localhost:8009";
const KIOSK_AGENT = process.env.KIOSK_AGENT_URL || "http://127.0.0.1:7860";
const TRY_ON_SERVER = process.env.TRY_ON_URL || "http://127.0.0.1:7997";
const GPU_STATS = process.env.GPU_STATS_URL || "http://127.0.0.1:7996";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: true,
    port: Number(process.env.PORT) || 3000,
    strictPort: true,
    proxy: {
      // The UI calls the relative `/api` it uses behind nginx, so one forwarded
      // port serves both the page and the API. `VITE_API_BASE_URL` set to an
      // absolute orchestrator URL is resolved by the browser instead, and
      // fails whenever the browser is not on the machine running the services.
      "/api": {
        target: ORCHESTRATOR,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/api/, ""),
        configure: (proxy) => {
          // Server-sent events must not be buffered, or the reply arrives in
          // one lump at the end of the turn instead of streaming.
          proxy.on("proxyRes", (proxyRes) => {
            proxyRes.headers["cache-control"] = "no-cache, no-transform";
          });
        },
      },
      // The voice kiosk's agent (voice_kiosk/agent): WebRTC signalling for /voice.
      "/kiosk-agent": {
        target: KIOSK_AGENT,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/kiosk-agent/, ""),
      },
      // The GPU's load for the kiosk's meter (one_machine/gpu_stats.py).
      "/gpu-stats": {
        target: GPU_STATS,
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/gpu-stats/, ""),
      },
      // WearAct's streaming server, as nginx routes it, for the kiosk's try-on.
      "/tryon": {
        target: TRY_ON_SERVER,
        changeOrigin: true,
        ws: true,
        rewrite: (path) => path.replace(/^\/tryon/, ""),
      },
    },
  },
  build: {
    // The Dockerfile copies /app/build into nginx.
    outDir: "build",
  },
  test: {
    environment: "jsdom",
    globals: true,
  },
});

// SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
// SPDX-License-Identifier: Apache-2.0

/**
 * The GPU's load in the top bar while the kiosk runs: utilization with its last minute as a
 * line, and memory. Read every second from one_machine/gpu_stats.py; hidden when it is not
 * running, and with ?gpu=0 on the address.
 */

import React, { useEffect, useState } from "react";

import { KIOSK } from "./config";

interface GpuReading {
  name: string;
  utilization: number | null;
  memory_used_mb: number | null;
  memory_total_mb: number | null;
  power_w: number | null;
}

const HISTORY = 60;

const useGpu = (enabled: boolean) => {
  const [gpu, setGpu] = useState<GpuReading | null>(null);
  const [history, setHistory] = useState<number[]>([]);
  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    const read = async () => {
      try {
        const response = await fetch(KIOSK.gpuStatsUrl, { cache: "no-store" });
        const body = response.ok ? await response.json() : null;
        const first: GpuReading | undefined = body?.gpus?.[0];
        if (stopped) return;
        setGpu(first ?? null);
        if (first?.utilization != null) setHistory((last) => [...last, first.utilization as number].slice(-HISTORY));
      } catch {
        if (!stopped) setGpu(null);
      }
    };
    void read();
    const timer = window.setInterval(read, KIOSK.gpuStatsSeconds * 1000);
    return () => {
      stopped = true;
      window.clearInterval(timer);
    };
  }, [enabled]);
  return { gpu, history };
};

const Sparkline: React.FC<{ values: number[] }> = ({ values }) => {
  const width = 120;
  const height = 28;
  const step = width / (HISTORY - 1);
  const start = HISTORY - values.length;
  const points = values.map((value, index) => `${((start + index) * step).toFixed(1)},${(height - (value / 100) * height).toFixed(1)}`);
  return (
    <svg className="kiosk-gpu__line" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      {points.length > 1 && <polyline points={points.join(" ")} />}
    </svg>
  );
};

const KioskGpu: React.FC = () => {
  const enabled = KIOSK.gpuStats && new URLSearchParams(window.location.search).get(KIOSK.gpuStatsParam) !== "0";
  const { gpu, history } = useGpu(enabled);
  if (!gpu) return null;
  const memory =
    gpu.memory_used_mb != null && gpu.memory_total_mb
      ? `${(gpu.memory_used_mb / 1024).toFixed(0)} / ${(gpu.memory_total_mb / 1024).toFixed(0)} GB`
      : null;
  return (
    <div className="kiosk-gpu" aria-label="GPU load">
      <span className="kiosk-gpu__name">{gpu.name}</span>
      <Sparkline values={history} />
      <span className="kiosk-gpu__value">{gpu.utilization != null ? `${Math.round(gpu.utilization)}%` : "–"}</span>
      {memory && <span className="kiosk-gpu__detail">{memory}</span>}
      {gpu.power_w != null && <span className="kiosk-gpu__detail">{Math.round(gpu.power_w)} W</span>}
    </div>
  );
};

export default KioskGpu;

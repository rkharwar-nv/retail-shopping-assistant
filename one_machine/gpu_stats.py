#!/usr/bin/env python3
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""The GPUs' load as JSON, for the kiosk page's meter: GET /gpu on 127.0.0.1:7996.

The page's server runs in a container without the GPUs, so this reads nvidia-smi on the
host and the page reaches it through its proxy (/gpu-stats). nvidia-smi's utilization covers
a very short window and swings between 0 and 100 under a steady load, so it is read five times
a second and averaged over the last second. Standard library only:

    python3 one_machine/gpu_stats.py [--port 7996]
"""

from __future__ import annotations

import argparse
import json
import subprocess
import threading
from collections import deque
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

SAMPLE_MS = 200
WINDOW = 5
FIELDS = ["index", "name", "utilization.gpu", "memory.used", "memory.total", "power.draw", "temperature.gpu"]


def number(text: str) -> float | None:
    try:
        return float(text)
    except ValueError:
        return None


def parse(line: str) -> dict:
    index, name, util, used, total, power, temp = (part.strip() for part in line.split(","))
    return {
        "index": int(index),
        "name": name.removeprefix("NVIDIA "),
        "utilization": number(util),
        "memory_used_mb": number(used),
        "memory_total_mb": number(total),
        "power_w": number(power),
        "temperature_c": number(temp),
    }


def mean(values: list[float | None]) -> float | None:
    known = [value for value in values if value is not None]
    return round(sum(known) / len(known), 1) if known else None


class Sampler:
    """One nvidia-smi left running, printing every GPU every SAMPLE_MS."""

    def __init__(self):
        self.lock = threading.Lock()
        self.samples: dict[int, deque[dict]] = {}
        self.error: str | None = "starting"
        threading.Thread(target=self.run, daemon=True).start()

    def run(self):
        command = ["nvidia-smi", f"--query-gpu={','.join(FIELDS)}", "--format=csv,noheader,nounits", f"-lms={SAMPLE_MS}"]
        while True:
            try:
                with subprocess.Popen(command, stdout=subprocess.PIPE, text=True) as smi:
                    for line in smi.stdout:
                        sample = parse(line)
                        with self.lock:
                            self.samples.setdefault(sample["index"], deque(maxlen=WINDOW)).append(sample)
                            self.error = None
                with self.lock:
                    self.error = f"nvidia-smi exited with {smi.returncode}"
            except (OSError, ValueError) as error:
                with self.lock:
                    self.error = str(error)
            threading.Event().wait(2)

    def read(self) -> list[dict]:
        with self.lock:
            if self.error:
                raise RuntimeError(self.error)
            windows = {index: list(window) for index, window in sorted(self.samples.items())}
        return [
            window[-1] | {
                "utilization": mean([s["utilization"] for s in window]),
                "power_w": mean([s["power_w"] for s in window]),
            }
            for window in windows.values()
        ]


sampler: Sampler | None = None


class Handler(BaseHTTPRequestHandler):
    def do_GET(self):  # noqa: N802
        if self.path.split("?")[0] not in ("/gpu", "/gpu/"):
            self.send_error(404)
            return
        try:
            body, status = {"gpus": sampler.read()}, 200
        except RuntimeError as error:
            body, status = {"gpus": [], "error": str(error)}, 503
        data = json.dumps(body).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=7996)
    args = parser.parse_args()
    global sampler
    sampler = Sampler()
    ThreadingHTTPServer((args.host, args.port), Handler).serve_forever()


if __name__ == "__main__":
    main()

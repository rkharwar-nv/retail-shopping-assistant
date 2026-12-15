#!/usr/bin/env bash
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
#
# Stops the voice agent, and makes sure it is gone. With browser sessions still open it can
# ignore the polite signal for good, and start_all.sh would then find it "already running"
# with the old code. Restart it with: one_machine/stop_agent.sh && one_machine/start_all.sh

set -uo pipefail
cd "$(dirname "$0")/.."

pattern='^.local-run/voice-venv/bin/python -m voice_kiosk.agent.bot'
pkill -f "$pattern" || { echo "Voice agent was not running."; exit 0; }
for _ in $(seq 20); do
  pgrep -f "$pattern" > /dev/null || { echo "Voice agent stopped."; exit 0; }
  sleep 0.5
done
pkill -9 -f "$pattern"
sleep 1
pgrep -f "$pattern" > /dev/null && { echo "Voice agent would not stop." >&2; exit 1; }
echo "Voice agent stopped (forced after 10 s)."

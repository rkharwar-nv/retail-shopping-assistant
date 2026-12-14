#!/usr/bin/env bash
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
#
# Stops everything start_all.sh starts. Data is kept: the catalog index, carts,
# conversations and WearAct's weights. Start again with one_machine/start_all.sh.

set -uo pipefail
cd "$(dirname "$0")/.."

pkill -f '^.local-run/voice-venv/bin/python -m voice_kiosk.agent.bot' && echo "Voice agent stopped."
docker stop kiosk-ui kiosk-turn > /dev/null 2>&1 && echo "Kiosk page and TURN relay stopped."
if [[ -f .env ]]; then
  (set -a && . ./.env && set +a && docker compose -f docker-compose.yaml stop) && echo "Shopping assistant stopped."
fi
pkill -f '^python -m streamedit.server.app' && echo "WearAct stopped."
exit 0

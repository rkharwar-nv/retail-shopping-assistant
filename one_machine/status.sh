#!/usr/bin/env bash
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
#
# One line per part of the one-machine demo. Exits 1 if any part is down.

cd "$(dirname "$0")/.."
fail=0

http_ok() { [[ "$(curl -s -o /dev/null -w '%{http_code}' -m 5 "$1")" == 200 ]]; }
loaded() { curl -fsS -m 5 "$1" 2>/dev/null | grep -q '"runtime_loaded":true'; }
container_up() { [[ "$(docker inspect -f '{{.State.Running}}' "$1" 2>/dev/null)" == true ]]; }
agent_up() { pgrep -f '^.local-run/voice-venv/bin/python -m voice_kiosk.agent.bot' > /dev/null; }

row() {
  local name="$1" hint="$2"
  shift 2
  if "$@"; then
    printf '  %-28s ok\n' "$name"
  else
    printf '  %-28s DOWN  %s\n' "$name" "$hint"
    fail=1
  fi
}

echo "One-machine demo status"
row "WearAct :7997" "one_machine/start_all.sh; log in ~/wearact/demo.log" loaded http://localhost:7997/health
row "Try-on through UI /tryon/" "if WearAct is ok: firewall rule missing (README, first-time setup step 5)" loaded http://localhost:3000/tryon/health
row "Orchestrator :8009" "one_machine/start_all.sh; docker logs orchestrator" http_ok http://localhost:8009/health
row "Catalog index :8010" "still indexing, or docker logs catalog-indexer" http_ok http://localhost:8010/ready
row "Shopping UI :3000" "one_machine/start_all.sh" http_ok http://localhost:3000/
row "Voice agent :7860" "one_machine/start_all.sh; log in .local-run/kiosk-agent.log" agent_up
row "TURN relay :3478" "one_machine/start_all.sh; docker logs kiosk-turn" container_up kiosk-turn
row "GPU meter :7996" "one_machine/start_all.sh; log in .local-run/gpu-stats.log" http_ok http://localhost:7996/gpu
row "Kiosk page :3001/voice" "one_machine/start_all.sh; docker logs kiosk-ui" http_ok http://localhost:3001/voice

speech="$(grep -a -o 'Speech: .*' .local-run/kiosk-agent.log 2>/dev/null | tail -1)"
echo "  Kiosk speech: ${speech:-not chosen yet (logged when the first browser connects)}"
page_env="$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' kiosk-ui 2> /dev/null)"
frame="$(sed -n 's/^VITE_KIOSK_TRY_ON_FRAME=//p' <<< "$page_env")"
talk="$(sed -n 's/^VITE_KIOSK_PUSH_TO_TALK=//p' <<< "$page_env")"
looks="$(sed -n 's/^VITE_KIOSK_LOOKS=//p' <<< "$page_env")"
echo "  Kiosk try-on frame: ${frame:-auto}, push to talk: ${talk:-on}, looks: ${looks:-curated} (one_machine/wearact.env)"
echo "  GPU memory: $(nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader 2>/dev/null)"
exit "$fail"

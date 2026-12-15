#!/usr/bin/env bash
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
#
# Brings up the whole demo on one machine: WearAct, the shopping assistant, the
# TURN relay, the voice agent and the kiosk page. Anything already running is
# left alone, so it is safe to rerun. First-time setup: one_machine/README.md.
#
#   one_machine/start_all.sh            start
#   one_machine/start_all.sh --build    rebuild the assistant's images first (after a code change)

set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"

# WEARACT_DIR, GPU and the kiosk's settings (KIOSK_*).
. "$ROOT/one_machine/wearact.env"
BUILD=""
[[ "${1:-}" == --build ]] && BUILD=--build

step() { printf '\n== %s\n' "$*"; }
http_ok() { [[ "$(curl -s -o /dev/null -w '%{http_code}' -m 5 "$1")" == 200 ]]; }
wearact_ok() { curl -fsS -m 5 http://localhost:7997/health 2>/dev/null | grep -q '"runtime_loaded":true'; }
container_up() { [[ "$(docker inspect -f '{{.State.Running}}' "$1" 2>/dev/null)" == true ]]; }
port_open() { (exec 3<> "/dev/tcp/127.0.0.1/$1") 2> /dev/null; }

# wait_for <what> <seconds> <command...>
wait_for() {
  local what="$1" seconds="$2" waited=0
  shift 2
  until "$@"; do
    if ((waited >= seconds)); then
      echo "$what: not ready after ${seconds} s" >&2
      return 1
    fi
    sleep 5
    waited=$((waited + 5))
  done
  echo "$what: ready"
}

[[ -f .env ]] || { echo "Missing .env: run one_machine/make_env.sh first (one_machine/README.md)." >&2; exit 1; }
command -v uv > /dev/null || { echo "uv is required: curl -LsSf https://astral.sh/uv/install.sh | sh" >&2; exit 1; }

step "WearAct (port 7997)"
if wearact_ok; then
  echo "already running"
else
  if ! pgrep -f '^python -m streamedit.server.app' > /dev/null; then
    [[ -x "$WEARACT_DIR/run_demo.sh" ]] || { echo "No $WEARACT_DIR/run_demo.sh: install WearAct first, or set WEARACT_DIR." >&2; exit 1; }
    (cd "$WEARACT_DIR" && exec nohup ./run_demo.sh > demo.log 2>&1 < /dev/null) &
  fi
  wait_for "WearAct (about 80 s)" 300 wearact_ok
fi

step "Shopping assistant (ports 3000, 8009, 8010)"
DEPLOY_PY=.local-run/deploy-venv/bin/python
if [[ ! -x "$DEPLOY_PY" ]]; then
  uv venv -q --python 3.12 .local-run/deploy-venv
  uv pip install -q --python "$DEPLOY_PY" -r requirements-deploy.txt
fi
if [[ -z "$BUILD" ]] && http_ok http://localhost:8009/health && http_ok http://localhost:8010/ready && http_ok http://localhost:3000/; then
  echo "already running"
else
  (set -a && . ./.env && set +a && "$DEPLOY_PY" scripts/model_config.py deploy $BUILD)
  wait_for "orchestrator" 180 http_ok http://localhost:8009/health
  wait_for "catalog index" 600 http_ok http://localhost:8010/ready
fi

step "TURN relay (port 3478)"
mkdir -p .local-run/turn
(umask 077 && { [[ -s .local-run/turn/secret ]] || openssl rand -hex 24 > .local-run/turn/secret; })
if container_up kiosk-turn; then
  echo "already running"
elif docker inspect kiosk-turn > /dev/null 2>&1; then
  docker start kiosk-turn > /dev/null && echo "started"
else
  RELAY_IP="$(hostname -I | awk '{print $1}')"
  docker run -d --name kiosk-turn --restart unless-stopped --network host coturn/coturn:4.6.3 \
    -n --listening-ip=127.0.0.1 --listening-port=3478 \
    --relay-ip="$RELAY_IP" --external-ip="$RELAY_IP" \
    --min-port=49160 --max-port=49200 \
    --lt-cred-mech --user="kiosk:$(cat .local-run/turn/secret)" --realm=kiosk \
    --fingerprint --no-cli --no-tls --no-dtls --allow-loopback-peers --log-file=stdout > /dev/null
  echo "started"
fi
wait_for "TURN relay" 30 port_open 3478

step "Voice agent (port 7860)"
if [[ ! -x .local-run/voice-venv/bin/python ]]; then
  uv venv -q --python 3.12 .local-run/voice-venv
  uv pip install -q --python .local-run/voice-venv/bin/python -r voice_kiosk/agent/requirements.txt
fi
agent_pattern='^.local-run/voice-venv/bin/python -m voice_kiosk.agent.bot'
# Just after `pkill`, the old agent is still shutting down: wait for it to go, not mistake it for running.
for _ in $(seq 20); do
  pgrep -f "$agent_pattern" > /dev/null && ! port_open 7860 || break
  sleep 0.5
done
if pgrep -f "$agent_pattern" > /dev/null; then
  echo "already running"
else
  eleven_file="${ELEVENLABS_ENV_FILE:-}"
  if [[ -z "$eleven_file" ]]; then
    for f in "$HOME/.env.elevenlabs" "$HOME/.env.eleven"; do
      [[ -f "$f" ]] && { eleven_file="$f"; break; }
    done
  fi
  (
    secret="$(cat .local-run/turn/secret)"
    export PIPECAT_ICE_SERVERS="{\"urls\": \"turn:127.0.0.1:3478?transport=tcp\", \"username\": \"kiosk\", \"credential\": \"$secret\"}"
    if [[ -n "$eleven_file" ]]; then
      key="$(. "$eleven_file"; echo "${ELEVENLABS_API_KEY:-${ELEVEN_LABS:-}}")"
      [[ -n "$key" ]] && export ELEVENLABS_API_KEY="$key"
    fi
    nohup .local-run/voice-venv/bin/python -m voice_kiosk.agent.bot -t webrtc --host 127.0.0.1 --port 7860 \
      > .local-run/kiosk-agent.log 2>&1 < /dev/null &
  )
  if [[ -n "$eleven_file" ]]; then
    echo "speech: ElevenLabs, key from $eleven_file"
  else
    echo "speech: no ElevenLabs key file; the agent will use the speech server on port 7998 (voice_kiosk/speech_server)"
  fi
  wait_for "voice agent" 60 port_open 7860
fi

step "GPU meter (port 7996)"
if port_open 7996; then
  echo "already running"
else
  nohup python3 one_machine/gpu_stats.py --port 7996 > .local-run/gpu-stats.log 2>&1 < /dev/null &
  wait_for "GPU meter" 10 port_open 7996
fi

step "Kiosk page (port 3001)"
if [[ ! -d ui/node_modules ]]; then
  docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$ROOT/ui":/app -w /app node:24 \
    npm ci --no-audit --no-fund
fi
[[ -e ui/public/images ]] || cp -r shared/images ui/public/images
cp -f shared/data/kiosk_looks.json ui/public/kiosk_looks.json
# The page reads its settings when the container starts, so a changed one means a new container.
page_settings=(
  "VITE_KIOSK_TRY_ON_FRAME=$KIOSK_TRY_ON_FRAME"
  "VITE_KIOSK_PUSH_TO_TALK=$KIOSK_PUSH_TO_TALK"
  "VITE_KIOSK_LOOKS=$KIOSK_LOOKS"
  "VITE_KIOSK_GPU_STATS=${KIOSK_GPU_STATS:-on}"
)
page_env=()
for setting in "${page_settings[@]}"; do page_env+=(-e "$setting"); done
wanted="$(printf '%s\n' "${page_settings[@]}" | sort)"
running="$(docker inspect -f '{{range .Config.Env}}{{println .}}{{end}}' kiosk-ui 2> /dev/null |
  grep '^VITE_KIOSK_' | sort || true)"
if docker inspect kiosk-ui > /dev/null 2>&1 && [[ "$running" != "$wanted" ]]; then
  docker rm -f kiosk-ui > /dev/null
  echo "kiosk page settings changed ($(echo $wanted)); replacing its container"
fi
if container_up kiosk-ui; then
  echo "already running"
elif docker inspect kiosk-ui > /dev/null 2>&1; then
  docker start kiosk-ui > /dev/null && echo "started"
else
  docker run -d --name kiosk-ui --restart unless-stopped --network host \
    --user "$(id -u):$(id -g)" -e HOME=/tmp -e PORT=3001 "${page_env[@]}" \
    -v "$ROOT/ui":/app -w /app \
    node:24 npx vite --host 127.0.0.1 > /dev/null
  echo "started"
fi
wait_for "kiosk page" 60 http_ok http://localhost:3001/voice

step "Status"
"$ROOT/one_machine/status.sh"

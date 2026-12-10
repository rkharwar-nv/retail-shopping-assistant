#!/usr/bin/env bash
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
#
# SSH tunnel from this machine to WearAct on the GPU machine, for the
# shopping UI's /tryon/ route. Settings: virtual_try_on/tunnel.env.
#
#   virtual_try_on/tunnel.sh start    open the tunnel in the background
#   virtual_try_on/tunnel.sh stop     close it
#   virtual_try_on/tunnel.sh status   is it open, and does WearAct answer through it
#   virtual_try_on/tunnel.sh check    does WearAct answer through the shopping UI

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
CONFIG="$HERE/tunnel.env"
PID_FILE="$HERE/.tunnel.pid"
LOCAL_PORT=7997

case "${1:-}" in
  start | stop | status | check) ;;
  *) sed -n '8,11p' "$0" | sed 's/^# \{0,1\}//'; exit 2 ;;
esac

[[ -f "$CONFIG" ]] || { echo "Missing $CONFIG. Copy tunnel.env.example and set TRY_ON_SSH_HOST." >&2; exit 1; }
# shellcheck source=/dev/null
source "$CONFIG"
: "${TRY_ON_REMOTE_PORT:=7997}"
: "${TRY_ON_UI_URL:=http://localhost:3000}"

bind_address() {
  if [[ -n "${TRY_ON_BIND:-}" ]]; then
    echo "$TRY_ON_BIND"
  else
    docker network inspect bridge -f '{{range .IPAM.Config}}{{.Gateway}}{{end}}' 2>/dev/null || echo 172.17.0.1
  fi
}

running_pid() {
  [[ -f "$PID_FILE" ]] || return 1
  local pid
  pid="$(cat "$PID_FILE")"
  kill -0 "$pid" 2>/dev/null && echo "$pid"
}

health() {
  curl -fsS -m 5 "$1/health" 2>/dev/null | grep -q '"runtime_loaded":true'
}

case "${1:-}" in
  start)
    [[ -n "${TRY_ON_SSH_HOST:-}" ]] || { echo "Set TRY_ON_SSH_HOST in $CONFIG." >&2; exit 1; }
    if pid="$(running_pid)"; then echo "Tunnel already open (pid $pid)."; exit 0; fi
    bind="$(bind_address)"
    # Own connection: a shared ControlMaster (Brev's ssh_config uses one) closes
    # on its own after its persist timeout and takes the forward with it.
    nohup ssh -N \
      -o BatchMode=yes -o ControlMaster=no -o ControlPath=none \
      -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 -o ServerAliveCountMax=3 \
      -L "$bind:$LOCAL_PORT:127.0.0.1:$TRY_ON_REMOTE_PORT" "$TRY_ON_SSH_HOST" \
      > "$HERE/.tunnel.log" 2>&1 < /dev/null &
    echo $! > "$PID_FILE"
    sleep 3
    if ! running_pid > /dev/null; then
      echo "Tunnel failed to open:" >&2
      cat "$HERE/.tunnel.log" >&2
      rm -f "$PID_FILE"
      exit 1
    fi
    echo "Tunnel open: $bind:$LOCAL_PORT -> $TRY_ON_SSH_HOST:$TRY_ON_REMOTE_PORT (pid $(cat "$PID_FILE"))."
    ;;
  stop)
    if pid="$(running_pid)"; then kill "$pid"; echo "Tunnel closed."; else echo "No tunnel open."; fi
    rm -f "$PID_FILE"
    ;;
  status)
    if pid="$(running_pid)"; then echo "Tunnel open (pid $pid)."; else echo "No tunnel open."; exit 1; fi
    url="http://$(bind_address):$LOCAL_PORT"
    if health "$url"; then echo "WearAct answers at $url with its model loaded."
    else echo "WearAct does not answer at $url (still loading, or not running on the GPU machine)."; exit 1; fi
    ;;
  check)
    url="${TRY_ON_UI_URL%/}/tryon"
    if health "$url"; then echo "Try-on is available in the shopping UI ($url)."
    else echo "Try-on is not reachable at $url. Run '$0 status', and check nginx-proxy was restarted after enabling the route."; exit 1; fi
    ;;
esac

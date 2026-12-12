#!/usr/bin/env bash
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
#
# SSH tunnel from this machine to WearAct on the GPU machine, for the
# shopping UI's /tryon/ route. Settings: virtual_try_on/tunnel.env.
#
#   virtual_try_on/tunnel.sh start    open the tunnel in the background; it reopens itself if dropped
#   virtual_try_on/tunnel.sh stop     close it
#   virtual_try_on/tunnel.sh status   is it open, and does WearAct answer through it
#   virtual_try_on/tunnel.sh check    does WearAct answer through the shopping UI

set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
CONFIG="$HERE/tunnel.env"
PID_FILE="$HERE/.tunnel.pid"
LOG_FILE="$HERE/.tunnel.log"
LOCAL_PORT=7997
RECONNECT_SECONDS=5

case "${1:-}" in
  start | stop | status | check | _supervise) ;;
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

# Keeps one SSH connection open, reopening it whenever it ends. Runs in the background.
supervise() {
  local bind="$1" child="" rc
  trap '[[ -n "$child" ]] && kill "$child" 2>/dev/null; exit 0' TERM INT
  set +e
  while true; do
    echo "$(date -Is) connecting to $TRY_ON_SSH_HOST" >> "$LOG_FILE"
    # Own connection: a shared ControlMaster (Brev's ssh_config uses one) closes
    # on its own after its persist timeout and takes the forward with it.
    ssh -N \
      -o BatchMode=yes -o ControlMaster=no -o ControlPath=none \
      -o ExitOnForwardFailure=yes -o ServerAliveInterval=15 -o ServerAliveCountMax=3 \
      -L "$bind:$LOCAL_PORT:127.0.0.1:$TRY_ON_REMOTE_PORT" "$TRY_ON_SSH_HOST" \
      >> "$LOG_FILE" 2>&1 < /dev/null &
    child=$!
    wait "$child"
    rc=$?
    child=""
    echo "$(date -Is) connection ended (exit $rc); reopening in ${RECONNECT_SECONDS} s" >> "$LOG_FILE"
    sleep "$RECONNECT_SECONDS"
  done
}

connected() {
  pgrep -P "$1" -x ssh > /dev/null
}

health() {
  curl -fsS -m 5 "$1/health" 2>/dev/null | grep -q '"runtime_loaded":true'
}

case "${1:-}" in
  start)
    [[ -n "${TRY_ON_SSH_HOST:-}" ]] || { echo "Set TRY_ON_SSH_HOST in $CONFIG." >&2; exit 1; }
    if pid="$(running_pid)"; then echo "Tunnel already open (pid $pid)."; exit 0; fi
    bind="$(bind_address)"
    : > "$LOG_FILE"
    nohup "$0" _supervise "$bind" > /dev/null 2>&1 < /dev/null &
    echo $! > "$PID_FILE"
    sleep 4
    if ! pid="$(running_pid)" || ! connected "$pid"; then
      echo "Tunnel failed to open:" >&2
      cat "$LOG_FILE" >&2
      [[ -n "${pid:-}" ]] && kill "$pid" 2>/dev/null
      rm -f "$PID_FILE"
      exit 1
    fi
    echo "Tunnel open: $bind:$LOCAL_PORT -> $TRY_ON_SSH_HOST:$TRY_ON_REMOTE_PORT (pid $pid); it reopens itself if dropped."
    ;;
  _supervise)
    supervise "$2"
    ;;
  stop)
    if pid="$(running_pid)"; then kill "$pid"; echo "Tunnel closed."; else echo "No tunnel open."; fi
    rm -f "$PID_FILE"
    ;;
  status)
    if ! pid="$(running_pid)"; then echo "No tunnel open."; exit 1; fi
    drops="$(grep -c 'connection ended' "$LOG_FILE" 2>/dev/null || true)"
    if connected "$pid"; then echo "Tunnel open (pid $pid); reopened ${drops:-0} time(s) since start."
    else echo "Tunnel is reconnecting (pid $pid); last log lines:"; tail -3 "$LOG_FILE"; exit 1; fi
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

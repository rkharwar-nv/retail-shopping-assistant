#!/usr/bin/env bash
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
#
# Writes this repo's .env. Keys are never written into the repo's tracked files:
# they come from files under $HOME (see one_machine/README.md).
#
#   one_machine/make_env.sh build [PROFILE]          models on build.nvidia.com, key from ~/.env.build.key
#   one_machine/make_env.sh inference-hub PROFILE    models, endpoints and keys from PROFILE
#
# PROFILE is an optional env file of your own settings, layered over .env.example.
# With ~/.env.weather (export WEATHER_API_KEY=..., a Visual Crossing key), the assistant
# also gets the forecast, so "a wedding in Cancun next week" is answered for its weather.
# An existing .env is kept as .env.previous.

set -euo pipefail
cd "$(dirname "$0")/.."

usage() { sed -n '8,13p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }

mode="${1:-}"
profile="${2:-}"
BUILD_KEY_FILE="${BUILD_KEY_FILE:-$HOME/.env.build.key}"
WEATHER_KEY_FILE="${WEATHER_KEY_FILE:-$HOME/.env.weather}"

case "$mode" in
  build) ;;
  inference-hub) [[ -n "$profile" ]] || usage ;;
  *) usage ;;
esac
if [[ -n "$profile" && ! -f "$profile" ]]; then
  echo "No such profile: $profile" >&2
  exit 1
fi
if [[ "$mode" == build ]]; then
  if ! (. "$BUILD_KEY_FILE" 2>/dev/null && [[ "${NVIDIA_BUILD_API_KEY:-}" == nvapi-* ]]); then
    echo "$BUILD_KEY_FILE must contain: export NVIDIA_BUILD_API_KEY=nvapi-..." >&2
    exit 1
  fi
fi

umask 077
[[ -f .env ]] && cp -p .env .env.previous
{
  cat .env.example
  cat <<'EOF'

# ---- one machine: WearAct runs here, so the kiosk can try clothes on ----
export TRY_ON_ENABLED="${TRY_ON_ENABLED:-true}"
EOF
  if [[ -n "$profile" ]]; then
    printf '\n# ---- settings from %s ----\n' "$profile"
    cat "$profile"
  fi
  if [[ "$mode" == build ]]; then
    cat <<EOF

# ---- build.nvidia.com: public endpoints; the key is read from $BUILD_KEY_FILE ----
. "$BUILD_KEY_FILE"
export NVIDIA_API_KEY="\$NVIDIA_BUILD_API_KEY"
export LLM_API_KEY="\$NVIDIA_API_KEY"
export EMBED_API_KEY="\$NVIDIA_API_KEY"
export VLM_API_KEY="\$NVIDIA_API_KEY"
export RAIL_API_KEY="\$NVIDIA_API_KEY"
export MULTIMODAL_SAFETY_API_KEY="\$NVIDIA_API_KEY"
export LLM_BASE_URL="https://integrate.api.nvidia.com/v1"
export LLM_MODEL="nvidia/nemotron-3.5-super-vl-120b-a12b"
export VLM_BASE_URL="https://integrate.api.nvidia.com/v1"
export VLM_MODEL="nvidia/nemotron-3.5-super-vl-120b-a12b"
export TEXT_EMBED_BASE_URL="https://integrate.api.nvidia.com/v1"
export TEXT_EMBED_MODEL="nvidia/nemotron-3.5-embed-1b"
EOF
  fi
  if (. "$WEATHER_KEY_FILE" 2>/dev/null && [[ -n "${WEATHER_API_KEY:-}" ]]); then
    cat <<EOF

# ---- the forecast tool (Visual Crossing); the key is read from $WEATHER_KEY_FILE ----
. "$WEATHER_KEY_FILE"
export WEATHER_ENABLED="true"
EOF
  fi
} > .env
weather="no weather: $WEATHER_KEY_FILE has no WEATHER_API_KEY"
grep -q '^export WEATHER_ENABLED="true"' .env && weather="weather on, key from $WEATHER_KEY_FILE"
echo "Wrote .env ($mode${profile:+, profile $profile}; $weather)."

DEPLOY_PY=.local-run/deploy-venv/bin/python
if [[ ! -x "$DEPLOY_PY" ]]; then
  uv venv -q --python 3.12 .local-run/deploy-venv
  uv pip install -q --python "$DEPLOY_PY" -r requirements-deploy.txt
fi
(set -a && . ./.env && set +a && "$DEPLOY_PY" scripts/model_config.py show --validate)

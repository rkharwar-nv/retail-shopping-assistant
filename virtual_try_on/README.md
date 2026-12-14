# Live virtual try-on (optional)

Shoppers see themselves on camera wearing an apparel product the assistant has shown, and can
step through the other apparel results while the video keeps running. The video work is done
by [WearAct](https://github.com/TaobaoTmall-AlgorithmProducts/WearAct) on a separate GPU
machine. Nothing in this repo runs a model for it.

This guide uses two machines. To run WearAct and the shopping assistant on the same GPU machine,
with no tunnel, follow [The whole demo on one machine](../one_machine/README.md) instead.

The feature is off until it is set up: the try-on buttons appear only when the shopping UI can
reach WearAct with its model loaded, and only on clothing (not shoes, bags, jewelry or eyewear).
The orchestrator and the other services are not involved.

## How it fits together

```text
Shopper's browser (camera)
   │  http(s)://<ui>/tryon/ws   WebSocket: camera frames up, dressed frames down
   ▼
Shopping UI machine
   nginx-proxy (port 3000)  location /tryon/  ──►  host.docker.internal:7997
   tunnel.sh: SSH tunnel    <docker host-gateway>:7997  ──►  GPU machine 127.0.0.1:7997
   ▼
GPU machine
   WearAct demo server (port 7997): /health, /ws
```

| Piece | Where | In this repo |
| --- | --- | --- |
| UI feature | `ui/src/features/tryOn/` | yes; mounted by two lines in the chat's `ProductResultGrid.tsx` |
| `/tryon/` route | `nginx.conf`, `extra_hosts` in `docker-compose.yaml` | yes |
| Tunnel | `virtual_try_on/tunnel.sh`, settings in `virtual_try_on/tunnel.env` | yes |
| WearAct and its weights | GPU machine | no |

## What must be running on the GPU machine

- An NVIDIA GPU with 80 GB (H100 or A100 80 GB) and a CUDA 12.4+ driver. A live session keeps
  the GPU busy and needs about 36 GB of its memory; see [Limits](#limits-measured-on-one-h100).
  About 30 GB of free disk.
- WearAct with its weights (`Wan2.2-TI2V-5B` and `WearAct-480p`) and its demo server running on
  port 7997 in single-GPU mode.
- SSH access from the shopping UI machine with a key (no password prompt).

Install with [rkharwar-nv/wearact](https://github.com/rkharwar-nv/wearact). It pins upstream
WearAct, applies two patches (a fix for recent `diffusers`, and one that releases GPU memory when
a session ends), and downloads the weights:

```bash
git clone https://github.com/rkharwar-nv/wearact.git && cd wearact
./setup.sh        # Python 3.11 environment via uv, ~23 GB of weights; safe to rerun
nohup ./run_demo.sh > demo.log 2>&1 < /dev/null &
```

It is ready after about 80 seconds, when `demo.log` shows `Uvicorn running on http://0.0.0.0:7997`.
Check on that machine: `curl -s localhost:7997/health` shows `"runtime_loaded":true`. The
wearact README has a full check, including that GPU memory returns to about 26 GB after each
session.

Don't install from [upstream WearAct](https://github.com/TaobaoTmall-AlgorithmProducts/WearAct)
without the two patches. Without the first, startup fails on `diffusers` 0.43 with
`ValueError: window_relative_rope needs a sliding window ...`. Without the second, every session
leaves about 9 GB of GPU memory behind, and after about five shoppers the next session fails.

WearAct listens on all addresses. Keep port 7997 closed to the internet on the GPU machine
(firewall or cloud security group); the tunnel only needs SSH.

## Set up the shopping UI machine

1. Get the code and deploy the shopping assistant as usual (see the main [README](../README.md)):
   ```bash
   git clone -b rkharwar/virtual-try-on https://github.com/rkharwar-nv/retail-shopping-assistant.git
   cd retail-shopping-assistant
   cp .env.example .env       # fill in your keys
   source .env
   python scripts/model_config.py deploy --build
   ```
2. Check SSH works without a prompt. For Brev, `brev login` and `brev refresh` first; the
   instance name is then an SSH host:
   ```bash
   ssh <gpu-host> 'curl -s localhost:7997/health'
   ```
3. Write the settings (only the GPU machine's SSH host is required):
   ```bash
   cp virtual_try_on/tunnel.env.example virtual_try_on/tunnel.env
   # set TRY_ON_SSH_HOST=<gpu-host>
   ```
4. Open the tunnel and check WearAct answers through it:
   ```bash
   virtual_try_on/tunnel.sh start
   virtual_try_on/tunnel.sh status
   ```
5. Check from the UI side:
   ```bash
   virtual_try_on/tunnel.sh check
   ```
   If this fails while `status` works, the proxy predates the `/tryon/` route; restart it with
   `docker compose up -d --no-deps nginx`.

The tunnel is a background process. If the SSH connection drops, it reopens itself after 5
seconds, and `tunnel.sh status` says how many times that has happened; each drop and reconnect is
logged in `virtual_try_on/.tunnel.log`. Run `tunnel.sh start` again after this machine restarts.
`tunnel.sh stop` closes it, and the try-on buttons disappear on the next page load.

## Limits (measured on one H100)

- One shopper at a time; others see "waiting for a turn" until the session stops or idles 2 minutes.
- About 14 to 15 dressed frames a second. The first frame arrives about 2 seconds after
  "Start camera" (up to 10 seconds on a cold start); a garment change takes under a second.
- While streaming the GPU is 92 to 100% busy at about 530 W.
- GPU memory, with both patches: about 26 GB between sessions and up to 36 GB while streaming,
  the same after many sessions in a row. Changing garments doesn't add to it. Measured 2026-12-11:
  six sessions back to back, then a 2-minute session switching garments every 10 seconds.

## Use it

Open the shopping UI as `http://localhost:3000` (for a remote machine, forward port 3000 first,
for example `brev port-forward <ui-host> -p 3000:3000`) or over HTTPS: browsers only allow the
camera on those. Ask the assistant for dresses or skirts. In the reply, each clothing card has a
"Try on" button, and the reply has "Try on all (N)", which starts cycling through that reply's
clothing. Press "Start camera" in the pop-out. Previous/Next or the thumbnails change the
garment; "Change every 10 s" turns cycling on or off.

Settings such as frame size, frame rate and the auto-cycle interval are in
`ui/src/features/tryOn/config.ts`.

## Day to day

| Task | Where | Command |
| --- | --- | --- |
| Start WearAct | GPU machine | `cd wearact && nohup ./run_demo.sh > demo.log 2>&1 < /dev/null &` |
| Stop WearAct | GPU machine | `pkill -f '^python -m streamedit.server.app'` (the `^` stops it matching an `ssh host '...'` shell that contains the same text) |
| Check WearAct's memory | GPU machine | `nvidia-smi --query-gpu=memory.used --format=csv` (about 26 GB idle, 36 GB streaming) |
| Open / close the tunnel | Shopping UI machine | `virtual_try_on/tunnel.sh start` / `stop` (start again after a reboot) |
| Check everything | Shopping UI machine | `virtual_try_on/tunnel.sh status && virtual_try_on/tunnel.sh check` |
| See tunnel drops | Shopping UI machine | `cat virtual_try_on/.tunnel.log` |
| Use it | Laptop | `brev port-forward <ui-host> -p 3000:3000`, then open `http://localhost:3000` |

If WearAct is not running or the tunnel is closed, the try-on buttons do not appear and the rest
of the assistant works as normal.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| No "Try on" buttons | The items are not clothing; or `tunnel.sh check` fails; reload the page after fixing |
| `tunnel.sh status`: no answer | WearAct not running or still loading on the GPU machine; port in `TRY_ON_REMOTE_PORT` |
| `tunnel.sh check` fails but `status` works | nginx-proxy not restarted since the route was added (`docker compose up -d --no-deps nginx`) |
| "This page cannot use the camera" | Open the UI as `localhost` or over HTTPS |
| A session fails after several shoppers; GPU memory near 80 GB | The memory patch is missing. On the GPU machine, in `wearact`: `git -C WearAct apply --check --reverse ../release-gpu-memory-after-session.patch` must succeed. Rerun `./setup.sh`, then restart WearAct |
| `tunnel.sh status`: "reconnecting" | The GPU machine is unreachable over SSH (stopped, or `brev refresh` needed); it keeps retrying every 5 s |
| "Another shopper is trying on" | WearAct's single session is in use; it frees after the other session stops or idles 2 minutes |

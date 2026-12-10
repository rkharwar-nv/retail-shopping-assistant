# Live virtual try-on (optional)

Shoppers see themselves on camera wearing an apparel product the assistant has shown, and can
step through the other apparel results while the video keeps running. The video work is done
by [WearAct](https://github.com/TaobaoTmall-AlgorithmProducts/WearAct) on a separate GPU
machine. Nothing in this repo runs a model for it.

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

- An NVIDIA GPU with 80 GB (H100 or A100 80 GB) and a CUDA 12.4+ driver. A live session uses
  the whole GPU; see [Limits](#limits-measured-on-one-h100). About 30 GB of free disk.
- WearAct with its weights (`Wan2.2-TI2V-5B` and `WearAct-480p`) and its demo server running on
  port 7997 in single-GPU mode.
- SSH access from the shopping UI machine with a key (no password prompt).

The simplest install is [rkharwar-nv/wearact](https://github.com/rkharwar-nv/wearact), which
pins upstream WearAct, applies a fix for recent `diffusers`, and downloads the weights:

```bash
git clone https://github.com/rkharwar-nv/wearact.git && cd wearact
./setup.sh        # Python 3.11 environment via uv, ~23 GB of weights; safe to rerun
nohup ./run_demo.sh > demo.log 2>&1 < /dev/null &
```

It is ready after about a minute, when `demo.log` shows `Uvicorn running on http://0.0.0.0:7997`.
Check on that machine: `curl -s localhost:7997/health` shows `"runtime_loaded":true`.

To install from [upstream WearAct](https://github.com/TaobaoTmall-AlgorithmProducts/WearAct)
instead, follow its README and start `bash demo/run.sh --single-gpu --gpus 0 --weights-dir ./weights`.
With a recent `diffusers` (0.43) startup fails with
`ValueError: window_relative_rope needs a sliding window ...`; the patch in the repo above fixes it.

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

The tunnel is a background process; run `tunnel.sh start` again after this machine restarts.
`tunnel.sh stop` closes it, and the try-on buttons disappear on the next page load.

## Limits (measured on one H100)

- One shopper at a time; others see "waiting for a turn" until the session stops or idles 2 minutes.
- About 13 to 14 dressed frames a second. The first frame arrives 1.5 to 10 seconds after
  "Start camera"; a garment change takes under a second.
- While streaming the GPU is 92 to 100% busy at about 530 W.
- GPU memory: about 35 GB when idle, rising to the full 80 GB within seconds while one garment
  streams; changing garment releases it. A long session on a single garment may run out of GPU
  memory, which ends the session; start it again.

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
| Stop WearAct | GPU machine | `pkill -f streamedit.server.app` |
| Open / close the tunnel | Shopping UI machine | `virtual_try_on/tunnel.sh start` / `stop` (start again after a reboot) |
| Check everything | Shopping UI machine | `virtual_try_on/tunnel.sh status && virtual_try_on/tunnel.sh check` |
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
| "Another shopper is trying on" | WearAct's single session is in use; it frees after the other session stops or idles 2 minutes |

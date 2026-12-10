# Live virtual try-on (optional)

Shoppers see themselves on camera wearing an apparel product the assistant has shown, and can
step through the other apparel results while the video keeps running. The video work is done
by [WearAct](https://github.com/TaobaoTmall-AlgorithmProducts/WearAct) on a separate GPU
machine. Nothing in this repo runs a model for it.

The feature is off until it is set up: the try-on buttons appear only when the shopping UI can
reach WearAct with its model loaded, and only on clothing (not shoes, bags, jewelry or eyewear). The orchestrator and the other services are not
involved.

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

- An NVIDIA GPU with 80 GB (H100 or A100 80 GB). WearAct's single-GPU mode uses about 35 GB.
  Allow 200 GB of disk for code, environment and weights (about 23 GB of weights).
- WearAct installed as in its README, with `weights/Wan2.2-TI2V-5B` and `weights/WearAct-480p`.
- Its demo server in single-GPU mode on port 7997, left running:
  ```bash
  cd WearAct
  bash demo/run.sh --single-gpu --gpus 0 --weights-dir ./weights
  ```
  It is ready after about a minute, when the log shows `Uvicorn running on http://0.0.0.0:7997`.
  Check on that machine: `curl -s localhost:7997/health` shows `"runtime_loaded":true`.
- SSH access from the shopping UI machine with a key (no password prompt).

Known install problem: with a recent `diffusers` (0.43), startup fails with
`ValueError: window_relative_rope needs a sliding window ...`. That version ignores extra
keyword arguments to `load_config()`; apply WearAct's model overrides (such as
`local_attn_size`) to the loaded config in `demo/third_party/wan_src/utils/wan_wrapper.py`
before `from_config`, or install an older `diffusers`.

WearAct listens on all addresses. Keep port 7997 closed to the internet on the GPU machine
(firewall or cloud security group); the tunnel only needs SSH.

WearAct serves one shopper at a time; others wait in its queue. One GPU dresses roughly
10 to 13 frames a second, so the video lags slightly behind the camera.

## Set up the shopping UI machine

1. Check SSH works without a prompt. For Brev, `brev login` and `brev refresh` first; the
   instance name is then an SSH host:
   ```bash
   ssh <gpu-host> 'curl -s localhost:7997/health'
   ```
2. Write the settings:
   ```bash
   cp virtual_try_on/tunnel.env.example virtual_try_on/tunnel.env
   # set TRY_ON_SSH_HOST=<gpu-host>
   ```
3. Open the tunnel and check WearAct answers through it:
   ```bash
   virtual_try_on/tunnel.sh start
   virtual_try_on/tunnel.sh status
   ```
4. Deploy (or, if already running, restart just the proxy) and check from the UI side:
   ```bash
   docker compose up -d --no-deps nginx
   virtual_try_on/tunnel.sh check
   ```

The tunnel is a background process; run `tunnel.sh start` again after this machine restarts.
`tunnel.sh stop` closes it, and the button disappears on the next page load.

## Use it

Open the shopping UI as `http://localhost:3000` (for a remote machine, forward port 3000 first,
for example `brev port-forward <ui-host> -p 3000:3000`) or over HTTPS: browsers only allow the
camera on those. Ask the assistant for dresses or skirts. In the reply, each clothing card has a
"Try on" button, and the reply has "Try on all (N)", which starts cycling through that reply's
clothing. Press "Start camera" in the pop-out. Previous/Next or the thumbnails change the
garment; "Change every 10 s" turns cycling on or off.

Settings such as frame size, frame rate and the auto-cycle interval are in
`ui/src/features/tryOn/config.ts`.

## Troubleshooting

| Symptom | Check |
| --- | --- |
| No "Try on" buttons | The items are not clothing; or `tunnel.sh check` fails; reload the page after fixing |
| `tunnel.sh status`: no answer | WearAct not running or still loading on the GPU machine; port in `TRY_ON_REMOTE_PORT` |
| `tunnel.sh check` fails but `status` works | nginx-proxy not restarted since the route was added (`docker compose up -d --no-deps nginx`) |
| "This page cannot use the camera" | Open the UI as `localhost` or over HTTPS |
| "Another shopper is trying on" | WearAct's single session is in use; it frees after the other session stops or idles 2 minutes |

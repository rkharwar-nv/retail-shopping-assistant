# The whole demo on one machine

This runs everything on one GPU machine: the shopping assistant, live virtual try-on
([WearAct](https://github.com/TaobaoTmall-AlgorithmProducts/WearAct)) and the voice kiosk. The
language, vision and embedding models are hosted on build.nvidia.com, so the machine's GPU only
runs WearAct.

Tested 2026-12-15 on a Brev instance with one H100 80 GB (driver 580, Ubuntu, Docker preinstalled).

| Part | Port | Started by |
| --- | --- | --- |
| Shopping UI and API (Docker Compose) | 3000 (orchestrator 8009, catalog 8010) | `start_all.sh` |
| WearAct, the try-on model | 7997 | `start_all.sh` |
| Voice kiosk page | 3001, path `/voice` | `start_all.sh` |
| Voice agent | 7860 | `start_all.sh` |
| TURN relay, which carries the kiosk's audio | 3478 | `start_all.sh` |
| GPU meter, read by the kiosk's top bar | 7996 | `start_all.sh` |

No keys are stored in this repository. The scripts read them from files in your home folder.

## Already set up? Bring it back

After the machine was stopped or restarted, run this from the repository root:

```bash
one_machine/start_all.sh
```

It starts whatever isn't running, waits for each part, and ends with a status table. WearAct takes
about 80 seconds to load. It is safe to run again at any time. Then [open it](#open-it).

`start_all.sh` never restarts a part that is already running, so after changing code, restart
that part as the table below says. In particular, stop the voice agent with `stop_agent.sh`, not
`pkill`. With a browser session still open, the agent can ignore `pkill` and keep running the old
code while `start_all.sh` reports it "already running". The kiosk page reloads by itself when
`ui/` changes.

| Task | Command |
| --- | --- |
| Start everything | `one_machine/start_all.sh` |
| Start after changing code | `one_machine/start_all.sh --build` |
| Restart the voice agent, after changing `voice_kiosk/agent` | `one_machine/stop_agent.sh && one_machine/start_all.sh` |
| Rebuild the kiosk's looks and wardrobe, after a catalog change | `.local-run/dev-venv/bin/python scripts/build_kiosk_looks.py && one_machine/start_all.sh` |
| Check everything | `one_machine/status.sh` |
| Stop everything (data is kept) | `one_machine/stop_all.sh` |

## First-time setup on a new machine

You need an NVIDIA GPU with 80 GB (H100 or A100 80 GB), a CUDA 12.4+ driver, Docker with the
Compose plugin, `git`, `curl`, and about 60 GB of free disk. Install
[uv](https://docs.astral.sh/uv/) if `uv --version` fails:

```bash
curl -LsSf https://astral.sh/uv/install.sh | sh
```

You don't need Node.js or `pip`. The kiosk page runs in the `node:24` Docker image, and the
scripts create their own Python environments under `.local-run/`.

### 1. Install WearAct

```bash
git clone https://github.com/rkharwar-nv/wearact.git ~/wearact
cd ~/wearact && ./setup.sh      # Python environment and about 23 GB of weights; safe to rerun
```

`start_all.sh` looks for WearAct in `~/wearact` and runs it on GPU 0. To change either, edit
`WEARACT_DIR` or `GPU` in [wearact.env](wearact.env), which also holds the kiosk's try-on frame
shape.

### 2. Get this repository

```bash
git clone -b rkharwar/kiosk-with-try-on https://github.com/rkharwar-nv/retail-shopping-assistant.git ~/retail-shopping-assistant
cd ~/retail-shopping-assistant
```

### 3. Create the key files

The key files go in your home folder, outside the repository. Only you should be able to read
them:

```bash
install -m 600 /dev/null ~/.env.build.key
echo 'export NVIDIA_BUILD_API_KEY=nvapi-...' >> ~/.env.build.key     # from build.nvidia.com

install -m 600 /dev/null ~/.env.elevenlabs
echo 'export ELEVEN_LABS=...' >> ~/.env.elevenlabs                   # optional, ElevenLabs API key

install -m 600 /dev/null ~/.env.weather
echo 'export WEATHER_API_KEY=...' >> ~/.env.weather                  # optional, Visual Crossing key
```

| File | Needed | Used for |
| --- | --- | --- |
| `~/.env.build.key` | yes | The language, vision and embedding models on build.nvidia.com. Create a key at [build.nvidia.com](https://build.nvidia.com); it starts with `nvapi-` |
| `~/.env.weather` | no | The forecast, so the assistant dresses a shopper for the weather where they're going ("a wedding in Cancun next week"). A [Visual Crossing](https://www.visualcrossing.com/weather-api) key: `export WEATHER_API_KEY=...`. Rerun `make_env.sh` after adding it |
| `~/.env.elevenlabs` (or `~/.env.eleven`) | no | The kiosk's hearing and speech. Without it, the kiosk needs the GPU speech server in [voice_kiosk/speech_server](../voice_kiosk/speech_server/README.md), which `start_all.sh` does not start |

### 4. Write `.env`

```bash
one_machine/make_env.sh build
```

This writes `.env` from `.env.example` and points the models at build.nvidia.com, reading the key
from `~/.env.build.key`. It ends by validating the configuration. Every role should say
`(required, present)`. If you have your own settings file, such as a weather key or timeouts,
pass it as well: `one_machine/make_env.sh build ~/my-settings.env`. Your settings are applied on
top of `.env.example`, and the build.nvidia.com endpoints are applied last.

### 5. Let the shopping UI reach WearAct (Brev firewall)

The UI's proxy runs in Docker and reaches WearAct on the host. Brev's firewall drops that
traffic, so the try-on buttons never appear. Allow port 7997 from Docker's private network only.
This keeps WearAct closed to the internet:

```bash
sudo ufw allow from 172.16.0.0/12 to any port 7997 proto tcp comment 'nginx-proxy to WearAct (virtual try-on)'
```

The rule survives restarts, so this is a one-time step. On a machine without `ufw`, skip it.

### 6. Start everything

```bash
one_machine/start_all.sh --build
```

The first run builds the images and indexes the 215-product catalog, which takes about 5 to 10
minutes. Every part should show `ok` at the end.

## Open it

From your laptop, forward ports 3000, 3001 and 3478. You can use the Ports panel in Cursor or
VS Code, or SSH:

```bash
ssh -L 3000:127.0.0.1:3000 -L 3001:127.0.0.1:3001 -L 3478:127.0.0.1:3478 <machine>
```

Open the pages as `localhost`, because browsers only allow the camera and microphone on
`localhost` or HTTPS.

- **Shopping assistant with try-on:** open http://localhost:3000 and ask for dresses or skirts.
  Each clothing card has **Try on**, and the reply has **Try on all**. Press **Start camera** in
  the pop-out. See [virtual_try_on/README.md](../virtual_try_on/README.md#use-it).
- **Voice kiosk:** open http://localhost:3001/voice and click **Start kiosk**. The page needs
  port 3478 forwarded to connect. See
  [voice_kiosk/README.md](../voice_kiosk/README.md#6-open-it-from-your-laptop).
  `make_env.sh` turns try-on on (`TRY_ON_ENABLED=true`) because WearAct runs on this machine.

### The kiosk, step by step

The screen is a mirror. On the left you are wearing an outfit. On the right is a wardrobe of six
tops, six skirts and six dresses. The top bar shows the GPU's load.

1. Click **Start kiosk**, allow the camera and microphone, and wait about 3 seconds. Outfits
   start changing on you by themselves.
2. **Put an outfit together by touch.** Touch a top: it replaces your top and keeps the skirt.
   Touch a skirt: it replaces your skirt and keeps the top. Touch a dress: it replaces both. Touch
   something you are wearing again to take it off. Each change takes about 3 seconds.
3. **Ask by voice.** Hold Space (or the talk button), speak, then let go. No "Hey Avi" is needed
   while you hold it. For example: "I need an outfit for a beach wedding", "try a cream sweater
   with a black skirt" or "show me a black dress".
4. **Wait for the answer.** A search takes 10 to 20 seconds, and the screen says "Thinking"
   meanwhile. Pressing Space again without speaking does not cancel it. Saying a new request does.
5. **Change what you're wearing by voice:** "next", "previous", "stay on this", "keep this skirt"
   (the tops change around it), "keep this top", "let go of the skirt" and "stop trying on".
6. **Shop:** "add this outfit in size 6", "what's in my bag?", "start over".

Shoes, bags, jewelry and sunglasses can't be tried on. They appear in a box labelled "shown, not
tried on", and their cards say "Shown only". See
[What can be tried on](../voice_kiosk/README.md#what-can-be-tried-on).

To hide the GPU meter, set `KIOSK_GPU_STATS="off"` in [wearact.env](wearact.env), or add `?gpu=0`
to the address.

### Check the kiosk's screen shape before a demo

WearAct only dresses video in five shapes, all about the same size, so all equally fast. The try-on
box shows the whole frame, so a frame the wrong shape for the screen shrinks the shopper to a
strip with blur around it. A portrait frame on a 16:9 screen fills about a fifth of it.

| Setting | Use it for |
| --- | --- |
| `auto` (default) | Picks the shape closest to the try-on box when each try-on opens |
| `832x480` | 16:9 landscape: TVs, monitors, laptops |
| `736x544` | 4:3 landscape |
| `640x640` | Square |
| `544x736` | 3:4 portrait |
| `480x832` | 9:16 portrait: a kiosk screen turned on its side |

`auto` is right as long as the browser is already at its final size when a try-on starts, which
is how a full-screen kiosk browser runs. Set the shape yourself if the window can be resized
mid-demo, or the screen is mounted differently from how the browser reports it.

The setting is `KIOSK_TRY_ON_FRAME` in [wearact.env](wearact.env), next to WearAct's install
directory and GPU. Every shape is listed there, commented out; uncomment one and comment out
`auto`, then rerun `start_all.sh`. It replaces the kiosk page's container when the value changes,
and its status table shows the value in use. For one run only, set it in the shell instead:
`KIOSK_TRY_ON_FRAME=832x480 one_machine/start_all.sh`.

To try a shape on one screen without restarting, add it to that screen's address:
http://localhost:3001/voice?tryon_frame=832x480. It wins over `wearact.env`. Any other value is ignored
with a warning in the browser console, and `auto` is used instead.

## Which models: build.nvidia.com or the inference hub

`make_env.sh build` uses build.nvidia.com, which works from any machine with a `nvapi-` key.

NVIDIA's internal inference hub (`inference-api.nvidia.com`) uses a different, internal key and
only answers from networks it allows. On 2026-12-13 it returned `403 Forbidden` to this Brev
machine for every request, with or without a key. If your machine can reach it, put the hub's
endpoints, models and keys in a settings file and run:

```bash
one_machine/make_env.sh inference-hub ~/my-inference-hub.env
one_machine/stop_all.sh && one_machine/start_all.sh
```

`make_env.sh` keeps the previous `.env` as `.env.previous`, so you can switch back with
`cp .env.previous .env`.

## What survives a restart

| Part | After a stop or restart |
| --- | --- |
| Firewall rule, catalog index, carts, WearAct weights | Kept |
| TURN relay, kiosk page | Restart on their own (Docker `unless-stopped`) |
| Shopping assistant containers | Stay down until `start_all.sh` |
| WearAct, voice agent | Stay down until `start_all.sh` |

## Troubleshooting

`one_machine/status.sh` prints a hint next to each part that is down.

| Symptom | Cause and fix |
| --- | --- |
| `catalog-indexer` exits; its log shows `403 Forbidden` from the model endpoint | This machine can't reach that endpoint (see [Which models](#which-models-buildnvidiacom-or-the-inference-hub)). Use `make_env.sh build` |
| `401 Unauthorized` from `integrate.api.nvidia.com` | The key in `~/.env.build.key` isn't a build.nvidia.com `nvapi-` key, or it was revoked |
| No **Try on** buttons; status shows WearAct ok but `Try-on through UI` down | The firewall rule from step 5 is missing. Add it, then reload the page |
| No **Try on** buttons, and everything is ok | The items aren't clothing. Try-on is shown for dresses, skirts, tops and so on, but not shoes, bags or jewelry |
| WearAct down after a few minutes | Check `~/wearact/demo.log`. See the [wearact README](https://github.com/rkharwar-nv/wearact#troubleshooting) |
| Kiosk page loads, but the orb stays grey and says "Reconnecting" | Port 3478 isn't forwarded to your laptop |
| Kiosk connects but never answers | Hold Space or the talk button while speaking, and wait up to 20 seconds. Then see what it heard: `grep -aE 'Transcription\|ignored\|failed' .local-run/kiosk-agent.log \| tail`. `ignored` means no press reached the agent. See [voice_kiosk/README.md](../voice_kiosk/README.md#troubleshooting) |
| A change to `voice_kiosk/agent` has no effect | The old agent is still running. `one_machine/stop_agent.sh && one_machine/start_all.sh` |
| No GPU meter in the kiosk's top bar | `curl -s localhost:7996/gpu`. If it fails, rerun `start_all.sh`; the log is `.local-run/gpu-stats.log` |
| Kiosk shows the welcome screen instead of the mirror of outfits | WearAct is down (`curl -s localhost:3001/tryon/health`), or `KIOSK_LOOKS="off"` in [wearact.env](wearact.env). Rerun `start_all.sh` |
| Kiosk try-on is a narrow strip, or a short band, with blur around it | The video's shape doesn't match the screen. See [Check the kiosk's screen shape](#check-the-kiosks-screen-shape-before-a-demo) |
| `Missing .env` | Run step 4 |

For limits and measurements (one shopper at a time, about 14 to 15 frames a second, GPU memory),
see [virtual_try_on/README.md](../virtual_try_on/README.md#limits-measured-on-one-h100).

# Voice kiosk (optional)

An in-store kiosk with a screen, a microphone, a speaker and one talk button. The shopper
holds the button (or Space, or a push-to-talk pedal) and talks to the shopping assistant.
With the virtual try-on, the screen is a mirror: the shopper sees themselves in whole outfits,
which change every 10 s, with the looks numbered along the bottom. Without it, products appear
as numbered cards. Either way "add number two in size 4" works. Replies are spoken and
captioned, the bag is shown, and the kiosk starts afresh for the next shopper after 90 seconds
of quiet or "start over".

## How it fits together

```
 kiosk browser (/voice page)
    │  microphone up, voice down: WebRTC, relayed through TURN over TCP 3478
    ▼
 voice agent  voice_kiosk/agent          127.0.0.1:7860   (Pipecat)
    │  hearing and speaking: ElevenLabs when ELEVENLABS_API_KEY is set, otherwise ──►  speech server
    │                                                                                voice_kiosk/speech_server
    │                                                                                127.0.0.1:7998 (GPU)
    ▼
 shopping assistant orchestrator          127.0.0.1:8009   (/query/stream, /speech/brief)
```

| Part | Where | Needed |
| --- | --- | --- |
| Shopping assistant (Docker Compose) | this repository | yes |
| Voice agent | `voice_kiosk/agent`, Python 3.12 venv | yes |
| TURN relay | `coturn/coturn:4.6.3` container | yes, unless browser and agent share a network |
| Kiosk page | `/voice` on the UI dev server (port 3001) | yes |
| ElevenLabs | cloud, key in `ELEVENLABS_API_KEY` | one of these two |
| Speech server (Parakeet + Magpie) | `voice_kiosk/speech_server`, NVIDIA GPU, ~6.5 GB | one of these two |

Everything below runs on **one machine**, for example the GPU machine that also runs WearAct.
Run the commands from the repository root.

## 1. Shopping assistant

Follow the [Quick start](../README.md#quick-start), then check it answers:

```bash
curl -s localhost:8009/health        # 200
curl -s localhost:8010/ready         # catalog: 503 until the index is built
```

The kiosk also uses `/speech/brief`, which is on this branch's orchestrator; rebuild it after
switching branches. **Source your model profile first**, or the orchestrator exits with
"Missing model endpoint environment variables":

```bash
set -a && . ./.env && set +a       # or the profile you deploy with
docker compose build orchestrator && docker compose up -d --no-deps orchestrator
curl -s -o /dev/null -w '%{http_code}\n' -X POST localhost:8009/speech/brief \
  -H 'content-type: application/json' -d '{"text":"Here are two dresses."}'   # 200
```

## 2. Hearing and speaking

Pick one, or both: with a key set the agent uses ElevenLabs, otherwise the speech server.

**ElevenLabs.** Put the key in a file outside the repository, readable only by you:

```bash
install -m 600 /dev/null ~/.env.elevenlabs
echo 'export ELEVEN_LABS=<your key>' >> ~/.env.elevenlabs
```

Scribe v2 hears (with "Avi" as a key term) and Flash v2.5 speaks, first audio in about 0.2 s.
Prices are written out ("69 dollars and 99 cents") before they are spoken, because Flash reads
"$1,249.50" as "1 pound 249.50" without Enterprise text normalisation. A Starter plan's 65,910
characters a month is about 260 spoken replies.

**Speech server on an NVIDIA GPU.** Follow [speech_server/README.md](speech_server/README.md),
then `curl -s localhost:7998/health`. If it runs on another machine, forward the port:
`ssh -f -N -L 127.0.0.1:7998:127.0.0.1:7998 <gpu-host>`.

## 3. TURN relay

The browser and the agent exchange audio over WebRTC. A TURN relay on TCP 3478 lets that work
through an SSH port forward and most firewalls. Make a secret once, then start the relay:

```bash
mkdir -p .local-run/turn && umask 077
[ -s .local-run/turn/secret ] || openssl rand -hex 24 > .local-run/turn/secret
RELAY_IP=$(hostname -I | awk '{print $1}')
docker run -d --name kiosk-turn --restart unless-stopped --network host coturn/coturn:4.6.3 \
  -n --listening-ip=127.0.0.1 --listening-port=3478 \
  --relay-ip="$RELAY_IP" --external-ip="$RELAY_IP" \
  --min-port=49160 --max-port=49200 \
  --lt-cred-mech --user="kiosk:$(cat .local-run/turn/secret)" --realm=kiosk \
  --fingerprint --no-cli --no-tls --no-dtls --allow-loopback-peers --log-file=stdout
docker logs kiosk-turn 2>&1 | tail -3
```

`.local-run/` is ignored by git; never commit the secret.

## 4. Voice agent

```bash
uv venv --python 3.12 .local-run/voice-venv
uv pip install --python .local-run/voice-venv/bin/python -r voice_kiosk/agent/requirements.txt
```

Start it (and again after any change to `voice_kiosk/agent`):

```bash
S=$(cat .local-run/turn/secret)
export PIPECAT_ICE_SERVERS="{\"urls\": \"turn:127.0.0.1:3478?transport=tcp\", \"username\": \"kiosk\", \"credential\": \"$S\"}"
[ -f ~/.env.elevenlabs ] && export ELEVENLABS_API_KEY="$(. ~/.env.elevenlabs; echo "$ELEVEN_LABS")"
one_machine/stop_agent.sh
nohup .local-run/voice-venv/bin/python -m voice_kiosk.agent.bot -t webrtc --host 127.0.0.1 --port 7860 \
  > .local-run/kiosk-agent.log 2>&1 < /dev/null &
unset PIPECAT_ICE_SERVERS ELEVENLABS_API_KEY
sleep 8; grep -a 'Speech:' .local-run/kiosk-agent.log   # "Speech: ElevenLabs" or "Speech: speech server at ..."
```

Settings, all optional: `KIOSK_SHOP_URL` (default `http://127.0.0.1:8009`), `KIOSK_SPEECH_URL`
(`http://127.0.0.1:7998`), `KIOSK_VOICE` (Magpie voice, `John`), `KIOSK_ELEVENLABS_VOICE`
(voice ID, Laura), `KIOSK_ELEVENLABS_SPEED` (0.7 to 1.2, `1.15`), `KIOSK_ELEVENLABS_TTS_MODEL`,
`KIOSK_ELEVENLABS_STT_MODEL`.

## 5. Kiosk page

The `/voice` page is served by the UI's development server, which forwards `/api` to the
orchestrator and `/kiosk-agent` to the agent:

```bash
cd ui
npm ci
[ -e public/images ] || cp -r ../shared/images public/images   # product photos; ignored by git
PORT=3001 setsid nohup npx vite --host 127.0.0.1 > ../.local-run/kiosk-ui.log 2>&1 < /dev/null &
cd ..
curl -s -o /dev/null -w '%{http_code}\n' localhost:3001/voice                                   # 200
curl -s -o /dev/null -w '%{http_code}\n' -X POST -H 'content-type: application/json' -d '{}' \
  localhost:3001/kiosk-agent/start                                                              # 200
```

## 6. Open it from your laptop

Forward **both** the page and the TURN relay. Without 3478 the page loads but never connects:

```bash
ssh -L 3000:127.0.0.1:3000 -L 3001:127.0.0.1:3001 -L 3478:127.0.0.1:3478 <machine>
```

Open http://localhost:3001/voice, click **Start kiosk** once (it allows the microphone and the
kiosk's voice), then hold Space while you say "do you have any black dresses?". Then "tell me
about number two", "add number two in size 4", "start over".

### Push to talk

The microphone is on only while Space or the on-screen talk button is held, and for 0.4 s after,
so the last word gets through. Whatever is said while it's held goes to the assistant, with no
wake phrase, and pressing it while the kiosk is talking cuts it off. The kiosk never hears its
own voice, because the microphone is off while it talks.

A foot pedal or push-to-talk microphone that types a key works the same way. Open
`/voice?ptt_key=F13` for one that types F13 (any
[KeyboardEvent.code](https://developer.mozilla.org/docs/Web/API/KeyboardEvent/code)). For an
open microphone woken by "Hey Avi" instead, set `KIOSK_PUSH_TO_TALK="off"` in
[one_machine/wearact.env](../one_machine/wearact.env), stop the agent, and rerun `start_all.sh`.

A real kiosk browser starts without the click: open `/voice?autostart=1` in Chrome started with
`--kiosk --use-fake-ui-for-media-stream --autoplay-policy=no-user-gesture-required`.

### The mirror

With WearAct running, the screen is a mirror from the moment the kiosk starts: the shopper,
wearing a whole look, fills it, and the looks change every 10 s. The strip along the bottom
shows every look, numbered. The current one is opened out into its pieces with prices, plus
the shoes, bag and jewelry that go with it ("Style it with"). Those are shown, not worn.
The mirror only ever shows the shopper. While one look changes to the next, the last frame stays, and the label in the corner says "Changing to" the next look, with small photos of it.

Pressing the talk key stops the cycling on the look being worn, so "add this one" and "why does this work" mean that look; "keep going" starts it again. When a search finds shoes or bags rather than clothing, they take the strip along the bottom, numbered, while the mirror stays on the look.

Until the shopper asks for something, the looks come from `shared/data/kiosk_looks.json`. That
file holds eight tops paired with skirts and eight dresses, each styled from the catalog. After
a catalog change, rebuild it with `.local-run/dev-venv/bin/python scripts/build_kiosk_looks.py`
and rerun `start_all.sh`, which copies it to the page. `--check` reports a stale file without
writing. With `KIOSK_LOOKS="off"` in [one_machine/wearact.env](../one_machine/wearact.env),
the kiosk opens on the welcome screen and the mirror waits for the first request.

Beside the mirror is a wardrobe: six tops, six skirts and six dresses from the same file, each
shelf hung light to dark. Touching a top swaps the top and keeps the skirt on, touching a
skirt does the reverse, and a dress replaces both. Touching one half of an outfit again takes
it off. What is on is outlined on the rail and listed with its total at the top, and the
assistant knows it too, so "add this outfit in size 6" works on whatever was put together. The
strip along the bottom then shows only the looks the assistant finds.

The top bar shows the GPU's load as the kiosk runs: utilization with its last minute as a
line, memory and power, read every second from `one_machine/gpu_stats.py` (port 7996, started
by `start_all.sh`). Utilization is averaged over a second, since nvidia-smi's own reading swings
between 0 and 100 under a steady load. Hide it with `KIOSK_GPU_STATS="off"` in
[one_machine/wearact.env](../one_machine/wearact.env), or `?gpu=0` on one screen's address.

### What can be tried on

WearAct puts on clothing only, one top, one bottom or one dress at a time (a top and a skirt
together through one combined picture). Everything else in the catalog is shown beside the
look, labelled "shown, not tried on" in the strip and "Shown only: can't be tried on" on its
card, and the assistant says so when asked to try it on.

| Catalog category | Items | On the mirror |
| --- | --- | --- |
| Dresses, jumpsuits | 34 | Worn, as a whole look |
| Blouses, sweaters, camisoles | 29 | Worn, alone or with a skirt |
| Skirts | 39 | Worn, alone or with a top |
| Heels, flats, boots, sandals | 34 | Shown beside the look |
| Crossbody, shoulder, tote, travel bags, satchels, clutches | 30 | Shown beside the look |
| Earrings, necklaces, bracelets | 20 | Shown beside the look |
| Sunglasses | 29 | Shown beside the look |

WearAct also handles jackets, coats, shirts, trousers, jeans and shorts, but the catalog has
none. Hats, scarves and watches are not supported by WearAct at all.

### Trying clothes on by voice

With WearAct running ([virtual_try_on/README.md](../virtual_try_on/README.md)) and the
orchestrator started with `TRY_ON_ENABLED=true`, the shopper can ask to see clothes on
themselves:

| Say | What happens |
| --- | --- |
| "Show me skirts", then "I want to try on number two" | The mirror shows them wearing that skirt |
| "Try these on, which looks best?" | Every clothing card goes on the rack; with several, the mirror changes look every 10 s |
| "I want to try a black dress" | The assistant searches, then puts the best match on |
| "Try a cream sweater with a black skirt" | The assistant searches for both and puts tops and skirts on together, as outfits |
| "Keep this skirt", "I'll stick with this top" | That piece stays on, and the assistant finds the other half: each top it finds is worn with the kept skirt. A "Keeping the …" label shows on the mirror; "let go of the skirt" ends it, and so does asking for a dress |
| "Complete the look", "what shoes go with this?" | Matching shoes, a bag or jewelry appear beside the look being worn |
| "Add this outfit in size 6", "just the skirt", "add the bag too" | The kiosk tells the assistant which pieces are on screen, so the right ones go in the cart |
| "Stay on this", "keep going" | Stop or restart the automatic changes |
| "Next", "previous" | Step through the rack, and stop the automatic changes |
| "Stop trying on" | Closes the camera and goes back to the cards |

"Stay on this", "next", "previous" and "stop trying on" are handled by the kiosk itself, with no
spoken reply: the screen changing is the answer. With push to talk off, they also need no
"Hey Avi". The camera and the try-on session stay open across requests, so asking
for different garments changes them in place instead of starting again.

A top and a skirt are worn at once: the page puts the top's photo (its upper 70%, so the
trousers a model wears with it are not copied) above the skirt's, and WearAct dresses the
shopper in both from that one picture. The assistant's `virtual-try-on` skill picks the looks
([docs/SKILLS.md](../docs/SKILLS.md#virtual-try-on)), and the kiosk page streams the camera to
WearAct through the dev server's `/tryon` route. Shoes, bags and jewelry cannot be tried on, and
the assistant says so. The browser asks for the camera the first time; the kiosk Chrome flags
above allow it without asking. While a try-on is on screen, the kiosk waits five minutes rather
than 90 s before starting over for a new shopper.

The video's shape follows the screen: WearAct's 16:9 frame on a landscape screen, its 9:16 frame
on a portrait one, and its 4:3, 3:4 or square frame in between. `KIOSK_TRY_ON_FRAME` in `one_machine/wearact.env`,
or `?tryon_frame=832x480` on the page's address, fixes it; see
[Check the kiosk's screen shape](../one_machine/README.md#check-the-kiosks-screen-shape-before-a-demo).

## Day to day

| Task | Command |
| --- | --- |
| Check everything | `curl -s localhost:8009/health; curl -s localhost:3001/voice -o /dev/null -w '%{http_code}\n'; docker ps --filter name=kiosk-turn --format '{{.Status}}'; grep -a 'Speech:' .local-run/kiosk-agent.log` |
| Restart the agent | `one_machine/stop_agent.sh && one_machine/start_all.sh` |
| Agent log | `grep -a -E 'Transcription|heard|Generating TTS|ignored|ERROR' .local-run/kiosk-agent.log` |
| Stop the agent | `one_machine/stop_agent.sh` (a plain `pkill` can leave it running with the old code) |
| Stop the page | `pkill -f 'vite --host 127.0.0.1'` |
| Stop the relay | `docker rm -f kiosk-turn` |
| Tests | `.local-run/voice-venv/bin/python -m pytest -q -p no:cacheprovider -c /dev/null --rootdir . tests/unit/voice_kiosk` and `cd ui && npx vitest run src/features/kiosk` |

## Troubleshooting

| Symptom | Cause and fix |
| --- | --- |
| Page loads, orb stays grey, "Reconnecting" | TURN not reachable from the browser: forward 3478 (step 6); check `docker ps` shows `kiosk-turn`. The agent log shows `ICE connection state is checking` then `Peer connection lost` |
| "Cannot reach the voice agent" | The agent is not running on 7860, or the dev server is not on 3001 |
| Connected, but nothing is heard | Hold the talk button or Space while speaking. The page must have focus for Space: click it once. With `KIOSK_PUSH_TO_TALK="off"`, start with "Hey Avi" |
| The button lights up but nothing is heard | The page and the agent disagree on push to talk: the agent was started before `KIOSK_PUSH_TO_TALK` changed. Restart it: `one_machine/stop_agent.sh && one_machine/start_all.sh` |
| "I couldn't reach the shop just now" | Orchestrator down or not rebuilt from this branch (`/speech/brief` 404) |
| Replies read whole product lists | Orchestrator not rebuilt from this branch; the spoken brief is written there |
| The kiosk opens on the welcome screen, not the mirror | `ui/public/kiosk_looks.json` is missing (rerun `start_all.sh`, which copies it), or `KIOSK_LOOKS="off"` |
| The assistant lists clothes instead of putting them on | The orchestrator was not rebuilt after a skill change: `start_all.sh --build` |
| "Try on number two" gets a reply but no camera | The orchestrator lacks `TRY_ON_ENABLED=true` (check `docker exec orchestrator env \| grep TRY_ON`), or WearAct is down (`curl -s localhost:3001/tryon/health`) |
| Speech server first audio over 1.5 s | WearAct is generating video on the same GPU; use ElevenLabs, or see speech_server/README.md |

## Not done yet

- `/voice` is not on port 3000: the agent is not a Compose service, and nginx does not forward
  `/kiosk-agent`. Until then use the dev server on 3001.
- WearAct, the assistant and the kiosk (with ElevenLabs) on one machine were tested together on
  2026-12-13, and the mirror with curated outfits in headless Chrome, with a recorded camera, on
  2026-12-14. Outfits are a top with a skirt only: trousers and jackets are not in the catalog. [The whole demo on one machine](../one_machine/README.md) sets them up and starts
  them with one script. Running the GPU speech server alongside them in that setup has not been
  tested.

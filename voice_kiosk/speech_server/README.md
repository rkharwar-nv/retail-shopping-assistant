# Voice kiosk speech server

Speech-to-text and text-to-speech for the voice kiosk, using two NVIDIA models from Hugging Face:

| Job | Model | License |
|---|---|---|
| Speech to text | [nvidia/parakeet-tdt-0.6b-v2](https://huggingface.co/nvidia/parakeet-tdt-0.6b-v2) | CC-BY-4.0 |
| Text to speech | [nvidia/magpie_tts_multilingual_357m](https://huggingface.co/nvidia/magpie_tts_multilingual_357m) | NVIDIA Open Model License |

It runs on the GPU machine next to WearAct, listens on `127.0.0.1:7998` only, and is reached
from the shopping UI machine through an SSH tunnel. It is optional: the shopping assistant works
without it.

## Needs

- An NVIDIA GPU with about 7 GB free (both models together use 6.4 GB), driver 580 or newer.
- Python 3.12 and [uv](https://docs.astral.sh/uv/).
- About 10 GB of disk for the Python packages and the models.

## Install

On the GPU machine, from a copy of this folder (`server.py`, `phrases.py`, `requirements.txt`):

```bash
mkdir -p ~/speech-server && cd ~/speech-server
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements.txt
```

## Run

```bash
cd ~/speech-server
setsid nohup .venv/bin/python -m uvicorn server:app --host 127.0.0.1 --port 7998 > server.log 2>&1 < /dev/null &
```

The first start downloads both models (about 3 GB). After that it is ready in about 60 seconds.

Stop it with `pkill -f '^.venv/bin/python -m uvicorn server:app'`. Keep the pattern anchored so it
cannot match other processes.

## Check

```bash
curl -s localhost:7998/health
```

`"ok": true` means both models are loaded. Then check that it speaks and listens:

```bash
curl -s localhost:7998/tts -H 'Content-Type: application/json' \
  -d '{"text": "Good evening. The scarf is $69.99."}' -o /tmp/hello.pcm
ls -l /tmp/hello.pcm   # about 200 KB of 22.05 kHz 16-bit mono audio
```

## API

| Call | Sends | Returns |
|---|---|---|
| `GET /health` | | models loaded, voices, GPU memory in use |
| `POST /asr` | 16 kHz mono 16-bit PCM, raw or WAV, up to 30 s | `{"text": "..."}` |
| `POST /tts` | `{"text": "...", "voice": "John"}`, up to 600 characters | 22.05 kHz mono 16-bit PCM, streamed |

`/tts` speaks a phrase at a time and streams each phrase as soon as it is ready, so playback
can start after the first phrase. Numbers, sizes and prices such as "$1,249" are read out as
words.

## Settings

Environment variables, all optional:

| Variable | Default | Meaning |
|---|---|---|
| `SPEECH_VOICE` | `John` | Default voice: `Aria`, `Jason`, `John`, `Leo` or `Sofia` |
| `SPEECH_LANGUAGE` | `en` | Language for text to speech |
| `SPEECH_ASR_REVISION` | pinned commit | Hugging Face revision of the speech-to-text model |
| `SPEECH_TTS_REVISION` | pinned commit | Hugging Face revision of the text-to-speech model |

## Measured (H100 80 GB, next to WearAct)

| | GPU idle | While a try-on streams |
|---|---|---|
| Speech to text, 4 s clip | 0.05 s | 0.16 s |
| Wait before the first spoken phrase | 0.55 to 0.6 s | 1.5 to 1.7 s |
| Time to generate 1 s of speech | 0.5 s | 1.6 s |
| Try-on frames per second | | 14.2 to 15.6 (unchanged) |
| GPU memory, both together | | 41 GB peak of 80 |

While a try-on streams, speech is generated slower than it plays, so long replies pause between
phrases. Keep spoken replies short during try-on.

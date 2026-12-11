# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Speech server for the voice kiosk: Parakeet speech-to-text and Magpie text-to-speech.

Runs on the GPU machine next to WearAct and listens on 127.0.0.1 only; the kiosk's voice
agent reaches it through an SSH tunnel.

    GET  /health   are both models loaded, which voices exist, GPU memory in use
    POST /asr      body: 16 kHz mono 16-bit PCM (raw or WAV)  ->  {"text": "..."}
    POST /tts      {"text": "...", "voice": "John"}  ->  22.05 kHz mono 16-bit PCM, streamed

Magpie takes about half a second per second of speech, so /tts speaks a phrase at a time
and streams each one as soon as it is ready; the listener waits only for the first phrase.

Settings come from environment variables (see README.md).
"""

import asyncio
import io
import logging
import os
import threading
import time

import numpy as np
import soundfile
import torch
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import StreamingResponse
from huggingface_hub import hf_hub_download
from pydantic import BaseModel, Field

from phrases import phrases

ASR_REPO = "nvidia/parakeet-tdt-0.6b-v2"
ASR_REVISION = os.environ.get("SPEECH_ASR_REVISION", "c00e38779b028d48624b08ab3d9909952db43901")
TTS_REPO = "nvidia/magpie_tts_multilingual_357m"
TTS_REVISION = os.environ.get("SPEECH_TTS_REVISION", "446bff55e1fe3d3aa29c771574e7d2b0fa322990")
DEFAULT_VOICE = os.environ.get("SPEECH_VOICE", "John")
LANGUAGE = os.environ.get("SPEECH_LANGUAGE", "en")

ASR_SAMPLE_RATE = 16000
TTS_SAMPLE_RATE = 22050
VOICES = {"Aria": 0, "Jason": 1, "John": 2, "Leo": 3, "Sofia": 4}
MAX_ASR_SECONDS = 30
MAX_TTS_CHARS = 600

log = logging.getLogger("speech_server")
app = FastAPI(title="Voice kiosk speech server")
models = {}
# One GPU, two models, plus WearAct: run one request at a time.
gpu_lock = threading.Lock()


def load_models():
    from nemo.collections.asr.models import ASRModel
    from nemo.collections.tts.models import MagpieTTSModel

    started = time.monotonic()
    asr_path = hf_hub_download(ASR_REPO, "parakeet-tdt-0.6b-v2.nemo", revision=ASR_REVISION)
    models["asr"] = ASRModel.restore_from(asr_path, map_location="cuda").eval()
    tts_path = hf_hub_download(TTS_REPO, "magpie_tts_multilingual_357m.nemo", revision=TTS_REVISION)
    models["tts"] = MagpieTTSModel.restore_from(tts_path, map_location="cuda").eval()
    synthesize("Good evening.", DEFAULT_VOICE)
    transcribe(np.zeros(ASR_SAMPLE_RATE, dtype=np.float32))
    log.info("models loaded in %.0f s", time.monotonic() - started)


def pcm_from_body(body: bytes) -> np.ndarray:
    if body[:4] == b"RIFF":
        audio, rate = soundfile.read(io.BytesIO(body), dtype="float32")
        if rate != ASR_SAMPLE_RATE:
            raise HTTPException(400, f"audio must be {ASR_SAMPLE_RATE} Hz, got {rate}")
        if audio.ndim > 1:
            audio = audio.mean(axis=1)
        return audio
    if len(body) % 2:
        raise HTTPException(400, "raw audio must be 16-bit PCM")
    return np.frombuffer(body, dtype="<i2").astype(np.float32) / 32768.0


def transcribe(audio: np.ndarray) -> str:
    with gpu_lock, torch.inference_mode():
        result = models["asr"].transcribe([audio], batch_size=1, verbose=False)
    first = result[0]
    return (first.text if hasattr(first, "text") else str(first)).strip()


def synthesize(text: str, voice: str) -> bytes:
    with gpu_lock, torch.inference_mode():
        audio, length = models["tts"].do_tts(
            text, language=LANGUAGE, apply_TN=True, speaker_index=VOICES[voice]
        )
    samples = audio[0, : int(length[0])].float().clamp(-1.0, 1.0).cpu().numpy()
    return (samples * 32767.0).astype("<i2").tobytes()


@app.on_event("startup")
async def startup():
    await asyncio.to_thread(load_models)


@app.get("/health")
async def health():
    return {
        "ok": "asr" in models and "tts" in models,
        "asr": ASR_REPO,
        "tts": TTS_REPO,
        "voices": list(VOICES),
        "default_voice": DEFAULT_VOICE,
        "asr_sample_rate": ASR_SAMPLE_RATE,
        "tts_sample_rate": TTS_SAMPLE_RATE,
        "gpu_memory_gb": round(torch.cuda.memory_reserved() / 1e9, 1),
    }


@app.post("/asr")
async def asr(request: Request):
    if "asr" not in models:
        raise HTTPException(503, "models are still loading")
    audio = pcm_from_body(await request.body())
    if not audio.size:
        return {"text": ""}
    if audio.size > MAX_ASR_SECONDS * ASR_SAMPLE_RATE:
        raise HTTPException(413, f"at most {MAX_ASR_SECONDS} s of audio")
    return {"text": await asyncio.to_thread(transcribe, audio)}


class SpeakRequest(BaseModel):
    text: str = Field(min_length=1, max_length=MAX_TTS_CHARS)
    voice: str = DEFAULT_VOICE


@app.post("/tts")
async def tts(body: SpeakRequest):
    if "tts" not in models:
        raise HTTPException(503, "models are still loading")
    if body.voice not in VOICES:
        raise HTTPException(400, f"voice must be one of {', '.join(VOICES)}")

    async def stream():
        for phrase in phrases(body.text):
            yield await asyncio.to_thread(synthesize, phrase, body.voice)

    return StreamingResponse(
        stream(), media_type="audio/L16", headers={"X-Sample-Rate": str(TTS_SAMPLE_RATE)}
    )

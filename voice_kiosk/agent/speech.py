# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Pipecat services for the kiosk speech server (voice_kiosk/speech_server)."""

from collections.abc import AsyncGenerator

import aiohttp
from loguru import logger
from pipecat.frames.frames import ErrorFrame, Frame, TranscriptionFrame, TTSStoppedFrame
from pipecat.services.settings import STTSettings, TTSSettings
from pipecat.services.stt_service import SegmentedSTTService
from pipecat.services.tts_service import TTSService
from pipecat.utils.time import time_now_iso8601

ASR_SAMPLE_RATE = 16000
TTS_SAMPLE_RATE = 22050


class KioskSTTService(SegmentedSTTService):
    """Each stretch of speech the VAD finds is sent to the speech server's /asr in one piece."""

    def __init__(self, *, base_url: str, session: aiohttp.ClientSession, **kwargs):
        super().__init__(
            settings=STTSettings(model="nvidia/parakeet-tdt-0.6b-v2", language=None),
            ttfs_p99_latency=0.5,
            **kwargs,
        )
        self._url = f"{base_url.rstrip('/')}/asr"
        self._session = session

    @property
    def wants_wav_segments(self) -> bool:
        return False

    @property
    def segment_sample_rate(self) -> int:
        return ASR_SAMPLE_RATE

    def can_generate_metrics(self) -> bool:
        return True

    async def run_stt(self, audio: bytes) -> AsyncGenerator[Frame | None, None]:
        await self.start_processing_metrics()
        try:
            async with self._session.post(
                self._url, data=audio, headers={"Content-Type": "application/octet-stream"}
            ) as response:
                if response.status != 200:
                    yield ErrorFrame(error=f"speech server /asr: {response.status}")
                    return
                text = (await response.json()).get("text", "").strip()
        except aiohttp.ClientError as error:
            yield ErrorFrame(error=f"speech server /asr: {error}")
            return
        finally:
            await self.stop_processing_metrics()
        if text:
            logger.debug(f"heard: [{text}]")
            yield TranscriptionFrame(text, self._user_id, time_now_iso8601())


class KioskTTSService(TTSService):
    """Speaks with the speech server's /tts, which streams audio a phrase at a time."""

    def __init__(self, *, base_url: str, session: aiohttp.ClientSession, voice: str, **kwargs):
        super().__init__(
            push_start_frame=True,
            push_stop_frames=True,
            settings=TTSSettings(model="nvidia/magpie_tts_multilingual_357m", voice=voice, language=None),
            **kwargs,
        )
        self._url = f"{base_url.rstrip('/')}/tts"
        self._session = session
        self._voice = voice

    def can_generate_metrics(self) -> bool:
        return True

    async def run_tts(self, text: str, context_id: str) -> AsyncGenerator[Frame, None]:
        try:
            async with self._session.post(self._url, json={"text": text, "voice": self._voice}) as response:
                if response.status != 200:
                    yield ErrorFrame(error=f"speech server /tts: {response.status}")
                    yield TTSStoppedFrame(context_id=context_id)
                    return
                await self.start_tts_usage_metrics(text)
                async for frame in self._stream_audio_frames_from_iterator(
                    response.content.iter_chunked(self.chunk_size),
                    in_sample_rate=TTS_SAMPLE_RATE,
                    context_id=context_id,
                ):
                    await self.stop_ttfb_metrics()
                    yield frame
        except aiohttp.ClientError as error:
            yield ErrorFrame(error=f"speech server /tts: {error}")
        finally:
            await self.stop_ttfb_metrics()

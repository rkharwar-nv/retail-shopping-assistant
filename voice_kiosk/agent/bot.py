# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Voice kiosk agent: the kiosk's microphone and speaker, over WebRTC, to the shopping assistant.

    python -m voice_kiosk.agent.bot -t webrtc --host 0.0.0.0 --port 7860

Settings (environment variables, all optional):
    KIOSK_SPEECH_URL   speech server, default http://127.0.0.1:7998
    KIOSK_SHOP_URL     shopping assistant orchestrator, default http://127.0.0.1:8009
    KIOSK_VOICE        Magpie voice, default John
    ELEVENLABS_API_KEY when set, ElevenLabs hears and speaks instead of the speech server
    KIOSK_PUSH_TO_TALK on (default): hear only while the page's talk key or button is held;
                       off: an open microphone woken by "Hey Avi"
    KIOSK_ELEVENLABS_VOICE      ElevenLabs voice ID, default Laura
    KIOSK_ELEVENLABS_SPEED      0.7 to 1.2, default 1.15
    KIOSK_ELEVENLABS_TTS_MODEL  default eleven_flash_v2_5
    KIOSK_ELEVENLABS_STT_MODEL  default scribe_v2
"""

import os

import aiohttp
from loguru import logger
from pipecat.audio.vad.silero import SileroVADAnalyzer
from pipecat.audio.vad.vad_analyzer import VADParams
from pipecat.pipeline.pipeline import Pipeline
from pipecat.pipeline.runner import PipelineRunner
from pipecat.pipeline.task import PipelineTask
from pipecat.processors.audio.vad_processor import VADProcessor
from pipecat.runner.types import RunnerArguments, SmallWebRTCRunnerArguments
from pipecat.transports.base_transport import TransportParams
from pipecat.transports.smallwebrtc.transport import SmallWebRTCTransport

from voice_kiosk.agent.kiosk import KioskConversation, KioskSettings
from voice_kiosk.agent.shopping import ShoppingAssistant
from voice_kiosk.agent.speech import (
    ELEVENLABS_SPEED,
    ELEVENLABS_STT_MODEL,
    ELEVENLABS_TTS_MODEL,
    ELEVENLABS_VOICE,
    KioskSTTService,
    KioskTTSService,
    elevenlabs_stt,
    elevenlabs_tts,
)

SPEECH_URL = os.environ.get("KIOSK_SPEECH_URL", "http://127.0.0.1:7998")
SHOP_URL = os.environ.get("KIOSK_SHOP_URL", "http://127.0.0.1:8009")
VOICE = os.environ.get("KIOSK_VOICE", "John")
ELEVENLABS_API_KEY = os.environ.get("ELEVENLABS_API_KEY", "").strip()
# Must match the kiosk page's, which start_all.sh passes the same setting.
PUSH_TO_TALK = os.environ.get("KIOSK_PUSH_TO_TALK", "on").strip().lower() not in ("off", "false", "0", "no")
# Both recognizers transcribe whole utterances, so wait for a short pause before sending one.
END_OF_SPEECH_SECONDS = 0.6


def speech_services(session: aiohttp.ClientSession):
    """The (hearing, speaking) pair: ElevenLabs when it has a key, else the speech server."""
    if ELEVENLABS_API_KEY:
        logger.info("Speech: ElevenLabs")
        env = os.environ.get
        return (
            elevenlabs_stt(
                api_key=ELEVENLABS_API_KEY,
                session=session,
                model=env("KIOSK_ELEVENLABS_STT_MODEL", ELEVENLABS_STT_MODEL),
            ),
            elevenlabs_tts(
                api_key=ELEVENLABS_API_KEY,
                voice=env("KIOSK_ELEVENLABS_VOICE", ELEVENLABS_VOICE),
                model=env("KIOSK_ELEVENLABS_TTS_MODEL", ELEVENLABS_TTS_MODEL),
                speed=float(env("KIOSK_ELEVENLABS_SPEED", ELEVENLABS_SPEED)),
            ),
        )
    logger.info(f"Speech: speech server at {SPEECH_URL}")
    return (
        KioskSTTService(base_url=SPEECH_URL, session=session),
        KioskTTSService(base_url=SPEECH_URL, session=session, voice=VOICE),
    )


async def bot(runner_args: RunnerArguments):
    if not isinstance(runner_args, SmallWebRTCRunnerArguments):
        raise ValueError("The voice kiosk runs over WebRTC: start it with -t webrtc")

    transport = SmallWebRTCTransport(
        webrtc_connection=runner_args.webrtc_connection,
        params=TransportParams(audio_in_enabled=True, audio_out_enabled=True),
    )
    assistant = ShoppingAssistant(SHOP_URL)
    async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=120)) as session:
        stt, tts = speech_services(session)
        conversation = KioskConversation(assistant, KioskSettings(push_to_talk=PUSH_TO_TALK))
        pipeline = Pipeline(
            [
                transport.input(),
                VADProcessor(vad_analyzer=SileroVADAnalyzer(params=VADParams(stop_secs=END_OF_SPEECH_SECONDS))),
                stt,
                conversation,
                tts,
                transport.output(),
            ]
        )
        # A kiosk waits for shoppers as long as it is switched on.
        task = PipelineTask(pipeline, idle_timeout_secs=None)

        @task.rtvi.event_handler("on_client_ready")
        async def on_client_ready(_rtvi):
            await conversation.screen_ready()

        @task.rtvi.event_handler("on_client_message")
        async def on_client_message(_rtvi, message):
            if not isinstance(message.data, dict):
                return
            if message.type == "try_on_wearing":
                data = message.data
                conversation.screen_wearing(
                    data.get("name"), data.get("accessories"), data.get("rack_size"), data.get("worn")
                )
            elif message.type == "screen_numbers" and isinstance(message.data.get("names"), list):
                conversation.screen_numbers(message.data["names"])
            elif message.type == "push_to_talk":
                await conversation.push_to_talk(bool(message.data.get("held")))

        @transport.event_handler("on_client_disconnected")
        async def on_client_disconnected(_transport, _client):
            await task.cancel()

        try:
            await PipelineRunner(handle_sigint=runner_args.handle_sigint).run(task)
        finally:
            await assistant.close()


if __name__ == "__main__":
    from pipecat.runner.run import main

    main()

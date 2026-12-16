# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""The kiosk's side of the conversation, between speech-to-text and text-to-speech.

A shopper wakes the kiosk with "Hey Avi". After each spoken reply the kiosk keeps listening
for a few seconds, so a follow-up needs no wake phrase. While the kiosk is speaking or
thinking, only "Hey Avi" is heard, so its own voice coming back through the microphone is
never taken for a question; "Hey Avi" also cuts the kiosk off mid-sentence. After a quiet
spell the kiosk forgets the shopper and starts again with a new conversation and empty cart.

The screen is told what is happening with RTVI server messages:
    {"kind": "state", "state": "idle" | "listening" | "thinking" | "speaking"}
    {"kind": "heard", "text": ..., "accepted": bool}
    {"kind": "progress", "label": "Searching the catalog"}
    {"kind": "reply", "text": ..., "spoken": ..., "products": [...], "images": {...}}
    {"kind": "shopper", "conversation_id": ..., "cart_id": ...}
    {"kind": "try_on", "looks": [{"garments": [...], "accessories": [...]}], "cycle": bool}
    {"kind": "try_on_control", "action": "next" | "previous" | "hold" | "cycle" | "stop"}
    {"kind": "keep", "role": "top" | "bottom" | None}  (keep that piece on; None lets it go)

and tells us, as RTVI client messages, which garment the try-on is showing and when the
talk key or button is held:
    try_on_wearing {"product_id": ..., "name": ..., "worn": [...], "accessories": [...],
                    "rack_size": n}               (name null once the mirror closes)
    screen_numbers {"names": [...]}               (what "number two" means on screen now)
    push_to_talk {"held": bool}

The mirror is the kiosk's default screen: it opens with curated looks and cycles by itself,
so the screen, not our replies, says whether a try-on is open.

With push to talk (KioskSettings.push_to_talk) the screen keeps the microphone off unless
the key is held, so everything heard after a press is taken, without "Hey Avi", and a
press cuts the kiosk off mid-sentence. The wake phrase rules above are for an open mic.

A try-on is started by the assistant ("try on number two", "which of these looks best").
Several garments change by themselves on screen. While it is open, "stay on this", "keep
going", "next", "previous" and "stop trying on" are handled here without asking the
assistant, and are heard without "Hey Avi": a shopper looking at themselves should not
have to wake the kiosk to say "next". The kiosk also waits longer before forgetting a
quiet shopper, who may simply be looking.
"""

import asyncio
import re
import time
from dataclasses import dataclass

from loguru import logger
from pipecat.frames.frames import (
    BotStartedSpeakingFrame,
    BotStoppedSpeakingFrame,
    CancelFrame,
    EndFrame,
    Frame,
    StartFrame,
    TranscriptionFrame,
    TTSSpeakFrame,
    VADUserStartedSpeakingFrame,
)
from pipecat.processors.frame_processor import FrameDirection, FrameProcessor
from pipecat.processors.frameworks.rtvi.frames import RTVIServerMessageFrame

from .references import asks_for_more, keep_request, name_numbered_products, name_worn_look
from .shopping import ShoppingAssistant, Shopper
from .spoken import written_sizes
from .wake import strip_wake

GREETING = "Good day. How may I help you?"
ONE_MOMENT = "One moment."
HELP = (
    "You can ask me to find something, compare pieces, or add one to your bag. "
    "Start with Hey Avi, and I'm listening."
)
HELP_PUSH_TO_TALK = (
    "Hold the talk button while you speak. Ask me for a look, say next or previous, "
    "or ask me to add what you're wearing to your bag."
)
START_OVER = "Certainly. Let's begin afresh."
GOODBYE = "Thank you for visiting. Goodbye."
TROUBLE = "I'm sorry, I couldn't reach the shop just now. Please ask me again."

# What the kiosk says for the assistant's progress labels (orchestrator/src/runtime/streaming.py).
# Labels missing here are shown on screen but not spoken.
SPOKEN_PROGRESS = {
    "Searching the catalog": "Let me look through the collection.",
    "Checking product details": "Let me check the details.",
    "Looking back at earlier products": "Let me look back at what we saw.",
    "Checking what the store carries": "Let me see what we carry.",
    "Checking your cart": "Let me look at your bag.",
    "Updating your cart": "Let me see to your bag.",
    "Checking store policies": "Let me check our policy.",
    "Checking availability": "Let me check what's in stock.",
    "Checking current promotions": "Let me see what offers we have.",
    "Checking the weather forecast": "Let me check the weather.",
    "Getting the try-on ready": "Let me get the mirror ready.",
}
TRY_ON_CLOSED = "Certainly. I've closed the try-on."
ONLY_ONE_ON = "That's the only one on. Say \"try these on\" to see several."
PIECE_WORD = {"top": "top", "bottom": "skirt"}
NOTHING_TO_KEEP = "This look is all one piece, so there's no {piece} to keep. Try it with a top and a skirt."
LET_GO_OF = "Done. The {piece} can change too now."
WRITING_REPLY = "Writing your reply"
NEARLY_THERE = "Nearly there."
MAX_SPOKEN_PROGRESS = 2

COMMANDS = {
    "stop": {"stop", "cancel", "never mind", "nevermind", "quiet", "be quiet", "that's all", "shush"},
    "start_over": {"start over", "start again", "reset", "new session", "clear", "begin again"},
    "goodbye": {"goodbye", "bye", "good bye", "bye bye", "i'm done", "that's it", "thank you goodbye"},
    "help": {"help", "what can you do", "what can i say", "how does this work"},
}
# Heard only while a try-on is on screen; otherwise "next" is a question for the assistant.
# A bare "stop" still means stop talking.
TRY_ON_COMMANDS = {
    "next": {
        "next",
        "next one",
        "the next one",
        "show next",
        "show me next",
        "show me the next one",
        "try the next one",
        "another one",
    },
    "previous": {
        "previous",
        "previous one",
        "the previous one",
        "show previous",
        "show me previous",
        "show me the previous one",
        "go back",
        "back",
        "the one before",
    },
    "hold": {
        "stay on this",
        "stay on this one",
        "stay on that",
        "stay here",
        "stay",
        "hold",
        "hold on this",
        "hold this one",
        "keep this one",
        "keep this",
        "stop here",
        "stop cycling",
        "stop changing",
        "pause",
    },
    "cycle": {
        "keep going",
        "keep cycling",
        "cycle",
        "cycle through them",
        "show them all",
        "show me all of them",
        "carry on",
        "continue",
        "resume",
    },
    "stop": {
        "stop trying on",
        "stop the try on",
        "stop try on",
        "end the try on",
        "close the try on",
        "close the mirror",
        "done trying on",
        "i'm done trying on",
        "take it off",
    },
}


@dataclass
class KioskSettings:
    # The screen keeps the microphone off unless a key or button is held, so whatever is heard
    # after a press is meant for the kiosk: no "Hey Avi", and no echo of its own voice.
    push_to_talk: bool = False
    follow_up_seconds: float = 10.0
    idle_reset_seconds: float = 90.0
    try_on_idle_reset_seconds: float = 300.0
    one_moment_after_seconds: float = 1.5
    nearly_there_after_seconds: float = 4.0
    # With push to talk, everything said in one press is one request: the recognizer cuts it
    # at every pause, and a second request would find the assistant still busy with the first.
    # The last piece arrives this long after the release, or after the piece before it.
    press_settle_seconds: float = 1.0


class WaitingWords:
    """What to say while the shopper waits for an answer: at most two short lines.

    Nothing for the first moment, in case the answer is quick. Then the latest progress
    label in the kiosk's own words ("One moment." if there is none), and once the reply
    is being written, "Nearly there." if the first line was said a while ago.
    """

    def __init__(self, settings: KioskSettings):
        self._settings = settings
        self._started = time.monotonic()
        self._latest: str | None = None
        self._said: list[tuple[float, str]] = []

    def progress(self, label: str, now: float | None = None) -> str | None:
        self._latest = label
        now = time.monotonic() if now is None else now
        if not self._said or len(self._said) >= MAX_SPOKEN_PROGRESS or label != WRITING_REPLY:
            return None
        if now - self._said[-1][0] < self._settings.nearly_there_after_seconds:
            return None
        return self._say(NEARLY_THERE, now)

    def first_moment_over(self, now: float | None = None) -> str | None:
        if self._said:
            return None
        line = SPOKEN_PROGRESS.get(self._latest or "", ONE_MOMENT)
        return self._say(line, time.monotonic() if now is None else now)

    def _say(self, line: str, now: float) -> str:
        self._said.append((now, line))
        return line


def _plain(text: str) -> str:
    said = re.sub(r"[^a-z' ]+", " ", text.lower())
    said = re.sub(r"\s+", " ", said).strip()
    return re.sub(r"^(?:please |ok |okay )|(?: please| thanks| thank you)$", "", said).strip()


def command_of(text: str) -> str | None:
    said = _plain(text)
    return next((name for name, phrases in COMMANDS.items() if said in phrases), None)


# The same commands said in a sentence: "wait, can you stay on this one?", "okay, I'm done,
# can you go to the next one?". Checked in this order, so "stop trying on" is not a hold. Each
# needs the command's own words, since a request can say "next week", "see this in red" or
# "show me all the dresses", and a sentence longer than COMMAND_WORDS is a request.
TRY_ON_PATTERNS = [
    ("stop", r"\b(?:stop|end|close|finish)(?: the)? (?:trying on|try on|mirror)\b|\btake (?:it|this) off\b"),
    (
        "hold",
        r"\b(?:stay|see|say|stick|keep|hold)(?: on| with)? (?:this|that|it)(?: one| dress| look| outfit)?(?: now| for a (?:bit|second|moment))?$"
        r"|\bstop (?:cycling|changing|switching|rotating)\b|\b(?:stay|stop) here\b",
    ),
    ("cycle", r"\bkeep (?:going|cycling|changing)\b|^(?:\w+ )?(?:carry on|resume)$|\bshow (?:me )?(?:them )?all$"),
    (
        "previous",
        r"\bprevious (?:one|look|outfit)\b|\bgo back(?: one)?$|\bthe one before\b|\b(?:to|try|show me) the (?:last|previous) one\b",
    ),
    ("next", r"\bnext (?:one|look|outfit)\b|\b(?:go|move|skip|on) to the next\b|\banother one$"),
]
COMMAND_WORDS = 12


def looks_of(try_on: dict) -> list[dict]:
    """The looks in the assistant's try-on: {looks}, or {garments} from before outfits, one each."""
    looks = try_on.get("looks")
    if isinstance(looks, list) and looks:
        return [look for look in looks if isinstance(look, dict) and look.get("garments")]
    garments = try_on.get("garments") or []
    return [{"garments": [garment], "accessories": []} for garment in garments if isinstance(garment, dict)]


def look_id(look: dict) -> str:
    return "+".join(str(garment.get("product_id", "")) for garment in look["garments"] if isinstance(garment, dict))


def try_on_command_of(text: str) -> str | None:
    # "Keep this skirt" is not "keep this" (stay on this look): one piece stays, the rest changes.
    if keep_request(text):
        return None
    said = _plain(text)
    exact = next((name for name, phrases in TRY_ON_COMMANDS.items() if said in phrases), None)
    if exact is not None:
        return exact
    if len(said.split()) > COMMAND_WORDS:
        return None
    return next((name for name, pattern in TRY_ON_PATTERNS if re.search(pattern, said)), None)


class KioskConversation(FrameProcessor):
    def __init__(self, assistant: ShoppingAssistant, settings: KioskSettings | None = None, **kwargs):
        super().__init__(**kwargs)
        self._assistant = assistant
        self._settings = settings or KioskSettings()
        self._shopper = Shopper()
        # Names of the products on screen, in the order of their numbered cards.
        self._shown: list[str] = []
        self._trying_on = False
        # Product ids on the try-on rack, in order.
        self._rack: list[str] = []
        # The look the screen says is on now, what is shown with it, and how many looks it
        # has; it cycles and steps without asking us.
        self._wearing: str | None = None
        self._accessories: list[dict] = []
        self._worn: list[dict] = []
        self._rack_size = 0
        self._speaking = False
        # Push to talk: held now, and pressed since the last thing heard (the transcript
        # arrives after the release).
        self._held = False
        self._pressed_since_heard = False
        self._heard_during_speech = False
        self._started_in_window = False
        self._state = "idle"
        self._listening_until = 0.0
        self._last_activity = time.monotonic()
        self._answer_task: asyncio.Task | None = None
        self._idle_task: asyncio.Task | None = None
        # Push to talk: the pieces of what was said in the current press, sent once it settles.
        self._pieces: list[str] = []
        self._settle_task: asyncio.Task | None = None

    async def process_frame(self, frame: Frame, direction: FrameDirection):
        await super().process_frame(frame, direction)

        if isinstance(frame, StartFrame):
            await self.push_frame(frame, direction)
            self._idle_task = self.create_task(self._watch_idle())
            await self._tell_shopper()
            await self._tell_state("idle")
            return
        if isinstance(frame, (EndFrame, CancelFrame)):
            await self._stop_tasks()
        elif isinstance(frame, BotStartedSpeakingFrame):
            self._speaking = True
            await self._tell_state("speaking")
        elif isinstance(frame, BotStoppedSpeakingFrame):
            self._speaking = False
            if self._thinking:
                await self._tell_state("thinking")
            else:
                await self._open_follow_up()
        elif isinstance(frame, VADUserStartedSpeakingFrame):
            self._heard_during_speech = self._speaking or self._thinking
            # The follow-up window counts from when the shopper starts talking, not from
            # when the transcript arrives a second or two later.
            self._started_in_window = self._listening
        elif isinstance(frame, TranscriptionFrame):
            await self._transcribed(frame.text)
            return

        await self.push_frame(frame, direction)

    @property
    def _thinking(self) -> bool:
        return self._answer_task is not None and not self._answer_task.done()

    @property
    def _listening(self) -> bool:
        return time.monotonic() < self._listening_until

    async def _transcribed(self, text: str):
        """A piece of speech from the recognizer. With push to talk, pieces are joined until the
        key is up and no more arrive; with an open microphone each is heard as it comes."""
        if not self._settings.push_to_talk:
            await self._heard(text)
            return
        self._pieces.append(text.strip())
        self._restart_settle()

    def _restart_settle(self):
        if self._settle_task is not None:
            self._settle_task.cancel()
        self._settle_task = self.create_task(self._settle())

    async def _settle(self):
        while self._held:
            await asyncio.sleep(0.05)
        await asyncio.sleep(self._settings.press_settle_seconds)
        text, self._pieces = " ".join(piece for piece in self._pieces if piece), []
        self._settle_task = None
        if text:
            await self._heard(text)

    async def _heard(self, text: str):
        after_wake = strip_wake(text)
        request = text if after_wake is None else after_wake
        try_on_command = try_on_command_of(request) if request and self._trying_on else None
        keeping = keep_request(request) if request and self._trying_on else None
        # Speech that began while the kiosk was talking may be its own voice coming back.
        over_kiosk = self._speaking or self._heard_during_speech
        busy = over_kiosk or self._thinking
        in_window = self._started_in_window or self._listening
        pressed = self._settings.push_to_talk and self._pressed_since_heard
        self._heard_during_speech = self._started_in_window = False
        self._pressed_since_heard = self._held
        if self._settings.push_to_talk:
            accepted = pressed
        else:
            accepted = (
                after_wake is not None
                or (in_window and not busy)
                or ((try_on_command is not None or keeping is not None) and not over_kiosk)
            )
        await self._tell({"kind": "heard", "text": text, "accepted": accepted})
        if not accepted:
            logger.debug(f"ignored: [{text}]")
            return

        self._last_activity = time.monotonic()
        self._listening_until = 0.0
        if (after_wake is not None or pressed) and (self._speaking or self._thinking):
            await self._interrupt()

        command = command_of(request) if request else None
        if not request:
            await self._say(GREETING)
        elif try_on_command is not None:
            await self._control_try_on(try_on_command)
        elif command == "stop":
            await self._open_follow_up()
        elif command == "help":
            await self._say(HELP_PUSH_TO_TALK if self._settings.push_to_talk else HELP)
        elif command in ("start_over", "goodbye"):
            await self._new_shopper()
            await self._say(START_OVER if command == "start_over" else GOODBYE)
        else:
            self._answer_task = self.create_task(self._answer(request))

    async def _keep(self, query: str) -> str | None:
        """"Keep this skirt": tell the screen, and turn the words into a request for tops to wear
        with it. "Let go of the skirt": both halves change again. None when nothing is left to ask."""
        action, role = keep_request(query) or ("", "")
        if action == "let_go":
            await self._tell({"kind": "keep", "role": None})
            if asks_for_more(query):
                return query
            await self._say(LET_GO_OF.format(piece=PIECE_WORD[role]))
            return None
        kept = next((piece for piece in self._worn if piece.get("role") == role), None)
        if kept is None:
            await self._say(NOTHING_TO_KEEP.format(piece=PIECE_WORD[role]))
            return None
        await self._tell({"kind": "keep", "role": role})
        other = "tops" if role == "bottom" else "skirts"
        logger.info(f"try-on: keeping the {kept['name']}, showing {other}")
        if asks_for_more(query):
            return f"{query.rstrip()} (I'm keeping the {kept['name']} on; show me {other} to wear with it.)"
        return f"Show me {other} to wear with the {kept['name']}."

    async def _answer(self, query: str):
        # A keep names its piece itself, so "this skirt" is not named a second time below.
        named = False
        if self._trying_on and keep_request(query):
            keep_query = await self._keep(query)
            if keep_query is None:
                return
            query, named = keep_query, True
        await self._tell_state("thinking")
        waiting = WaitingWords(self._settings)

        async def on_progress(label: str):
            await self._tell({"kind": "progress", "label": label})
            line = waiting.progress(label)
            if line:
                await self._say(line)

        one_moment = self.create_task(self._say_after_first_moment(waiting))
        try:
            numbered = name_numbered_products(written_sizes(query), self._shown)
            # "Add number two" names its card; only an unnumbered "this one" means the worn garment.
            if numbered == written_sizes(query) and self._trying_on and not named:
                numbered = name_worn_look(numbered, self._worn, self._accessories)
            query = numbered
            reply = await self._assistant.ask(self._shopper, query, on_progress)
            spoken = await self._assistant.brief(reply, query) if reply.text else TROUBLE
        except Exception as error:  # noqa: BLE001 - the shopper hears an apology instead.
            logger.warning(f"shopping assistant failed: {type(error).__name__}: {error}")
            reply, spoken = None, TROUBLE
        finally:
            await self.cancel_task(one_moment)
        if reply is not None:
            shown = [str(p.get("display_name") or "") for p in reply.products if isinstance(p, dict)]
            if any(shown):
                self._shown = shown
            await self._tell(
                {
                    "kind": "reply",
                    "text": reply.text,
                    "spoken": spoken,
                    "products": reply.products,
                    "images": reply.images,
                }
            )
            if reply.try_on:
                looks = looks_of(reply.try_on)
                ids = [look_id(look) for look in looks]
                # One look already on the rack is a jump to it; the screen keeps the rack.
                if not (self._trying_on and len(ids) == 1 and ids[0] in self._rack):
                    self._rack = ids
                self._trying_on = True
                logger.info(f"try-on: {len(looks)} look(s), rack of {len(self._rack)}")
                await self._tell({"kind": "try_on", "looks": looks, "cycle": bool(reply.try_on.get("cycle"))})
        self._last_activity = time.monotonic()
        await self._say(spoken)

    async def _control_try_on(self, action: str):
        logger.info(f"try-on: {action}")
        if action == "stop":
            await self._tell({"kind": "try_on_control", "action": action})
            self._trying_on, self._wearing, self._worn = False, None, []
            await self._say(TRY_ON_CLOSED)
            return
        if max(self._rack_size, len(self._rack)) < 2 and action in ("next", "previous", "cycle"):
            await self._say(ONLY_ONE_ON)
            return
        # The screen changing is the answer; nothing is said.
        await self._tell({"kind": "try_on_control", "action": action})
        await self._open_follow_up()

    async def _say_after_first_moment(self, waiting: WaitingWords):
        await asyncio.sleep(self._settings.one_moment_after_seconds)
        line = waiting.first_moment_over()
        if line:
            await self._say(line)

    async def _say(self, text: str):
        await self.push_frame(TTSSpeakFrame(text, append_to_context=False))

    async def _interrupt(self):
        if self._answer_task is not None:
            await self.cancel_task(self._answer_task)
            self._answer_task = None
        await self.broadcast_interruption()

    async def _new_shopper(self):
        self._shopper = Shopper()
        self._shown = []
        self._trying_on, self._wearing, self._worn = False, None, []
        await self._tell_shopper()

    async def _open_follow_up(self):
        """After the kiosk's turn: a few seconds when a follow-up needs no "Hey Avi". With push
        to talk every turn starts with a press, so there is no window to open."""
        if self._settings.push_to_talk:
            await self._tell_state("idle")
            return
        self._listening_until = time.monotonic() + self._settings.follow_up_seconds
        await self._tell_state("listening")

    async def push_to_talk(self, held: bool):
        """The screen's talk key or button, pressed or released. A press stops the kiosk's voice
        and the mirror's cycling;
        a question still being looked up is dropped only once a new one is heard, since a tap
        without words would otherwise lose it and leave the shopper with no answer at all."""
        if held and not self._held:
            self._pressed_since_heard = True
            self._last_activity = time.monotonic()
            if self._speaking:
                await self.broadcast_interruption()
            # "This one" means the look on when the shopper pressed, so the mirror stops there.
            if self._trying_on:
                await self._tell({"kind": "try_on_control", "action": "hold"})
            await self._tell_state("listening")
        elif not held and self._held:
            await self._tell_state("thinking" if self._thinking else "idle")
        self._held = held
        # Held again before the last pieces were sent: they wait for this press too.
        if self._pieces and not held:
            self._restart_settle()

    def screen_wearing(
        self,
        name: str | None,
        accessories: list[dict] | None = None,
        rack_size: int | None = None,
        worn: list[dict] | None = None,
    ):
        """The screen's report of the look on in the mirror ("the Navy Blouse with the White
        Skirt"), its pieces ({name, role}), the accessories shown with it ({name, category}),
        and how many looks it has; None when closed. The mirror opens and cycles by itself,
        so this, not our replies, says if it is open."""
        self._wearing = name or None
        self._trying_on = self._wearing is not None
        self._accessories = [item for item in accessories or [] if isinstance(item, dict) and item.get("name")]
        pieces = [item for item in worn or [] if isinstance(item, dict) and item.get("name")]
        self._worn = pieces or ([{"name": self._wearing, "role": "dress"}] if self._wearing else [])
        if rack_size is not None:
            self._rack_size = int(rack_size)
        logger.info(f"try-on: wearing {self._wearing} ({self._rack_size} on the rack)")

    def screen_numbers(self, names: list[str]):
        """What each number on screen means, in order: the cards, or the curated looks."""
        self._shown = [str(name) for name in names]

    async def _watch_idle(self):
        while True:
            await asyncio.sleep(1)
            if self._state == "listening" and not self._listening:
                await self._tell_state("idle")
            quiet = time.monotonic() - self._last_activity
            limit = (
                self._settings.try_on_idle_reset_seconds if self._trying_on else self._settings.idle_reset_seconds
            )
            if quiet > limit and not (self._speaking or self._thinking):
                logger.info("no one has spoken for a while: new shopper")
                await self._new_shopper()
                await self._tell_state("idle")
                self._last_activity = time.monotonic()

    async def _stop_tasks(self):
        for task in (self._answer_task, self._idle_task, self._settle_task):
            if task is not None:
                await self.cancel_task(task)
        self._answer_task = self._idle_task = self._settle_task = None

    async def screen_ready(self):
        """Repeat what the screen needs, since messages sent before it was ready are lost."""
        await self._tell_shopper()
        await self._tell_state(self._state)

    async def _tell_shopper(self):
        await self._tell(
            {
                "kind": "shopper",
                "conversation_id": self._shopper.conversation_id,
                "cart_id": self._shopper.cart_id,
            }
        )

    async def _tell_state(self, state: str):
        self._state = state
        await self._tell({"kind": "state", "state": state})

    async def _tell(self, data: dict):
        await self.push_frame(RTVIServerMessageFrame(data=data))

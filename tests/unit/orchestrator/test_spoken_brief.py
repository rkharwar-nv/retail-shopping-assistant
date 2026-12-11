# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Read-aloud's spoken version: written from the reply alone, and never in the way.

A failure must come back as an empty answer rather than an error, because the
UI then reads a trimmed version of the reply and the shopper hears something.
"""

import asyncio
import importlib
import sys
from collections.abc import Iterator
from types import SimpleNamespace
from typing import Any

import pytest
from fastapi.testclient import TestClient

from orchestrator.src.spoken_brief import MAX_REPLY_CHARS, SpokenBriefWriter

REPLY = (
    "Here are four summer dresses:\n\n1. **Wavy Embroidered Dress** — $69.99\n"
    "   - 100% cotton. Sizes 2–12.\n\nWould you like more details?"
)


class FakeCompletions:
    def __init__(self, content: str | None = None, error: Exception | None = None) -> None:
        self.content = content
        self.error = error
        self.calls: list[dict[str, Any]] = []

    async def create(self, **kwargs: Any) -> Any:
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        message = SimpleNamespace(content=self.content)
        return SimpleNamespace(choices=[SimpleNamespace(message=message)])


def _writer(completions: FakeCompletions) -> SpokenBriefWriter:
    writer = SpokenBriefWriter(SimpleNamespace(llm_name="m", llm_port="http://llm/v1", llm_api_key_env=None))
    writer.client = SimpleNamespace(chat=SimpleNamespace(completions=completions))
    return writer


def test_the_reply_is_the_only_material() -> None:
    completions = FakeCompletions('"Good evening. I have **four** summer dresses for you."')
    spoken = asyncio.run(_writer(completions).write(REPLY))

    assert spoken == "Good evening. I have four summer dresses for you."
    call = completions.calls[0]
    assert call["messages"][1] == {"role": "user", "content": f"Your written reply:\n<reply>\n{REPLY}\n</reply>"}
    assert "Add nothing the reply does not say" in call["messages"][0]["content"]
    assert "Never answer the reply" in call["messages"][0]["content"]
    assert call["extra_body"] == {"chat_template_kwargs": {"enable_thinking": False}}


def test_the_question_is_given_so_asked_for_facts_are_kept() -> None:
    completions = FakeCompletions("It comes in sizes two to twelve.")
    asyncio.run(_writer(completions).write(REPLY, "What sizes does it come in?"))

    prompt = completions.calls[0]["messages"][1]["content"]
    assert prompt.startswith("The shopper asked:\n<question>\nWhat sizes does it come in?\n</question>")
    assert prompt.endswith(f"<reply>\n{REPLY}\n</reply>")


def test_a_long_answer_is_cut_to_whole_sentences_keeping_the_question() -> None:
    long_answer = (
        "Here are four black dresses. "
        + " ".join(f"Dress number {n} is lovely and costs $69.99 today." for n in range(1, 8))
        + " Would you like details on any of these?"
    )
    spoken = asyncio.run(_writer(FakeCompletions(long_answer)).write(REPLY))

    assert len(spoken.split()) <= 50
    assert spoken.startswith("Here are four black dresses. Dress number 1")
    assert spoken.endswith("Would you like details on any of these?")


def test_a_failed_call_is_an_empty_answer() -> None:
    assert asyncio.run(_writer(FakeCompletions(error=TimeoutError())).write(REPLY)) == ""


def test_nothing_to_say_makes_no_call() -> None:
    completions = FakeCompletions("unused")
    assert asyncio.run(_writer(completions).write("   ")) == ""
    assert completions.calls == []


def test_no_model_configured_is_an_empty_answer() -> None:
    writer = SpokenBriefWriter(SimpleNamespace(llm_name=None, llm_port=None, llm_api_key_env=None))
    assert asyncio.run(writer.write(REPLY)) == ""


@pytest.fixture
def main_module(monkeypatch: pytest.MonkeyPatch, base_config) -> Iterator[Any]:
    from orchestrator.src import config as config_mod
    from orchestrator.src.runtime import runtime as runtime_mod

    monkeypatch.setattr(config_mod, "load_config", lambda *a, **k: base_config)
    monkeypatch.setattr(runtime_mod, "DeepAgentsRuntime", lambda *_: object())
    sys.modules.pop("orchestrator.src.main", None)
    module = importlib.import_module("orchestrator.src.main")
    yield module
    sys.modules.pop("orchestrator.src.main", None)


def test_the_route(main_module) -> None:
    main_module.spoken_brief_writer = _writer(FakeCompletions("Four dresses, all on screen."))
    client = TestClient(main_module.app)

    response = client.post("/speech/brief", json={"text": REPLY})
    assert response.status_code == 200
    assert response.json() == {"spoken": "Four dresses, all on screen."}

    assert client.post("/speech/brief", json={"text": "x" * (MAX_REPLY_CHARS + 1)}).status_code == 422

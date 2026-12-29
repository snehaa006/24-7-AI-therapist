"""Gemini transcribes when the browser can't and Whisper isn't there."""

import base64
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

import main

AUDIO = base64.b64encode(b"x" * 2000).decode()
BODY = {"audio": AUDIO, "mime": "audio/wav", "only_source": True}


@pytest.fixture
def heard(monkeypatch):
    """Sets the Gemini key and stubs its answer; no Groq key."""
    for name in ("GROQ_API_KEY", "GROQ_API_KEYS", "GEMINI_API_KEYS", "GOOGLE_API_KEY"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "test-gemini")
    monkeypatch.setattr(main, "_stt", None)
    calls = SimpleNamespace(text="I am stressed about my internship", seen=[])

    async def generate_content(**kw):
        calls.seen.append(kw)
        return SimpleNamespace(text=calls.text)

    fake = SimpleNamespace(keys=["k"], aio=SimpleNamespace(models=SimpleNamespace(generate_content=generate_content)))
    monkeypatch.setattr(main, "gemini_client", lambda: fake)
    return calls


def test_gemini_transcribes_without_a_groq_key(heard):
    api = TestClient(main.app)
    assert api.get("/api/transcribe").json() | {"model": ""} == {"available": False, "fallback": True, "model": ""}
    assert api.post("/api/transcribe", json=BODY).json() == {"text": heard.text}
    part = heard.seen[0]["contents"][0].parts[0]
    assert part.inline_data.mime_type == "audio/wav" and part.inline_data.data == b"x" * 2000


def test_no_speech_is_empty(heard):
    heard.text = "[no speech]"
    assert TestClient(main.app).post("/api/transcribe", json=BODY).json() == {"text": ""}


def test_not_used_when_the_browser_has_its_own_text(heard):
    assert TestClient(main.app).post("/api/transcribe", json={**BODY, "only_source": False}).status_code == 404
    assert heard.seen == []


def test_gemini_steps_in_when_whisper_fails(heard, monkeypatch):
    async def run(*_):
        raise RuntimeError("Groq is down")

    monkeypatch.setattr(main, "stt_client", lambda: SimpleNamespace(run=run, keys=["g"]))
    assert TestClient(main.app).post("/api/transcribe", json=BODY).json() == {"text": heard.text}

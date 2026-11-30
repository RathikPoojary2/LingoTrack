"""The character-image generator command: it saves only what Google really returns, never substitutes an image, never prints the key.

MOCKED: requests.post is replaced, so nothing here contacts Google or costs anything.
"""
import base64

import pytest

import app.cli_character_art as cli
from app.core.config import get_settings

KEY = "AIza-test-key-must-never-leak"
PNG = b"\x89PNG\r\n\x1a\n" + b"fake-image-bytes"


class Resp:
    def __init__(self, status=200, payload=None):
        self.status_code, self._payload = status, payload or {}

    def json(self):
        return self._payload


def image_reply():
    return Resp(200, {"candidates": [{"content": {"parts": [{"inlineData": {"mimeType": "image/png", "data": base64.b64encode(PNG).decode()}}]}}]})


@pytest.fixture
def env(monkeypatch, tmp_path):
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@localhost/db")
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "x")
    monkeypatch.setenv("JWT_SECRET", "s" * 40)
    monkeypatch.setenv("GEMINI_API_KEY", KEY)
    get_settings.cache_clear()
    monkeypatch.setattr(cli, "OUT", tmp_path / "characters")
    yield tmp_path / "characters"
    get_settings.cache_clear()


def test_the_four_files_have_the_names_the_frontend_loads():
    assert set(cli.CHARACTERS) == {"sherlock-holmes-3d.png", "hermione-granger-3d.png", "jack-sparrow-3d.png", "tony-stark-3d.png"}
    for prompt in cli.CHARACTERS.values():
        assert "in the spirit of" in prompt  # character-inspired, never a claim of official artwork
    assert "Not a cartoon" in cli.STYLE and "Portrait orientation 3:4" in cli.STYLE and "Sky Kingdom" in cli.STYLE


def test_it_saves_exactly_what_google_returns_one_file_per_character(env, monkeypatch, capsys):
    calls = []
    monkeypatch.setattr(cli.requests, "post", lambda url, headers=None, json=None, timeout=None: calls.append((url, headers, json)) or image_reply())
    assert cli.main([]) == 0
    assert sorted(p.name for p in env.iterdir()) == sorted(cli.CHARACTERS)
    assert all((env / name).read_bytes() == PNG for name in cli.CHARACTERS)
    assert len(calls) == 4 and calls[0][2]["generationConfig"]["imageConfig"]["aspectRatio"] == "3:4"
    assert calls[0][1]["x-goog-api-key"] == KEY and KEY not in calls[0][0]  # the key travels in a header, never the URL
    assert KEY not in capsys.readouterr().out


def test_a_quota_refusal_saves_nothing_substitutes_nothing_and_says_so(env, monkeypatch, capsys):
    refusal = Resp(429, {"error": {"status": "RESOURCE_EXHAUSTED", "message": "You exceeded your current quota"}})
    monkeypatch.setattr(cli.requests, "post", lambda *a, **k: refusal)
    assert cli.main([]) == 1  # a failing exit code
    out = capsys.readouterr().out
    assert "RESOURCE_EXHAUSTED" in out and "FAILED: no image was produced, nothing was saved" in out and KEY not in out
    assert not list(env.glob("*"))  # no file, no placeholder


def test_a_reply_without_an_image_is_a_failure_not_an_empty_file(env, monkeypatch, capsys):
    monkeypatch.setattr(cli.requests, "post", lambda *a, **k: Resp(200, {"candidates": [{"finishReason": "SAFETY", "content": {"parts": [{"text": "no"}]}}]}))
    assert cli.main(["--only", "jack-sparrow-3d.png"]) == 1
    assert "finishReason: SAFETY" in capsys.readouterr().out and not list(env.glob("*"))


def test_the_second_model_is_tried_when_the_first_is_refused(env, monkeypatch):
    urls = []

    def post(url, headers=None, json=None, timeout=None):
        urls.append(url)
        return Resp(429, {"error": {"status": "RESOURCE_EXHAUSTED", "message": "q"}}) if "3-pro" in url else image_reply()

    monkeypatch.setattr(cli.requests, "post", post)
    assert cli.main(["--only", "tony-stark-3d.png"]) == 0
    assert [u.rsplit("/", 1)[1].split(":")[0] for u in urls] == ["gemini-3-pro-image", "gemini-3.1-flash-image"]


def test_existing_files_are_not_regenerated_unless_forced(env, monkeypatch):
    env.mkdir(parents=True)
    (env / "sherlock-holmes-3d.png").write_bytes(b"original")
    calls = []
    monkeypatch.setattr(cli.requests, "post", lambda *a, **k: calls.append(1) or image_reply())
    assert cli.main(["--only", "sherlock-holmes-3d.png"]) == 0
    assert calls == [] and (env / "sherlock-holmes-3d.png").read_bytes() == b"original"  # paid calls are not wasted
    assert cli.main(["--only", "sherlock-holmes-3d.png", "--force"]) == 0
    assert (env / "sherlock-holmes-3d.png").read_bytes() == PNG


def test_without_a_key_it_refuses_to_run(monkeypatch, tmp_path, capsys):
    monkeypatch.setenv("DATABASE_URL", "postgresql://u:p@localhost/db")
    monkeypatch.setenv("GOOGLE_CLIENT_ID", "x")
    monkeypatch.setenv("JWT_SECRET", "s" * 40)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(cli, "OUT", tmp_path / "characters")
    get_settings.cache_clear()
    monkeypatch.setattr(cli, "get_settings", lambda: get_settings().model_copy(update={"gemini_api_key": None}))
    assert cli.main([]) == 2
    assert "GEMINI_API_KEY is not set" in capsys.readouterr().err
    get_settings.cache_clear()

"""Gemini Live ephemeral-token provider (mvp section 19).

The browser must never see the permanent Gemini key. This module asks Google for a one-use, short-lived token that carries
the full session setup (model, system prompt, audio output, transcription), so the client can open the Live API WebSocket
but cannot change the model or the scenario instructions. Only the token is returned to callers.

The API key travels in a request header (never the URL) and is never logged. Every failure is reduced to
SpeakingUnavailable with the original exception dropped (`from None`), because HTTP library messages can contain the
request URL or headers.
"""
from dataclasses import dataclass
from datetime import datetime
from typing import Protocol

import requests
from fastapi import Depends

from app.core.config import Settings, get_settings

TOKEN_ENDPOINT = "https://generativelanguage.googleapis.com/v1beta/auth_tokens"
WEBSOCKET_URL = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained"
TIMEOUT_SECONDS = 10.0


class SpeakingUnavailable(Exception):
    """Gemini could not issue a token (not configured, unreachable, rejected the request, or returned unusable data)."""


@dataclass(frozen=True)
class IssuedToken:
    token: str  # the ephemeral token ("name" in Google's response): short-lived, one use, locked to the constraints


class SpeakingProvider(Protocol):
    def create_token(
        self, model: str, system_instruction: str, expire_time: datetime, new_session_expire_time: datetime, voice: str | None = None,
    ) -> IssuedToken:
        """Issue a one-use token locked to `model`, `system_instruction` and (when given) one of Gemini's prebuilt voices."""


def _rfc3339(moment: datetime) -> str:
    return moment.strftime("%Y-%m-%dT%H:%M:%SZ")


class GeminiLiveTokenProvider:
    def __init__(self, api_key: str, timeout: float = TIMEOUT_SECONDS):
        self._api_key = api_key
        self._timeout = timeout

    def create_token(
        self, model: str, system_instruction: str, expire_time: datetime, new_session_expire_time: datetime, voice: str | None = None,
    ) -> IssuedToken:
        generation: dict = {"responseModalities": ["AUDIO"]}
        if voice:  # a character's voice: locked into the token together with the model and the instructions
            generation["speechConfig"] = {"voiceConfig": {"prebuiltVoiceConfig": {"voiceName": voice}}}
        body = {
            "uses": 1,
            "expireTime": _rfc3339(expire_time),
            "newSessionExpireTime": _rfc3339(new_session_expire_time),
            # With an empty fieldMask and a setup in the token request, Google uses THIS setup entirely and ignores the one the
            # browser sends when it connects: the model, the scenario prompt and the audio mode cannot be changed by the client.
            "bidiGenerateContentSetup": {
                "model": f"models/{model}",
                "generationConfig": generation,
                "systemInstruction": {"parts": [{"text": system_instruction}]},
                "sessionResumption": {},
                "inputAudioTranscription": {},
                "outputAudioTranscription": {},
            },
        }
        try:
            response = requests.post(
                TOKEN_ENDPOINT, headers={"x-goog-api-key": self._api_key, "Content-Type": "application/json"}, json=body, timeout=self._timeout
            )
        except requests.RequestException:
            raise SpeakingUnavailable() from None
        if response.status_code != 200:
            raise SpeakingUnavailable()
        try:
            token = response.json()["name"]
        except (ValueError, KeyError, TypeError):
            raise SpeakingUnavailable() from None
        if not isinstance(token, str) or not token.strip():
            raise SpeakingUnavailable()
        return IssuedToken(token=token)


def get_speaking_provider(settings: Settings = Depends(get_settings)) -> SpeakingProvider | None:
    """None when no Gemini key is configured: speaking practice is then reported as unavailable (never faked)."""
    key = settings.gemini_live_api_key
    if key is None or not key.get_secret_value():
        return None
    return GeminiLiveTokenProvider(key.get_secret_value())

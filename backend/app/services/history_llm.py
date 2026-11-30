"""Gemini text and embedding provider for the offline Language History agents.

Mirrors speaking_provider.py: the key travels in a request header (never the URL or logs) and every failure is reduced to
HistoryLLMUnavailable with the original exception dropped, because HTTP library messages can contain request details.
These calls run only from operator commands that prepare episodes ahead of time, never from a learner request.
"""
import json
import time
from typing import Protocol

import requests

from app.core.config import Settings
from app.models.history import EMBEDDING_DIMENSIONS

API_ROOT = "https://generativelanguage.googleapis.com/v1beta/models"
TIMEOUT_SECONDS = 90.0
RETRY_STATUSES = (429, 500, 502, 503, 504)
RETRY_DELAYS = (3.0, 8.0, 20.0)  # bounded: at most three retries, then give up


class HistoryLLMUnavailable(Exception):
    """The model could not be reached, was not configured, rejected the request, or returned unusable output."""


class HistoryLLM(Protocol):
    usage: dict

    def generate_json(self, *, system: str, prompt: str, temperature: float = 0.3) -> dict: ...


def _google_reason(response: requests.Response) -> str:
    """Google's own error status and message (never our request, headers or key) to make failures diagnosable."""
    try:
        error = response.json().get("error", {})
        return f" ({error.get('status', '?')}: {str(error.get('message', ''))[:160]})"
    except Exception:  # noqa: BLE001
        return ""


class GeminiTextLLM:
    def __init__(self, api_key: str, model: str, timeout: float = TIMEOUT_SECONDS):
        self._api_key, self._model, self._timeout = api_key, model, timeout
        self.usage = {"calls": 0, "prompt_tokens": 0, "output_tokens": 0, "model": model}

    def generate_json(self, *, system: str, prompt: str, temperature: float = 0.3) -> dict:
        body = {
            "systemInstruction": {"parts": [{"text": system}]},
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"responseMimeType": "application/json", "temperature": temperature},
        }
        try:
            response = requests.post(
                f"{API_ROOT}/{self._model}:generateContent", json=body, headers={"x-goog-api-key": self._api_key},
                timeout=self._timeout,
            )
            for delay in RETRY_DELAYS:
                if response.status_code not in RETRY_STATUSES:
                    break
                time.sleep(delay)
                response = requests.post(
                    f"{API_ROOT}/{self._model}:generateContent", json=body, headers={"x-goog-api-key": self._api_key},
                    timeout=self._timeout,
                )
            if response.status_code != 200:
                raise HistoryLLMUnavailable(f"model returned HTTP {response.status_code}{_google_reason(response)}")
            data = response.json()
            text = data["candidates"][0]["content"]["parts"][0]["text"]
            parsed = json.loads(text)
        except HistoryLLMUnavailable:
            raise
        except Exception:  # noqa: BLE001 - never let a library message (which may hold request details) escape
            raise HistoryLLMUnavailable("model call failed or returned unusable output") from None
        meta = data.get("usageMetadata") or {}
        self.usage["calls"] += 1
        self.usage["prompt_tokens"] += int(meta.get("promptTokenCount") or 0)
        self.usage["output_tokens"] += int(meta.get("candidatesTokenCount") or 0)
        if not isinstance(parsed, dict):
            raise HistoryLLMUnavailable("model returned JSON that is not an object")
        return parsed


class GeminiEmbedder:
    def __init__(self, api_key: str, model: str, timeout: float = 30.0):
        self._api_key, self._model, self._timeout = api_key, model, timeout

    def _embed(self, text: str, task: str) -> list[float]:
        body = {
            "content": {"parts": [{"text": text}]}, "taskType": task, "outputDimensionality": EMBEDDING_DIMENSIONS,
        }
        try:
            response = requests.post(
                f"{API_ROOT}/{self._model}:embedContent", json=body, headers={"x-goog-api-key": self._api_key},
                timeout=self._timeout,
            )
            if response.status_code != 200:
                raise HistoryLLMUnavailable(f"embedding returned HTTP {response.status_code}")
            values = response.json()["embedding"]["values"]
        except HistoryLLMUnavailable:
            raise
        except Exception:  # noqa: BLE001
            raise HistoryLLMUnavailable("embedding call failed") from None
        if len(values) != EMBEDDING_DIMENSIONS:
            raise HistoryLLMUnavailable("embedding has an unexpected size")
        return [float(v) for v in values]

    def embed_documents(self, texts: list[str]) -> list[list[float]]:
        return [self._embed(t, "RETRIEVAL_DOCUMENT") for t in texts]

    def embed_query(self, text: str) -> list[float]:
        return self._embed(text, "RETRIEVAL_QUERY")


def build_llm(settings: Settings) -> GeminiTextLLM:
    if settings.gemini_api_key is None or not settings.gemini_api_key.get_secret_value().strip():
        raise HistoryLLMUnavailable("GEMINI_API_KEY is not configured")
    return GeminiTextLLM(settings.gemini_api_key.get_secret_value(), settings.gemini_text_model)


def build_embedder(settings: Settings) -> GeminiEmbedder | None:
    if settings.gemini_api_key is None or not settings.gemini_api_key.get_secret_value().strip():
        return None
    return GeminiEmbedder(settings.gemini_api_key.get_secret_value(), settings.gemini_embedding_model)

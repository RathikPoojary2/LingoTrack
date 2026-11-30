"""Machine-translation provider for interface text (Google Cloud Translation Basic v2 over REST).

Server-side only. The API key comes from the environment, travels in a request header (not the URL) and is never
logged or returned. Every failure is reduced to ProviderUnavailable with the original exception deliberately
dropped (`from None`), because HTTP library messages can contain the request URL or headers.
"""
from typing import Protocol

import requests
from fastapi import Depends

from app.core.config import Settings, get_settings

ENDPOINT = "https://translation.googleapis.com/language/translate/v2"
SOURCE_LANGUAGE = "en"
CHUNK_SIZE = 100  # below the provider's documented per-request segment limit
TIMEOUT_SECONDS = 5.0


class ProviderUnavailable(Exception):
    """The provider could not translate (not reachable, rejected the request, or returned unusable data)."""


class TranslationProvider(Protocol):
    def translate(self, texts: list[str], target: str) -> list[str]:
        """Translate English `texts` into `target`, returning one result per input, in order."""


class GoogleTranslateV2Provider:
    def __init__(self, api_key: str, timeout: float = TIMEOUT_SECONDS):
        self._api_key = api_key
        self._timeout = timeout

    def translate(self, texts: list[str], target: str) -> list[str]:
        results: list[str] = []
        for start in range(0, len(texts), CHUNK_SIZE):
            chunk = texts[start:start + CHUNK_SIZE]
            try:
                response = requests.post(
                    ENDPOINT,
                    headers={"X-Goog-Api-Key": self._api_key},
                    json={"q": chunk, "source": SOURCE_LANGUAGE, "target": target, "format": "text"},
                    timeout=self._timeout,
                )
            except requests.RequestException:
                raise ProviderUnavailable() from None
            if response.status_code != 200:
                raise ProviderUnavailable()
            try:
                translated = [str(item["translatedText"]) for item in response.json()["data"]["translations"]]
            except (ValueError, KeyError, TypeError):
                raise ProviderUnavailable() from None
            if len(translated) != len(chunk):
                raise ProviderUnavailable()
            results.extend(translated)
        return results


def get_translation_provider(settings: Settings = Depends(get_settings)) -> TranslationProvider | None:
    """None when no credential is configured: the endpoint then serves the cache and English fallback only."""
    key = settings.google_translate_api_key
    if key is None or not key.get_secret_value():
        return None
    return GoogleTranslateV2Provider(key.get_secret_value())

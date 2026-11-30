"""Interface-language meaning lookup with English fallback (shared by content and vocabulary history)."""
from collections.abc import Callable, Iterable

FALLBACK_LANGUAGE = "en"


def pick_translation(rows: Iterable, interface_code: str, getter: Callable) -> tuple[str | None, str | None, bool]:
    """Return (text, language, is_fallback): interface language first, then English, else nothing."""
    by_language = {row.language_code: row for row in rows}
    if interface_code in by_language:
        return getter(by_language[interface_code]), interface_code, False
    if FALLBACK_LANGUAGE in by_language:
        return getter(by_language[FALLBACK_LANGUAGE]), FALLBACK_LANGUAGE, True
    return None, None, True

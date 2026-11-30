from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.services.ui_strings import MAX_KEYS


class TranslationRequest(BaseModel):
    """Only a language and (optionally) catalog keys. Text is never accepted from the client."""

    model_config = ConfigDict(extra="forbid")

    language: str = Field(pattern=r"^[a-z]{2,3}$", description="Lowercase code of an active interface language.")
    keys: list[Annotated[str, Field(min_length=1, max_length=100)]] | None = Field(
        default=None, max_length=MAX_KEYS, description="Catalog keys to translate. Omit for the whole catalog."
    )

    @field_validator("keys")
    @classmethod
    def _no_duplicates(cls, value):
        if value is not None and len(set(value)) != len(value):
            raise ValueError("keys must not contain duplicates")
        return value


class TranslationsOut(BaseModel):
    language: str
    source_language: Literal["en"] = "en"
    version: str
    status: Literal["complete", "partial", "fallback"]
    translations: dict[str, str]  # every requested key is present
    fallback_keys: list[str]  # keys returned in English because no translation was available

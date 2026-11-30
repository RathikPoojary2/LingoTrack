from typing import Literal

from pydantic import BaseModel, ConfigDict


class LanguageOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    code: str
    name: str
    native_name: str
    flag: str | None
    interface_sentence: str | None
    is_interface_language: bool
    is_learning_language: bool
    locale: str | None = None
    text_direction: Literal["ltr", "rtl"] = "ltr"
    learning_status: Literal["available", "coming_soon", "not_offered"] = "not_offered"  # "available" only when lessons exist
    speaking_status: Literal["documented", "unsupported"] = "unsupported"  # Google lists the language for voice; not tested by LingoTrack


class LanguageBrief(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    code: str
    name: str
    native_name: str

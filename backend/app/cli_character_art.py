"""Generates the four Speaking character images with Google's image models and saves them into the frontend. Run from backend/:

    python -m app.cli_character_art                  # generate the images that do not exist yet
    python -m app.cli_character_art --force          # regenerate all four (each call is paid)
    python -m app.cli_character_art --only sherlock-holmes-3d.png

It uses GEMINI_API_KEY (never printed) and writes PNGs to frontend/public/assets/speaking/characters/. The React app shows each image as soon as
its file exists and uses the temporary portraits until then, so nothing else has to change.

Image generation is a paid Gemini feature with its own quota. If Google answers "quota exceeded" (HTTP 429), enable billing or an image-capable
plan for the key's project and run it again: this command never invents or substitutes an image, it only reports what Google answered.
The prompts describe the characters' look ("in the spirit of"), they do not claim official artwork. Three of the four are other companies'
trademarks, so published use needs the rights holders' permission.
"""
import argparse
import base64
import sys
from pathlib import Path

import requests

from app.core.config import get_settings

OUT = Path(__file__).resolve().parents[2] / "frontend" / "public" / "assets" / "speaking" / "characters"
MODELS = ("gemini-3-pro-image", "gemini-3.1-flash-image")
API = "https://generativelanguage.googleapis.com/v1beta/models"

STYLE = (
    "Cinematic realistic 3D-rendered video-game character portrait, AAA game quality, Unreal Engine style. Waist-up, centred, slight "
    "three-quarter view, face clearly visible and well lit, detailed skin texture with pores, detailed hair strands, richly detailed "
    "fabric and materials, professional cinematic key light with a soft teal rim light, realistic soft shadows, shallow depth of field. "
    "Fantasy-adventure 'Sky Kingdom' atmosphere: the background is a luminous blue sky with soft glowing clouds and faint distant "
    "floating islands, blended with the scene described below. Portrait orientation 3:4. A single character only. No text, no logos, no "
    "watermark, no frame. Not a cartoon, not flat, not an illustration: a premium realistic 3D character render. "
)

CHARACTERS = {
    "sherlock-holmes-3d.png": (
        "A Victorian consulting detective in the spirit of the classic Sherlock Holmes: tweed deerstalker cap, long Inverness cape coat with a "
        "high collar, holding a brass magnifying glass up in one hand, sharp aquiline features, an intelligent, observant, slightly amused "
        "expression. Background hint: foggy Victorian London rooftops and gas lamps fading into the glowing sky."
    ),
    "hermione-granger-3d.png": (
        "A young witch student in the spirit of Hermione Granger: voluminous wavy brown hair, wizard-school robes with a red-and-gold striped "
        "scarf and tie, holding a wand with a glowing tip in one hand and a stack of old leather books in the other arm, an intelligent, "
        "confident, friendly expression. Background hint: a magical academy library with floating candles and arched windows opening onto the sky."
    ),
    "jack-sparrow-3d.png": (
        "A roguish pirate captain in the spirit of Jack Sparrow: weathered tricorn pirate hat over a red bandana, dark dreadlocks with braids "
        "and beads, kohl-lined eyes, a braided goatee, a worn leather captain's coat with gold buttons, rings and necklaces, a brass compass at "
        "his belt, a playful, adventurous smirk. Background hint: a fantasy harbour with ship masts and rope rigging against the glowing sky."
    ),
    "tony-stark-3d.png": (
        "A futuristic genius inventor in the spirit of Tony Stark: a sharp, tailored dark modern suit with a glowing teal arc-reactor-style "
        "light embedded in the chest, a neatly trimmed goatee, short dark hair, a confident, witty smirk. Background hint: a high-tech "
        "futuristic workshop with holographic displays and floating blueprints dissolving into the glowing sky."
    ),
}


def generate(key: str, prompt: str) -> tuple[str | None, bytes | None]:
    """The first model that returns an image. Prints what Google answered otherwise (never the key)."""
    for model in MODELS:
        body = {
            "contents": [{"role": "user", "parts": [{"text": prompt}]}],
            "generationConfig": {"responseModalities": ["IMAGE", "TEXT"], "imageConfig": {"aspectRatio": "3:4"}},
        }
        try:
            response = requests.post(f"{API}/{model}:generateContent", headers={"x-goog-api-key": key}, json=body, timeout=240)
        except requests.RequestException as exc:
            print(f"  {model}: request failed ({type(exc).__name__})")
            continue
        if response.status_code != 200:
            try:
                error = response.json().get("error", {})
                print(f"  {model}: HTTP {response.status_code} {error.get('status')}: {str(error.get('message'))[:160]}")
            except ValueError:
                print(f"  {model}: HTTP {response.status_code}")
            continue
        data = response.json()
        candidate = (data.get("candidates") or [{}])[0]
        for part in (candidate.get("content") or {}).get("parts") or []:
            inline = part.get("inlineData") or {}
            if inline.get("data"):
                return model, base64.b64decode(inline["data"])
        reason = candidate.get("finishReason") or (data.get("promptFeedback") or {}).get("blockReason") or "no image"
        print(f"  {model}: no image returned (finishReason: {reason})")
    return None, None


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="python -m app.cli_character_art")
    parser.add_argument("--only", action="append", choices=sorted(CHARACTERS), help="generate just this file (repeatable)")
    parser.add_argument("--force", action="store_true", help="regenerate files that already exist (each call is paid)")
    args = parser.parse_args(argv)
    key = get_settings().gemini_api_key
    if key is None or not key.get_secret_value():
        print("error: GEMINI_API_KEY is not set", file=sys.stderr)
        return 2
    OUT.mkdir(parents=True, exist_ok=True)
    failed = 0
    for filename, scene in CHARACTERS.items():
        if args.only and filename not in args.only:
            continue
        path = OUT / filename
        if path.exists() and not args.force:
            print(f"{filename}: already exists, skipped (use --force to regenerate)")
            continue
        print(filename)
        model, raw = generate(key.get_secret_value(), STYLE + scene)
        if raw is None:
            print("  FAILED: no image was produced, nothing was saved")
            failed += 1
            continue
        path.write_bytes(raw)
        print(f"  saved with {model}, {len(raw):,} bytes -> {path}")
    return 1 if failed else 0


if __name__ == "__main__":
    raise SystemExit(main())

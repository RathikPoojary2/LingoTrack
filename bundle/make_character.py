"""Cuts the four character portraits out of the supplied collection image.

Run from the project root (the folder that contains backend/ and frontend/):

    python make_character_art.py

Needs Pillow (pip install pillow). Reads frontend/design/character-collection-original.png (990 x 658) and writes four PNGs of 504 x 600 pixels
(ratio 5:6) into frontend/public/assets/speaking/characters/. Each portrait is a region of about 252 x 300 of the collection (the face and upper body, above
the name cards), enlarged 2x with Lanczos resampling. Existing files with the same names are replaced.
"""
import os
import sys
from PIL import Image

SRC = os.path.join("frontend", "design", "character-collection-original.png")
OUT = sys.argv[1] if len(sys.argv) > 1 else os.path.join("frontend", "public", "assets", "speaking", "characters")
CROPS = {  # file name: (left, top, width, height) of the region cut from the collection (about 5:6)
    "sherlock-holmes-3d.png": (14, 7, 252, 300),
    "hermione-granger-3d.png": (254, 7, 252, 300),
    "jack-sparrow-3d.png": (492, 7, 252, 300),
    "tony-stark-3d.png": (731, 8, 250, 300),
}

img = Image.open(SRC).convert("RGBA")
if img.size != (990, 658):
    sys.exit(f"Expected a 990 x 658 collection image, found {img.size}. Use the original file from frontend/design.")
os.makedirs(OUT, exist_ok=True)
for name, (x, y, w, h) in CROPS.items():
    tile = img.crop((x, y, x + w, y + h)).resize((504, 600), Image.LANCZOS)
    tile.save(os.path.join(OUT, name), optimize=True)
    print("wrote", name, tile.size)

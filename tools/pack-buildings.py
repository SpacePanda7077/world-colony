"""Packs the building pack's 1x art into one texture the game loads.

    python3 tools/pack-buildings.py path/to/Buildings

Packs every building named in poi-types.ts. Needs Pillow.
"""

import json
import re
import sys
from pathlib import Path

from PIL import Image

root = Path(__file__).resolve().parent.parent
types = (root / "src/game/game-objects/pro-gen/iso/poi-types.ts").read_text()
source = Path(sys.argv[1])
out = root / "public/assets/buildings"
out.mkdir(parents=True, exist_ok=True)

names = sorted(
    n for n in set(re.findall(r'"([a-z_]+)"', types)) if (source / f"{n}_1x.png").exists()
)
art = {}
for name in names:
    image = Image.open(source / f"{name}_1x.png").convert("RGBA")
    art[name] = image.crop(image.getbbox())  # no empty space round it

WIDTH, GAP = 2048, 2
frames, x, y, row = {}, 0, 0, 0
for name, image in sorted(art.items(), key=lambda item: -item[1].height):
    if x + image.width > WIDTH:
        x, y, row = 0, y + row + GAP, 0
    frames[name] = {"frame": {"x": x, "y": y, "w": image.width, "h": image.height}}
    x += image.width + GAP
    row = max(row, image.height)

sheet = Image.new("RGBA", (WIDTH, y + row))
for name, data in frames.items():
    sheet.paste(art[name], (data["frame"]["x"], data["frame"]["y"]))
sheet.save(out / "buildings.png", optimize=True)
(out / "buildings.json").write_text(json.dumps({"frames": frames}))
print(len(frames), "buildings,", sheet.size)

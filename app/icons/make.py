# Makes the Windows icon and the tray's icons from brand/png/icon-1024.png, so the ring is there in every size. The logo is only
# made smaller. In the tray a dot in the corner says that something is wrong or that the helper is off.
#   python app/icons/make.py      (needs Pillow)
import os
from PIL import Image, ImageDraw

here = os.path.dirname(os.path.abspath(__file__))
logo = Image.open(os.path.join(here, "../../brand/png/icon-1024.png")).convert("RGBA")
sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256]
small = {s: logo.resize((s, s), Image.LANCZOS) for s in sizes}
small[256].save(os.path.join(here, "app.ico"), sizes=[(s, s) for s in sizes], append_images=[small[s] for s in sizes[:-1]])

for name, color in {"on": None, "look": (243, 187, 85), "off": (148, 165, 198)}.items():
    big = logo.copy()
    if color:
        d = ImageDraw.Draw(big)
        d.ellipse((560, 560, 1023, 1023), fill=(8, 17, 39, 255))
        d.ellipse((610, 610, 1003, 1003), fill=color + (255,))
    for scale, s in {"": 16, "@1.25x": 20, "@1.5x": 24, "@2x": 32}.items():
        big.resize((s, s), Image.LANCZOS).save(os.path.join(here, f"tray-{name}{scale}.png"))

"""Makes the logo and the icons in public/assets/ui/ from brand/. Needs Pillow: python3 scripts/brand.py"""
from pathlib import Path
from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public/assets/ui'

# The first letter is a cooling ember, too dark to read over the trees. Brighten the left end, keeping its colour.
logo = Image.open(ROOT / 'brand/logo.png').convert('RGBA')
w, h = logo.size
gain = Image.new('L', (w, 1))
gain.putdata([round(255 * max(0, 1 - x / (w * 0.27)) ** 0.7 * 0.62) for x in range(w)])
rgb, gain = logo.convert('RGB'), gain.resize((w, h))
lift = ImageChops.multiply(rgb, Image.merge('RGB', (gain,) * 3))
bright = ImageChops.add(rgb, lift)
bright.putalpha(logo.getchannel('A'))
bright.resize((1200, round(1200 * h / w)), Image.LANCZOS).save(OUT / 'logo.webp', quality=88, method=6)

# Square, full-bleed and opaque: iOS and Android cut their own corners. The smallest is cropped closer.
icon = Image.open(ROOT / 'brand/icon.png').convert('RGB')
n = icon.width
for name, size, crop in (('favicon-32', 32, 0.06), ('apple-touch-icon', 180, 0), ('icon-192', 192, 0), ('icon-512', 512, 0)):
    e = round(n * crop)
    icon.crop((e, e, n - e, n - e)).resize((size, size), Image.LANCZOS).save(OUT / f'{name}.png', optimize=True)

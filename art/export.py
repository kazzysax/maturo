"""Turns the renders in art/out into the small pictures the site loads."""
import os
from PIL import Image, ImageEnhance
here = os.path.dirname(os.path.abspath(__file__))
for name in sorted(os.listdir(here + '/out')):
    image = Image.open(f'{here}/out/{name}')
    if image.mode != 'RGBA':
        image = image.convert('RGB').point(lambda v: min(255, int(v * 1.11)))
    else:
        image = ImageEnhance.Color(image).enhance(1.45)
    image.save(f"{here}/../web/public/art/{name.replace('.png', '.webp')}", quality=86, method=6)

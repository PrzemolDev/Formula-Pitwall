"""
Przygotowuje pliki bolidu dla gry z paczki modelu: usuwa z tekstur ostatnie ślady cudzych znaków.

  python3 tools/bolid-tekstury.py <folder model z paczki> src/render/scene/bolid

W plikach _bez_logo karoseria jest czysta, ale mapa połysku miała odciśnięte napisy sponsorów oryginału, a pasy
w kokpicie nazwę producenta. Mapa połysku powstaje więc od nowa ze stref malowania, a napisy na pasach są zamalowane.
"""
import io
import json
import struct
import sys
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

# połysk: lakier i karbon
PAINT, CARBON = 75, 205
# litera na zagłówku, w pikselach tekstury 2048
LETTER = (1892, 1034, 1934, 1100)
DARK = '#1a1a1b'

source, out = Path(sys.argv[1]), Path(sys.argv[2])


def jpeg(im: Image.Image, quality: int) -> bytes:
    data = io.BytesIO()
    im.save(data, 'JPEG', quality=quality, subsampling=0)
    return data.getvalue()


def without_marks(color: Image.Image) -> Image.Image:
    """Zamalowuje żółte naklejki z czarnym napisem; limonkowe elementy (więcej zieleni niż czerwieni) zostają."""
    r, g, b = color.split()
    more_red = ImageChops.subtract(r, g).point(lambda v: 255 if v > 6 else 0)
    yellow = ImageChops.darker(more_red, r.point(lambda v: 255 if v > 170 else 0))
    yellow = ImageChops.darker(yellow, g.point(lambda v: 255 if v > 130 else 0))
    yellow = ImageChops.darker(yellow, b.point(lambda v: 255 if v < 95 else 0)).filter(ImageFilter.MaxFilter(9))
    color.paste(DARK, mask=yellow)
    ImageDraw.Draw(color).rectangle([v * color.width / 2048 for v in LETTER], fill=DARK)
    return color


def shine(zones: Image.Image, size: int) -> bytes:
    r, g, b = zones.split()
    painted = ImageChops.lighter(ImageChops.lighter(r, g), b).point(lambda v: 255 if v > 127 else 0)
    painted = painted.filter(ImageFilter.MedianFilter(5)).resize((size, size), Image.LANCZOS)
    rough = painted.point(lambda v: round(CARBON + (PAINT - CARBON) * v / 255))
    zero = Image.new('L', (size, size), 0)
    return jpeg(Image.merge('RGB', (zero, rough, zero)), 85)


for name, size in (('Race', 512), ('Far', 256)):
    glb = (source / f'RB22_{name}_bez_logo.glb').read_bytes()
    length = struct.unpack('<I', glb[12:16])[0]
    doc = json.loads(glb[20 : 20 + length])
    body = glb[28 + length :]
    zones = Image.open(source / f'tekstury/Strefy_{name}.jpg').convert('RGB')
    changed = {}
    for i, image in enumerate(doc['images']):
        view = doc['bufferViews'][image['bufferView']]
        data = body[view.get('byteOffset', 0) :][: view['byteLength']]
        if image['name'].endswith('_Rough'):
            changed[image['bufferView']] = shine(zones, size)
        elif image['name'].endswith('_Color'):
            color = Image.open(io.BytesIO(data)).convert('RGB')
            if name == 'Race':
                color = without_marks(color)
            changed[image['bufferView']] = jpeg(color, 88)
    # nowa część binarna: te same fragmenty po kolei, z podmienionymi obrazami
    binary = bytearray()
    for i, view in enumerate(doc['bufferViews']):
        data = changed.get(i, body[view.get('byteOffset', 0) :][: view['byteLength']])
        view['byteOffset'] = len(binary)
        view['byteLength'] = len(data)
        binary += data + b'\0' * (-len(data) % 4)
    doc['buffers'][0]['byteLength'] = len(binary)
    text = json.dumps(doc, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    total = 12 + 8 + len(text) + 8 + len(binary)
    (out / f'{name.lower()}.glb').write_bytes(
        struct.pack('<III', 0x46546C67, 2, total)
        + struct.pack('<I4s', len(text), b'JSON') + text
        + struct.pack('<I4s', len(binary), b'BIN\0') + bytes(binary)
    )
    zones.save(out / f'{name.lower()}-strefy.jpg', 'JPEG', quality=80, subsampling=0)
    print(name, total)

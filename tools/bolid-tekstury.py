"""
Przygotowuje pliki bolidu dla gry z paczki modelu: usuwa z tekstur ostatnie ślady cudzych znaków.

  python3 tools/bolid-tekstury.py <folder model z paczki> src/render/scene/bolid

W plikach _bez_logo karoseria jest czysta, ale mapa połysku miała odciśnięte napisy sponsorów oryginału, a pasy
w kokpicie nazwę producenta. Mapa połysku powstaje więc od nowa ze stref malowania, a napisy na pasach są zamalowane.

Wersja na zbliżenia (Close) nie ma pliku _bez_logo. Dostaje czysty podkład z paczki w miejsce całego oryginalnego
malowania, a jej bryłę upraszcza i pakuje gltfpack 1.3 (MIT, pobiera go npx): błąd kształtu do 0,05% wielkości części.
"""
import io
import json
import struct
import subprocess
import sys
import tempfile
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

# połysk: lakier i karbon
PAINT, CARBON = 75, 205
# litera na zagłówku i tabliczki w kokpicie, w pikselach tekstury 2048
LETTERS = {'Race': [(1892, 1034, 1934, 1100)], 'Close': [(1730, 440, 1746, 474)]}
DARK = '#1a1a1b'
# gltfpack: nazwy części i materiałów, pozycje i UV bez przeliczania na osobną skalę, normalne w 10 bitach
PACK = '-kn -km -ce ext -cc -vpf -vtf -vn 10 -si 0.75 -se 0.0005'.split()

source, out = Path(sys.argv[1]), Path(sys.argv[2])


def jpeg(im: Image.Image, quality: int) -> bytes:
    data = io.BytesIO()
    im.save(data, 'JPEG', quality=quality, subsampling=0)
    return data.getvalue()


def without_marks(color: Image.Image, name: str) -> Image.Image:
    """Zamalowuje żółte naklejki z czarnym napisem; limonkowe elementy (więcej zieleni niż czerwieni) zostają."""
    r, g, b = color.split()
    more_red = ImageChops.subtract(r, g).point(lambda v: 255 if v > 6 else 0)
    yellow = ImageChops.darker(more_red, r.point(lambda v: 255 if v > 170 else 0))
    yellow = ImageChops.darker(yellow, g.point(lambda v: 255 if v > 130 else 0))
    yellow = ImageChops.darker(yellow, b.point(lambda v: 255 if v < 95 else 0)).filter(ImageFilter.MaxFilter(9))
    color.paste(DARK, mask=yellow)
    for letter in LETTERS[name]:
        ImageDraw.Draw(color).rectangle([v * color.width / 2048 for v in letter], fill=DARK)
    return color


def shine(zones: Image.Image, size: int) -> bytes:
    r, g, b = zones.split()
    painted = ImageChops.lighter(ImageChops.lighter(r, g), b).point(lambda v: 255 if v > 127 else 0)
    painted = painted.filter(ImageFilter.MedianFilter(5)).resize((size, size), Image.LANCZOS)
    rough = painted.point(lambda v: round(CARBON + (PAINT - CARBON) * v / 255))
    zero = Image.new('L', (size, size), 0)
    return jpeg(Image.merge('RGB', (zero, rough, zero)), 85)


def packed(doc: dict, body: bytes, changed: dict[int, bytes]) -> bytes:
    """Plik GLB z tych samych fragmentów po kolei, z podmienionymi obrazami."""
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
    return (
        struct.pack('<III', 0x46546C67, 2, total)
        + struct.pack('<I4s', len(text), b'JSON') + text
        + struct.pack('<I4s', len(binary), b'BIN\0') + bytes(binary)
    )


def unpacked(glb: bytes) -> tuple[dict, bytes]:
    length = struct.unpack('<I', glb[12:16])[0]
    return json.loads(glb[20 : 20 + length]), glb[28 + length :]


def without_weave(color: Image.Image) -> Image.Image:
    """Karbon jednolity jak w wersji wyścigowej: drobny splot migotałby w ruchu, a obraz byłby dwa razy większy."""
    r, g, b = color.split()
    dark = ImageChops.lighter(ImageChops.lighter(r, g), b).point(lambda v: 255 if v < 58 else 0)
    dark = dark.filter(ImageFilter.MinFilter(5))
    calm = color.filter(ImageFilter.MedianFilter(9)).filter(ImageFilter.GaussianBlur(6))
    color.paste(calm, mask=dark)
    return color


def plain(colour: str, mode: str = 'RGB') -> bytes:
    im = Image.new(mode, (8, 8), colour)
    data = io.BytesIO()
    im.save(data, 'PNG' if mode == 'RGBA' else 'JPEG', quality=80)
    return data.getvalue()


def close() -> None:
    doc, body = unpacked((source / 'RB22_Close.glb').read_bytes())
    zones = Image.open(source / 'tekstury/Strefy_Close.jpg').convert('RGB')
    base = without_weave(without_marks(Image.open(source / 'tekstury/Baza_Close.jpg').convert('RGB'), 'Close'))
    new = {
        **{'Color': jpeg(base, 85), 'Rough': shine(zones, 512), 'Helmet': plain('#ffffff')},
        **{'Wheel': plain('#1b1c1e'), 'Number': plain('#00000000', 'RGBA')},
    }
    changed = {image['bufferView']: new[image['name'].split('_')[-1]] for image in doc['images']}
    # koła na zbliżenia składa gra (src/render/scene/rim.ts), więc tu zostaje po jednym trójkącie, żeby węzły istniały
    for node in doc['nodes']:
        if node['name'].startswith('Wheel_'):
            doc['accessors'][doc['meshes'][node['mesh']]['primitives'][0]['indices']]['count'] = 3
    with tempfile.TemporaryDirectory() as folder:
        raw, small = Path(folder, 'raw.glb'), out / 'close.glb'
        raw.write_bytes(packed(doc, body, changed))
        subprocess.run(['npx', '--yes', 'gltfpack@1.3', '-i', raw, '-o', small, *PACK], check=True)
    zones.save(out / 'close-strefy.jpg', 'JPEG', quality=80, subsampling=0)
    print('Close', small.stat().st_size)


for name, size in (('Race', 512), ('Far', 256)):
    glb = (source / f'RB22_{name}_bez_logo.glb').read_bytes()
    doc, body = unpacked(glb)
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
                color = without_marks(color, name)
            changed[image['bufferView']] = jpeg(color, 88)
    glb = packed(doc, body, changed)
    (out / f'{name.lower()}.glb').write_bytes(glb)
    zones.save(out / f'{name.lower()}-strefy.jpg', 'JPEG', quality=80, subsampling=0)
    print(name, len(glb))

close()

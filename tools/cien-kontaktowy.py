"""
Cień kontaktowy: ile nieba zasłania auto w każdym punkcie asfaltu pod nim i obok niego. Liczony raz, z modelu z gry.

  python3 tools/cien-kontaktowy.py src/render/scene/bolid/race.glb src/render/scene/bolid/cien.png
  python3 tools/cien-kontaktowy.py src/render/safety-car/race.glb src/render/safety-car/cien.png

Kanał czerwony to nadwozie, a zielony koła, osobno, bo zdjęte albo urwane koło nie może zostawić swojego cienia.
Obraz obejmuje prostokąt 7,2 x 3,6 m ze środkiem w zerze modelu, przodem w prawo.
"""
import json
import struct
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

SIZE = (7.2, 3.6)
CELL = 0.02
WIDTH, HEIGHT = 256, 128
WHEELS = ('Wheel', 'Upright', 'Tyre', 'Kolo', 'Rim')

source, out = Path(sys.argv[1]), Path(sys.argv[2])
raw = source.read_bytes()
length = struct.unpack('<I', raw[12:16])[0]
doc = json.loads(raw[20 : 20 + length])
data = raw[28 + length :]
KIND = {5120: 'i1', 5121: 'u1', 5122: '<i2', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
COUNT = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}


def read(i: int) -> np.ndarray:
    a = doc['accessors'][i]
    v = doc['bufferViews'][a['bufferView']]
    n = COUNT[a['type']]
    kind = np.dtype(KIND[a['componentType']])
    at = v.get('byteOffset', 0) + a.get('byteOffset', 0)
    step = v.get('byteStride', n * kind.itemsize)
    rows = np.lib.stride_tricks.as_strided(
        np.frombuffer(data, kind, offset=at, count=(step * (a['count'] - 1)) // kind.itemsize + n),
        (a['count'], n),
        (step, kind.itemsize),
    ).astype(float)
    if a.get('normalized'):
        rows /= np.iinfo(kind).max
    return rows


def matrix(node: dict) -> np.ndarray:
    if 'matrix' in node:
        return np.array(node['matrix']).reshape(4, 4).T
    m = np.eye(4)
    x, y, z, w = node.get('rotation', (0, 0, 0, 1))
    m[:3, :3] = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ]
    m[:3, :3] *= np.array(node.get('scale', (1, 1, 1)))
    m[:3, 3] = node.get('translation', (0, 0, 0))
    return m


body, wheels = [], []


def walk(i: int, above: np.ndarray, wheel: bool) -> None:
    node = doc['nodes'][i]
    m = above @ matrix(node)
    wheel = wheel or any(w in node.get('name', '') for w in WHEELS)
    if 'mesh' in node:
        for p in doc['meshes'][node['mesh']]['primitives']:
            v = read(p['attributes']['POSITION'])
            v = v @ m[:3, :3].T + m[:3, 3]
            ix = read(p['indices']).astype(int).ravel() if 'indices' in p else np.arange(len(v))
            (wheels if wheel else body).append(v[ix].reshape(-1, 3, 3))
    for c in node.get('children', []):
        walk(c, m, wheel)


for root in doc['scenes'][doc.get('scene', 0)]['nodes']:
    walk(root, np.eye(4), False)

nx, nz = round(SIZE[0] / CELL), round(SIZE[1] / CELL)


def heights(parts: list) -> tuple[np.ndarray, np.ndarray]:
    """Spód i wierzch bryły nad każdą kratką asfaltu."""
    low, high = np.full((nz, nx), np.inf), np.full((nz, nx), -np.inf)
    t = np.concatenate(parts)
    for a, b, c in t:
        side = max(np.ptp([a[0], b[0], c[0]]), np.ptp([a[2], b[2], c[2]]))
        n = max(1, int(np.ceil(side / CELL * 1.5)))
        u, v = np.meshgrid(np.arange(n + 1) / n, np.arange(n + 1) / n)
        keep = u + v <= 1 + 1e-9
        u, v = u[keep][:, None], v[keep][:, None]
        p = a + (b - a) * u + (c - a) * v
        i = np.clip(((p[:, 0] + SIZE[0] / 2) / CELL).astype(int), 0, nx - 1)
        j = np.clip(((p[:, 2] + SIZE[1] / 2) / CELL).astype(int), 0, nz - 1)
        np.minimum.at(low, (j, i), p[:, 1])
        np.maximum.at(high, (j, i), p[:, 1])
    return low, high


def covered(parts: list) -> np.ndarray:
    """Zasłonięta część nieba, ważona cosinusem: 0 pod gołym niebem, 1 tuż pod bryłą."""
    low, high = heights(parts)
    x = (np.arange(WIDTH) + 0.5) / WIDTH * SIZE[0]
    z = (np.arange(HEIGHT) + 0.5) / HEIGHT * SIZE[1]
    X, Z = np.meshgrid(x, z)
    total = np.zeros_like(X)
    turns, rings = 32, 8
    for r in range(rings):
        # równe porcje półkuli ważonej cosinusem
        sin2 = (r + 0.5) / rings
        slope = np.sqrt((1 - sin2) / sin2)
        reach = min(4.0, 1.2 / slope + CELL)
        for k in range(turns):
            angle = (k + (r % 2) / 2) / turns * 2 * np.pi
            hit = np.zeros_like(X, bool)
            for d in np.arange(0, reach, CELL):
                i = ((X + np.cos(angle) * d) / CELL).astype(int)
                j = ((Z + np.sin(angle) * d) / CELL).astype(int)
                inside = (i >= 0) & (i < nx) & (j >= 0) & (j < nz)
                i, j = np.clip(i, 0, nx - 1), np.clip(j, 0, nz - 1)
                y = d * slope
                hit |= inside & (y >= low[j, i] - 0.02) & (y <= high[j, i] + 0.01)
            total += hit
    return total / (turns * rings)


maps = [covered(p) if p else np.zeros((HEIGHT, WIDTH)) for p in (body, wheels)]
edge = np.ones((HEIGHT, WIDTH))
for q in range(6):
    edge[q, :] = np.minimum(edge[q, :], q / 6)
    edge[-1 - q, :] = np.minimum(edge[-1 - q, :], q / 6)
    edge[:, q] = np.minimum(edge[:, q], q / 6)
    edge[:, -1 - q] = np.minimum(edge[:, -1 - q], q / 6)
bands = [Image.fromarray(np.uint8(np.round(255 * m * edge))).filter(ImageFilter.GaussianBlur(0.8)) for m in maps]
Image.merge('RGB', (*bands, Image.new('L', (WIDTH, HEIGHT)))).save(out, optimize=True)
print(f'{out}: {out.stat().st_size} B, nadwozie do {maps[0].max():.2f}, koła do {maps[1].max():.2f}')

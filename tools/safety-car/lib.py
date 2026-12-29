"""Narzędzia do budowy bryły: siatki z krzywych, cięcie po dowolnej linii, wygładzanie, zapis GLB. Bez Blendera."""
import json
import struct

import numpy as np
from scipy.interpolate import CubicSpline, PchipInterpolator


def norm(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def pchip(points):
    x, y = zip(*sorted(points))
    f = PchipInterpolator(x, y)
    lo, hi = x[0], x[-1]
    return lambda v: f(np.clip(v, lo, hi))


def smoothstep(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def polygon(points):
    """Odległość ze znakiem od wielokąta (ujemna w środku)."""
    P = np.array(points, float)
    Q = np.roll(P, -1, axis=0)

    def f(a, b):
        p = np.stack([a, b], -1)[..., None, :]
        e = Q - P
        w = p - P
        t = np.clip((w * e).sum(-1) / (e * e).sum(-1), 0, 1)
        d = np.sqrt((((w - e * t[..., None]) ** 2).sum(-1)).min(-1))
        c1 = p[..., 1] >= P[:, 1]
        c2 = p[..., 1] < Q[:, 1]
        c3 = e[:, 0] * w[..., 1] > e[:, 1] * w[..., 0]
        flips = (c1 & c2 & c3) | (~c1 & ~c2 & ~c3)
        return np.where(flips.sum(-1) % 2 == 1, -d, d)

    return f


class Mesh:
    """Wierzchołki, normalne i trójkąty. Normalne pochodzą z gładkiej powierzchni, więc cięcia ich nie psują."""

    def __init__(self, V, F, N=None):
        self.V = np.asarray(V, float).reshape(-1, 3)
        self.F = np.asarray(F, int).reshape(-1, 3)
        self.N = self.plain() if N is None else np.asarray(N, float).reshape(-1, 3)

    def face_normals(self):
        a, b, c = (self.V[self.F[:, i]] for i in range(3))
        return np.cross(b - a, c - a)

    def plain(self):
        N = np.zeros_like(self.V)
        fn = self.face_normals()
        for i in range(3):
            np.add.at(N, self.F[:, i], fn)
        return norm(N)

    def compact(self):
        used, inv = np.unique(self.F, return_inverse=True)
        return Mesh(self.V[used], inv.reshape(-1, 3), self.N[used])

    def flip(self):
        return Mesh(self.V, self.F[:, ::-1], -self.N)

    def mirror(self):
        m = np.array([1, 1, -1])
        return Mesh(self.V * m, self.F[:, ::-1], self.N * m)

    def move(self, d):
        return Mesh(self.V + np.asarray(d, float), self.F, self.N)

    def scale(self, s):
        s = np.asarray(s, float) * np.ones(3)
        return Mesh(self.V * s, self.F, norm(self.N / s))

    def rot(self, axis, a, at=(0, 0, 0)):
        c, s = np.cos(a), np.sin(a)
        R = {
            'x': [[1, 0, 0], [0, c, -s], [0, s, c]],
            'y': [[c, 0, s], [0, 1, 0], [-s, 0, c]],
            'z': [[c, -s, 0], [s, c, 0], [0, 0, 1]],
        }[axis]
        R, at = np.array(R), np.asarray(at, float)
        return Mesh((self.V - at) @ R.T + at, self.F, self.N @ R.T)

    def split(self, f):
        """Dzieli wzdłuż f(V)=0. Zwraca (f<0, f>=0); wierzchołki nowej krawędzi trafiają dokładnie na linię."""
        V, N = [*self.V], [*self.N]
        val = [*np.asarray(f(self.V), float)]
        val = [1e-9 if abs(v) < 1e-7 else v for v in val]
        cut = {}

        def edge(i, j):
            k = (min(i, j), max(i, j))
            if k not in cut:
                a, b = V[k[0]], V[k[1]]
                lo, hi, s = 0.0, 1.0, np.sign(val[k[0]])
                T = np.linspace(0, 1, 17)
                g = f(a + (b - a) * T[:, None]) * s
                q = int(np.argmax(g <= 0)) or 16
                lo, hi = T[q - 1], T[q]
                for _ in range(8):
                    m = (lo + hi) / 2
                    if float(f((a + (b - a) * m)[None])[0]) * s > 0:
                        lo = m
                    else:
                        hi = m
                t = (lo + hi) / 2
                cut[k] = len(V)
                V.append(a + (b - a) * t)
                N.append(norm(N[k[0]] * (1 - t) + N[k[1]] * t))
                val.append(0.0)
            return cut[k]

        neg, pos = [], []
        for tri in self.F:
            s = [val[i] < 0 for i in tri]
            if all(s):
                neg.append(tri)
            elif not any(s):
                pos.append(tri)
            else:
                odd = s.index(sum(s) == 1)
                a, b, c = tri[odd], tri[(odd + 1) % 3], tri[(odd + 2) % 3]
                ab, ac = edge(a, b), edge(a, c)
                one, two = (neg, pos) if s[odd] else (pos, neg)
                one.append((a, ab, ac))
                two += [(ab, b, c), (ab, c, ac)]
        return tuple(Mesh(V, x, N).compact() if x else Mesh([], [], []) for x in (neg, pos))

    def boundary(self):
        """Krawędzie brzegowe jako pary wierzchołków, w kierunku obiegu trójkątów."""
        E = np.concatenate([self.F[:, [0, 1]], self.F[:, [1, 2]], self.F[:, [2, 0]]])
        have = {(a, b) for a, b in E.tolist()}
        return np.array([(a, b) for a, b in have if (b, a) not in have], int).reshape(-1, 2)


def join(meshes):
    V, F, N, k = [], [], [], 0
    for m in meshes:
        V.append(m.V)
        N.append(m.N)
        F.append(m.F + k)
        k += len(m.V)
    return Mesh(np.concatenate(V), np.concatenate(F), np.concatenate(N)) if V else Mesh([], [], [])


def grid(P, close=False, out=None):
    """Siatka z tablicy punktów [i, j, 3]. out: punkt w środku bryły, od którego normalne mają się oddalać."""
    n, m = P.shape[:2]
    I = np.arange(n * m).reshape(n, m)
    if close:
        I = np.concatenate([I, I[:, :1]], 1)
    a, b, c, d = I[:-1, :-1], I[1:, :-1], I[1:, 1:], I[:-1, 1:]
    F = np.concatenate([np.stack([a, b, c], -1).reshape(-1, 3), np.stack([a, c, d], -1).reshape(-1, 3)])
    g = Mesh(P.reshape(-1, 3), F)
    area = np.linalg.norm(g.face_normals(), axis=1)
    g = Mesh(g.V, g.F[area > 1e-12])
    if out is not None:
        mid = g.V[g.F].mean(1)
        if (g.face_normals() * (mid - np.asarray(out))).sum() < 0:
            g = Mesh(g.V, g.F[:, ::-1])
    return g


def sharp(m, angle=35):
    """Rozdziela wierzchołki na ostrych krawędziach i liczy normalne z sąsiednich ścian."""
    fn = m.face_normals()
    fu = norm(fn)
    key = np.unique(np.round(m.V, 5), axis=0, return_inverse=True)[1].reshape(-1)
    near = {}
    for t, tri in enumerate(m.F):
        for i in tri:
            near.setdefault(key[i], []).append(t)
    limit = np.cos(np.radians(angle))
    V, N, F, seen = [], [], [], {}
    for t, tri in enumerate(m.F):
        row = []
        for i in tri:
            ts = near[key[i]]
            n = norm(sum(fn[u] for u in ts if fu[u] @ fu[t] >= limit))
            k = (key[i], *np.round(n, 2))
            if k not in seen:
                seen[k] = len(V)
                V.append(m.V[i])
                N.append(n)
            row.append(seen[k])
        F.append(row)
    return Mesh(V, F, N)


def box(cx, cy, cz, lx, ly, lz):
    s = np.array([[x, y, z] for x in (-0.5, 0.5) for y in (-0.5, 0.5) for z in (-0.5, 0.5)])
    F = [[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]]
    return sharp(Mesh(s * [lx, ly, lz] + [cx, cy, cz], F))


def lathe(profile, seg, axis='z'):
    """Obrót profilu (promień, wysokość) wokół osi z."""
    a = np.arange(seg) * 2 * np.pi / seg
    P = np.array([[[r * np.cos(t), r * np.sin(t), h] for t in a] for r, h in profile])
    return sharp(grid(P, close=True), 40)


def tube(points, r, seg=8, flat=1.0, caps=True):
    """Rurka wzdłuż łamanej; flat ściska ją w osi pionowej do kierunku."""
    P = np.array(points, float)
    T = norm(np.gradient(P, axis=0))
    up = np.array([0, 0, 1.0]) if abs(T[0] @ [0, 0, 1]) < 0.9 else np.array([0, 1.0, 0])
    r = np.broadcast_to(r, len(P))
    R = []
    for p, t, q in zip(P, T, r):
        e = norm(np.cross(up, t))
        f = np.cross(t, e)
        a = np.arange(seg) * 2 * np.pi / seg
        R.append(p + q * (np.cos(a)[:, None] * e + flat * np.sin(a)[:, None] * f))
    R = np.array(R)
    if caps:
        R = np.concatenate([np.repeat(P[None, :1], seg, 1), R, np.repeat(P[None, -1:], seg, 1)])
    g = grid(R, close=True)
    mid = g.V[g.F].mean(1)
    k = np.linalg.norm(mid[:, None] - P[None], axis=2).argmin(1)
    if (g.face_normals() * (mid - P[k])).sum() < 0:
        g = Mesh(g.V, g.F[:, ::-1])
    return sharp(g, 50)


def ellipsoid(c, r, a=12, b=8):
    t = np.linspace(0, np.pi, b)
    p = np.arange(a) * 2 * np.pi / a
    P = np.array([[[np.sin(u) * np.cos(v), np.cos(u), np.sin(u) * np.sin(v)] for v in p] for u in t]) * r + c
    return grid(P, close=True, out=c)


def extrude(outline, z0, z1, taper=None):
    """Płaski kształt w (x, y) rozciągnięty wzdłuż z. Kształt może być wklęsły."""
    P = np.array(outline, float)
    area = sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(P, np.roll(P, -1, 0)))
    if area < 0:
        P = P[::-1]
    n = len(P)
    Q = P if taper is None else np.array(taper, float)[:: 1 if area >= 0 else -1]
    V = np.concatenate([np.c_[P, np.full(n, z0)], np.c_[Q, np.full(n, z1)]])
    F = []
    for i in range(n):
        j = (i + 1) % n
        F += [[i, j, n + j], [i, n + j, n + i]]
    for a, b, c in ears(P):
        F += [[c, b, a], [n + a, n + b, n + c]]
    m = Mesh(V, F)
    return sharp(m if z1 > z0 else Mesh(V, m.F[:, ::-1]), 30)


def ears(P):
    idx, out = list(range(len(P))), []
    cross = lambda a, b, c: (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
    while len(idx) > 3:
        for k in range(len(idx)):
            i, j, l = idx[k - 1], idx[k], idx[(k + 1) % len(idx)]
            a, b, c = P[i], P[j], P[l]
            if cross(a, b, c) <= 1e-12:
                continue
            if any(cross(a, b, P[q]) >= 0 and cross(b, c, P[q]) >= 0 and cross(c, a, P[q]) >= 0 for q in idx if q not in (i, j, l)):
                continue
            out.append((i, j, l))
            idx.pop(k)
            break
        else:
            idx.pop(0)
    out.append(tuple(idx))
    return out


def walls(m, push, keep=None):
    """Ścianki od brzegu wycięcia w głąb. push(V) zwraca punkty na dnie."""
    E = m.boundary()
    if keep is not None:
        E = E[keep(m.V[E[:, 0]]) & keep(m.V[E[:, 1]])]
    if not len(E):
        return Mesh([], [], [])
    a, b = m.V[E[:, 0]], m.V[E[:, 1]]
    c, d = push(a), push(b)
    n = len(E)
    V = np.concatenate([a, b, d, c])
    i = np.arange(n)
    F = np.concatenate([np.stack([i, i + n, i + 2 * n], -1), np.stack([i, i + 2 * n, i + 3 * n], -1)])
    return sharp(Mesh(V, F), 40)


def write_glb(path, nodes, meshes, extras):
    """meshes: nazwa -> (V, N, uv, ao, F). Położenia zapisane w int16, więc każdy węzeł z bryłą ma własną skalę."""
    blob, views, acc, gm, index = bytearray(), [], [], [], {}

    def add(a, target, comp, kind, normalized=False, minmax=False):
        while len(blob) % 4:
            blob.append(0)
        raw = a.tobytes()
        view = {'buffer': 0, 'byteOffset': len(blob), 'byteLength': len(raw), 'target': target}
        if target == 34962:
            view['byteStride'] = a.strides[0]
        views.append(view)
        blob.extend(raw)
        width = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4}[kind]
        x = {'bufferView': len(views) - 1, 'componentType': comp, 'count': len(a), 'type': kind}
        if normalized:
            x['normalized'] = True
        if minmax:
            x['min'], x['max'] = (a[:, :width].min(0).tolist(), a[:, :width].max(0).tolist())
        acc.append(x)
        return len(acc) - 1

    fit = {}
    for name, (V, N, uv, ao, F) in meshes.items():
        lo, hi = V.min(0), V.max(0)
        c, s = (lo + hi) / 2, float((hi - lo).max() / 2)
        fit[name] = (c, s)
        q = np.zeros((len(V), 4), np.int16)
        q[:, :3] = np.round((V - c) / s * 32767)
        n = np.zeros((len(V), 4), np.int8)
        n[:, :3] = np.round(N * 127)
        t = np.round(np.clip(uv, 0, 1) * 65535).astype(np.uint16)
        a = np.full((len(V), 4), 255, np.uint8)
        a[:, :3] = np.round(np.clip(ao, 0, 1) * 255)[:, None]
        attr = {
            'POSITION': add(q, 34962, 5122, 'VEC3', True, True),
            'NORMAL': add(n, 34962, 5120, 'VEC3', True),
            'TEXCOORD_0': add(t, 34962, 5123, 'VEC2', True),
            'COLOR_0': add(a, 34962, 5121, 'VEC4', True),
        }
        ix = add(F.reshape(-1).astype(np.uint16 if len(V) < 65536 else np.uint32), 34963, 5123 if len(V) < 65536 else 5125, 'SCALAR')
        index[name] = len(gm)
        gm.append({'name': name, 'primitives': [{'attributes': attr, 'indices': ix}]})
    out = []
    for nd in nodes:
        n = {'name': nd['name']}
        if 'mesh' in nd:
            c, s = fit[nd['mesh']]
            n |= {'mesh': index[nd['mesh']], 'translation': c.tolist(), 'scale': [s] * 3}
        if 'at' in nd:
            n['translation'] = list(nd['at'])
        if 'scale' in nd:
            n['scale'] = list(nd['scale'])
        if 'turn' in nd:
            n['rotation'] = [0, float(np.sin(nd['turn'] / 2)), 0, float(np.cos(nd['turn'] / 2))]
        if nd.get('children'):
            n['children'] = nd['children']
        out.append(n)
    while len(blob) % 4:
        blob.append(0)
    doc = {
        'asset': {'version': '2.0', 'generator': 'Formula Pitwall safety car', 'extras': extras},
        'extensionsUsed': ['KHR_mesh_quantization'],
        'extensionsRequired': ['KHR_mesh_quantization'],
        'scene': 0,
        'scenes': [{'nodes': [0]}],
        'nodes': out,
        'meshes': gm,
        'accessors': acc,
        'bufferViews': views,
        'buffers': [{'byteLength': len(blob)}],
    }
    j = json.dumps(doc, separators=(',', ':')).encode()
    j += b' ' * (-len(j) % 4)
    with open(path, 'wb') as fh:
        fh.write(struct.pack('<4sII', b'glTF', 2, 28 + len(j) + len(blob)))
        fh.write(struct.pack('<I4s', len(j), b'JSON') + j)
        fh.write(struct.pack('<I4s', len(blob), b'BIN\0') + blob)

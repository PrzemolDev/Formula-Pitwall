"""Safety Car: cały kształt zapisany liczbami. Oś x to przód, y góra, z prawa strona; zero na asfalcie w połowie rozstawu osi."""
import sys

import numpy as np
import trimesh
from scipy.interpolate import CubicSpline

from lib import Mesh, box, ellipsoid, extrude, grid, join, lathe, norm, pchip, polygon, sharp, smoothstep, tube, walls, write_glb

FAR = sys.argv[1] == 'far'
OUT = sys.argv[2]
AXLE = 1.35
FRONT = dict(r=0.355, w=0.295, z=0.825, arch=0.412)
REAR = dict(r=0.355, w=0.305, z=0.838, arch=0.412)
FLOOR = 0.135

# ---------- atlas (piksele obrazu 2048), ten sam układ zna malowanie.ts ----------
S = 355
ATLAS = 2048
VIEWS = {'sideR': (0, 0), 'sideL': (0, 470), 'top': (0, 940), 'front': (0, 1684), 'rear': (744, 1684), 'wing': (1490, 1684)}
WING_S = 300
X0, X1, Z1 = -2.47, 2.31, 1.03
SWATCH = ['paint', 'carbon', 'black', 'rubber', 'metal', 'darkmetal', 'red', 'seat', 'suit', 'helmet', 'visor', 'skin', 'tread', 'accent', 'white', 'chrome']


def uv_of(view, V):
    x, y, z = V.T
    ox, oy = VIEWS[view]
    if view == 'sideR':
        u, v = (x - X0) * S, (1.30 - y) * S
    elif view == 'sideL':
        u, v = (X1 - x) * S, (1.30 - y) * S
    elif view == 'top':  # przód auta na obrazie po prawej, prawa strona auta na dole
        u, v = (x - X0) * S, (z + Z1) * S
    elif view == 'front':
        u, v = (Z1 - z) * S, (1.11 - y) * S
    elif view == 'rear':
        u, v = (z + Z1) * S, (1.11 - y) * S
    else:
        u, v = (z + 0.93) * WING_S, (-2.05 - x) * WING_S
    return np.stack([ox + u, oy + v], 1) / ATLAS


def uv_swatch(name, n):
    k = SWATCH.index(name)
    return np.tile([(1704 + 28 + 56 * (k % 6)) / ATLAS, (700 + 28 + 56 * (k // 6)) / ATLAS], (n, 1))


parts = []  # (grupa, siatka, uv, siła zacienienia)


def put(m, how, group='Body', both=False, ao=1.0):
    """how: nazwa barwy albo widoku atlasu. 'side' wybiera stronę według znaku z."""
    if not len(m.F):
        return
    for g in [m, m.mirror()] if both else [m]:
        if how in SWATCH:
            uv = uv_swatch(how, len(g.V))
        elif callable(how):
            uv = how(g.V)
        else:
            view = how if how != 'side' else ('sideR' if g.V[:, 2].mean() > 0 else 'sideL')
            uv = uv_of(view, g.V)
        parts.append((group, g, uv, ao))


# ---------- nadwozie ----------
centre = pchip([(2.29, 0.672), (2.20, 0.728), (2.02, 0.786), (1.8, 0.824), (1.4, 0.872), (1.05, 0.915), (0.7, 0.950), (0.3, 0.96), (-1.0, 0.96), (-1.5, 0.965), (-1.95, 0.945), (-2.22, 0.930), (-2.45, 0.945)])
edge_y = pchip([(2.29, 0.645), (2.16, 0.690), (1.98, 0.748), (1.7, 0.800), (1.35, 0.828), (0.8, 0.815), (0.3, 0.825), (-0.3, 0.845), (-0.8, 0.868), (-1.35, 0.888), (-1.85, 0.885), (-2.2, 0.885), (-2.45, 0.905)])
reach = pchip([(2.29, 0.86), (1.9, 0.84), (1.35, 0.86), (0.6, 0.82), (0, 0.81), (-0.6, 0.83), (-1.35, 0.88), (-1.95, 0.87), (-2.45, 0.86)])


def top_y(x, z):
    q = np.minimum(np.abs(z) / reach(x), 1.05)
    y = centre(x) + (edge_y(x) - centre(x)) * q**2.6
    crest = np.exp(-(((q - 0.76) / 0.15) ** 2)) * (1 - np.minimum(q, 1) ** 9)
    y += crest * (0.062 * np.exp(-(((x - 1.42) / 0.46) ** 2)) + 0.058 * np.exp(-(((x + 1.32) / 0.5) ** 2)))
    # uniesiony środek maski
    lift = smoothstep(0.55, 0.9, x) * (1 - smoothstep(1.75, 2.15, x))
    return y + 0.020 * lift * (1 - smoothstep(0.12, 0.30, np.abs(z)))


PLAN = np.array([(2.285, 0), (2.274, 0.30), (2.222, 0.56), (2.10, 0.77), (1.93, 0.885), (1.67, 0.950), (1.35, 0.978), (0.97, 0.960), (0.5, 0.930), (0, 0.922), (-0.5, 0.938), (-0.97, 0.978), (-1.35, 0.992), (-1.74, 0.978), (-2.08, 0.930), (-2.30, 0.81), (-2.40, 0.60), (-2.437, 0.3), (-2.445, 0)])
#              0      1      2      3      4      5     6     7     8     9     10    11    12    13    14    15    16    17    18
# wiersze od krawędzi maski w dół: odsunięcie do środka i wysokość
IN = np.array([
    [0.085, 0.085, 0.085, 0.090, 0.105, 0.125, 0.125, 0.130, 0.125, 0.115, 0.115, 0.120, 0.120, 0.110, 0.080, 0.050, 0.035, 0.030, 0.030],
    [0.028, 0.028, 0.028, 0.030, 0.034, 0.036, 0.036, 0.040, 0.040, 0.036, 0.036, 0.034, 0.032, 0.030, 0.026, 0.024, 0.030, 0.032, 0.032],
    [0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000, 0.000],
    [0.004, 0.004, 0.004, 0.004, 0.006, 0.010, 0.012, 0.022, 0.034, 0.034, 0.026, 0.014, 0.010, 0.010, 0.010, 0.010, 0.010, 0.010, 0.010],
    [0.018, 0.018, 0.016, 0.012, 0.010, 0.012, 0.014, 0.014, 0.012, 0.010, 0.010, 0.012, 0.014, 0.016, 0.022, 0.032, 0.040, 0.045, 0.045],
    [0.030, 0.030, 0.028, 0.026, 0.026, 0.028, 0.030, 0.030, 0.026, 0.024, 0.024, 0.028, 0.030, 0.034, 0.050, 0.075, 0.095, 0.105, 0.105],
])
MID = np.array([0.510, 0.510, 0.515, 0.535, 0.575, 0.615, 0.620, 0.630, 0.655, 0.665, 0.670, 0.670, 0.670, 0.675, 0.690, 0.700, 0.705, 0.705, 0.705])
LOW = np.array([0.150, 0.150, 0.150, 0.150, 0.150, 0.150, 0.150, 0.150, 0.150, 0.150, 0.150, 0.150, 0.160, 0.190, 0.240, 0.280, 0.300, 0.305, 0.305])

chord = np.r_[0, np.cumsum(np.linalg.norm(np.diff(PLAN, axis=0), axis=1))]
chord /= chord[-1]
plan = CubicSpline(chord, PLAN, bc_type=((1, [0, 3.4]), (1, [0, -3.4])))
by_s = lambda row: pchip(list(zip(chord, row)))
inset = [by_s(r) for r in IN]
mid_y, low_y = by_s(MID), by_s(LOW)


def belt(s, t):
    """Pas dookoła auta: s wzdłuż obrysu od środka przodu do środka tyłu, t od krawędzi maski w dół."""
    P, D = plan(s), plan(s, 1)
    n = norm(np.stack([-D[:, 1], D[:, 0]], 1))
    n *= np.sign((n * (P - [0, 0.0])).sum(1, keepdims=True))
    d0 = inset[0](s)
    x0, z0 = (P - n * d0[:, None]).T
    y0, ym, yl = top_y(x0, z0), mid_y(s), low_y(s)
    drop = y0 - ym
    Y = np.stack([y0, y0 - drop * 0.30, ym, ym * 0.55 + yl * 0.45, ym * 0.2 + yl * 0.8, yl], 1)
    I = np.stack([f(s) for f in inset], 1)
    knots = np.array([0, 0.2, 0.45, 0.68, 0.88, 1])
    y = CubicSpline(knots, Y, axis=1)(t)
    d = CubicSpline(knots, I, axis=1)(t)
    p = P[:, None] - n[:, None] * d[..., None]
    # poszerzenie przy kołach
    for ax, w in ((AXLE, FRONT), (-AXLE, REAR)):
        r = np.hypot(p[..., 0] - ax, y - w['r'])
        p[..., 1] += np.sign(p[..., 1]) * 0.020 * np.exp(-(((r - w['arch']) / 0.05) ** 2)) * (np.abs(p[..., 1]) > 0.6)
    return np.stack([p[..., 0], y, p[..., 1]], -1)


ns, nt = (40, 7) if FAR else (98, 13)
# gęściej na zaokrąglonych rogach
raw = np.linspace(0, 1, 400)
K = plan(raw, 2)
T = plan(raw, 1)
bend = np.abs(T[:, 0] * K[:, 1] - T[:, 1] * K[:, 0]) / (T**2).sum(1) ** 1.5
dens = np.cumsum(1 + 0.9 * np.minimum(bend, 5))
ss = np.interp(np.linspace(dens[0], dens[-1], ns), dens, raw)
side = grid(belt(ss, np.linspace(0, 1, nt)), out=(0, 0.5, 0))

# góra: płat rozpięty między osią auta a krawędzią pasa
iF = int(np.argmin(np.abs(ss - chord[3] - 0.004)))
iR = int(np.argmin(np.abs(ss - chord[15])))
rim = belt(ss, np.array([0.0]))[:, 0][:, [0, 2]]
A, B, D = rim[: iF + 1], rim[iF : iR + 1], rim[iR:][::-1]
nj = iF + 1
j_ = np.linspace(0, 1, nj)
resample = lambda C, n: np.stack([np.interp(np.linspace(0, 1, n), np.linspace(0, 1, len(C)), C[:, k]) for k in (0, 1)], 1)
if len(D) != nj:
    D = None
if D is None:
    # tyle samo punktów na przedniej i tylnej krawędzi, żeby siatki stykały się wierzchołek w wierzchołek
    iR = ns - 1 - iF
    B, D = rim[iF : iR + 1], rim[iR:][::-1]
ni = len(B)
u = np.r_[0, np.cumsum(np.linalg.norm(np.diff(B, axis=0), axis=1))]
u /= u[-1]
C = np.stack([A[0, 0] + (D[0, 0] - A[0, 0]) * u, np.zeros(ni)], 1)
ja = np.r_[0, np.cumsum(np.linalg.norm(np.diff(A, axis=0), axis=1))]
ja /= ja[-1]
U, J = u[:, None, None], ja[None, :, None]
XZ = (1 - U) * A[None] + U * D[None] + (1 - J) * C[:, None] + J * B[:, None]
XZ -= (1 - U) * (1 - J) * A[0] + U * (1 - J) * D[0] + (1 - U) * J * A[-1] + U * J * D[-1]
top = grid(np.stack([XZ[..., 0], top_y(XZ[..., 0], XZ[..., 1]), XZ[..., 1]], -1), out=(0, -3, 0))

# wspólne normalne na styku góry i pasa
key = {tuple(np.round(v, 5)): i for i, v in enumerate(top.V)}
for i, v in enumerate(side.V):
    k = key.get(tuple(np.round(v, 5)))
    if k is not None:
        n = norm(side.N[i] + top.N[k])
        side.N[i] = top.N[k] = n
for m in (side, top):  # symetria: na osi auta normalna nie ma składowej bocznej
    on = np.abs(m.V[:, 2]) < 1e-6
    m.N[on, 2] = 0
    m.N = norm(m.N)

# ---------- kabina ----------
roof = pchip([(1.15, 0.86), (0.98, 0.915), (0.66, 1.055), (0.34, 1.190), (0.08, 1.286), (-0.15, 1.333), (-0.38, 1.346), (-0.68, 1.330), (-1.05, 1.265), (-1.45, 1.158), (-1.85, 1.025), (-2.12, 0.930), (-2.25, 0.87)])
half = pchip([(1.15, 0.78), (0.6, 0.775), (0.1, 0.77), (-0.4, 0.765), (-0.9, 0.755), (-1.35, 0.715), (-1.75, 0.64), (-2.25, 0.50)])
CAB0 = 0.80
POW = 2.35


def cabin(x, a):
    """a: 0 na dole z boku, 1 na środku dachu."""
    h = np.maximum(roof(x) - CAB0, 0.02)
    p = a * np.pi / 2
    return np.stack([x, CAB0 + h * np.sin(p) ** (2 / POW), half(x) * np.cos(p) ** (2 / POW)], -1)


def in_cabin(V):
    h = np.maximum(roof(V[:, 0]) - CAB0, 0.02)
    return (np.abs(V[:, 2]) / half(V[:, 0])) ** POW + (np.maximum(V[:, 1] - CAB0, 0) / h) ** POW - 1


nx, na = (18, 8) if FAR else (44, 16)
xs = np.linspace(1.13, -2.23, nx)
aa = np.linspace(0, 1, na) ** 0.85
XX, AA = np.meshgrid(xs, aa, indexing='ij')
cab = grid(cabin(XX, AA), out=(-0.4, 0.5, 0))
on = np.abs(cab.V[:, 2]) < 1e-6
cab.N[on, 2] = 0
cab.N = norm(cab.N)
_, cab = cab.split(lambda V: V[:, 1] - top_y(V[:, 0], V[:, 2]) + 0.012)

# szyby
door = polygon([(0.60, 0.985), (0.28, 1.118), (0.02, 1.200), (-0.32, 1.238), (-0.70, 1.222), (-1.02, 1.158), (-1.34, 1.050), (-1.40, 1.000), (-1.28, 0.968), (-0.6, 0.945), (0.0, 0.938), (0.54, 0.944)])
wind = polygon([(0.98, 0), (0.98, 0.40), (0.90, 0.74), (0.74, 0.76), (0.13, 0.70), (0.11, 0.40), (0.09, 0)] + [(0.09, -0.1), (0.98, -0.1)])
back = polygon([(-0.92, -0.1), (-0.92, 0.32), (-0.96, 0.60), (-1.76, 0.50), (-1.90, 0.37), (-1.93, 0), (-1.93, -0.1)])
xy = lambda f: lambda V: f(V[:, 0], V[:, 1])
xz = lambda f: lambda V: f(V[:, 0], V[:, 2])
yz = lambda f: lambda V: f(V[:, 2], V[:, 1])


def outside(f, only):
    """Wycina tylko tam, gdzie only(V) jest prawdą (na przykład bok, a nie dach)."""
    return lambda V: np.where(only(V), f(V), 1.0)


glass = []
upper, lower = cab.split(lambda V: (V[:, 2] / half(V[:, 0])) - 0.60)  # upper: dach i szyby skośne
g, lower = lower.split(xy(door))
glass.append(g)
g2, upper = upper.split(xy(door))
glass.append(g2)
# słupek ma stałą szerokość, liczoną od krawędzi szyby bocznej
for f, post in ((wind, 0.050), (back, 0.075)):
    cut = lambda V, f=f, post=post: np.maximum(xz(f)(V), post - xy(door)(V))
    rest = []
    for shell in (upper, lower):
        g, r = shell.split(cut)
        glass.append(g)
        rest.append(r)
    upper, lower = rest
glass = join(glass)
dome, behind = upper.split(lambda V: -0.93 - V[:, 0])
put(dome, 'top', both=True)
put(behind, 'paint', both=True)
put(lower, 'paint', both=True)
put(glass, 'black', 'Glass', both=True, ao=0)

# ---------- wycięcia w nadwoziu ----------
hole = lambda V: in_cabin(V) + 0.12
if not FAR:
    _, top = top.split(lambda V: np.where((V[:, 0] < 0.92) & (V[:, 0] > -1.9), hole(V), 1.0))


def pocket(m, f, depth, floor='black', wall='black', group='Body', both=True):
    """Wgłębienie: wycięty kawałek wraca przesunięty w głąb, a brzeg łączą ścianki."""
    piece, rest = m.split(f)
    if not len(piece.F):
        return rest, piece
    push = depth if callable(depth) else (lambda V, d=np.asarray(depth, float): V + d)
    # ścianki tylko na linii cięcia, a nie na osi symetrii auta
    put(walls(piece, push, lambda V: np.abs(f(V)) < 2e-3), wall, group, both)
    put(Mesh(push(piece.V), piece.F, piece.N), floor, group, both)
    return rest, piece


def arch(m, ax, w):
    f = lambda V: np.where(V[:, 2] > 0.5, np.hypot(V[:, 0] - ax, V[:, 1] - w['r']) - w['arch'], 1.0)
    cutout, rest = m.split(f)
    lip = lambda V: V - [0, 0, 0.022]
    put(walls(cutout, lip, lambda V: np.abs(f(V)) < 2e-3), 'paint', both=True)
    # nadkole
    a = np.linspace(-0.25, np.pi + 0.25, 9 if FAR else 22)
    c = np.stack([ax + w['arch'] * np.cos(a), w['r'] + w['arch'] * np.sin(a)], 1)
    inner = np.c_[c, np.full(len(c), 0.52)]
    outer = np.c_[c, np.array([min(0.985, 1.0) - 0.035] * len(c))]
    well = grid(np.stack([inner, outer], 1))
    mid = well.V[well.F].mean(1)
    if (well.face_normals() * (mid - [ax, w['r'], 0]) * [1, 1, 0]).sum() > 0:
        well = Mesh(well.V, well.F[:, ::-1])
    put(well, 'black', both=True)
    cap = Mesh(np.r_[[[ax, w['r'], 0.52]], inner], [[0, i, i + 1] for i in range(1, len(c))])
    if cap.N[0, 2] < 0:
        cap = cap.flip()
    put(cap, 'black', both=True)
    return rest


side = arch(side, AXLE, FRONT)
side = arch(side, -AXLE, REAR)

front_only = lambda V: V[:, 0] > 1.72
rear_only = lambda V: V[:, 0] < -1.72
flank = lambda V: (np.abs(V[:, 0]) < 1.72) & (V[:, 2] > 0.6)
flat = lambda depth: lambda V: V - np.stack([np.sign(V[:, 0]) * depth, V[:, 0] * 0, V[:, 0] * 0], 1)

# wlot: szeroki, niski sześciokąt
mouth = polygon([(-0.2, 0.585), (0.385, 0.585), (0.455, 0.555), (0.575, 0.345), (0.565, 0.290), (0.515, 0.262), (-0.2, 0.262)])
fm = outside(yz(mouth), front_only)
if FAR:
    piece, side = side.split(fm)
    put(piece, 'black', both=True)
else:
    side, _ = pocket(side, fm, flat(0.11))
    # pionowe listwy wlotu
    for z in np.linspace(-0.504, 0.504, 15):
        x = np.interp(abs(z), [0, 0.3, 0.56], [2.268, 2.257, 2.205]) - 0.010
        hi = min(0.585, 0.555 - (abs(z) - 0.455) * 1.75)
        put(box(x - 0.022, (0.262 + hi) / 2, z, 0.044, hi - 0.262, 0.014), 'chrome')
    rimf = lambda V: fm(V) - 0.013
    ring, side = side.split(rimf)
    put(ring, 'chrome', both=True)

# boczne wloty
scoop = outside(yz(polygon([(0.665, 0.235), (0.875, 0.250), (0.915, 0.415), (0.745, 0.405)])), front_only)
if FAR:
    piece, side = side.split(scoop)
    put(piece, 'black', both=True)
else:
    side, _ = pocket(side, scoop, flat(0.10))

# reflektory
lamp = outside(yz(polygon([(0.555, 0.598), (0.590, 0.535), (0.79, 0.545), (0.905, 0.605), (0.948, 0.715), (0.905, 0.735), (0.74, 0.668)])), front_only)
if FAR:
    piece, side = side.split(lamp)
    put(piece, 'white', 'Head', both=True)
else:
    lens, side = side.split(lamp)
    back_ = lambda d: lambda V: V - np.stack([np.full(len(V), 0.75), np.zeros(len(V)), np.full(len(V), 0.45)], 1) * d
    put(walls(lens, back_(0.045), lambda V: np.abs(lamp(V)) < 2e-3), 'black', both=True)
    put(Mesh(back_(0.045)(lens.V), lens.F, lens.N), 'black', both=True)
    # światło dzienne: wąska ramka po dolnym i zewnętrznym brzegu
    drl, _ = lens.split(lambda V: np.abs(lamp(V) + 0.013) - 0.0075)
    drl, _ = drl.split(lambda V: (V[:, 1] - 0.572) - 0.36 * (V[:, 2] - 0.56))
    d = back_(0.012)
    put(Mesh(d(drl.V), drl.F, drl.N), 'white', 'Head', both=True)
    # trzy moduły LED
    for z, y, r in ((0.650, 0.597, 0.017), (0.728, 0.618, 0.018), (0.806, 0.645, 0.019)):
        cell, _ = lens.split(lambda V: np.maximum(np.abs(V[:, 2] - z) - 0.028, np.abs(V[:, 1] - y - 0.12 * (V[:, 2] - z)) - r))
        d = back_(0.026)
        put(Mesh(d(cell.V), cell.F, cell.N), 'white', 'Head', both=True)
        put(walls(cell, back_(0.05)), 'chrome', both=True)

# światła tylne: wąski pas przez całą szerokość, zagięty na końcach
housing = polygon([(0.36, 0.842), (0.44, 0.868), (0.96, 0.850), (0.97, 0.775), (0.80, 0.768), (0.42, 0.800)])
cells = lambda V: np.maximum(np.abs(V[:, 1] - 0.822 + 0.02 * (V[:, 2] - 0.6)) - 0.0165, np.abs(np.mod(V[:, 2] - 0.415, 0.165) - 0.0825) - 0.066)
tail = outside(lambda V: np.maximum(cells(V), yz(housing)(V) + 0.012), rear_only)
if FAR:
    piece, side = side.split(outside(yz(housing), rear_only))
    put(piece, 'red', 'Tail', both=True)
else:
    frame, side = side.split(outside(yz(housing), rear_only))
    red, frame = frame.split(tail)
    put(frame, 'black', both=True)
    put(red, 'red', 'Tail', both=True)

# czarny dół tyłu
low = outside(lambda V: V[:, 1] - 0.435 - 0.09 * smoothstep(0.70, 0.95, V[:, 2]), rear_only)
piece, side = side.split(low)
put(piece, 'carbon', both=True)

# wylot za przednim kołem
vent = outside(xy(polygon([(0.875, 0.700), (0.70, 0.690), (0.575, 0.470), (0.755, 0.430), (0.815, 0.52)])), flank)
if FAR:
    piece, side = side.split(vent)
    put(piece, 'black', both=True)
else:
    side, _ = pocket(side, vent, (0, 0, -0.05))
    for k in range(3):
        y = 0.505 + k * 0.062
        put(sharp(extrude([(0.60 + k * 0.032, y), (0.80 + k * 0.02, y - 0.012), (0.80 + k * 0.02, y - 0.004), (0.60 + k * 0.032, y + 0.009)], 0.86, 0.925)), 'carbon', both=True)
# próg i dolna krawędź
sill = outside(lambda V: V[:, 1] - 0.212, lambda V: np.abs(V[:, 0]) < 2.0)
piece, side = side.split(sill)
put(piece, 'carbon', both=True)

# podział pasa na widoki: przód, bok, tył
nose, side = side.split(lambda V: 2.02 - V[:, 0])
stern, side = side.split(lambda V: V[:, 0] + 2.21)
put(nose, 'front', both=True)
put(stern, 'rear', both=True)
put(side, 'side', both=True)

# wyloty na masce
hood = polygon([(1.62, 0.300), (1.50, 0.500), (1.06, 0.545), (1.12, 0.300)])
if FAR:
    piece, top = top.split(xz(hood))
    put(piece, 'black', both=True)
else:
    top, _ = pocket(top, xz(hood), (0, -0.05, 0))
    for k in range(5):
        x = 1.465 - k * 0.080
        z0, z1 = 0.302, 0.488 + (1.50 - x) * 0.10
        z = np.array([z0, (z0 + z1) / 2, z1])
        y = top_y(np.full(3, x), z)
        P = np.stack([np.stack([np.full(3, x + 0.030), y - 0.026, z], 1), np.stack([np.full(3, x - 0.034), y + 0.002, z], 1)])
        blade = grid(P, out=(x, 0, 0.4))
        put(blade, 'carbon', both=True)
        put(blade.flip().move((0, -0.004, 0)), 'black', both=True)
put(top, 'top', both=True)

# podłoga
b = belt(ss, np.array([1.0]))[:, 0]
b[:, 1] = np.maximum(b[:, 1] - 0.005, FLOOR)
b = b[(np.hypot(b[:, 0] - AXLE, 0) > FRONT['arch']) & (np.hypot(b[:, 0] + AXLE, 0) > REAR['arch'])]
strip_ = np.stack([b * [1, 1, 0], np.minimum(b, [9, 9, 9])], 1)
fl = grid(strip_, out=(0, 3, 0))
mid = fl.V[fl.F].mean(1)
keep = ~((np.abs(np.abs(mid[:, 0]) - AXLE) < 0.40) & (mid[:, 2] > 0.3))
put(fl, 'black', both=True)

# ---------- aerodynamika ----------
# splitter
q = np.linspace(0, chord[4] + 0.012, 9 if FAR else 24)
P = plan(q)
Dn = plan(q, 1)
n = norm(np.stack([-Dn[:, 1], Dn[:, 0]], 1))
n *= np.sign((n * P).sum(1, keepdims=True))
lipw = 0.075 * (1 - 0.6 * smoothstep(0.6, 0.95, P[:, 1]))
o, i_ = P + n * lipw[:, None], P - n * 0.20
ring = np.stack([np.c_[i_[:, 0], np.full(len(q), 0.128), i_[:, 1]], np.c_[o[:, 0], np.full(len(q), 0.122), o[:, 1]], np.c_[o[:, 0], np.full(len(q), 0.108), o[:, 1]], np.c_[i_[:, 0], np.full(len(q), 0.105), i_[:, 1]]], 1)
sp = sharp(grid(ring, close=True), 40)
if (sp.face_normals()[:, 1] * (sp.V[sp.F].mean(1)[:, 1] - 0.115)).sum() < 0:
    sp = Mesh(sp.V, sp.F[:, ::-1], -sp.N)
put(sp, 'carbon', both=True)
if not FAR:
    put(tube([(2.25, 0.30, 0.33), (2.315, 0.128, 0.345)], 0.006, 6), 'metal', both=True)
    # skrzydełka na rogach
    for y, l in ((0.475, 0.20),):
        a = np.linspace(chord[2] + 0.018, chord[4] - 0.006, 7)
        p = plan(a)
        dd = plan(a, 1)
        nn = norm(np.stack([-dd[:, 1], dd[:, 0]], 1))
        nn *= np.sign((nn * p).sum(1, keepdims=True))
        rise = np.linspace(-0.02, 0.055, 7)
        w = np.interp(np.linspace(0, 1, 7), [0, 0.6, 1], [0.012, 0.055, 0.05])
        A3 = np.c_[p[:, 0], y + rise, p[:, 1]] - np.c_[nn[:, 0], nn[:, 0] * 0, nn[:, 1]] * 0.02
        B3 = np.c_[p[:, 0], y + rise + 0.006, p[:, 1]] + np.c_[nn[:, 0], nn[:, 0] * 0, nn[:, 1]] * w[:, None]
        fin = sharp(grid(np.stack([A3, B3, B3 + [0, -0.007, 0], A3 + [0, -0.008, 0]], 1), close=True), 40)
        if (fin.face_normals()[:, 1] * np.sign(fin.V[fin.F].mean(1)[:, 1] - (y + 0.02))).sum() < 0:
            fin = Mesh(fin.V, fin.F[:, ::-1], -fin.N)
        put(fin, 'carbon', both=True)

# listwa progowa z płetwą przed tylnym kołem
xk = np.linspace(0.90, -0.90, 5 if FAR else 13)
zo = plan(np.interp(-xk, -PLAN[5:14, 0], chord[5:14]))[:, 1]
wide = 0.045 + 0.030 * smoothstep(0.2, -0.85, xk)
sk = np.stack([np.c_[xk, np.full(len(xk), 0.150), zo - 0.10], np.c_[xk, np.full(len(xk), 0.146), zo + wide], np.c_[xk, np.full(len(xk), 0.128), zo + wide], np.c_[xk, np.full(len(xk), 0.122), zo - 0.10]], 1)
sk = sharp(grid(sk, close=True), 40)
if (sk.face_normals()[:, 1] * np.sign(sk.V[sk.F].mean(1)[:, 1] - 0.137)).sum() < 0:
    sk = Mesh(sk.V, sk.F[:, ::-1], -sk.N)
put(sk, 'carbon', both=True)
if not FAR:
    put(extrude([(-0.62, 0.145), (-0.90, 0.145), (-0.91, 0.265), (-0.865, 0.27)], 0.995, 1.003), 'carbon', both=True)

# dyfuzor
df = np.array([(-1.85, 0.135), (-2.08, 0.165), (-2.30, 0.235), (-2.42, 0.315)])
if not FAR:
    pan = np.stack([np.c_[df, np.full(4, -0.66)], np.c_[df, np.full(4, 0.66)]], 1)
    pan = grid(pan, out=(-2, 3, 0))
    put(pan, 'black')
    for z in (0.0, 0.20, 0.40, 0.60):
        put(extrude([(-1.90, 0.14), (-2.1, 0.17), (-2.28, 0.24), (-2.35, 0.28), (-2.365, 0.26), (-2.355, 0.185), (-2.30, 0.150), (-1.95, 0.125)], z - 0.004, z + 0.004), 'carbon', both=z > 0)
    # końcówki wydechu: po dwie z każdej strony osi
    for z in (0.52, 0.655):
        pipe = lathe([(0.030, -0.10), (0.036, -0.10), (0.040, -0.02), (0.042, 0.0), (0.040, 0.006), (0.034, 0.0), (0.033, -0.09)], 16).scale((1.35, 1.0, 1.0))
        put(pipe.rot('y', -np.pi / 2).move((-2.425 + (z - 0.5) * 0.3, 0.375, z)), 'chrome', both=True)
        disc = lathe([(0.0, 0), (0.034, 0)], 16).rot('y', -np.pi / 2)
        disc = disc if disc.N[:, 0].mean() < 0 else disc.flip()
        put(disc.scale((1, 1, 1.35)).move((-2.35 + (z - 0.5) * 0.3, 0.375, z)), 'black', both=True)


# skrzydło na łabędzich wspornikach
def foil(chord_, thick, camber, n):
    t = (1 - np.cos(np.linspace(0, np.pi, n))) / 2
    th = 5 * thick * (0.2969 * np.sqrt(t) - 0.126 * t - 0.3516 * t**2 + 0.2843 * t**3 - 0.1036 * t**4)
    cm = -4 * camber * t * (1 - t)
    up, dn = np.c_[-t, cm + th], np.c_[-t, cm - th]
    return np.r_[up, dn[::-1][1:-1]] * chord_


WY, WX = 1.245, -2.115
PITCH = -0.10


def plane(sec, wx, wy, pitch, z0, z1, n, dish=0.0):
    c, s = np.cos(pitch), np.sin(pitch)
    R = []
    for z in np.linspace(z0, z1, n):
        R.append(np.c_[wx + sec[:, 0] * c - sec[:, 1] * s, wy + dish * (abs(z) / 0.9) ** 2 + sec[:, 0] * s + sec[:, 1] * c, np.full(len(sec), z)])
    R = np.array(R)
    m = grid(R, close=True)
    mid = m.V[m.F].mean(1)
    if (m.face_normals()[:, 1] * (mid[:, 1] - np.interp(mid[:, 2], np.linspace(z0, z1, n), R[..., 1].mean(1)))).sum() < 0:
        m = Mesh(m.V, m.F[:, ::-1])
    return sharp(m, 50)


def two_sided(m, group):
    up = norm(m.face_normals())[:, 1] > 0
    put(Mesh(m.V, m.F[up], m.N).compact(), 'wing', group)
    put(Mesh(m.V, m.F[~up], m.N).compact(), 'carbon', group)


two_sided(plane(foil(0.245, 0.12, 0.05, 7 if FAR else 13), WX, WY, PITCH, -0.875, 0.875, 3 if FAR else 9), 'Body')
# ruchoma klapa: osobny węzeł z osią obrotu przy przedniej krawędzi
FLAP = np.array([WX - 0.238, WY - 0.006, 0.0])
flap = plane(foil(0.125, 0.11, 0.07, 5 if FAR else 11), 0, 0, -0.24, -0.865, 0.865, 2 if FAR else 5)
flapUV = uv_of('wing', flap.V + FLAP)
upf = norm(flap.face_normals())[:, 1] > 0
for keep_, how in ((upf, None), (~upf, 'carbon')):
    q_ = Mesh(flap.V, flap.F[keep_], flap.N).compact()
    parts.append(('Flap', q_, uv_of('wing', q_.V + FLAP) if how is None else uv_swatch(how, len(q_.V)), 0))
plate = [(-2.075, 1.290), (-2.11, 1.325), (-2.49, 1.378), (-2.51, 1.358), (-2.515, 1.165), (-2.45, 1.125), (-2.20, 1.125), (-2.08, 1.195)]
put(extrude(plate, 0.876, 0.886), 'paint', both=True)
neck = [(-1.985, 0.905), (-2.14, 1.10), (-2.175, 1.235), (-2.315, 1.225), (-2.30, 1.10), (-2.23, 0.905)]
put(extrude(neck, 0.520, 0.535), 'black', both=True)


def wing_lamp(z0, z1, group, how, grow_=0.0):
    """Moduł świateł na krawędzi klapy. Porusza się razem z nią, więc widać go z góry i z tyłu także przy hamowaniu."""
    p = np.array([(-0.040, 0.014), (-0.058, 0.044), (-0.098, 0.057), (-0.134, 0.052), (-0.143, 0.034), (-0.136, 0.008)])
    p = (p - p.mean(0)) * (1 + grow_) + p.mean(0)
    if FAR:
        p = p[[0, 1, 3, 5]]
    m = extrude(p, z0, z1)
    put(m, how, group, ao=0)
    return m


for z0, z1, g_ in ((0.49, 0.80, 'WingA'), (0.15, 0.46, 'WingB')):
    m = wing_lamp(z0, z1, g_, 'accent')
    put(m.mirror(), 'accent', 'WingB' if g_ == 'WingA' else 'WingA', ao=0)
wing_lamp(-0.12, 0.12, 'WingG', 'white')
for z in ([-0.475, -0.135, 0.135, 0.475] if not FAR else []) + [-0.815, 0.815]:
    wing_lamp(z - 0.015, z + 0.015, 'Flap', 'black', 0.12)

# lusterka
sh = np.array([[x, y] for x, y in ((0.075, 0.0), (0.05, 0.045), (-0.01, 0.058), (-0.055, 0.05), (-0.06, 0.0), (-0.055, -0.045), (0.0, -0.05), (0.05, -0.038))])
R = []
for z, k in ((0.835, 0.55), (0.85, 0.88), (0.90, 1.0), (0.97, 1.0), (1.02, 0.86), (1.035, 0.5)):
    c = 0.55 - 0.10 * (z - 0.85)
    R.append(np.c_[c + sh[:, 0] * k, 1.035 + sh[:, 1] * k, np.full(len(sh), z)])
R = [np.tile(R[0].mean(0), (len(sh), 1))] + R + [np.tile(R[-1].mean(0), (len(sh), 1))]
mir = grid(np.array(R), close=True, out=(0.54, 1.035, 0.94))
fc = norm(mir.face_normals())
put(sharp(mir, 45), 'carbon', both=True)
if not FAR:
    gl = box(0.479, 1.036, 0.935, 0.006, 0.072, 0.135).rot('y', -0.10, (0.485, 1, 0.94))
    put(gl, 'chrome', both=True)
    put(tube([(0.56, 0.945, 0.765), (0.55, 0.99, 0.82), (0.545, 1.012, 0.87)], [0.018, 0.014, 0.014], 6, 0.5), 'carbon', both=True)

# ---------- belka świetlna na dachu ----------
BX = -0.16


def bar(z0, z1, lx, y0, y1, seg=5, ends=(1, 1)):
    """Klocek o opływowym przekroju: niżej z przodu, wyżej z tyłu."""
    pf = [(lx * 0.5, 0.0), (lx * 0.47, 0.45), (lx * 0.28, 0.90), (0, 1.0), (-lx * 0.30, 0.92), (-lx * 0.47, 0.5), (-lx * 0.5, 0.0)]
    if FAR:
        pf = [pf[0], pf[2], pf[4], pf[6]]
    R = []
    zz = np.linspace(z0, z1, seg)
    for z in zz:
        base = roof(BX) - 0.013 * (z / 0.5) ** 2 * 1.6
        R.append([(BX + a - 0.05 * (z / 0.55) ** 2, base + y0 + (y1 - y0) * b, z) for a, b in pf])
    R = np.array(R)
    m = grid(R, close=True, out=R.reshape(-1, 3).mean(0))
    k = len(pf)
    V = np.r_[m.V]
    F = [*m.F]
    capA = [[0, i, i + 1] for i in range(1, k - 1)]
    offs = (seg - 1) * k
    F += [t for t in capA] + [[offs + a, offs + c, offs + b] for a, b, c in capA]
    out = Mesh(V, F)
    fn = out.face_normals()
    bad = (fn * (V[out.F].mean(1) - V.mean(0))).sum(1) < 0
    out.F[bad] = out.F[bad][:, ::-1]
    return sharp(out, 38)


put(bar(-0.560, 0.560, 0.215, -0.045, 0.026, 3 if FAR else 9), 'black', 'Roof')
put(tube([(BX, roof(BX) - 0.06, 0.40), (BX, roof(BX) + 0.0, 0.40)], 0.02, 6), 'black', 'Roof', both=True)
for z0, z1, g in ((0.335, 0.535, 'RoofA'), (0.115, 0.315, 'RoofB')):
    m = bar(z0, z1, 0.165, 0.020, 0.088, 2 if FAR else 4)
    put(m, 'accent', g)
    # po drugiej stronie grupy są zamienione, dzięki czemu błyska raz zewnętrzna, raz wewnętrzna para
    put(m.mirror(), 'accent', 'RoofB' if g == 'RoofA' else 'RoofA')
put(bar(-0.090, 0.090, 0.150, 0.020, 0.076, 2 if FAR else 3), 'white', 'RoofG')
# moduły w zderzaku pod wlotem, po dwa z każdej strony
for z, g in ((0.22, 'BeaconA'), (0.36, 'BeaconB')):
    m = box(np.interp(z, [0, 0.3, 0.56], [2.285, 2.274, 2.222]) - 0.014, 0.205, z, 0.018, 0.026, 0.115).rot('y', 0.04 + (z - 0.2) * 0.7, (2.26, 0.2, z))
    put(m, 'accent', g, ao=0)
    put(m.mirror(), 'accent', 'BeaconB' if g == 'BeaconA' else 'BeaconA', ao=0)
if not FAR:
    for z in (-0.547, -0.325, -0.1025, 0.1025, 0.325, 0.547):
        put(bar(z - 0.008, z + 0.008, 0.185, 0.015, 0.094, 2), 'black', 'Roof')
    # anteny
    for z in (-0.16, 0.16):
        put(tube([(-0.86, roof(-0.86) - 0.02, z), (-0.885, roof(-0.86) + 0.04, z), (-0.92, roof(-0.86) + 0.09, z)], [0.008, 0.005, 0.002], 5), 'black')
    # trzecie światło stop w krawędzi dachu
    put(box(-0.925, roof(-0.925) - 0.002, 0, 0.012, 0.014, 0.30), 'red', 'Tail')
    # klamki, wycieraczki, zaczep
    put(box(-0.42, 0.815, 0.900, 0.150, 0.016, 0.020), 'black', both=True)
    for z in (-0.30, 0.22):
        x = np.array([0.93, 0.80, 0.64])
        zz_ = np.array([z, z + 0.16, z + 0.30])
        y = CAB0 + np.maximum(roof(x) - CAB0, 0.02) * (1 - (np.abs(zz_) / half(x)) ** POW) ** (1 / POW) + 0.012
        put(tube(np.c_[x, y, zz_], 0.006, 5), 'black')
    put(box(2.255, 0.245, -0.40, 0.09, 0.018, 0.05), 'red')

# ---------- wnętrze i załoga ----------
if not FAR:
    def iput(m, how, group='Body', both=False):
        put(m.move((0.10, 0.045, 0)), how, group, both)

    iput(box(-0.35, 0.60, 0, 1.95, 0.02, 1.40), 'black')
    iput(box(0.62, 0.78, 0, 0.34, 0.19, 1.36), 'black')  # deska rozdzielcza
    iput(box(-1.30, 0.80, 0, 0.40, 0.18, 1.20), 'black')
    for z in (-0.36, 0.36):
        # fotel
        seat = extrude([(-0.28, 0.62), (-0.74, 0.62), (-0.96, 1.10), (-0.93, 1.16), (-0.86, 1.15), (-0.68, 0.74), (-0.30, 0.70)], z - 0.21, z + 0.21)
        iput(seat, 'seat')
        iput(ellipsoid(np.array([-0.62, 0.86, z]), np.array([0.13, 0.20, 0.20]), 12, 8), 'suit')
        iput(ellipsoid(np.array([-0.565, 1.085, z]), np.array([0.135, 0.125, 0.115]), 16, 10), 'helmet')
        iput(ellipsoid(np.array([-0.505, 1.092, z]), np.array([0.092, 0.052, 0.100]), 12, 6), 'visor')
        for s in (-1, 1):
            iput(tube([(-0.60, 0.97, z + s * 0.19), (-0.36, 0.84, z + s * 0.20), (-0.13, 0.90, z + s * 0.13)], [0.052, 0.045, 0.035], 7), 'suit')
        for s in (-1, 1):  # pasy
            iput(tube([(-0.60, 1.045, z + s * 0.07), (-0.495, 0.93, z + s * 0.065), (-0.485, 0.80, z + s * 0.045)], 0.018, 4, 0.4), 'red')
    a = np.linspace(0, 2 * np.pi, 17)
    ringp = np.c_[-0.10 + 0.05 * np.sin(a), 0.92 + 0.15 * np.sin(a), -0.36 + 0.165 * np.cos(a)]
    iput(tube(ringp, 0.014, 6, caps=False), 'black')
    # klatka bezpieczeństwa
    hoop = [(-0.98, 0.62, 0.62), (-0.96, 0.95, 0.63), (-0.93, 1.10, 0.52), (-0.92, 1.175, 0.36), (-0.92, 1.195, 0.0)]
    iput(tube(hoop, 0.02, 6), 'white', both=True)
    iput(tube([(-0.92, 1.18, 0.33), (-1.55, 0.85, 0.42)], 0.018, 6), 'white', both=True)
    iput(tube([(-0.95, 1.0, 0.60), (-0.93, 1.175, -0.33)], 0.018, 6), 'white')
else:
    pass

# zaciski hamulcowe są nieruchome, dlatego należą do nadwozia
if not FAR:
    for ax, w, a0 in ((AXLE, FRONT, 1.75), (-AXLE, REAR, 1.3)):
        a = np.linspace(a0 - 0.42, a0 + 0.42, 7)
        zc = w['z'] + 0.052
        R = []
        for t in a:
            c, s = np.cos(t), np.sin(t)
            R.append([(ax + r * c, w['r'] + r * s, zc + z) for r, z in ((0.125, -0.035), (0.205, -0.035), (0.205, 0.022), (0.125, 0.022))])
        m = np.array(R)
        cal = grid(m, close=True, out=m.reshape(-1, 3).mean(0))
        k = 4 * (len(a) - 1)
        F = [*cal.F, [0, 1, 2], [0, 2, 3], [k, k + 2, k + 1], [k, k + 3, k + 2]]
        put(sharp(Mesh(cal.V, F), 35), 'accent', both=True)

# ---------- koło (oś z, strona zewnętrzna +z), wspólne dla czterech ----------
WR, WW = FRONT['r'], FRONT['w'] / 2
wheel = []
TYRE = (1704 + 170, 170)
BLUR = (1704 + 170, 344 + 170)


def disc_uv(c):
    def f(V):
        r = np.hypot(V[:, 0], V[:, 1])
        k = np.minimum(r / WR, 1.0) * 164 / np.maximum(r, 1e-6)
        return np.stack([c[0] + V[:, 0] * k, c[1] - V[:, 1] * k], 1) / ATLAS

    return f


def wput(m, how, group='Wheel'):
    uv = uv_swatch(how, len(m.V)) if isinstance(how, str) else how(m.V)
    wheel.append((group, m, uv, 1.0))


def pick(m, f):
    c = m.V[m.F].mean(1)
    return Mesh(m.V, m.F[f(c)], m.N).compact(), Mesh(m.V, m.F[~f(c)], m.N).compact()


seg = 16 if FAR else 36
outer = [(0.246, WW - 0.012), (0.262, WW + 0.002), (0.290, WW + 0.006), (0.318, WW), (0.334, WW - 0.016), (WR, WW - 0.040)]
if FAR:
    outer = [outer[0], outer[3], outer[5]]
prof = outer + [(r, -z) for r, z in outer[::-1]]
tyre = lathe(prof, seg)
if (tyre.face_normals() * tyre.V[tyre.F].mean(1) * [1, 1, 0]).sum() < 0:
    tyre = tyre.flip()
wall, tread = pick(tyre, lambda c: (c[:, 2] > WW - 0.030) & (np.hypot(c[:, 0], c[:, 1]) < 0.342))
wput(wall, disc_uv(TYRE))
wput(tread, 'tread')
if FAR:
    d = lathe([(0.0, WW - 0.03), (0.248, WW - 0.012)], seg)
    d = d if d.N[:, 2].mean() > 0 else d.flip()
    wput(d, disc_uv(TYRE))
else:
    # obręcz: rant, beczka i ścianka od wewnątrz
    lip_ = lathe([(0.249, WW - 0.013), (0.243, WW - 0.004), (0.234, WW - 0.008), (0.226, WW - 0.030), (0.222, WW - 0.075), (0.226, -WW + 0.02)], seg)
    if (lip_.face_normals() * lip_.V[lip_.F].mean(1) * [1, 1, 0]).sum() > 0:
        lip_ = lip_.flip()
    wput(lip_, 'darkmetal')
    # ramiona: pięć par w kształcie litery Y
    for k in range(5):
        for s in (-1, 1):
            t0, t1 = s * 0.10, s * 0.27
            mid_ = s * 0.12
            pts = []
            for r, t, w, zf, th in ((0.040, t0, 0.017, WW - 0.052, 0.036), (0.110, mid_, 0.0125, WW - 0.040, 0.030), (0.175, s * 0.19, 0.011, WW - 0.026, 0.026), (0.238, t1, 0.013, WW - 0.012, 0.022)):
                c, si = np.cos(t), np.sin(t)
                e, tt = np.array([c, si]), np.array([-si, c])
                q_ = e * r
                pts.append([(*(q_ - tt * w), zf - th), (*(q_ - tt * w), zf - 0.004), (*(q_ - tt * w * 0.6), zf), (*(q_ + tt * w * 0.6), zf), (*(q_ + tt * w), zf - 0.004), (*(q_ + tt * w), zf - th)])
            pts = np.array(pts)
            sp_ = grid(pts, out=None)
            fn = sp_.face_normals()
            cen = sp_.V[sp_.F].mean(1)
            axis_pt = pts.mean(1)
            near = np.linalg.norm(cen[:, None] - axis_pt[None], axis=2).argmin(1)
            if (fn * (cen - axis_pt[near])).sum() < 0:
                sp_ = Mesh(sp_.V, sp_.F[:, ::-1])
            wput(sharp(sp_, 50).rot('z', k * 2 * np.pi / 5 + np.pi / 2), 'metal')
    hub = lathe([(0.0, WW - 0.030), (0.026, WW - 0.032), (0.034, WW - 0.040), (0.050, WW - 0.050), (0.056, WW - 0.09)], 16)
    wput(hub if hub.N[0, 2] > 0 else hub.flip(), 'metal')
    nut = lathe([(0.0, WW - 0.012), (0.017, WW - 0.013), (0.021, WW - 0.034)], 6)
    wput(nut if nut.N[0, 2] > 0 else nut.flip(), 'accent')
    disc = lathe([(0.075, 0.046), (0.190, 0.046), (0.190, 0.022), (0.075, 0.022)], 28)
    fnc = disc.face_normals()
    cen = disc.V[disc.F].mean(1)
    if (fnc[:, 2] * (cen[:, 2] - 0.034)).sum() < 0:
        disc = disc.flip()
    wput(disc, 'darkmetal')
    bell = lathe([(0.0, 0.070), (0.070, 0.066), (0.078, 0.046)], 20)
    wput(bell if bell.N[0, 2] > 0 else bell.flip(), 'black')
    shield = lathe([(0.0, -0.03), (0.224, -0.03)], 20)
    wput(shield if shield.N[0, 2] > 0 else shield.flip(), 'black')
# wersja rozmyta: pełna bryła obrotowa, minimalnie większa
g = 0.0015
bl = [(0.0, WW - 0.030), (0.06, WW - 0.036), (0.15, WW - 0.028), (0.234, WW - 0.006), (0.246, WW - 0.006)]
if FAR:
    bl = [bl[0], bl[-1]]
bl = bl + [(r + g, z + g) for r, z in outer[1:]] + [(WR + g, -WW + 0.040), (0.30, -WW - 0.004)]
blur = lathe(bl, seg)
if blur.N[0, 2] < 0:
    blur = blur.flip()
wput(blur, disc_uv(BLUR), 'WheelBlur')


# ---------- zacienienie i zapis ----------
def gather(items):
    out = {}
    for g_, m, uv, ao in items:
        out.setdefault(g_, []).append((m, uv, ao))
    return {k: (join([m for m, _, _ in v]), np.concatenate([uv for _, uv, _ in v]), np.concatenate([np.full(len(m.V), a) for m, _, a in v])) for k, v in out.items()}


body, wheels = gather(parts), gather(wheel)
AXLES = [('FL', AXLE, FRONT, -1), ('FR', AXLE, FRONT, 1), ('RL', -AXLE, REAR, -1), ('RR', -AXLE, REAR, 1)]
grow = lambda w: (w['r'] / WR, w['r'] / WR, w['w'] / FRONT['w'])

tri = [body['Body'][0]]
for _, ax, w, s in AXLES:
    m = wheels['Wheel'][0].scale(grow(w))
    tri.append((m if s > 0 else m.rot('y', np.pi)).move((ax, w['r'], s * w['z'])))
world = join(tri)
ground = 4.0
floor = Mesh([(-ground, 0, -ground), (ground, 0, -ground), (ground, 0, ground), (-ground, 0, ground)], [[0, 2, 1], [0, 3, 2]])
scene = trimesh.Trimesh(np.r_[world.V, floor.V], np.r_[world.F, floor.F + len(world.V)], process=False)
rng = np.random.default_rng(1)
RAYS = 96


def shade(V, N, amount, limit=0.9):
    k = np.arange(RAYS) + 0.5
    z = np.sqrt(1 - k / RAYS)
    a = k * 2.399963
    r = np.sqrt(k / RAYS)
    L = np.stack([r * np.cos(a), r * np.sin(a), z], 1)  # kierunki z wagą cosinusa
    up = np.where(np.abs(N[:, :1]) < 0.9, [[1.0, 0, 0]], [[0, 1.0, 0]])
    t = norm(np.cross(up, N))
    b = np.cross(N, t)
    free = np.zeros(len(V))
    for l in L:
        d = t * l[0] + b * l[1] + N * l[2]
        o = V + N * 0.004 + d * 0.002
        hit, ray, _ = scene.ray.intersects_location(o, d, multiple_hits=False)
        dist = np.full(len(V), 9.0)
        dist[ray] = np.linalg.norm(hit - o[ray], axis=1)
        free += np.minimum(dist / limit, 1) ** 0.6
    ao = free / RAYS
    return 1 - amount * (1 - np.clip(ao * 1.12, 0.0, 1)) * 0.92


out = {}
for name, (m, uv, amount) in body.items():
    m = Mesh(m.V, m.F, norm(m.N))
    out[name] = (m.V, m.N, uv, shade(m.V, m.N, amount) if name in ('Body', 'Roof') else np.ones(len(m.V)), m.F)
for name, (m, uv, amount) in wheels.items():
    if name == 'Wheel':  # zacienienie koła liczone bez nadwozia, bo koło się obraca
        scene = trimesh.Trimesh(m.V, m.F, process=False)
        ao = shade(m.V, m.N, amount, 0.25)
    else:
        ao = np.full(len(m.V), 0.86)
    out[name] = (m.V, m.N, uv, ao, m.F)

STATIC = ['Body', 'Glass', 'Head', 'Tail', 'BeaconA', 'BeaconB', 'Roof', 'RoofA', 'RoofB', 'RoofG']
ON_FLAP = ['Flap', 'WingA', 'WingB', 'WingG']
STATIC = [s for s in STATIC if s in out]
nodes = [{'name': 'SafetyCar'}, {'name': 'Chassis'}]
nodes[1]['children'] = []
for s in STATIC:
    nodes[1]['children'].append(len(nodes))
    nodes.append({'name': s, 'mesh': s})
nodes[1]['children'].append(len(nodes))
hinge = len(nodes)
nodes.append({'name': 'FlapHinge', 'at': FLAP, 'children': [hinge + 1 + i for i in range(len(ON_FLAP))]})
nodes += [{'name': s, 'mesh': s} for s in ON_FLAP]
nodes[0]['children'] = [1]
for n_, ax, w, s in AXLES:
    k = len(nodes)
    nodes[0]['children'].append(k)
    # Hub: skręt (oś y); Wheel: obrót (oś z); Side: odwrócenie lewego koła i jego szerokość
    nodes.append({'name': f'Hub_{n_}', 'at': (ax, w['r'], s * w['z']), 'children': [k + 1]})
    nodes.append({'name': f'Wheel_{n_}', 'children': [k + 2]})
    nodes.append({'name': f'Side_{n_}', 'scale': grow(w), 'turn': 0 if s > 0 else np.pi, 'children': [k + 3, k + 4]})
    nodes.append({'name': f'Sharp_{n_}', 'mesh': 'Wheel'})
    nodes.append({'name': f'Blur_{n_}', 'mesh': 'WheelBlur'})

allV = np.concatenate([world.V, *[out[s][0] for s in STATIC], out['WingA'][0] + FLAP])
extras = {
    'box': [np.round(allV.min(0), 3).tolist(), np.round(allV.max(0), 3).tolist()],
    'axle': AXLE,
}
write_glb(OUT, nodes, out, extras)
import os

print(OUT, os.path.getsize(OUT), 'B', extras['box'])
total = 0
for k, v in out.items():
    n_ = len(v[4]) * (4 if k == 'Wheel' else 0 if k == 'WheelBlur' else 1)
    total += n_
    print(f'  {k}: {len(v[4])} tr, {len(v[0])} w')
print('  razem na ekranie', total)

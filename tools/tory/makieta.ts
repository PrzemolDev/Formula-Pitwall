/**
 * Makieta toru: jeden samodzielny plik HTML z widokiem z góry, zrobiony z tej samej geometrii, po której jeździ gra.
 *
 *   node --experimental-strip-types tools/tory/makieta.ts <tor> <plik.html>
 *
 * Warstwy prawdziwego miejsca pochodzą z tory/<tor>/zrodla, a dodatki gry z src/sim. Wzór strony: tools/tory/makieta.html.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { DrsSystem } from '../../src/sim/drs.ts';
import { GRID } from '../../src/sim/params.ts';
import { PIT } from '../../src/sim/pit/params.ts';
import { pitLane } from '../../src/sim/pit/lane.ts';
import { getTrack, trackInfo } from '../../src/sim/track.ts';

type P = readonly [number, number];
interface Feature {
  readonly properties: Readonly<Record<string, unknown>>;
  readonly geometry: { readonly type: string; readonly coordinates: unknown };
}
const [id = '', out = 'makieta.html'] = process.argv.slice(2);
const at = (name: string): URL => new URL(`../../tory/${id}/${name}`, import.meta.url);
const read = <T>(name: string): T => JSON.parse(readFileSync(at(name), 'utf8')) as T;
const opis = read<{
  nazwa: string;
  konfiguracja: string;
  uklad: { srodek: P };
}>('tor.json');
const strona = read<Record<string, unknown>>('makieta.json');
const features = (name: string): Feature[] =>
  existsSync(at(`zrodla/${name}.geojson`)) ? read<{ features: Feature[] }>(`zrodla/${name}.geojson`).features : [];
const spis = read<Record<string, { zrodlo: unknown; licencja: string; zero_cm: number }>>('zrodla/spis.json');

const track = getTrack(id);
const info = trackInfo(id);
const lane = pitLane(track)!;
const { n, ds, length } = track;

// metry na stopień na elipsoidzie WGS84, tak samo jak w tools/tory/wspolne.py
const [lon0, lat0] = opis.uklad.srodek;
const phi = (lat0 * Math.PI) / 180;
const e2 = 0.00669437999014;
const w = Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
const kx = ((6378137 * Math.cos(phi)) / w) * (Math.PI / 180);
const ky = ((6378137 * (1 - e2)) / w ** 3) * (Math.PI / 180);
const r = (v: number, d = 1): number => Math.round(v * 10 ** d) / 10 ** d;
const metres = ([lon, lat]: P): P => [(lon - lon0) * kx, -(lat - lat0) * ky];

const rings = (g: Feature['geometry']): P[][] => {
  const c = g.coordinates;
  if (g.type === 'Polygon' || g.type === 'MultiLineString') return (c as P[][]).map((l) => l.map(metres));
  if (g.type === 'MultiPolygon') return (c as P[][][]).flat().map((l) => l.map(metres));
  if (g.type === 'LineString') return [(c as P[]).map(metres)];
  return [];
};
const RANGE = 330;
const box = [
  Math.min(...track.x) - RANGE,
  Math.min(...track.z) - RANGE,
  Math.max(...track.x) + RANGE,
  Math.max(...track.z) + RANGE,
] as const;
const inside = (l: readonly P[]): boolean => l.some(([x, z]) => x > box[0] && x < box[2] && z > box[1] && z < box[3]);
const path = (lines: readonly (readonly P[])[], close: boolean, d = 1): string =>
  lines
    .filter(inside)
    .map((l) => {
      const p = close && l.length > 1 && l[0]![0] === l.at(-1)![0] && l[0]![1] === l.at(-1)![1] ? l.slice(0, -1) : l;
      return `M${p.map(([x, z]) => `${r(x, d)} ${r(z, d)}`).join('L')}${close ? 'Z' : ''}`;
    })
    .join('');
const pick = (name: string, test: (p: Feature['properties']) => boolean, close = true, d = 1): string =>
  features(name)
    .filter((f) => test(f.properties) && (!close || f.geometry.type.endsWith('Polygon')))
    .map((f) => path(rings(f.geometry), close, d))
    .join('');
const is =
  (key: string, ...values: unknown[]) =>
  (p: Feature['properties']): boolean =>
    values.includes(p[key]);

// punkt na osi toru w grze przesunięty w bok, dodatnio w prawo
const point = (s: number, lateral: number): P => {
  const f = (((s % length) + length) % length) / ds;
  const i = Math.floor(f) % n;
  const j = (i + 1) % n;
  const t = f - Math.floor(f);
  const mix = (a: ArrayLike<number>): number => a[i]! + (a[j]! - a[i]!) * t;
  return [mix(track.x) - mix(track.tz) * lateral, mix(track.z) + mix(track.tx) * lateral];
};
const along = (from: number, to: number, lateral: (s: number) => number, step = 5): P[] => {
  const count = Math.max(1, Math.round((to - from) / step));
  return Array.from({ length: count + 1 }, (_, k) => {
    const s = from + ((to - from) * k) / count;
    return point(s, lateral(s));
  });
};
const lineAt = (s: number): number => track.lineLat[Math.round((((s % length) + length) % length) / ds) % n]!;

/** Najbliższe miejsce na osi toru: droga i odchyłka w bok. */
const nearest = ([x, z]: P): { s: number; side: number } => {
  let best = 0;
  let least = Infinity;
  for (let i = 0; i < n; i++) {
    const d = (track.x[i]! - x) ** 2 + (track.z[i]! - z) ** 2;
    if (d < least) [least, best] = [d, i];
  }
  const [ox, oz] = [x - track.x[best]!, z - track.z[best]!];
  return {
    s: (best * ds + ox * track.tx[best]! + oz * track.tz[best]! + length) % length,
    side: oz * track.tx[best]! - ox * track.tz[best]!,
  };
};
/** Odchyłka łamanej od osi gry co metr, odczytana na gęsto podzielonej linii. */
const offsets = (line: readonly P[]): Float64Array => {
  const cells = new Float64Array(Math.round(length)).fill(NaN);
  for (let i = 0; i < line.length - 1; i++) {
    const [a, b] = [line[i]!, line[i + 1]!];
    const steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1])));
    for (let k = 0; k < steps; k++) {
      const u = k / steps;
      const { s, side } = nearest([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]);
      cells[Math.floor(s) % cells.length] = side;
    }
  }
  for (let i = 0; i < cells.length; i++) if (Number.isNaN(cells[i]!)) cells[i] = cells[(i || cells.length) - 1]!;
  return cells;
};
const measured = features('pomiar').map((f) => rings(f.geometry)[0]!);
const [axis, left, right] = measured.map(offsets) as [Float64Array, Float64Array, Float64Array];
const control = offsets(rings(features('nitka')[0]!.geometry)[0]!);

const heights = Object.values(
  (await import(`../../src/render/scene/heights/${id}.ts`)) as Record<string, readonly number[]>,
)[0]!;
const base = Number(
  /"base":([\d.]+)/.exec(
    readFileSync(new URL(`../../src/render/scene/city/${id}.data.js`, import.meta.url), 'utf8'),
  )![1],
);

// zakręty według operatora: początek i koniec z podziału mapy, szczyt w miejscu największej krzywizny osi
const parts = features('nitka')[0]!.properties.zakrety as ReadonlyArray<readonly [string, number]>;
const osm = rings(features('nitka')[0]!.geometry)[0]!;
const span = (from: number, to: number): number[] => {
  const all: number[] = [];
  for (let s = Math.round(from); s <= Math.round(to < from ? to + length : to); s++) all.push(s % Math.round(length));
  return all;
};
const stats = (cells: Float64Array, other: Float64Array | null, where: readonly number[]) => {
  const d = where.map((s) => cells[s]! - (other ? other[s]! : 0));
  return {
    srednio: r(d.reduce((a, b) => a + Math.abs(b), 0) / d.length, 2),
    najwiecej: r(Math.max(...d.map(Math.abs)), 2),
  };
};
let node = 0;
const corners = parts.flatMap(([name, count]) => {
  const from = nearest(osm[node % (osm.length - 1)]!).s;
  node += count;
  const to = nearest(osm[node % (osm.length - 1)]!).s;
  if (!name || name.startsWith('Prosta')) return [];
  const where = span(from, to);
  const curve = (s: number): number => track.curvature[Math.round(s / ds) % n]!;
  const turn = where.reduce((a, s) => a + curve(s), 0);
  const apex = where.reduce((a, s) => (Math.abs(curve(s)) > Math.abs(curve(a)) ? s : a), where[0]!);
  return [
    {
      nazwa: name,
      od: Math.round(from),
      do: Math.round(to),
      szczyt: apex,
      srodek: where[Math.floor(where.length / 2)]!,
      strona: turn > 0 ? 1 : -1,
      kat: Math.round((Math.abs(turn) * 180) / Math.PI),
      promien: Math.round(1 / Math.abs(curve(apex))),
      gra: stats(axis, null, where),
      osm: stats(axis, control, where),
      szerokosc: r(where.reduce((a, s) => a + right[s]! - left[s]!, 0) / where.length, 2),
    },
  ];
});
const inCorner = (s: number): boolean => corners.some((c) => span(c.od, c.do).includes(s));
const straights: Array<{ od: number; do: number }> = [];
corners.forEach((c, i) => {
  const next = corners[(i + 1) % corners.length]!;
  const gap = (next.od - c.do + length) % length;
  if (gap > 40 && gap < length / 2) straights.push({ od: c.do, do: next.od });
});
const checks = straights.map((p) => {
  const where = span(p.od, p.do);
  const spots = [0.2, 0.5, 0.8].map((u) => where[Math.floor(where.length * u)]!);
  return {
    ...p,
    dlugosc: where.length,
    gra: stats(axis, null, where),
    osm: stats(axis, control, where),
    punkty: spots.map((s) => ({ s, gra: r(axis[s]!, 2), osm: r(axis[s]! - control[s]!, 2) })),
  };
});
const all = Array.from({ length: Math.round(length) }, (_, s) => s);

const half = track.halfWidth;
const ribbon = (from: number, to: number, a: number, b: number): string => {
  const one = along(from, to, () => a, 4);
  const two = along(from, to, () => b, 4).reverse();
  return `M${[...one, ...two].map(([x, z]) => `${r(x, 2)} ${r(z, 2)}`).join('L')}Z`;
};
const loop = (lateral: (s: number) => number): string => `${path([along(0, length - ds, lateral, 2.5)], false, 2)}Z`;
const inLane = (u: number, side: number): P => {
  const i = Math.min(lane.n - 1, Math.max(0, Math.round(u)));
  return [lane.x[i]! - lane.tz[i]! * side, lane.z[i]! + lane.tx[i]! * side];
};
const rect = (c: P, tx: number, tz: number, long: number, wide: number): string =>
  `M${(
    [
      [1, 1],
      [1, -1],
      [-1, -1],
      [-1, 1],
    ] as const
  )
    .map(([a, b]) => `${r(c[0] + tx * a * long - tz * b * wide, 2)} ${r(c[1] + tz * a * long + tx * b * wide, 2)}`)
    .join('L')}Z`;
const heading = (s: number): P => {
  const i = Math.round((((s % length) + length) % length) / ds) % n;
  return [track.tx[i]!, track.tz[i]!];
};
const drsEnds = new DrsSystem(track, 1, 'on').zones.map((z) => r(z.end));

const data = {
  nazwa: opis.nazwa,
  uklad: opis.konfiguracja,
  strona,
  dlugosc: r(length, 1),
  zmierzona: Number(strona.zmierzona_dlugosc_m),
  srodek: [lon0, lat0],
  k: [kx, ky],
  ramka: box.map((v) => r(v)),
  tor: {
    x: Array.from(track.x, (v) => r(v, 2)),
    z: Array.from(track.z, (v) => r(v, 2)),
    y: heights.map((v) => r(base + v / 100, 2)),
    ds,
    l: Array.from({ length: n }, (_, i) => r(left[Math.round(i * ds) % left.length]!, 2)),
    p: Array.from({ length: n }, (_, i) => r(right[Math.round(i * ds) % right.length]!, 2)),
  },
  szacowane: features('pomiar')[0]!.properties.szacowane_m,
  zakrety: corners,
  proste: checks,
  razem: { gra: stats(axis, null, all), osm: stats(axis, control, all) },
  polowa: half,
  sektory: track.sectorEnds.map((s) => r(s)),
  sektoryLinie: [
    [0, track.sectorEnds[0]],
    [track.sectorEnds[0], track.sectorEnds[1]],
    [track.sectorEnds[1], length],
  ].map(([a, b]) => path([along(a!, b!, () => 0, 4)], false)),
  drs: track.drs.map((z, i) => ({
    nazwa: z.name,
    pomiar: r(z.detection),
    start: r(z.activation),
    koniec: drsEnds[i],
    d: ribbon(z.activation, drsEnds[i]! < z.activation ? drsEnds[i]! + length : drsEnds[i]!, -half, half),
  })),
  pola: Array.from({ length: 10 }, (_, k) => {
    const s = length - GRID.first - GRID.spacing * k;
    const c = point(s, k % 2 ? GRID.lateral : -GRID.lateral);
    return { d: rect(c, ...heading(s), 2.6, 1.05), x: r(c[0]), z: r(c[1]) };
  }),
  stanowiska: lane.stalls.map((u) => {
    const i = Math.round(u);
    return rect(inLane(u, lane.garages * PIT.stall), lane.tx[i]!, lane.tz[i]!, 3.4, 1.5);
  }),
  alejaGra: path([Array.from({ length: Math.ceil(lane.n / 3) }, (_, k) => inLane(k * 3, 0))], false),
  alejaMetry: { wjazd: r(lane.entry), wyjazd: r(lane.exit), limit: lane.data.limitKmh, dlugosc: r(lane.length) },
  bandyGra: [-1, 1].map((side) => {
    const wall = track.walls[side > 0 ? 1 : 0];
    const open = track.open[side > 0 ? 1 : 0];
    const runs: P[][] = [[]];
    for (let i = 0; i < n; i++)
      if (open[i]) runs.push([]);
      else runs.at(-1)!.push(point(i * ds, side * (wall[i]! + 1.1)));
    return path(
      runs.filter((q) => q.length > 1),
      false,
    );
  }),
  start: along(0, 0.01, () => 0)
    .map(() => [point(0, -half), point(0, half)])[0]!
    .map((p) => p.map((v) => r(v, 2))),
  d: {
    asfaltGra: loop(() => -half) + loop(() => half),
    os: loop(() => 0),
    jazda: loop(lineAt),
    lewa: path([measured[1]!], true, 2),
    prawa: path([measured[2]!], true, 2),
    kontrolna: path([osm], true, 2),
    las: pick('teren', is('subtype', 'forest', 'shrub')),
    zabudowa: pick('uzytkowanie', is('subtype', 'residential', 'developed')),
    dzialki: pick('uzytkowanie', is('subtype', 'horticulture')),
    lotnisko: pick('urzadzenia', is('class', 'runway', 'taxiway'), false),
    woda: pick('woda', () => true),
    drogi: pick('drogi', is('class', 'secondary', 'tertiary', 'residential', 'unclassified'), false),
    drozki: pick('drogi', is('class', 'service', 'track'), false),
    budynki: pick('budynki', () => true),
    depo: pick('osm', (p) => p.area === 'yes' && p.highway === 'raceway' && p.id === strona.pole_depo, true, 2),
    karting: pick('osm', (p) => p.area === 'yes' && p.highway === 'raceway' && p.id !== strona.pole_depo, true, 2),
    lacznik: pick('osm', (p) => p.highway === 'raceway' && !p.area && !p.name, false, 2),
    kartOs: pick('osm', (p) => p.name === 'Tor kartingowy', false, 2),
    tarki: pick('osm', (p) => p.surface === 'concrete', true, 2),
    piach: pick('osm', is('natural', 'sand'), true, 2),
    bariery: pick('osm', is('barrier', 'guard_rail', 'wall'), false, 2),
    ploty: pick('osm', is('barrier', 'fence'), false, 2),
    waly: pick('osm', is('man_made', 'embankment'), false),
    wieze: pick('osm', is('man_made', 'tower')),
    wiadukt: pick('osm', is('man_made', 'bridge')),
  },
  zrodla: Object.entries(spis).map(([plik, v]) => ({
    plik,
    zrodlo: Array.isArray(v.zrodlo) ? `${v.zrodlo.length} kafli AWS Terrain Tiles albo Copernicus` : String(v.zrodlo),
    licencja: v.licencja,
  })),
  proste40: all.filter((s) => !inCorner(s)).length,
  gp: { okrazenia: info.laps, km: r((info.laps * info.length) / 1000, 3) },
};
const page = readFileSync(new URL('makieta.html', import.meta.url), 'utf8');
const json = JSON.stringify(data).replaceAll('<', '\\u003c');
writeFileSync(out, page.replace('/*DANE*/ null', () => json).replaceAll('{{NAZWA}}', opis.nazwa));
console.log(`${out}: ${(readFileSync(out).length / 1e6).toFixed(2)} MB`);

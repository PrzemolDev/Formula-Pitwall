/**
 * Przenosi aleję serwisową z danych torów (tory/<id>.json) na tor używany w grze i zapisuje src/sim/pit/data.ts.
 *
 * Dane i gra opisują ten sam tor, ale nitki różnią się o metr do pięciu, a jezdnia w grze bywa szersza. Dlatego każdy
 * punkt alei zapisujemy najpierw jako „droga wzdłuż toru i przesunięcie w bok”, a potem odkładamy od nitki z gry.
 *
 *   node --experimental-strip-types tools/aleje.ts <folder z plikami tory/*.json> [id...]
 *
 * Nowy tor ma swoją aleję w tory/<id>/aleja.json: punkty osi szybkiego pasa w układzie toru, co około 10 m.
 * Takie aleje dopisuje się bez ruszania pozostałych, a --sprawdz tylko porównuje je z plikiem w repozytorium:
 *
 *   npm run aleje -- <id...> [--sprawdz]
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scenePath } from '../src/render/scene/path.ts';
import { PIT_DATA, type PitData } from '../src/sim/pit/data.ts';
import { getTrack } from '../src/sim/track.ts';

interface Line {
  readonly x: ArrayLike<number>;
  readonly z: ArrayLike<number>;
}
interface Source extends Line {
  readonly polowaSzerokosci: number;
  readonly boksy: {
    readonly strona: 'prawa' | 'lewa';
    readonly garazePoStronieToru: boolean;
    readonly limitKmh: number;
    readonly nitka: ReadonlyArray<readonly [number, number, number]>;
    readonly dlugosc: number;
    readonly limitOd: number;
    readonly limitDo: number;
    readonly stanowiska: readonly number[];
    readonly linieWAlei: { readonly start: number };
  };
}

/** Najbliższe miejsce na pętli: numer odcinka, jego część i przesunięcie w bok (dodatnie w prawo). */
function nearest(line: Line, px: number, pz: number): { i: number; t: number; side: number } {
  const n = line.x.length;
  let best = { i: 0, t: 0, side: 0 };
  let least = Infinity;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const dx = line.x[j]! - line.x[i]!;
    const dz = line.z[j]! - line.z[i]!;
    const length = dx * dx + dz * dz || 1e-9;
    const t = Math.min(1, Math.max(0, ((px - line.x[i]!) * dx + (pz - line.z[i]!) * dz) / length));
    const ox = px - line.x[i]! - dx * t;
    const oz = pz - line.z[i]! - dz * t;
    const d = ox * ox + oz * oz;
    if (d >= least) continue;
    least = d;
    best = { i, t, side: (oz * dx - ox * dz) / Math.sqrt(length) };
  }
  return best;
}

const at = (line: Line, i: number, t: number): [number, number] => {
  const j = (i + 1) % line.x.length;
  return [line.x[i]! + (line.x[j]! - line.x[i]!) * t, line.z[i]! + (line.z[j]! - line.z[i]!) * t];
};
const round = (v: number, digits: number): number => Math.round(v * 10 ** digits) / 10 ** digits;

/** Stanowiska bliżej siebie niż tyle metrów rozkładamy równo na tym samym odcinku, bo auto musi mieć jak ruszyć. */
const TIGHT = 14;
function stallsOf(raw: readonly number[]): number[] {
  const gaps = raw.slice(1).map((v, i) => v - raw[i]!);
  if (Math.min(...gaps) >= TIGHT) return [...raw];
  const step = (raw.at(-1)! - raw[0]!) / (raw.length - 1);
  return raw.map((_, i) => round(raw[0]! + step * i, 1));
}

export function convert(id: string, source: Source) {
  const track = getTrack(id);
  const { boksy } = source;
  const side = boksy.strona === 'prawa' ? 1 : -1;
  const wider = track.halfWidth - source.polowaSzerokosci;
  const points = boksy.nitka.map(([x, z, y]) => {
    const from = nearest(source, x, z);
    const centre = at(source, from.i, from.t);
    const to = nearest(track, ...centre);
    const [cx, cz] = at(track, to.i, to.t);
    const j = (to.i + 1) % track.n;
    const tx = track.tx[to.i]! + (track.tx[j]! - track.tx[to.i]!) * to.t;
    const tz = track.tz[to.i]! + (track.tz[j]! - track.tz[to.i]!) * to.t;
    const lateral = from.side + side * wider;
    return [cx - tz * lateral, cz + tx * lateral, y] as const;
  });
  // różnice kształtu nitek dają drobne fale, więc punkty wygładzamy na kilkunastu metrach
  const R = 5;
  const smooth = points.map((p, i) => {
    const r = Math.min(R, i, points.length - 1 - i);
    const part = points.slice(i - r, i + r + 1);
    return [0, 1].map((c) => part.reduce((sum, q) => sum + q[c]!, 0) / part.length).concat(p[2]!);
  });
  return {
    side,
    garages: boksy.garazePoStronieToru ? -side : side,
    limitKmh: boksy.limitKmh,
    limitFrom: boksy.limitOd,
    limitTo: boksy.limitDo,
    line: boksy.linieWAlei.start,
    length: boksy.dlugosc,
    stalls: stallsOf(boksy.stanowiska),
    points: smooth.map(([x, z, y]) => [round(x!, 2), round(z!, 2), round(y!, 2)]),
  };
}

/** Aleja opisana przez autora w tory/<id>/aleja.json, już w układzie toru z gry. */
interface Described {
  readonly strona: 'prawa' | 'lewa';
  readonly garazePoStronieToru: boolean;
  readonly limitKmh: number;
  readonly limitOd: number;
  readonly limitDo: number;
  readonly start: number;
  readonly stanowiska: readonly number[];
  readonly punkty: ReadonlyArray<readonly [number, number]>;
}
const described = (id: string): URL => new URL(`../tory/${id}/aleja.json`, import.meta.url);

/** Gładka krzywa przez punkty autora, w równych odstępach co około 2,5 m, z wysokością jezdni obok. */
export function draw(id: string, source: Described): PitData {
  const P = source.punkty;
  const point = (i: number): readonly [number, number] => P[Math.min(P.length - 1, Math.max(0, i))]!;
  const dense: Array<[number, number]> = [];
  for (let i = 0; i < P.length - 1; i++) {
    const [a, b, c, d] = [point(i - 1), point(i), point(i + 1), point(i + 2)];
    for (let k = 0; k < 20; k++) {
      const u = k / 20;
      const axis = (m: 0 | 1): number =>
        0.5 *
        (2 * b[m] +
          (c[m] - a[m]) * u +
          (2 * a[m] - 5 * b[m] + 4 * c[m] - d[m]) * u * u +
          (3 * b[m] - a[m] - 3 * c[m] + d[m]) * u * u * u);
      dense.push([axis(0), axis(1)]);
    }
  }
  dense.push([...P.at(-1)!]);
  const walk = [0];
  for (let i = 1; i < dense.length; i++)
    walk.push(walk[i - 1]! + Math.hypot(dense[i]![0] - dense[i - 1]![0], dense[i]![1] - dense[i - 1]![1]));
  const length = walk.at(-1)!;
  const count = Math.round(length / 2.5);
  const { X, Y, Z } = scenePath(getTrack(id));
  const track: Line = { x: X, z: Z };
  const points: Array<readonly [number, number, number]> = [];
  for (let i = 0, k = 0; i <= count; i++) {
    const s = (i / count) * length;
    while (k < dense.length - 2 && walk[k + 1]! < s) k++;
    const t = (s - walk[k]!) / (walk[k + 1]! - walk[k]!);
    const [a, b] = [dense[k]!, dense[k + 1]!];
    const [x, z] = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    const near = nearest(track, x, z);
    points.push([round(x, 2), round(z, 2), round(Y[near.i]!, 2)]);
  }
  const side = source.strona === 'prawa' ? 1 : -1;
  return {
    side,
    garages: source.garazePoStronieToru ? (-side as -1 | 1) : side,
    limitKmh: source.limitKmh,
    limitFrom: source.limitOd,
    limitTo: source.limitDo,
    line: source.start,
    length: round(length, 1),
    stalls: stallsOf(source.stanowiska),
    points,
  };
}

if (process.argv[1]?.endsWith('aleje.ts')) {
  const check = process.argv.includes('--sprawdz');
  const [first, ...rest] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
  if (!first) throw new Error('Podaj tor z plikiem tory/<id>/aleja.json albo folder z plikami torów.');
  const all: Record<string, PitData | ReturnType<typeof convert>> = existsSync(described(first))
    ? {
        ...PIT_DATA,
        ...Object.fromEntries(
          [first, ...rest].map((id) => [id, draw(id, JSON.parse(readFileSync(described(id), 'utf8')) as Described)]),
        ),
      }
    : Object.fromEntries(
        (rest.length ? rest : ['monza', 'monaco', 'spielberg']).map((id) => [
          id,
          convert(id, JSON.parse(readFileSync(join(first, `${id}.json`), 'utf8')) as Source),
        ]),
      );
  const body = Object.entries(all)
    .map(([id, { points, stalls, ...rest }]) => {
      const fields = Object.entries(rest).map(([k, v]) => `    ${k}: ${v},`);
      const rows: string[] = [];
      for (let i = 0; i < points.length; i += 6)
        rows.push(
          `      ${points
            .slice(i, i + 6)
            .map((p) => `[${p.join(', ')}]`)
            .join(', ')},`,
        );
      return `  ${id}: {\n${fields.join('\n')}\n    stalls: [${stalls.join(', ')}],\n    // prettier-ignore\n    points: [\n${rows.join('\n')}\n    ],\n  },`;
    })
    .join('\n');
  const file = new URL('../src/sim/pit/data.ts', import.meta.url);
  const text = `/**
 * Aleje serwisowe w układzie toru z gry. Plik powstaje z danych torów skryptem tools/aleje.ts, nie edytuj go ręcznie.
 * Położenie według mapy toru FIA, nitka i wysokości: © autorzy OpenStreetMap (ODbL), AWS Terrain Tiles, Copernicus.
 */
export interface PitData {
  /** Strona toru, po której leży aleja: 1 = prawa, -1 = lewa. */
  readonly side: -1 | 1;
  /** Strona alei, po której stoją garaże: w Monako dzielą aleję od prostej startowej, więc jest odwrotna. */
  readonly garages: -1 | 1;
  readonly limitKmh: number;
  /** Metry od początku alei: ogranicznik, przedłużenie linii mety i stanowiska. */
  readonly limitFrom: number;
  readonly limitTo: number;
  readonly line: number;
  readonly length: number;
  readonly stalls: readonly number[];
  /** Oś szybkiego pasa w równych odstępach: x, z i wysokość (m). */
  readonly points: ReadonlyArray<readonly [number, number, number]>;
}

export const PIT_DATA: Readonly<Record<string, PitData>> = {
${body}
};
`;
  if (!check) writeFileSync(file, text);
  else if (readFileSync(file, 'utf8') !== text) {
    console.error('Aleja w src/sim/pit/data.ts różni się od opisu w tory/. Uruchom npm run aleje bez --sprawdz.');
    process.exitCode = 1;
  } else console.log('Aleja zgodna z opisem.');
}

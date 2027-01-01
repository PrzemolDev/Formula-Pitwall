/**
 * Podłoże toru z generatora narysowane z linii mapy: trawniki, place, ulice z chodnikami i obrysy domów. Zastępuje
 * zdjęcie lotnicze, którego nie trzymamy w repozytorium. Trzy płótna mają to samo znaczenie co obrazy zwykłych torów.
 */
import type { TrackWorld } from './pack.ts';

type Box = readonly [number, number, number, number];
const AREAS: Readonly<Record<string, string>> = {
  ...{ zabudowa: '#a1a586', zielen: '#7f9a56', las: '#5f7a45', plac: '#bfb6a5', parking: '#939395' },
  ...{ kolej: '#8f887d', woda: '#55747c' },
};
const ORDER = ['zabudowa', 'zielen', 'las', 'plac', 'parking', 'kolej', 'woda'];
const ROADS: Readonly<Record<string, readonly [road: string, edge: number]>> = {
  ...{ glowna: ['#7d7d80', 3.2], zbiorcza: ['#7f7f82', 3], lokalna: ['#828285', 2.6], osiedlowa: ['#88888a', 2.2] },
  ...{ wewnetrzna: ['#949495', 0], deptak: ['#c4b59c', 0], chodnik: ['#bab5a9', 0], schody: ['#aaa498', 0] },
  kolej: ['#7a736a', 0],
};
const PAVEMENT = '#b7b2a7';
/** Barwy kawałków ronda. */
export const ROUNDABOUT: Readonly<Record<string, string>> = {
  ...{
    trawa: '#515f38',
    krzewy: '#465634',
    zarosla: '#3f4d2e',
    zywoplot: '#40582d',
    kwiaty: '#8a8a3c',
    zwir: '#a79c8c',
  },
  ...{ zwirKepy: '#b0a695', cegla: '#a8674f', kamien: '#c4bdae', kostka: '#a8a49b', asfaltCiemny: '#68676a' },
};

function painter(
  size: number,
  [x0, z0, x1, z1]: Box,
  base: string,
): { x: CanvasRenderingContext2D; path: (r: readonly number[]) => void; k: number; c: HTMLCanvasElement } {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d')!;
  x.fillStyle = base;
  x.fillRect(0, 0, size, size);
  const k = size / (x1 - x0);
  void z1;
  // zapis w decymetrach: pierwszy punkt, potem przyrosty
  const path = (r: readonly number[]): void => {
    let [a, b] = [0, 0];
    x.beginPath();
    for (let i = 0; i < r.length; i += 2) {
      a += r[i]!;
      b += r[i + 1]!;
      x.lineTo((a / 10 - x0) * k, (b / 10 - z0) * k);
    }
  };
  x.lineJoin = x.lineCap = 'round';
  return { x, path, k, c };
}

/** Barwy nawierzchni w kolejności z pomiaru: trawa, trawa sucha, asfalt, asfalt jasny, bruk, kostka czerwona, ziemia. */
const SURFACES = [
  [118, 142, 78],
  [148, 150, 104],
  [122, 122, 125],
  [143, 142, 140],
  [172, 168, 158],
  [160, 119, 106],
  [150, 133, 109],
] as const;
/** Trawa, sucha trawa i ziemia: na brukowanym placu to korony drzew i ich cień. */
const PAVED_OVER: ReadonlySet<number> = new Set([0, 1, 6]);
/** Zmierzona nawierzchnia w punkcie: numer z SURFACES albo null poza pomiarem. */
export type SurfaceKind = (x: number, z: number) => number | null;
/** Zmierzone nawierzchnie, oczko 1 m. Bez nich same trawniki, oczko 2 m. */
async function lawns(w: TrackWorld): Promise<{ image: HTMLCanvasElement; kind: SurfaceKind } | null> {
  const s = w.podloze.nawierzchnia;
  const t = s ?? w.podloze.trawa;
  if (!t) return null;
  const packed = Uint8Array.from(atob(t.dane), (q) => q.charCodeAt(0));
  const stream = new Blob([packed]).stream().pipeThrough(new DecompressionStream('gzip'));
  const bits = new Uint8Array(await new Response(stream).arrayBuffer());
  const c = document.createElement('canvas');
  c.width = t.w;
  c.height = t.h;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  const [[ex, ez], [sx, sz]] = [t.wschod, t.poludnie];
  const det = ex * sz - ez * sx;
  // korona drzewa na brukowanym placu wygląda z góry jak trawnik: zieleń zostaje tam tylko tam, gdzie zna ją mapa
  if (s) {
    for (const [name, color] of [
      ['plac', '#fff'],
      ['zielen', '#000'],
    ] as const)
      for (const [kind, r] of w.podloze.obszary) {
        if (kind !== name) continue;
        let [a, b] = [-t.rog[0] * 10, -t.rog[1] * 10];
        x.beginPath();
        for (let i = 0; i < r.length; i += 2) {
          a += r[i]!;
          b += r[i + 1]!;
          x.lineTo((a * sz - b * sx) / det / 10, (ex * b - ez * a) / det / 10);
        }
        x.fillStyle = color;
        x.fill();
      }
    const paved = x.getImageData(0, 0, t.w, t.h).data;
    for (let i = 0; i < t.w * t.h; i++) {
      const move = i & 1 ? 0 : 4;
      if (paved[i * 4]! > 128 && PAVED_OVER.has((bits[i >> 1]! >> move) & 15))
        bits[i >> 1] = (bits[i >> 1]! & ~(15 << move)) | (4 << move);
    }
  }
  const image = x.createImageData(t.w, t.h);
  for (let i = 0; i < t.w * t.h; i++) {
    if (s) image.data.set([...SURFACES[(bits[i >> 1]! >> (i & 1 ? 0 : 4)) & 15]!, 255], i * 4);
    else {
      const green = (bits[i >> 3]! >> (7 - (i & 7))) & 1;
      image.data.set(green ? [127, 150, 84, 255] : [168, 163, 151, 255], i * 4);
    }
  }
  x.putImageData(image, 0, 0);
  const kind: SurfaceKind = (px, pz) => {
    const [dx, dz] = [px - t.rog[0], pz - t.rog[1]];
    const [a, b] = [Math.floor((dx * sz - dz * sx) / det), Math.floor((ex * dz - ez * dx) / det)];
    if (!s || a < 0 || b < 0 || a >= t.w || b >= t.h) return null;
    const i = b * t.w + a;
    return (bits[i >> 1]! >> (i & 1 ? 0 : 4)) & 15;
  };
  return { image: c, kind };
}

type Pattern = NonNullable<NonNullable<TrackWorld['podloze']['posadzki']>[number][2]>;
/** Wzór posadzki w granicach wyciętego placu: kręgi, kratka ramek albo linie od środka. */
function paving(
  x: CanvasRenderingContext2D,
  [kind, px, pz, turn, step, line, size, color]: Pattern,
  k: number,
  box: Box,
): void {
  x.translate((px - box[0]) * k, (pz - box[1]) * k);
  x.rotate(turn);
  x.scale(k, k);
  x.strokeStyle = color;
  x.lineWidth = line;
  x.lineJoin = 'miter';
  const far = 90;
  x.beginPath();
  if (kind === 'kregi')
    for (let r = step / 2; r <= size; r += step) {
      x.moveTo(r, 0);
      x.arc(0, 0, r, 0, Math.PI * 2);
    }
  else if (kind === 'kratka')
    for (let a = -Math.ceil(far / step); a * step <= far; a++)
      for (let b = -Math.ceil(far / step); b * step <= far; b++) {
        const inner = size - line;
        x.rect(a * step - inner / 2, b * step - inner / 2, inner, inner);
      }
  else {
    const count = Math.round((Math.PI * 2 * size) / step);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      x.moveTo(Math.cos(a) * 2, Math.sin(a) * 2);
      x.lineTo(Math.cos(a) * size * 3, Math.sin(a) * size * 3);
    }
  }
  x.stroke();
}

function picture(w: TrackWorld, size: number, box: Box, grass: HTMLCanvasElement | null): HTMLCanvasElement {
  const { x, path, k, c } = painter(size, box, '#97a074');
  const t = w.podloze.nawierzchnia ?? w.podloze.trawa;
  if (grass && t) {
    x.save();
    x.setTransform(
      ...[t.wschod[0] * k, t.wschod[1] * k, t.poludnie[0] * k, t.poludnie[1] * k],
      ...([(t.rog[0] - box[0]) * k, (t.rog[1] - box[1]) * k] as const),
    );
    x.drawImage(grass, 0, 0);
    x.restore();
  }
  // pomiar pokazuje trawę i bruk dokładniej niż obszary z mapy
  const order = grass ? ['parking', 'kolej', 'woda'] : ORDER;
  for (const name of order)
    for (const [kind, r] of w.podloze.obszary)
      if (kind === name) {
        path(r);
        x.fillStyle = AREAS[name]!;
        x.fill();
      }
  const roads = [...w.podloze.drogi].sort((a, b) => a[1] - b[1]);
  for (const edge of [true, false])
    for (const [kind, width, r] of roads) {
      const [color, side] = ROADS[kind] ?? ROADS['lokalna']!;
      if (edge && !side) continue;
      path(r);
      x.strokeStyle = edge ? PAVEMENT : color;
      x.lineWidth = Math.max(1, (width + (edge ? side * 2 : 0)) * k);
      x.stroke();
    }
  for (const r of w.ulice.ronda) {
    path(r.jezdnia);
    x.fillStyle = '#7d7d80';
    x.fill();
    for (const [kind, line] of [...r.wysepki, ['trawa', r.wyspa] as const, ...r.wnetrze]) {
      if (kind === 'linie') continue;
      path(line);
      x.fillStyle = ROUNDABOUT[kind] ?? '#a9a59c';
      x.fill();
    }
  }
  for (const [color, ring, pattern] of w.podloze.posadzki ?? []) {
    path(ring);
    x.fillStyle = color;
    x.fill();
    if (!pattern) continue;
    x.save();
    x.clip();
    paving(x, pattern, k, box);
    x.restore();
  }
  if (w.podloze.plac) {
    path(w.podloze.plac);
    x.fillStyle = '#8b8b8e';
    x.fill();
  }
  // pod domami zostaje bruk: widać go, gdy dom rozstępuje się przed kamerą
  for (const b of w.b) {
    path(b[3]);
    x.fillStyle = '#9b968c';
    x.fill();
  }
  return c;
}

/** Maska: czerwony woda, zielony światła ulic w nocy, niebieski korony drzew. */
function mask(w: TrackWorld, size: number, box: Box): HTMLCanvasElement {
  const { x, path, k, c } = painter(size, box, '#000');
  x.globalCompositeOperation = 'lighter';
  for (const [kind, r] of w.podloze.obszary) {
    const color = kind === 'las' ? '#00a' : kind === 'woda' ? '#f00' : null;
    if (!color) continue;
    path(r);
    x.fillStyle = color;
    x.fill();
  }
  for (const [kind, width, r] of w.podloze.drogi) {
    const strong =
      kind === 'glowna' || kind === 'zbiorcza'
        ? '#005000'
        : kind === 'lokalna' || kind === 'deptak'
          ? '#003800'
          : kind === 'osiedlowa'
            ? '#002600'
            : null;
    if (!strong) continue;
    path(r);
    x.strokeStyle = strong;
    x.lineWidth = Math.max(1, (width + 5) * k);
    x.stroke();
  }
  return c;
}

export async function groundPictures(
  w: TrackWorld,
): Promise<Record<'gi' | 'go' | 'ma', HTMLCanvasElement> & { kind: SurfaceKind }> {
  const measured = await lawns(w);
  const grass = measured?.image ?? null;
  return {
    gi: picture(w, 4096, w.ib, grass),
    go: picture(w, 1024, w.ob, grass),
    ma: mask(w, 1024, w.ob),
    kind: measured?.kind ?? (() => null),
  };
}

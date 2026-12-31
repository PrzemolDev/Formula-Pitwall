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

function picture(w: TrackWorld, size: number, box: Box): HTMLCanvasElement {
  const { x, path, k, c } = painter(size, box, '#97a074');
  for (const name of ORDER)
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

export const groundPictures = (w: TrackWorld): Record<'gi' | 'go' | 'ma', HTMLCanvasElement> => ({
  gi: picture(w, 4096, w.ib),
  go: picture(w, 1024, w.ob),
  ma: mask(w, 1024, w.ob),
});

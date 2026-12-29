/**
 * Sztuczna pętla do testów otoczenia: tor, którego program nigdy nie widział, bez ręcznego planu i bez miejsca w menu.
 * Ma to, na czym najłatwiej się pomylić: nawrót z dwiema nitkami 34 m od siebie, wzniesienie i hamowanie tuż za metą,
 * więc tablice przed nim stoją jeszcze przed linią mety.
 */
import type { ScenePath } from '../src/render/scene/path.ts';
import { buildTrack, type Track, type TrackSource } from '../src/sim/track.ts';

/** Kolejne odcinki: prosta w metrach albo łuk, czyli kąt w stopniach (dodatni w prawo), promień i nazwa zakrętu. */
type Piece = readonly [metres: number] | readonly [angle: number, radius: number, name: string];
const PIECES: readonly Piece[] = [
  [90],
  [90, 22, 'Za metą'],
  [420],
  [90, 60, 'Szeroki łuk'],
  [150],
  [90, 24, 'Pod górę'],
  [330],
  [-180, 17, 'Nawrót'],
  [330],
  [90, 30, 'Żwirowy'],
  [200],
  [90, 40, 'Długi'],
  [418],
  [90, 50, 'Ostatni'],
  [376],
];
const STEP = 2;

function source(id: string, drs: TrackSource['drs']): TrackSource {
  const [x, z]: [number[], number[]] = [[], []];
  const corners: Array<TrackSource['corners'][number]> = [];
  let [px, pz, heading, s] = [0, 0, 0, 0];
  for (const [size, radius, name] of PIECES) {
    const length = radius ? (Math.abs(size) * Math.PI * radius) / 180 : size;
    const turn = radius ? (Math.sign(size) * length) / radius : 0;
    if (name) corners.push({ name, turns: size > 0 ? 'R' : 'L', from: s - 10, to: s + length + 10 });
    const n = Math.round(length / STEP);
    for (let k = 0; k < n; k++) {
      x.push(px);
      z.push(pz);
      const h = heading + (turn * (k + 0.5)) / n;
      px += (Math.cos(h) * length) / n;
      pz += (Math.sin(h) * length) / n;
    }
    heading += turn;
    s += length;
  }
  return {
    ...{ id, name: 'Sztuczna pętla', line: { x, z }, corners, drs, smoothing: 8, officialLength: s, halfWidth: 6 },
    ...{ sectorEnds: [s * 0.3, s * 0.68], asphalt: { wear: 1, heat: 1 }, recovery: 0.6 },
  };
}

/** Tor bez planu, band i alei: tak wygląda nowy tor w pierwszym dniu pracy. */
export const loop = ({ drs = true } = {}): Track =>
  buildTrack(
    source(
      drs ? 'petla-testowa' : 'petla-bez-drs',
      drs ? [{ name: 'prosta startowa', detection: [null, -340], activation: [null, -250] }] : [],
    ),
  );

/** Wzniesienie: 24 m różnicy na okrążeniu, najstromiej na długiej prostej. */
export function hill(path: ScenePath): void {
  path.Y.forEach((_, i) => (path.Y[i] = 12 - 12 * Math.cos((2 * Math.PI * i) / path.N)));
}

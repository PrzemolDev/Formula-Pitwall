/**
 * Dane do karty toru w dokumentacji (tools/tory/karta.py): profil, zakręty i liczby prosto z gry.
 *   node --experimental-strip-types tools/tory/karta.ts <tor> > karta.json
 */
import { readFileSync } from 'node:fs';
import { getTrack, trackInfo } from '../../src/sim/track.ts';
import { pitLane } from '../../src/sim/pit/lane.ts';

const id = process.argv[2] ?? '';
const info = trackInfo(id);
if (info.id !== id) throw new Error(`Nieznany tor: ${id}`);
const track = getTrack(id);
const heights = Object.values(
  (await import(`../../src/render/scene/heights/${id}.ts`)) as Record<string, readonly number[]>,
)[0]!;
const report = JSON.parse(readFileSync(new URL(`../../tory/${id}/raport.json`, import.meta.url), 'utf8')) as {
  wysokosci: { roznica_wysokosci_m: number; najwieksze_nachylenie_proc: number };
};
const lane = pitLane(track)!;
const n = heights.length;
// 22, 23 i 24 okrążenia, ale 12, 13 i 14 okrążeń
const lapsWord = (v: number): string =>
  `${v} ${v % 10 >= 2 && v % 10 <= 4 && Math.floor(v / 10) % 10 !== 1 ? 'okrążenia' : 'okrążeń'}`;
const pl = (x: number, digits = 0): string => x.toFixed(digits).replace('.', ',');
// tor z własnym pomiarem podaje autora nitki w tor.json, a pozostałe mają ją z f1-circuits
const autor = JSON.parse(readFileSync(new URL(`../../tory/${id}/tor.json`, import.meta.url), 'utf8')).linia?.autor;
const nitka = autor ?? 'f1-circuits, Tomislav Bacinger (MIT)';
const wysokosci = autor ? 'numeryczny model terenu GUGiK i AWS Terrain Tiles' : 'Copernicus i AWS Terrain Tiles';
console.log(
  JSON.stringify({
    nazwa: info.name,
    s: Array.from({ length: n + 1 }, (_, i) => (i * track.length) / n),
    y: Array.from({ length: n + 1 }, (_, i) => heights[i % n]! / 100),
    zakrety: track.corners.map((c) => ({ nazwa: c.name, s: c.s })),
    liczby: [
      ['Długość nitki w grze i oficjalna', `${pl(track.length)} m i ${info.length} m`],
      ['Grand Prix', lapsWord(info.laps)],
      ['Różnica wysokości', `${pl(report.wysokosci.roznica_wysokosci_m, 1)} m`],
      ['Największe nachylenie', `${pl(report.wysokosci.najwieksze_nachylenie_proc, 1)}%`],
      ['Końce sektorów', track.sectorEnds.map((s) => `${pl(s)} m`).join(' i ')],
      ['Szerokość jezdni', `${pl(track.halfWidth * 2, 1)} m`],
      [
        'Aleja serwisowa',
        `${pl(lane.n - 1)} m, wjazd ${pl(((lane.s[0]! % track.length) + track.length) % track.length)} m, wyjazd ${pl(lane.s.at(-1)!)} m`,
      ],
      ['Strefy DRS', track.drs.map((z) => z.name).join(', ')],
    ],
    zrodla: `Nitka: ${nitka}. Mapa: © OpenStreetMap contributors, Overture Maps Foundation (ODbL). Wysokości: ${wysokosci}. Obraz: Copernicus Sentinel-2.`,
  }),
);

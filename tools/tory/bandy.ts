/**
 * Prawdziwe bariery toru: z linii barier w tory/<tor>/zrodla/osm.geojson robi odległości od osi, z których korzysta
 * src/render/scene/verge.ts. Tor bez takiego pliku ma bandy z samego kształtu nitki.
 *
 *   npm run tor -- bandy <tor> [--sprawdz]
 *
 * Bariera dalej niż 44 m od osi to już ogrodzenie okolicy, więc jej nie liczymy. W miejscu bez bariery zostaje zero.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { getTrack } from '../../src/sim/track.ts';

type P = readonly [number, number];
const [id = '', mode] = process.argv.slice(2);
const read = (name: string) => JSON.parse(readFileSync(new URL(`../../tory/${id}/${name}`, import.meta.url), 'utf8'));
const track = getTrack(id);
/** Co ile metrów zapisujemy odległość i jak daleko szukamy bariery (m). */
const STEP = 5;
const FAR = 44;

// metry na stopień na elipsoidzie WGS84, tak samo jak w tools/tory/wspolne.py
const [lon0, lat0] = read('tor.json').uklad.srodek as P;
const phi = (lat0 * Math.PI) / 180;
const e2 = 0.00669437999014;
const w = Math.sqrt(1 - e2 * Math.sin(phi) ** 2);
const kx = ((6378137 * Math.cos(phi)) / w) * (Math.PI / 180);
const ky = ((6378137 * (1 - e2)) / w ** 3) * (Math.PI / 180);
const walls: Array<readonly [P, P]> = [];
for (const { properties, geometry } of read('zrodla/osm.geojson').features) {
  if (!['guard_rail', 'wall'].includes(properties.barrier) || geometry.type !== 'LineString') continue;
  const line = (geometry.coordinates as P[]).map(([lon, lat]): P => [(lon - lon0) * kx, -(lat - lat0) * ky]);
  line.slice(1).forEach((b, i) => walls.push([line[i]!, b]));
}

/** Pierwsza bariera na prostej poprowadzonej w bok od osi toru. */
const nearest = (i: number, side: number): number => {
  const [nx, nz] = [-track.tz[i]! * side, track.tx[i]! * side];
  let least = Infinity;
  for (const [a, b] of walls) {
    const [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const [ex, ez] = [a[0] - track.x[i]!, a[1] - track.z[i]!];
    const det = nx * dz - nz * dx;
    if (Math.abs(det) < 1e-9) continue;
    const away = (ex * dz - ez * dx) / det;
    const part = (ex * nz - ez * nx) / det;
    if (away > track.halfWidth && away < least && part >= 0 && part <= 1) least = away;
  }
  return least;
};
const count = Math.round(track.length / STEP);
const sides = [-1, 1].map((side) =>
  Array.from({ length: count }, (_, k) => {
    const d = nearest(Math.round((k * track.length) / count / track.ds) % track.n, side);
    return d <= FAR ? Math.round(d * 10) : 0;
  }),
);
const file = new URL(`../../src/render/scene/rails/${id}.ts`, import.meta.url);
const text = `// Zbudowane z tory/${id} przez: npm run tor -- bandy ${id}. Nie poprawiaj ręcznie.
/** Bariery z mapy: decymetry od osi toru co ${STEP} m od linii startu, z lewej i z prawej. Zero: bariery tam nie ma. */
// prettier-ignore
export const ${id.toUpperCase()}_RAILS: readonly [readonly number[], readonly number[]] = [
${sides.map((s) => `  [${s.join(', ')}],`).join('\n')}
];
`;
const share = sides.map((s) => `${Math.round((100 * s.filter(Boolean).length) / count)}%`);
if (mode === '--sprawdz') {
  const same = existsSync(file) && readFileSync(file, 'utf8') === text;
  console.log(same ? `${id}: bariery zgodne ze źródłem` : `${id}: bariery w grze różnią się od źródła`);
  process.exitCode = same ? 0 : 1;
} else {
  writeFileSync(file, text);
  console.log(`${id}: bariery z mapy przy ${share[0]} toru z lewej i ${share[1]} z prawej`);
}

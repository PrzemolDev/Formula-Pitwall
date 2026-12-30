/**
 * Podaje programom z tools/tory to, co gra już wie o torze: nitkę, bandy, aleję i zakręty, w metrach gry.
 *
 *   node --experimental-strip-types tools/tory/linia.ts <tor>
 *
 * Otoczenie dopasowuje się do tych liczb, a nie odwrotnie, więc budowanie toru nie może zmienić wyścigu.
 */
import { pitLane } from '../../src/sim/pit/lane.ts';
import { getTrack } from '../../src/sim/track.ts';
import { openVerge } from '../../src/render/scene/verge.ts';
import { scenePath } from '../../src/render/scene/path.ts';

const id = process.argv[2] ?? '';
const track = getTrack(id);
const path = scenePath(track);
const { BD, standing } = openVerge(path);
const lane = pitLane(track);
const cm = (a: ArrayLike<number>): number[] => Array.from(a, (v) => Math.round(v * 100) / 100);

console.log(
  JSON.stringify({
    id,
    n: track.n,
    ds: track.ds,
    length: track.length,
    half: track.halfWidth,
    x: Array.from(track.x),
    z: Array.from(track.z),
    tx: Array.from(track.tx),
    tz: Array.from(track.tz),
    // banda: odległość od osi z lewej i z prawej oraz miejsca, w których naprawdę stoi
    band: BD.map(cm),
    standing: ([-1, 1] as const).map((side) => Array.from(BD[0], (_, i) => (standing(i, side) ? 1 : 0))),
    reach: path.EXT.map(cm),
    corners: track.corners.map((c) => ({ name: c.name, s: c.s })),
    pit: lane && {
      from: path.cfg.pitIn,
      to: path.cfg.pitOut,
      s: cm(lane.s),
      lateral: cm(lane.lateral),
      stalls: lane.stalls.map((u) => cm([lane.s[Math.round(u)]!])[0]),
    },
  }),
);

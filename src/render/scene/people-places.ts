/**
 * Gdzie na torze są ludzie: trybuny, sędziowie, flagi, fotografowie, operatorzy kamer i obsługa boksów. Jeden spis dla
 * każdego toru, ze stałymi nazwami, bez grafiki. Położenia biorą się z tych samych danych, z których rysuje się otoczenie,
 * więc trzeba je czytać dopiero po jego zbudowaniu.
 */
import { pitLane } from '../../sim/pit/lane.ts';
import { PIT } from '../../sim/pit/params.ts';
import type { Track } from '../../sim/track.ts';
import { mod } from '../../sim/track.ts';
import { crewScene } from '../pit/moves.ts';
import { inLane } from '../pit/where.ts';
import { Ground } from '../trackside/ground.ts';
import { objectsOf } from '../trackside/objects.ts';
import { crewSpots } from '../trackside/props.ts';
import type { ScenePath } from './path.ts';

export type PeopleKind = 'trybuna' | 'posterunek' | 'flaga' | 'fotograf' | 'kamera' | 'ekipa' | 'obsluga';

export interface PeoplePlace {
  readonly id: string;
  readonly kind: PeopleKind;
  /** Metry od linii startu i strona toru (1 = prawa). */
  readonly s: number;
  readonly side: -1 | 1;
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Kierunek patrzenia: kąt od osi x w stronę osi z (rad). */
  readonly yaw: number;
}

const ROLES = {
  gun: 'klucz',
  off: 'zdejmuje',
  on: 'zaklada',
  front: 'podnosnik-przod',
  rear: 'podnosnik-tyl',
  steady: 'trzyma',
  control: 'kontroler',
  newNose: 'nowy-przod',
  oldNose: 'stary-przod',
} as const;

export function peoplePlaces(track: Track, path: ScenePath): PeoplePlace[] {
  const lane = pitLane(track);
  const ground = new Ground(path, track, lane);
  const out: PeoplePlace[] = [];
  for (const { id, side, s, rows, face } of path.stands ?? []) {
    const n = rows.length * 2;
    const middle = ([0, 1, 2] as const).map((i) => rows.reduce((sum, r) => sum + r.a[i] + r.b[i], 0) / n);
    const at = mod(s[0] + mod(s[1] - s[0], track.length) / 2, track.length);
    const [x, y, z] = middle as [number, number, number];
    out.push({ id, kind: 'trybuna', side, s: at, x, y, z, yaw: Math.atan2(face[1], face[0]) });
  }
  const { city } = path.cfg;
  for (const place of objectsOf(track, { lane }).objects) {
    const { id, kind, s, side, away, up = 0, text } = place;
    const wall = ground.barrier(s, side);
    // sędzia, fotograf i operator patrzą na nadjeżdżające auta, tak jak ich postacie i sprzęt przy torze
    const put = (id: string, kind: PeopleKind, lateral: number, lift: number, back = 0): void => {
      const p = ground.at(s - back, lateral, up + lift);
      out.push({ id, kind, s, side, x: p.x, y: p.y, z: p.z, yaw: Math.atan2(-p.tz, -p.tx) });
    };
    if (kind === 'posterunek') {
      const base = side * (away ?? wall + (city ? 1.9 : 2.7));
      put(id, 'posterunek', base, 0.35);
      put(`flaga-${text}`, 'flaga', base - side * 1.05, 0.35, 1.5);
    } else if (kind === 'fotograf') put(id, 'fotograf', side * (wall + 1.1), 0.4);
    else if (kind === 'woz')
      crewSpots(ground, place).forEach(({ origin: [x, y, z], f }, i) => {
        out.push({ id: `ekipa-${id}-${i + 1}`, kind: 'ekipa', s, side, x, y, z, yaw: Math.atan2(-f[2], -f[0]) });
      });
    else if (kind === 'kamera') put(id, 'kamera', side * (away ?? wall + (city ? 1.8 : 2.6)), city ? 2.2 : 4.6);
  }
  if (lane) {
    const side = lane.garages as -1 | 1;
    const { figures } = crewScene({
      ...{ toStall: 0, runFrom: 1, runTo: 0, side, garage: PIT.garages - PIT.stall, stop: null, step: 0 },
      ...{ old: 'M', fresh: 'M' },
    });
    lane.stalls.forEach((u, stall) => {
      const count = new Map<string, number>();
      for (const { role, x, z, face } of figures) {
        const n = (count.get(role) ?? 0) + 1;
        count.set(role, n);
        // w układzie stanowiska z rośnie w prawo, a w alei odległość rośnie w stronę garaży
        const p = inLane(path, lane, u + x, PIT.stall + z * side);
        const alone = ['front', 'rear', 'control', 'newNose', 'oldNose'].includes(role);
        const id = `obsluga-${stall + 1}-${ROLES[role]}${alone ? '' : `-${n}`}`;
        const s = path.near(p.x, p.z)[1] * path.ds;
        out.push({ id, kind: 'obsluga', s, side, x: p.x, y: p.y, z: p.z, yaw: Math.atan2(p.tz, p.tx) + face });
      }
    });
  }
  return out;
}

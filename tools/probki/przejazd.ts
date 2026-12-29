/**
 * Przejazd do próbek dźwięku: pojedynek policzony przez symulację, od wyjścia z Paraboliki do wyjścia z pierwszej
 * szykany. Gracz (#17) broni wewnętrznej, #24 dochodzi z lewej, obaj hamują, a #17 blokuje prawe przednie koło.
 */
import { CameraRig, duelTarget } from '../../src/render/camera.ts';
import { scenePath } from '../../src/render/scene/path.ts';
import { WHEELS } from '../../src/render/wheels.ts';
import { mod, sample } from '../../src/sim/track.ts';
import { Race } from '../../src/sim/race.ts';
import type { CarState } from '../../src/sim/types.ts';
import type { Scene } from '../../src/audio/sound.ts';
import { inMotion } from '../poscig.ts';

const ME = 'prz';
const RIVAL = 'lem';
const LAP = 2;
/** Początek i koniec próbki (s) w czasie próby. Sekunda przed początkiem służy na rozbieg filtrów. */
export const FROM = 6.8;
export const TO = 31.6;
export const WARM = 1;
export const STEP = 1 / 60;

export interface Frame {
  readonly time: number;
  readonly chase: Scene;
  readonly side: Scene;
  readonly cars: ReadonlyArray<{
    id: string;
    x: number;
    z: number;
    s: number;
    lateral: number;
    speed: number;
    acceleration: number;
  }>;
  readonly locked: number;
}
/** Stała kamera: metry od linii mety i w bok od osi toru (lewa strona, przy trybunie). */
const POST = { s: 300, lateral: -17 };

function solo(): CarState[] {
  const race = new Race({ trackId: 'monza', laps: 3, grid: [{ driverId: 'solo', slot: 0, pace: 1, tempo: 'normal' }] });
  const car = race.car('solo');
  const out: CarState[] = [];
  while (car.distance < race.track.length * 2.1) {
    race.advance();
    out.push({ ...car });
  }
  return out;
}

export function drive(): { frames: Frame[]; events: string[]; outline: Array<[number, number]> } {
  const history = solo();
  const race = new Race({
    ...{ trackId: 'monza', laps: 9, drs: 'off' },
    grid: [
      { driverId: ME, slot: 0, pace: 1, tempo: 'normal' },
      { driverId: RIVAL, slot: 1, pace: 1, tempo: 'attack' },
    ],
  });
  const { track } = race;
  const L = track.length;
  const path = scenePath(track);
  const at = history.findIndex((s) => s.distance >= L * 2 - 1400);
  const bare = ({ distance, lateral, lateralSpeed, speed, acceleration }: CarState) => {
    return { distance: distance + L * (LAP - 2), lateral, lateralSpeed, speed, acceleration };
  };
  inMotion(
    race,
    new Map([
      [ME, bare(history[at]!)],
      [RIVAL, bare(history[at - 30]!)],
    ]),
  );
  const [me, rival] = [race.car(ME), race.car(RIVAL)];
  const from = race.time;
  const rig = new CameraRig(path);
  const screen = { w: 1920, h: 1080 };
  const view = { x: 0, y: 0, ...screen };
  const post = path.at(POST.s, POST.lateral);
  const frames: Frame[] = [];
  let defended = false;
  while (race.time - from < TO + 0.5) {
    if (!defended && me.distance > L * LAP - 300) {
      defended = true;
      race.submit({ type: 'defend', step: race.step, driverId: ME });
    }
    race.advance();
    const time = race.time - from;
    const here = path.at(me.distance, me.lateral);
    const there = path.at(rival.distance, rival.lateral);
    const { head, dist } = rig.update(
      duelTarget({ ...here, s: me.distance }, [there]),
      view,
      screen,
      STEP,
      !frames.length,
    );
    const s = mod(me.distance, L);
    const stands = Math.max(
      0,
      1 -
        Math.min(
          ...path.cfg.stands.map(([a, b]) =>
            Math.max(0, Math.abs(mod(s - (a + b) / 2 + L / 2, L) - L / 2) - (b - a) / 2),
          ),
        ) /
          260,
    );
    const { locked } = me;
    const base = {
      followed: ME,
      height: dist,
      cornering: Math.abs(sample(track, track.curvature, me.distance)) * me.speed ** 2,
      locked: locked >= 0,
      lockedSide: locked < 0 ? (0 as const) : WHEELS[locked === 1 ? 1 : 0].side,
      stands,
      ...{ revs: 0, garage: false },
    };
    const both = [
      { car: me, p: here },
      { car: rival, p: there },
    ];
    frames.push({
      time,
      locked,
      chase: {
        ...base,
        cars: both.map(({ car, p }) => ({
          ...{ id: car.driverId, speed: car.speed, acceleration: car.acceleration },
          away: Math.hypot(p.x - here.x, p.z - here.z),
          right: (p.z - here.z) * Math.cos(head) - (p.x - here.x) * Math.sin(head),
        })),
      },
      side: {
        ...base,
        ...{ trackside: true, stands: 0.7 },
        cars: both.map(({ car, p }) => {
          const [dx, dz] = [post.x - p.x, post.z - p.z];
          const away = Math.hypot(dx, dz);
          return {
            ...{ id: car.driverId, speed: car.speed, acceleration: car.acceleration, away },
            // kamera z lewej strony toru patrzy w poprzek jezdni, więc auta jadą od prawej do lewej
            right: dx * post.tx + dz * post.tz,
            facing: (dx * p.tx + dz * p.tz) / away,
          };
        }),
      },
      cars: both.map(({ car, p }) => ({
        ...{ id: car.driverId, x: p.x, z: p.z, s: car.distance - L * LAP, lateral: car.lateral },
        ...{ speed: car.speed, acceleration: car.acceleration },
      })),
    });
  }
  const outline = Array.from({ length: 1200 }, (_, i) => {
    const p = path.at(-1100 + i * 1.8, 0);
    return [Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10] as [number, number];
  });
  return {
    frames,
    outline,
    events: race.events
      .filter((e) => e.time > from)
      .map((e) => `${(e.time - from).toFixed(2)} ${e.kind} ${e.driverId}`),
  };
}

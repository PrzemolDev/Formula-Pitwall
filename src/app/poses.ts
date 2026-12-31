/**
 * Położenia aut do narysowania, wygładzone między dwoma krokami symulacji. Wyścig na żywo i powtórka mają osobne
 * egzemplarze, więc oglądanie zapisu nie rusza obrazu trwającego wyścigu.
 */
import type { CarPose, SafetyCarPose } from '../render/view.ts';
import type { Hazard } from '../sim/control.ts';
import { INTACT } from '../sim/damage.ts';
import { slipYaw } from '../sim/locks.ts';
import { DT } from '../sim/params.ts';
import type { Race } from '../sim/race.ts';
import { SAFETY_CAR_ID } from '../sim/seen.ts';
import { startTyres } from '../sim/types.ts';

/** Najkrótsza droga między dwoma kątami: po pełnym obrocie auto nie może zakręcić się na ekranie jeszcze raz. */
const turn = (from: number, to: number): number => {
  const d = (to - from) % (2 * Math.PI);
  return d > Math.PI ? d - 2 * Math.PI : d < -Math.PI ? d + 2 * Math.PI : d;
};

/** Zegar służb przy rozbitym aucie prosto z decyzji dyrekcji. Null, dopóki dyrekcja nie widzi stojącego auta. */
function rescueClock(
  race: Race,
  hazards: readonly Hazard[],
  driverId: string,
  hit: number,
  now: number,
): CarPose['rescue'] {
  const h = hazards.find((x) => x.driverId === driverId);
  if (h) return { since: now - h.since, left: h.clearAt === null ? null : h.clearAt - now, gone: null, hit };
  const done = race.events.findLast((e) => e.kind === 'cleared' && e.driverId === driverId);
  return done ? { since: Infinity, left: 0, gone: Math.max(0, now - done.time), hit } : null;
}

export class Motion {
  private previous: Array<{ distance: number; lateral: number; yaw: number; u: number | null; w: number }> = [];
  private previousSafety: { distance: number; lateral: number; u: number | null; w: number } | null = null;

  /** Zapamiętuje położenia tuż przed krokiem. */
  remember(race: Race): void {
    this.previous = race.cars.map(({ distance, lateral, trouble, pit, ...car }) => ({
      distance,
      lateral,
      u: pit?.u ?? null,
      w: pit?.w ?? 0,
      yaw: trouble?.yaw ?? slipYaw(car),
    }));
    const sc = race.control?.state.safetyCar;
    this.previousSafety = sc
      ? { distance: sc.distance, lateral: sc.lateral, u: sc.pit?.u ?? null, w: sc.pit?.w ?? 0 }
      : null;
  }

  poses(race: Race, t: number): CarPose[] {
    const step = race.step - 1 + t;
    const now = race.time - DT + t * DT;
    const wrecks = race.control?.state.hazards ?? [];
    return race.cars.map((c, i) => {
      const p = this.previous[i]!;
      const last = c.pits.at(-1);
      const moved = c.distance - p.distance;
      return {
        id: c.driverId,
        distance: p.distance + moved * t,
        lateral: p.lateral + (c.lateral - p.lateral) * t,
        speed: c.speed,
        acceleration: c.acceleration,
        energy: c.energy,
        slope: moved > 0.01 ? (c.lateral - p.lateral) / moved : 0,
        tempo: c.tempo,
        yaw: p.yaw + turn(p.yaw, c.trouble?.yaw ?? slipYaw(c)) * t,
        drs: c.drs,
        spinning: c.trouble?.kind === 'spin',
        locked: c.locked,
        slipping: c.slipFor > 0 && c.slipForce > 0.4 ? c.slipSide : 0,
        flat: c.burst && c.pit?.phase !== 'stop' && c.pit?.phase !== 'out' ? c.burst.wheel : null,
        cleared: !!c.out?.cleared,
        rescue: c.out && rescueClock(race, wrecks, c.driverId, c.out.hit, now),
        crash: c.trouble?.cause === 'crash' ? now - c.trouble.since : null,
        torn: c.out?.torn ? { ...c.out.torn, since: now - c.out.at } : null,
        damage: c.damage,
        tyres: c.tyres,
        pit: c.pit && {
          u: (p.u ?? c.pit.u) + (c.pit.u - (p.u ?? c.pit.u)) * t,
          w: (p.u === null ? c.pit.w : p.w) + (c.pit.w - (p.u === null ? c.pit.w : p.w)) * t,
          slope: c.pit.slope,
          phase: c.pit.phase,
          box: c.pit.box,
          stop: c.pit.stop,
          holdFor: c.pit.holdFor,
          wing: c.pit.wing,
          old: last?.compound ?? startTyres(race.config, race.config.grid[i]!),
          fresh: c.pit.compound,
        },
        sinceLane: last ? (step - last.left) * DT : null,
        step,
      };
    });
  }

  /** Safety Car do narysowania: porusza się tak samo płynnie jak auta. Null na torze bez alei. */
  safety(race: Race, t: number): SafetyCarPose | null {
    const { state } = race.control ?? {};
    const sc = state?.safetyCar;
    if (!state || !sc) return null;
    const p = this.previousSafety ?? {
      distance: sc.distance,
      lateral: sc.lateral,
      u: sc.pit?.u ?? null,
      w: sc.pit?.w ?? 0,
    };
    const mix = (from: number, to: number): number => from + (to - from) * t;
    const moved = sc.distance - p.distance;
    const parked = sc.pit?.phase === 'stop';
    return {
      id: SAFETY_CAR_ID,
      distance: mix(p.distance, sc.distance),
      lateral: mix(p.lateral, sc.lateral),
      speed: sc.speed,
      acceleration: sc.acceleration,
      energy: 1,
      slope: moved > 0.01 ? (sc.lateral - p.lateral) / moved : 0,
      tempo: 'save',
      ...{ yaw: 0, drs: false, spinning: false, locked: -1, slipping: 0, flat: null, cleared: false, damage: INTACT },
      ...{ crash: null, torn: null, rescue: null },
      tyres: race.cars[0]!.tyres,
      pit: sc.pit && {
        u: mix(p.u ?? sc.pit.u, sc.pit.u),
        w: mix(p.u === null ? sc.pit.w : p.w, sc.pit.w),
        ...{
          slope: sc.pit.slope,
          phase: sc.pit.phase,
          box: 0,
          stop: null,
          holdFor: null,
          wing: null,
          old: 'M',
          fresh: null,
        },
      },
      sinceLane: null,
      step: race.step - 1 + t,
      parked,
      // na okrążeniu zjazdu światła gasną: to znak, że zaraz restart
      signal: parked || state.phase !== 'sc' ? 'off' : sc.waving ? 'green' : 'orange',
      time: race.time,
    };
  }
}

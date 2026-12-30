/**
 * Kto za kim patrzy: fotografowie, operatorzy kamer, sędziowie i obsługa wodzą wzrokiem za najbliższą grupą aut.
 * Liczy się droga wzdłuż toru, a nie odległość na mapie: przy dwóch nitkach obok siebie nikt nie patrzy przez mur
 * na auta, które tu dopiero kiedyś dojadą. Czysta matematyka bez three.js, więc da się ją testować.
 */
import { mod } from '../../sim/track.ts';
import { Beat } from '../life/pace.ts';
import type { SeenCar } from '../life/pulse.ts';

export interface Watcher {
  readonly s: number;
  readonly x: number;
  readonly z: number;
  /** Kierunek spoczynkowy: kąt od osi x w stronę osi z (rad). */
  readonly rest: number;
  /** Największe odchylenie od spoczynku (rad) i prędkość obrotu (rad/s). */
  readonly reach: number;
  readonly speed: number;
}

/** Od ilu metrów przed sobą ktoś śledzi auto i do ilu za sobą. Między domami widać krócej. */
export const SIGHT = { open: { coming: 150, gone: 80 }, city: { coming: 85, gone: 50 } };
/** Auta bliżej siebie niż tyle metrów to jedna grupa. */
const GROUP = 24;
/** Tyle sekund ktoś trzyma się wybranej grupy, a po jej zniknięciu patrzy jeszcze przez chwilę w to samo miejsce. */
const KEEP = 1.4;
const LINGER = 0.9;
/** Nowa grupa musi być bliżej o tyle metrów, żeby warto było się odwrócić. */
const BETTER = 25;
/** Powrót do spoczynku jest tyle razy wolniejszy niż śledzenie. */
const CALM_BACK = 0.25;

const wrap = (a: number): number => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

export class Watchers {
  /** Odchylenie każdej osoby od spoczynku (rad). */
  readonly turns: Float32Array;
  private readonly list: readonly Watcher[];
  private readonly length: number;
  private readonly aims: Array<{ on: string | null; since: number; lost: number }>;
  private readonly beat = new Beat();
  private readonly sight: (typeof SIGHT)['open'];

  constructor(list: readonly Watcher[], length: number, sight = SIGHT.open) {
    this.list = list;
    this.sight = sight;
    this.length = length;
    this.turns = new Float32Array(list.length);
    this.aims = list.map(() => ({ on: null, since: 0, lost: -Infinity }));
  }

  update(time: number, cars: readonly SeenCar[]): void {
    const beat = this.beat.next(time);
    if (!beat) return;
    const { dt, fresh } = beat;
    this.list.forEach((w, i) => {
      const aim = this.aims[i]!;
      if (fresh) Object.assign(aim, { on: null, since: time, lost: -Infinity });
      const seen = this.seen(w, cars);
      const held = seen.find((c) => c.id === aim.on);
      const best = seen[0];
      if (best && (!held || (time - aim.since > KEEP && best.away < held.away - BETTER))) {
        aim.on = best.id;
        aim.since = time;
      }
      const target = seen.find((c) => c.id === aim.on);
      if (target) aim.lost = time;
      else if (time - aim.lost < LINGER) return;
      else aim.on = null;
      const want = target ? target.turn : 0;
      const before = this.turns[i]!;
      if (fresh) this.turns[i] = want;
      else {
        const most = w.speed * (target ? 1 : CALM_BACK) * dt;
        const step = (want - before) * (1 - Math.exp(-7 * dt));
        this.turns[i] = before + Math.min(most, Math.max(-most, step));
      }
    });
  }

  /** Auta, które ta osoba może teraz widzieć, od najbliższego wzdłuż toru. Cel to środek grupy, w której jedzie auto. */
  private seen(
    { s, x, z, rest, reach }: Watcher,
    cars: readonly SeenCar[],
  ): Array<{ id: string; away: number; turn: number }> {
    const { length } = this;
    const { coming, gone } = this.sight;
    const near = cars.flatMap((c) => {
      const ahead = mod(c.distance - s + length / 2, length) - length / 2;
      return c.onTrack && ahead > -coming && ahead < gone ? [{ c, ahead }] : [];
    });
    return near
      .map(({ c, ahead }) => {
        const group = near.filter((o) => Math.abs(o.ahead - ahead) < GROUP);
        const [gx, gz] = [0, 0].map((_, k) => group.reduce((a, o) => a + (k ? o.c.z : o.c.x), 0) / group.length);
        const turn = wrap(Math.atan2(gz! - z, gx! - x) - rest);
        return { id: c.id, away: Math.abs(ahead), turn };
      })
      .filter(({ turn }) => Math.abs(turn) <= reach)
      .sort((a, b) => a.away - b.away || (a.id < b.id ? -1 : 1));
  }
}

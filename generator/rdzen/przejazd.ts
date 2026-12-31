/** Przejazd jednego auta prawdziwą symulacją gry: czas okrążenia i prędkość w każdym miejscu toru. */
import { addPit } from '../../src/sim/pit/lane.ts';
import type { PitData } from '../../src/sim/pit/data.ts';
import { Race } from '../../src/sim/race.ts';
import { addTrack, mod, type TrackInfo, type TrackSource } from '../../src/sim/track.ts';

export interface Przejazd {
  /** Czas okrążenia z rozpędu (s). */
  readonly okrazenie: number;
  /** Czas od linii startu i prędkość (m/s) w każdej próbce toru. */
  readonly czas: Float64Array;
  readonly predkosc: Float64Array;
}

export function wGrze(source: TrackSource, info: TrackInfo, pit: PitData | null): void {
  addPit(source.id, pit);
  addTrack(source, info);
}

export function przejazd(source: TrackSource, info: TrackInfo): Przejazd | null {
  const id = '~proba';
  wGrze({ ...source, id }, { ...info, id }, null);
  const race = new Race({ trackId: id, laps: 3, grid: [{ driverId: 'prz', slot: 0, pace: 1, tempo: 'normal' }] });
  const { n, ds, length } = race.track;
  const [czas, predkosc] = [new Float64Array(n).fill(-1), new Float64Array(n)];
  let [start, przed] = [-1, race.cars[0]!.distance];
  for (let i = 0; i < 60 * 600; i++) {
    race.advance();
    const c = race.cars[0]!;
    const okr = Math.floor(c.distance / length);
    if (Math.floor(przed / length) === 0 && okr === 1) start = race.time;
    przed = c.distance;
    if (start >= 0 && okr === 1) {
      const k = Math.floor(mod(c.distance, length) / ds) % n;
      predkosc[k] = c.speed;
      if (czas[k]! < 0) czas[k] = race.time - start;
    }
    if (okr >= 2) {
      const okrazenie = race.time - start;
      for (let k = 1; k < n; k++)
        if (czas[k]! < 0) [czas[k], predkosc[k]] = [czas[k - 1]!, predkosc[k - 1]!];
      return { okrazenie, czas, predkosc };
    }
  }
  return null;
}

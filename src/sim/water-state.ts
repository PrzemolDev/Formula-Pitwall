/**
 * Woda na torze przy zmiennej pogodzie: ile jej leży na każdym odcinku, osobno na linii jazdy i obok niej.
 *
 * Opad i woda to dwie różne rzeczy. Deszcz dolewa, odpływ i powietrze zabierają, a przejeżdżające auta wycierają linię,
 * więc po ustaniu deszczu tor schnie nierówno i zostają mokre miejsca. Stan należy do wyścigu: jest w zapisie i w skrócie
 * kontrolnym. Same działania + - * / i pierwiastek, bo każdy komputer musi dostać te same liczby.
 */
import { DT, DYNAMIC } from './params.ts';
import { mod, sample, type Track, type TrackWater } from './track.ts';
import { bestGrip } from './tyres.ts';
import { soaked, waterMap, WATER_CELLS } from './water.ts';

/** Co ile kroków liczy się woda: cztery razy na sekundę, a między odcinkami i tak przechodzi płynnie. */
export const WATER_EVERY = 15;

/** Zapis wody: po jednej liczbie na odcinek. */
export interface SavedWater {
  readonly rain: readonly number[];
  readonly line: readonly number[];
  readonly side: readonly number[];
}

export class WaterState implements TrackWater {
  /** Liczba odcinków toru, każdy około DYNAMIC.zone metrów. */
  readonly zones: number;
  /** Opad (0..1) nad każdym odcinkiem: front nadchodzi z jednej strony toru, więc nie wszędzie pada od razu. */
  readonly rain: Float64Array;
  /** Woda (0..1) na linii jazdy i obok niej. */
  readonly line: Float64Array;
  readonly side: Float64Array;
  /** Średnia woda na linii jazdy i przyczepność właściwych opon, w kilku stopniach, bo do każdego powstają wzorce czasu. */
  level = 0;
  hold = 1;
  /** Średni opad nad całym torem. */
  over = 0;
  private readonly track: Track;
  /** Ile razy później niż pierwszy odcinek dostaje deszcz (0..1) i jak szybko odpływa z niego woda. */
  private readonly late: Float64Array;
  private readonly drain: Float64Array;
  /** Przelicznik czasu: w długim wyścigu zjawiska trwają odpowiednio dłużej. */
  private readonly unit: number;
  private readonly wiping: number;

  constructor(track: Track, unit: number, wind: number, cars: number, start: number) {
    this.track = track;
    this.unit = unit;
    this.zones = Math.round(track.length / DYNAMIC.zone);
    // dziesięć aut osusza linię szybciej niż pięć, ale nie dwa razy szybciej
    this.wiping = DYNAMIC.wipe / Math.sqrt(cars);
    this.rain = new Float64Array(this.zones).fill(start);
    this.line = new Float64Array(this.zones).fill(start * DYNAMIC.lineShare);
    this.side = new Float64Array(this.zones).fill(start);
    this.late = lateness(track, this.zones, wind);
    this.drain = drainage(track, this.zones);
    this.measure();
  }

  private measure(): void {
    let sum = 0;
    for (const w of this.line) sum += w;
    this.level = sum / this.zones;
    let rain = 0;
    for (const r of this.rain) rain += r;
    this.over = rain / this.zones;
    const steps = Math.round((1 - bestGrip(this.level)) / DYNAMIC.holdStep);
    this.hold = 1 - steps * DYNAMIC.holdStep;
  }

  /** Woda (0..1) w tym miejscu. Pod dachem tylko tyle, ile auta wniosły na kołach. */
  at(distance: number, lateral: number): number {
    const { track, zones, line, side } = this;
    const f = (mod(distance, track.length) / track.length) * zones - 0.5 + zones;
    const k = Math.floor(f);
    const part = f - k;
    const [a, b] = [k % zones, (k + 1) % zones];
    const away = Math.abs(lateral - sample(track, track.lineLat, distance));
    const { near, far } = DYNAMIC;
    const off = away <= near ? 0 : away >= far ? 1 : (away - near) / (far - near);
    const on = line[a]! + (line[b]! - line[a]!) * part;
    const next = side[a]! + (side[b]! - side[a]!) * part;
    return (on + (next - on) * off) * soaked(track, distance);
  }

  /** Opad nad tym miejscem (0..1). */
  rainAt(distance: number): number {
    const { track, zones, rain } = this;
    const f = (mod(distance, track.length) / track.length) * zones - 0.5 + zones;
    const k = Math.floor(f);
    const [a, b] = [rain[k % zones]!, rain[(k + 1) % zones]!];
    return a + (b - a) * (f - k);
  }

  /** Średnio na całej linii jazdy albo na odcinku od-do (m). */
  mean(from = 0, to = this.track.length): number {
    let sum = 0;
    let n = 0;
    for (let s = from + DYNAMIC.zone / 2; s < to; s += DYNAMIC.zone, n++)
      sum += this.at(s, sample(this.track, this.track.lineLat, s));
    return n ? sum / n : 0;
  }
  /** Najbardziej mokry odcinek linii jazdy. */
  get wettest(): number {
    let most = 0;
    for (const w of this.line) if (w > most) most = w;
    return most;
  }

  /** WATER_EVERY kroków naraz. falling: opad nad torem, cars: auta na torze (nie w alei). */
  advance(
    falling: number,
    cars: ReadonlyArray<{ readonly distance: number; readonly lateral: number; readonly speed: number }>,
  ): void {
    const dt = (WATER_EVERY * DT) / this.unit;
    const { fill, dry, air, lineShare, lag } = DYNAMIC;
    for (let k = 0; k < this.zones; k++) {
      const drain = this.drain[k]!;
      const rain = (this.rain[k]! +=
        (falling - this.rain[k]!) * Math.min(1, dt / (lag[0] + (lag[1] - lag[0]) * this.late[k]!)));
      const step = (now: number, target: number, faster: number): number => {
        const next =
          target > now
            ? now + (target - now) * dt * fill
            : now + (target - now) * dt * dry * drain * faster - air * dt * faster;
        return next < 0 ? 0 : target <= now && next < target && target > 0 ? target : next;
      };
      this.side[k] = step(this.side[k]!, rain, 1);
      this.line[k] = step(this.line[k]!, rain * lineShare, DYNAMIC.lineDry);
    }
    // koła wycierają linię: każdy przejazd zabiera część wody z odcinka, a deszcz dolewa ją od nowa
    for (const { distance, lateral, speed } of cars) {
      if (speed < DYNAMIC.wipeFrom || distance < 0) continue;
      if (Math.abs(lateral - sample(this.track, this.track.lineLat, distance)) > DYNAMIC.far) continue;
      const k = Math.floor((mod(distance, this.track.length) / this.track.length) * this.zones) % this.zones;
      const part = (speed * WATER_EVERY * DT * this.zones) / this.track.length;
      const floor = this.rain[k]! * lineShare * DYNAMIC.wipeLeaves;
      const now = this.line[k]!;
      if (now > floor) this.line[k] = floor + (now - floor) * (1 - (this.wiping * part) / this.unit);
    }
    this.measure();
  }

  save(): SavedWater {
    return { rain: [...this.rain], line: [...this.line], side: [...this.side] };
  }
  load({ rain, line, side }: SavedWater): void {
    if (rain.length !== this.zones || line.length !== this.zones || side.length !== this.zones)
      throw new Error('Zapis wody nie pasuje do toru.');
    this.rain.set(rain);
    this.line.set(line);
    this.side.set(side);
    this.measure();
  }
  *internals(): Generator<number> {
    yield* this.rain;
    yield* this.line;
    yield* this.side;
  }
}

/** Kierunki, z których nadchodzi front, jako wektory bez funkcji trygonometrycznych. */
export const WINDS: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [0.7, 0.7],
  [0, 1],
  [-0.7, 0.7],
  [-1, 0],
  [-0.7, -0.7],
  [0, -1],
  [0.7, -0.7],
];

function lateness(track: Track, zones: number, wind: number): Float64Array {
  const [wx, wz] = WINDS[wind % WINDS.length]!;
  const along = Float64Array.from({ length: zones }, (_, k) => {
    const s = ((k + 0.5) / zones) * track.length;
    return sample(track, track.x, s) * wx + sample(track, track.z, s) * wz;
  });
  const low = Math.min(...along);
  const span = Math.max(...along) - low || 1;
  return along.map((v) => (v - low) / span);
}

/** Tam, gdzie mapa kałuż ma dużo wody, odpływ jest słabszy: te same miejsca pozostają mokre w obrazie i w wyścigu. */
function drainage(track: Track, zones: number): Float64Array {
  const { data, rows } = waterMap(track);
  const pools = new Float64Array(zones);
  for (let r = 0; r < rows; r++) {
    const k = Math.min(zones - 1, Math.floor((r / rows) * zones));
    for (let c = 0; c < WATER_CELLS; c++) pools[k] = pools[k]! + data[r * WATER_CELLS + c]!;
  }
  const mean = pools.reduce((a, b) => a + b, 0) / zones || 1;
  const [least, most] = DYNAMIC.drain;
  return pools.map((v) => {
    const share = v / mean;
    const d = 2 - share;
    return d < least ? least : d > most ? most : d;
  });
}

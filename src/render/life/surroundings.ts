/**
 * Życie za ogrodzeniem toru: samochody na pobliskiej drodze i samoloty na lotnisku. Położenia zależą tylko od czasu sceny,
 * więc na powtórce i u wszystkich graczy widać to samo, a wyścig nic o tym nie wie. Bez grafiki, żeby dało się to sprawdzić.
 */
import { mod } from '../../sim/track.ts';

/** Dane z buduj.py: decymetry w układzie toru, x i z na przemian. */
export interface Around {
  /** Jezdnie jednokierunkowe, zapisane z kierunkiem jazdy. */
  readonly road: ReadonlyArray<readonly number[]>;
  readonly strip: ReadonlyArray<readonly number[]>;
  readonly taxi: ReadonlyArray<readonly number[]>;
  readonly apron: ReadonlyArray<readonly number[]>;
  readonly gates: readonly number[];
  /** Droga kołowania spod terminalu na wschodni koniec pasa i z zachodniego końca pod terminal. */
  readonly out: readonly number[];
  readonly home: readonly number[];
  readonly halls: ReadonlyArray<readonly [height: number, ring: readonly number[]]>;
}
export type XZ = readonly [number, number];
export const points = (dm: readonly number[]): XZ[] =>
  Array.from({ length: dm.length / 2 }, (_, i) => [dm[2 * i]! / 10, dm[2 * i + 1]! / 10] as const);

/** Łamana z drogą liczoną od początku. */
export class Way {
  readonly length: number;
  private readonly at: readonly number[];
  private readonly p: readonly XZ[];

  constructor(p: readonly XZ[]) {
    this.p = p;
    const at = [0];
    for (let i = 1; i < p.length; i++)
      at.push(at[i - 1]! + Math.hypot(p[i]![0] - p[i - 1]![0], p[i]![1] - p[i - 1]![1]));
    this.at = at;
    this.length = at.at(-1)!;
  }
  /** Punkt po s metrach, przesunięty w prawo od kierunku jazdy, i ten kierunek. */
  point(s: number, right = 0): { x: number; z: number; tx: number; tz: number } {
    let i = 1;
    while (i < this.p.length - 1 && this.at[i]! < s) i++;
    const [a, b] = [this.p[i - 1]!, this.p[i]!];
    const long = this.at[i]! - this.at[i - 1]! || 1;
    const u = (s - this.at[i - 1]!) / long;
    const [tx, tz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    return { x: a[0] + (b[0] - a[0]) * u - tz * right, z: a[1] + (b[1] - a[1]) * u + tx * right, tx, tz };
  }
}

// ---------- droga ----------
export type Vehicle = 'auto' | 'van' | 'tir';
export interface Driver {
  readonly kind: Vehicle;
  readonly road: number;
  /** Przesunięcie pasa w prawo od osi jezdni (m). */
  readonly lane: number;
  readonly start: number;
  readonly speed: number;
  readonly color: number;
}
const LANE = 1.8;
/** Prawy pas jedzie wolniej, a na jednym pasie wszyscy jadą równo, więc nikt nikogo nie dogania (m/s). */
const SPEED = { right: 17.5, left: 21.5 } as const;

/** Stały rozkład samochodów: odstępy nierówne, ale nigdy ciaśniejsze niż 24 m. */
export function drivers(lengths: readonly number[], random: () => number): Driver[] {
  return lengths.flatMap((length, road) =>
    (['right', 'left'] as const).flatMap((side) => {
      const out: Driver[] = [];
      for (let s = 10; s < length - 24; s += (side === 'right' ? 28 : 36) + random() ** 2 * 90) {
        const dice = random();
        const kind = side === 'right' && dice < 0.13 ? 'tir' : dice < 0.27 ? 'van' : 'auto';
        out.push({ kind, road, lane: side === 'right' ? LANE : -LANE, start: s, speed: SPEED[side], color: random() });
      }
      return out;
    }),
  );
}
/** Ile metrów drogi pojazd ma za sobą. Na końcu mapy znika i wraca na początek. */
export const travelled = (d: Driver, length: number, time: number): number => mod(d.start + d.speed * time, length);

// ---------- lotnisko ----------
export interface Flight {
  /** Metry wzdłuż pasa od wschodniego progu na zachód, ujemne przed progiem. */
  readonly along: number;
  readonly up: number;
  /** Pochylenie nosa w górę (rad). */
  readonly pitch: number;
}
/** Kołowanie: ile metrów drogi samolot ma za sobą. */
export interface Taxi {
  readonly taxi: number;
}
/**
 * Co tyle sekund lotnisko powtarza ten sam program. Ruch idzie na zachód, bo w Poznaniu najczęściej wieje z zachodu,
 * więc samoloty odrywają się od ziemi przed torem i mijają prostą startową już w powietrzu.
 */
export const CYCLE = 320;
/** Przesunięcie programu: pierwszy start mija prostą startową pod koniec pierwszego okrążenia. */
const SHIFT = 170;
const TAXI = 14;
const GLIDE = 0.0524;
const TOUCH = 330;
const APPROACH = 68;
/** Hamowanie po lądowaniu, prędkość zjazdu z pasa i miejsce zjazdu przy zachodnim końcu. */
const SLOW = 1.9;
const LEAVE = 16;
const EXIT = 2440;

/** Samolot, który ląduje od wschodu, dojeżdża do końca pasa i wraca pod terminal. home: długość drogi powrotnej. */
export function landing(time: number, home: number): Flight | Taxi | null {
  const from = -4200;
  const t = mod(time + SHIFT, CYCLE);
  const flown = from + APPROACH * t;
  if (flown < TOUCH) {
    const left = TOUCH - flown;
    // ostatnie metry to wyrównanie, więc koła dotykają pasa łagodnie
    if (left > 260) return { along: flown, up: GLIDE * (left - 130), pitch: 0.035 };
    return { along: flown, up: (GLIDE * left * left) / 520, pitch: 0.035 + 0.05 * (1 - left / 260) };
  }
  const s = t - (TOUCH - from) / APPROACH;
  const stop = (APPROACH - LEAVE) / SLOW;
  const slowed = TOUCH + APPROACH * stop - (SLOW * stop * stop) / 2;
  if (s < stop)
    return { along: TOUCH + APPROACH * s - (SLOW * s * s) / 2, up: 0, pitch: Math.max(0, 0.085 - s * 0.03) };
  const along = slowed + LEAVE * (s - stop);
  if (along < EXIT) return { along, up: 0, pitch: 0 };
  const taxi = (s - stop - (EXIT - slowed) / LEAVE) * TAXI;
  return taxi < home ? { taxi } : null;
}

const LINE_UP = 172;
const ROLL = 185;
const HOLD = 60;
const PUSH = 2.3;
const LIFT = 74;
/** Samolot, który kołuje spod terminalu na wschodni koniec pasa i startuje na zachód. out: długość drogi kołowania. */
export function takeOff(time: number, out: number): Flight | Taxi | null {
  const t = mod(time + SHIFT, CYCLE);
  const away = LINE_UP - out / TAXI;
  if (t < away) return null;
  if (t < LINE_UP) return { taxi: (t - away) * TAXI };
  if (t < ROLL) return { along: HOLD, up: 0, pitch: 0 };
  const s = t - ROLL;
  const run = LIFT / PUSH;
  if (s < run) return { along: HOLD + (PUSH * s * s) / 2, up: 0, pitch: Math.max(0, (s - run + 3) * 0.045) };
  const f = s - run;
  const up = f < 4 ? f * f * 1.15 : 18.4 + (f - 4) * 9.2;
  return { along: HOLD + (PUSH * run * run) / 2 + LIFT * f + f * f * 0.4, up, pitch: Math.min(0.24, 0.135 + f * 0.03) };
}

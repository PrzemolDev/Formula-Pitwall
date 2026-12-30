/**
 * Na co reaguje publiczność. Czysta funkcja faktów o wyścigu i czasu symulacji: nic nie pamięta, więc pauza, powtórka,
 * restart, zmiana kamery i ponowne wejście do gry nie wywołują dawnych owacji, a zdjęcie z dowolnej chwili jest takie
 * samo jak obraz ze zwykłego przebiegu.
 */
import { mod } from '../../sim/track.ts';

/** Potwierdzona zmiana pozycji albo meta. Czas i miejsce pochodzą z symulacji. */
export interface Cheer {
  /** Chwila na zegarze sceny (s od pierwszego kroku wyścigu). */
  readonly at: number;
  readonly s: number;
  /** Prędkość aut (m/s): z nią reakcja biegnie wzdłuż trybun. */
  readonly speed: number;
  /** Jaka część widzów wstaje i wiwatuje, 0..1. */
  readonly power: number;
}
/** Czas po wypadku albo neutralizacja: nikt nie świętuje, a ruch jest spokojniejszy. */
export interface Hush {
  readonly from: number;
  readonly to: number;
}
export interface CrowdFacts {
  readonly cheers: readonly Cheer[];
  readonly hush: readonly Hush[];
}
export const NO_CROWD: CrowdFacts = { cheers: [], hush: [] };

/** Auto widziane z trybun i zza band. */
export interface SeenCar {
  readonly id: string;
  readonly x: number;
  readonly z: number;
  /** Droga od startu wyścigu, bez zawijania na mecie (m). */
  readonly distance: number;
  /** Bierze udział w walce: nie jest w boksach, na mecie ani rozbite. */
  readonly racing: boolean;
  /** Stoi albo jedzie na torze, a nie w alei serwisowej. */
  readonly onTrack: boolean;
}

export interface Fight {
  readonly s: number;
  /** 0..1: jak bardzo wyrównana. */
  readonly weight: number;
}

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Odstęp (m), przy którym walka jest w pełni wyrównana, i taki, przy którym widzowie już siedzą. */
const CLOSE = 7;
const APART = 19;

/** Walki koło w koło. Dublowany nie walczy, bo jego droga różni się o całe okrążenie. */
export function fights(cars: readonly SeenCar[], length: number): Fight[] {
  const line = cars.filter((c) => c.racing).sort((a, b) => b.distance - a.distance);
  const out: Fight[] = [];
  for (let i = 1; i < line.length; i++) {
    const [ahead, behind] = [line[i - 1]!, line[i]!];
    const weight = 1 - smooth(CLOSE, APART, ahead.distance - behind.distance);
    if (weight > 0) out.push({ s: mod((ahead.distance + behind.distance) / 2, length), weight });
  }
  return out;
}

/** 0: zwykły wyścig, 1: cisza po wypadku albo neutralizacja. Zmienia się łagodnie. */
export const hushAt = (hush: readonly Hush[], time: number): number =>
  hush.reduce(
    (most, { from, to }) =>
      Math.max(most, smooth(from, from + 1.2, time) * (Number.isFinite(to) ? 1 - smooth(to, to + 2.5, time) : 1)),
    0,
  );

/** Najdłużej po zdarzeniu ktoś jeszcze wiwatuje, razem z drogą fali wzdłuż trybun (s). */
export const CHEER_LASTS = 22;

/** Ostatnie owacje, które jeszcze widać; najświeższa jest pierwsza. */
export const heardCheers = (cheers: readonly Cheer[], time: number, most: number): Cheer[] =>
  cheers
    .filter((c) => c.at <= time && time - c.at < CHEER_LASTS)
    .slice(-most)
    .reverse();

/**
 * Powtarzalne sceny do prób sędziów i zderzeń. Auta są ustawiane w biegu, więc zdarzenie nie zależy od tego, czy
 * automatyczny kierowca akurat dojdzie do kłopotów, i po zmianie jego jazdy nie trzeba szukać nowych numerów wyścigów.
 */
import { BattleDriver } from '../src/sim/battle/driver.ts';
import { Race } from '../src/sim/race.ts';
import type { RaceConfig } from '../src/sim/types.ts';
import { chase, inMotion, type Trial, type TrialResult } from './poscig.ts';

const LAP = 5793;

/**
 * Cztery pary na drugim okrążeniu Monzy, z dala od siebie: mocne najechanie na tył (obrót i żółta flaga), średnie
 * najechanie (wyjazd poza linię), uderzenie bokiem (obrót) i lekkie dotknięcie. Wyścig jest zaraz przed zderzeniami.
 * `reversed` odwraca kolejność aut w tablicy, bez zmiany ich miejsc na torze.
 */
export function crashRace(reversed = false): Race {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'];
  const grid = ids.map((driverId, slot) => ({ driverId, slot, pace: 1, tempo: 'normal' as const }));
  if (reversed) grid.reverse();
  const race = new Race({ trackId: 'monza', laps: 3, contacts: 'full', grid });
  const base = { lateral: 0, lateralSpeed: 0, acceleration: 0, speed: 60 };
  const pairs = [
    [{ distance: LAP + 100, speed: 85 }, { distance: LAP + 105.6 }],
    [{ distance: LAP + 1500, speed: 68 }, { distance: LAP + 1505.6 }],
    [
      { distance: LAP + 3300, lateral: -2.6, lateralSpeed: 9 },
      { distance: LAP + 3301, lateral: 0.5 },
    ],
    [{ distance: LAP + 4500, speed: 63 }, { distance: LAP + 4505.6 }],
  ] as const;
  return inMotion(race, new Map(pairs.flat().map((p, i) => [ids[i]!, { ...base, ...p }])));
}

/** Mocne najechanie na tył w podanym miejscu drugiego okrążenia: uderzone auto się obraca. Dwa inne auta nadjeżdżają. */
export function spinRace(config: RaceConfig, at: number): Race {
  const race = new Race(config);
  // ekrany przy torze przez pierwsze sekundy pokazują jeszcze światła startowe
  while (race.time < 10) race.advance();
  const lap = race.track.length;
  const places = [
    { distance: lap + at + 5.6, speed: 40 },
    { distance: lap + at, speed: 65 },
    { distance: lap + at - 300, speed: 40 },
    { distance: lap + at - 340, speed: 40 },
  ];
  const still = { lateral: 0, lateralSpeed: 0, acceleration: 0 };
  return inMotion(race, new Map(config.grid.map((g, i) => [g.driverId, { ...still, ...places[i]! }])));
}

/**
 * Pościg, w którym atakujący przed pierwszym zakrętem na pewno hamuje za późno o `late` metrów. Dalej wszystko dzieje się
 * zwyczajnie: wyjazd, zysk poza torem, polecenie oddania pozycji i decyzja sędziów.
 */
export function lateChase(late: number, trial: Trial): TrialResult {
  const inside = BattleDriver.prototype as unknown as {
    continueAttack(this: { settled: boolean | null; late: number; lateRival: string | null }, ...x: unknown[]): void;
  };
  const own = inside.continueAttack;
  let done = false;
  inside.continueAttack = function (...x) {
    const before = this.settled;
    own.apply(this, x);
    if (done || before !== null || this.settled === null) return;
    done = true;
    this.late = late;
    this.lateRival = 'rywal';
  };
  try {
    return chase(trial);
  } finally {
    inside.continueAttack = own;
  }
}

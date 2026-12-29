/** Powtarzalny losowy wyścig z ciasnego startu: numer wyznacza osiągi, tempa i obronę rywali. */
import { weather } from './pogoda.ts';
import { TEMPOS } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { bodyGap } from './poscig.ts';

export function randomRace(cars: number, number: number, trackId = 'monza'): Race {
  let seed = number * 7919 + 17;
  const random = (): number => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
  const anyTempo = () => TEMPOS[Math.floor(random() * 3)]!;
  return new Race({
    ...weather,
    trackId,
    laps: 3,
    grid: Array.from({ length: cars }, (_, slot) => ({
      driverId: `d${String(slot).padStart(2, '0')}`,
      slot,
      pace: 1 - random() * 0.008,
      tempo: TEMPOS[1 + Math.floor(random() * 2)]!,
      rival: {
        defends: random() < 0.5,
        tempos: [
          { from: 2000 + random() * 4000, tempo: anyTempo() },
          { from: 8000 + random() * 4000, tempo: anyTempo() },
        ],
      },
    })),
  });
}

const found = new Map<string, number>();
/**
 * Pierwszy losowy wyścig, w którym naprawdę dzieje się to, co próba ma sprawdzać, na przykład kontakt albo obrót.
 * Zaczyna od podanego numeru i idzie po kolei. Dzięki temu zmiana modelu jazdy nie zostawia próby bez materiału.
 */
export function raceWith(what: string, cars: number, from: number, happened: (race: Race) => boolean): Race {
  const key = `${what} ${cars}`;
  for (let number = found.get(key) ?? from; number < from + 60; number++) {
    if (found.has(key)) return randomRace(cars, number);
    const race = randomRace(cars, number);
    while (race.phase !== 'finished') race.advance();
    if (happened(race)) found.set(key, number--);
  }
  throw new Error(`Żaden z 60 losowych wyścigów nie spełnia warunku: ${what}.`);
}

/**
 * Jedzie do mety i zwraca najmniejszy odstęp nadwozi. Wartość ujemna znaczy, że auta zaszły na siebie.
 * Pomija tylko wrak, który służby już zabrały z toru: nie ma go na torze, zostało po nim samo miejsce w danych.
 */
export function nearest(race: Race): { gap: number; where: string } {
  let gap = Infinity;
  let where = '';
  while (race.phase !== 'finished') {
    race.advance();
    race.cars.forEach((a, i) =>
      race.cars.slice(i + 1).forEach((b) => {
        if (a.out?.cleared || b.out?.cleared) return;
        const now = bodyGap(a, b, race.track.length);
        if (now >= gap) return;
        gap = now;
        where = `okr. ${a.lap}, ${Math.round(a.distance % race.track.length)} m`;
      }),
    );
  }
  return { gap, where };
}

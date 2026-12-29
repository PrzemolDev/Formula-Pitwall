/** Gdzie stoją tablice odległości do zakrętu. Bez grafiki, żeby dało się to sprawdzić testem. */
import { brakingZones } from '../../sim/corners.ts';
import { mod, type Track } from '../../sim/track.ts';

/** Odległości na tablicach i najkrótsze hamowanie (m), przed którym mają sens. */
const DISTANCES = [150, 100, 50] as const;
const SHORTEST_BRAKING = 30;

export interface Board {
  readonly text: '150' | '100' | '50';
  /** Metry od linii startu i strona toru: 1 = prawa. */
  readonly s: number;
  readonly side: -1 | 1;
}

/** Tablice przed mocnymi hamowaniami. Odległość liczy się wzdłuż toru od miejsca, w którym auta zaczynają skręcać. */
export function distanceBoards(track: Track): Board[] {
  const zones = brakingZones(track).filter((z) => z.turnIn - z.brake >= SHORTEST_BRAKING);
  return zones.flatMap((z) =>
    DISTANCES.map((d) => ({
      text: `${d}` as Board['text'],
      s: mod(z.turnIn - d, track.length),
      side: -z.inside as -1 | 1,
    })),
  );
}

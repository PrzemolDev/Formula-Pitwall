/** Gdzie stoją tablice odległości do zakrętu. Bez grafiki, żeby dało się to sprawdzić testem. */
import { brakingZones, type BrakingZone } from '../../sim/corners.ts';
import { mod, type Track } from '../../sim/track.ts';

/** Odległości na tablicach i najkrótsze hamowanie (m), przed którym mają sens. */
const DISTANCES = [150, 100, 50] as const;
const SHORTEST_BRAKING = 30;

export interface Board {
  readonly text: '150' | '100' | '50';
  /** Metry od linii startu i strona toru: 1 = prawa. */
  readonly s: number;
  readonly side: -1 | 1;
  /** Kolejny numer mocnego hamowania, od 0, i nazwa zakrętu, przed którym stoi tablica. */
  readonly zone: number;
  readonly corner: string;
}

/**
 * Hamowania toru, każde raz. Hamowanie, które zaczyna się przed metą, a kończy za nią, symulacja podaje dwa razy: urwane
 * na początku listy i całe na końcu. Tu zostaje całe, bo inaczej przed takim zakrętem stałyby podwójne tablice.
 */
export function zonesOf(track: Track): readonly BrakingZone[] {
  const zones = brakingZones(track);
  const [first, last] = [zones[0], zones.at(-1)];
  const twice = first && last && first !== last && last.apex - track.length > first.brake;
  return twice ? zones.slice(1) : zones;
}

/** Mocne hamowania, przed którymi tablice mają sens. */
export const heavyZones = (track: Track): BrakingZone[] =>
  zonesOf(track).filter((z) => z.turnIn - z.brake >= SHORTEST_BRAKING);

/** Zakręt, do którego prowadzi hamowanie: najbliższy szczyt od miejsca skrętu do przodu. */
function cornerOf(track: Track, turnIn: number): string {
  const ahead = (s: number): number => mod(s - turnIn + 40, track.length);
  const first = [...track.corners].sort((a, b) => ahead(a.s) - ahead(b.s))[0];
  return first && ahead(first.s) < 300 ? first.name : '';
}

/** Tablice przed mocnymi hamowaniami. Odległość liczy się wzdłuż toru od miejsca, w którym auta zaczynają skręcać. */
export function distanceBoards(track: Track): Board[] {
  return heavyZones(track).flatMap((z, zone) => {
    const corner = cornerOf(track, z.turnIn);
    return DISTANCES.map((d) => ({
      text: `${d}` as Board['text'],
      s: mod(z.turnIn - d, track.length),
      side: -z.inside as -1 | 1,
      zone,
      corner,
    }));
  });
}

/**
 * Kontrola otoczenia dowolnego toru: co wymaga ręcznej poprawki i w którym miejscu. Czyta gotowy spis obiektów
 * i prawdziwe położenia tablic, więc widzi to samo, co gracz. Korzystają z niej `npm run otoczenie`, testy i podgląd.
 */
import { halfAt, mod, openAt, wallFace, type Track } from '../../sim/track.ts';
import type { ScenePath } from '../scene/path.ts';
import { houseAt } from './houses.ts';
import { besideHouse, crowded, type Kind, type ObjectList } from './objects.ts';
import { seenFrom } from './sight.ts';
import type { Spot } from './signs.ts';

export interface Problem {
  readonly id: string;
  /** Metry od linii startu; null, gdy uwaga nie dotyczy jednego miejsca. */
  readonly s: number | null;
  readonly kind: 'poprawka' | 'przeszkoda' | 'ściana' | 'podpora' | 'tłok' | 'widok';
  readonly text: string;
}

/** Tabliczkę widać z kamery wyścigu krócej: przy 300 km/h to mniej niż jedna piąta sekundy. */
const SHORT_VIEW = 15;
/** Szeroki ekran stoi za bandą i mija się go z boku, więc wystarczy mniej. */
const SHORT_SCREEN = 4;
/** Obiekty, z których kierowca coś odczytuje. */
const READ: ReadonlySet<Kind> = new Set([
  ...(['tablica', 'drs-strefa', 'drs-pomiar', 'meta', 'sektor', 'panel', 'telebim'] as const),
]);
/** Znak, który wisi wyżej nad jezdnią, nikomu nie przeszkadza (m). */
const HEADROOM = 3;

export function problems(track: Track, path: ScenePath, list: ObjectList, spots: readonly Spot[]): Problem[] {
  const out: Problem[] = list.wrong.map((text) => ({ id: text.split(':')[0]!, s: null, kind: 'poprawka', text }));
  const at = new Map(list.objects.map((o) => [o.id, o]));
  for (const spot of spots) {
    const { id, s, side, face } = spot;
    const note = (kind: Problem['kind'], text: string): void => void out.push({ id, s, kind, text });
    const ground = path.at(s).y;
    const low = Math.min(...face.map((p) => p[1])) - ground;
    // najbliższy punkt toru, także innego jego fragmentu, na przykład po drugiej stronie nawrotu
    const nearest = Math.min(...face.map(([x, , z]) => path.near(x, z)[0]));
    if (low < HEADROOM && nearest < halfAt(track, s))
      note('przeszkoda', `wystaje ${(halfAt(track, s) - nearest).toFixed(1)} m nad jezdnię`);
    const here = path.at(s);
    const outer = Math.max(...face.map(([x, , z]) => ((z - here.z) * here.tx - (x - here.x) * here.tz) * side));
    const house = houseAt(track, s, side);
    if (outer > house) note('ściana', `wchodzi ${(outer - house).toFixed(1)} m w ścianę budynku`);
    const [cx, cz] = [0, 2].map((k) => face.reduce((a, p) => a + p[k]!, 0) / face.length) as [number, number];
    const lateral = (cz - here.z) * here.tx - (cx - here.x) * here.tz;
    const kind = at.get(id)?.kind;
    const screen = kind === 'telebim' || kind === 'wieza';
    // za bandą stoją tylko obiekty, które się o nią opierają; tam, gdzie band nie ma, nie mają na czym wisieć
    if (!screen && Math.abs(lateral) > wallFace(track, s, side) - 0.4 && openAt(track, s, side))
      note('podpora', 'w tym miejscu nie ma bandy, więc tabliczka nie ma na czym wisieć');
    const width = Math.hypot(face[1]![0] - face[0]![0], face[1]![2] - face[0]![2]);
    const seen = seenFrom(track, s, lateral, width, Math.max(...face.map((p) => p[1])) - ground);
    if (kind !== 'wieza' && seen < (screen ? SHORT_SCREEN : SHORT_VIEW))
      note('widok', `kamera wyścigu obejmuje całość dopiero z ${seen} m`);
  }
  for (const o of list.objects)
    if (!besideHouse(track, o, o.s))
      out.push({ id: o.id, s: o.s, kind: 'ściana', text: 'stoi za bandą w budynku, a w pobliżu nie ma luki' });
  for (const [a, b, apart] of crowded(track, list.objects)) {
    // dwie budki obok siebie nic nie psują: liczy się to, czy coś zasłania znak, panel albo ekran
    if (!READ.has(a.kind) && !READ.has(b.kind)) continue;
    out.push({
      ...{ id: a.id, s: a.s, kind: 'tłok' },
      text: `${apart.toFixed(0)} m od ${b.id}, po tej samej stronie toru`,
    });
  }
  // kolejność jazdy, a na początku uwagi do samego planu
  return out.sort((a, b) => (a.s ?? -1) - (b.s ?? -1) || a.id.localeCompare(b.id));
}

/** Ile obiektów każdego rodzaju stoi przy torze. */
export function counts({ objects }: ObjectList): ReadonlyArray<readonly [string, number]> {
  const n = new Map<string, number>();
  for (const { kind } of objects) n.set(kind, (n.get(kind) ?? 0) + 1);
  return [...n];
}

/** Metry w zapisie z planu toru: "655L" albo "685P". */
export const metres = (track: Track, s: number, side: number): string =>
  `${Math.round(mod(s, track.length))}${side < 0 ? 'L' : 'P'}`;

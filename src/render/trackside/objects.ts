/**
 * Spis wszystkiego, co stoi przy torze, już po ręcznych poprawkach. To jedno źródło położeń: korzysta z niego
 * rysowanie, wolne miejsca w drzewach i budynkach oraz narzędzie kontrolne, więc wyłączony obiekt nie zostawia po
 * sobie dziury, a przesunięty nie blokuje starego miejsca. Same dane, bez grafiki.
 */
import type { PitLane } from '../../sim/pit/lane.ts';
import { along, pitLane, uOf } from '../../sim/pit/lane.ts';
import { GRID } from '../../sim/params.ts';
import { halfAt, mod, wallFace, type Track } from '../../sim/track.ts';
import { distanceBoards, heavyZones } from '../scene/boards.ts';
import { houseAt } from './houses.ts';
import { planFor, type Place, type Side, type TrackPlan } from './places.ts';
import { seenFrom } from './sight.ts';

export type Kind =
  | 'tablica'
  | 'drs-strefa'
  | 'drs-pomiar'
  | 'sektor'
  | 'meta'
  | 'panel'
  | 'posterunek'
  | 'telebim'
  | 'wieza'
  | 'kamera'
  | 'fotograf'
  | 'woz'
  | 'brama'
  | 'zegar'
  | 'swiatla-startu'
  | 'wjazd-do-alei';

export interface TrackObject extends Place {
  readonly id: string;
  readonly kind: Kind;
  /** Napis: odległość, numer sektora albo nazwa posterunku. */
  readonly text: string;
  /** Szerokość ekranu (m). */
  readonly width: number;
}

export interface Zone {
  readonly detection: number;
  readonly activation: number;
}

export interface ObjectList {
  readonly objects: readonly TrackObject[];
  /** Czego nie ma i dlaczego. */
  readonly omitted: ReadonlyArray<{ readonly id: string; readonly reason: string }>;
  /** Poprawki, których nie da się użyć: literówka w nazwie albo zakazane przesunięcie. */
  readonly wrong: readonly string[];
}

/** Promień wolnego miejsca (m) wokół obiektu: drzewa tam nie rosną, a budynki się rozstępują. */
export const CLEAR: Readonly<Partial<Record<Kind, number>>> = {
  tablica: 12,
  'drs-strefa': 12,
  'drs-pomiar': 12,
  panel: 12,
  posterunek: 9,
  kamera: 9,
  fotograf: 9,
  zegar: 9,
  woz: 9,
  telebim: 16,
  wieza: 16,
};

/** Nazwa zakrętu bez polskich i francuskich znaków: z niej powstają nazwy tablic, które nie zależą od metrów. */
export const plainName = (name: string): string =>
  name
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[^a-z0-9]+/g, (x) => (/^[\u0300-\u036f]+$/.test(x) ? '' : '-'))
    .replace(/^-|-$/g, '');

/** Tablica stoi najdalej tyle metrów za krawędzią jezdni, a przy bliższej bandzie wisi na niej. */
const sideways = (track: Track, s: number, side: Side): number =>
  side * Math.min(wallFace(track, s, side), halfAt(track, s) + 6.6);

/** Czy w tym miejscu, obok toru, nie biegnie inny fragment toru. */
export function clearOfTrack(track: Track, s: number, lateral: number, room: number): boolean {
  const { n, ds, x, z, tx, tz } = track;
  const i = mod(Math.round(s / ds), n);
  const [px, pz] = [x[i]! - tz[i]! * lateral, z[i]! + tx[i]! * lateral];
  const reach = Math.ceil((Math.abs(lateral) + 12) / ds);
  const step = Math.max(1, Math.round(2 / ds));
  for (let k = reach; k <= n - reach; k += step) {
    const j = (i + k) % n;
    if (Math.hypot(x[j]! - px, z[j]! - pz) < halfAt(track, j * ds) + room) return false;
  }
  return true;
}

const besideLane = (lane: PitLane | null, track: Track, s: number, side: Side): boolean => {
  if (!lane || lane.side !== side) return false;
  const rel = s > track.length / 2 ? s - track.length : s;
  if (rel < lane.s[0]! || rel > lane.s[lane.n - 1]!) return false;
  return Math.abs(along(lane, lane.lateral, uOf(lane, rel))) < halfAt(track, s) + 14;
};

/** Strona, po której wszystkie tablice jednego hamowania widać z największej odległości. */
function boardSide(track: Track, lane: PitLane | null, places: readonly Place[]): Side {
  const usual = places[0]!.side;
  const worth = (side: Side): number =>
    Math.min(
      ...places.map(({ s }) => {
        const lateral = sideways(track, s, side);
        if (besideLane(lane, track, s, side) || !clearOfTrack(track, s, lateral, 4)) return -1;
        return seenFrom(track, s, lateral, 4.8, 2.4);
      }),
    );
  // zewnętrzna strona zakrętu zostaje, dopóki druga nie daje wyraźnie więcej
  return worth(-usual as Side) > worth(usual) + 4 ? (-usual as Side) : usual;
}

/** Ile metrów wzdłuż toru zajmuje obiekt z obu stron środka i czy wolno go przesunąć. */
const ROOM: Readonly<Partial<Record<Kind, number>>> = {
  tablica: 5,
  'drs-strefa': 5,
  'drs-pomiar': 5,
  meta: 4,
  sektor: 3,
  wieza: 4,
  telebim: 8,
  panel: 4,
  posterunek: 4,
  zegar: 3,
  kamera: 3,
  woz: 5,
  fotograf: 3,
};
/** Ile metrów za bandą potrzebuje obiekt, który tam stoi. Znaki i panele wiszą na bandzie, więc mieszczą się przed nią. */
const BEHIND: Readonly<Partial<Record<Kind, number>>> = {
  posterunek: 3.4,
  telebim: 3,
  kamera: 2.6,
  woz: 4.2,
  fotograf: 1.7,
};
const FIXED: ReadonlySet<Kind> = new Set(['tablica', 'drs-strefa', 'drs-pomiar', 'meta', 'sektor', 'wjazd-do-alei']);

/** Czy obiekt stojący za bandą nie wchodzi w ścianę budynku. */
export const besideHouse = (track: Track, { kind, side, away }: TrackObject, s: number): boolean => {
  const need = BEHIND[kind];
  return need === undefined || away !== undefined || houseAt(track, s, side) - wallFace(track, s, side) >= need;
};

/** Wszystkie obiekty toru po poprawkach. zones: strefy DRS tego wyścigu; pusta lista to wyścig bez DRS. */
export function objectsOf(
  track: Track,
  {
    plan = planFor(track),
    zones = track.drs,
    lane = null,
  }: { plan?: TrackPlan; zones?: readonly Zone[]; lane?: PitLane | null } = {},
): ObjectList {
  const { length } = track;
  const all: TrackObject[] = [];
  const omitted: Array<{ id: string; reason: string }> = [];
  const wrong: string[] = [];
  const known = new Set<string>();
  const add = (kind: Kind, id: string, place: Place, text = '', width = 0): void => {
    known.add(id);
    if (plan.off.includes(id)) return void omitted.push({ id, reason: 'wyłączony ręcznie w planie toru' });
    const { s, ...rest } = plan.fix[id] ?? {};
    if (s !== undefined && kind === 'tablica')
      wrong.push(`${id}: tablicy z odległością nie wolno przesuwać wzdłuż toru`);
    const at = kind === 'tablica' || s === undefined ? place.s : s;
    const { side, away, inset, up } = { ...place, ...rest };
    all.push({
      ...{ id, kind, text, width, s: at >= 0 && at < length ? at : mod(at, length), side },
      ...(away === undefined ? {} : { away }),
      ...(inset === undefined ? {} : { inset }),
      ...(up === undefined ? {} : { up }),
    });
  };

  // tablice odległości: nazwa pochodzi od zakrętu, a miejsce od punktu skrętu, więc liczba zawsze się zgadza
  const heavy = heavyZones(track);
  const boards = distanceBoards(track);
  const used = new Map<string, number>();
  heavy.forEach((z, k) => {
    const own: Array<{ text: string; s: number; side: Side }> = boards.filter((b) => b.zone === k);
    if (plan.far.includes(k)) own.unshift({ text: '200', s: mod(z.turnIn - 200, length), side: own[0]!.side });
    const base = plainName(boards.find((b) => b.zone === k)!.corner) || `hamowanie-${k + 1}`;
    const twice = (used.get(base) ?? 0) + 1;
    used.set(base, twice);
    const name = twice > 1 ? `${base}-${twice}` : base;
    const side = plan.automatic ? boardSide(track, lane, own) : own[0]!.side;
    // tuż za poprzednim zakrętem kierowca jeszcze skręca, więc daleka tablica tylko by myliła
    const before = heavy.length > 1 ? heavy[mod(k - 1, heavy.length)]! : null;
    const free = before ? mod(z.turnIn - before.apex, length) : length;
    for (const b of own) {
      const id = `tablica-${b.text}-${name}`;
      if (plan.automatic && Number(b.text) + 20 > free) {
        known.add(id);
        omitted.push({ id, reason: `stałaby jeszcze w poprzednim zakręcie (${Math.round(b.s)} m)` });
      } else add('tablica', id, { s: b.s, side }, b.text);
    }
  });

  // DRS: pomiar po jednej stronie, początek strefy po obu; koniec strefy to miejsce skrętu, gdzie stoją już tablice
  zones.forEach((z, i) => {
    add('drs-pomiar', `drs-pomiar-${i + 1}`, { s: z.detection, side: 1 }, 'POMIAR');
    for (const side of [-1, 1] as const)
      add('drs-strefa', `drs-strefa-${i + 1}-${side < 0 ? 'lewa' : 'prawa'}`, { s: z.activation, side }, 'DRS');
  });
  for (const side of [-1, 1] as const) {
    const name = side < 0 ? 'lewa' : 'prawa';
    // tabliczka mówi, który sektor się zaczyna, tak samo jak przełącza się minimapa i pomiar czasu
    track.sectorEnds.forEach((s, i) => add('sektor', `sektor-${i + 2}-${name}`, { s, side }, `S${i + 2}`));
    add('meta', `meta-${name}`, { s: 0.2, side }, 'META');
  }
  if (lane) add('wjazd-do-alei', 'wjazd-do-alei', { s: along(lane, lane.s, lane.enter) - 45, side: lane.side }, 'PIT');

  plan.lights.forEach((p, i) => add('panel', `panel-${i + 1}`, p));
  plan.posts.forEach((p) => add('posterunek', `posterunek-${p.name}`, p, p.name));
  plan.screens.forEach((p, i) => add('telebim', `telebim-${i + 1}`, p, '', p.width));
  plan.towers.forEach((p, i) => add('wieza', `wieza-${i + 1}`, p, '', 2.9));
  const lists = { kamera: plan.cameras, fotograf: plan.photographers, woz: plan.vehicles } as const;
  for (const [kind, places] of Object.entries(lists))
    places.forEach((p, i) => add(kind as Kind, `${kind}-${i + 1}`, p));
  plan.gates.forEach((p, i) => add('brama', `brama-${i + 1}`, p));
  plan.clocks.forEach((p, i) => add('zegar', `zegar-${i + 1}`, p));
  // powtarzacze świateł startowych wzdłuż pól, po stronie bez alei
  const lightSide = lane?.side === -1 ? 1 : -1;
  for (let m = 26, k = 1; m < GRID.first + 11 * GRID.spacing + 6; m += 34, k++)
    add('swiatla-startu', `swiatla-startu-${k}`, { s: -m, side: lightSide });

  for (const id of [...Object.keys(plan.fix), ...plan.off])
    if (!known.has(id) && !/^(droga|siatka|limit)-/.test(id)) wrong.push(`${id}: nie ma takiego obiektu`);
  return { objects: plan.automatic ? spread(track, lane, all, omitted) : outOfHouses(track, all), omitted, wrong };
}

/** Na mapie toru budka bywa narysowana na domu, bo naprawdę stoi w przejściu. Tu przesuwa się do najbliższej luki. */
function outOfHouses(track: Track, all: readonly TrackObject[]): TrackObject[] {
  const fits = (o: TrackObject, s: number): boolean =>
    besideHouse(track, o, s) &&
    clearOfTrack(track, s, o.side * wallFace(track, s, o.side), 3) &&
    all.every((p) => p === o || p.side !== o.side || !ROOM[p.kind] || Math.abs(p.s - s) >= 7);
  return all.map((o) => {
    if (besideHouse(track, o, o.s)) return o;
    for (let d = 1; d <= 30; d++)
      for (const by of [d, -d]) {
        const s = mod(o.s + by, track.length);
        if (fits(o, s)) return { ...o, s };
      }
    return o;
  });
}

/** O ile metrów wzdłuż toru wolno przesunąć obiekt, który nie ma własnego punktu pomiaru. */
const SHIFTS = [0, 8, -8, 16, -16, 24, -24, 32, -32, 45, -45, 60, -60];

/** Rozsuwa obiekty planu automatycznego: ważniejsze stoją na swoim miejscu, a reszta szuka wolnego obok. */
function spread(
  track: Track,
  lane: PitLane | null,
  all: readonly TrackObject[],
  omitted: Array<{ id: string; reason: string }>,
): TrackObject[] {
  const kept: TrackObject[] = [];
  const gap = (a: number, b: number): number => {
    const d = mod(a - b, track.length);
    return Math.min(d, track.length - d);
  };
  const free = (o: TrackObject, s: number): boolean => {
    const room = ROOM[o.kind];
    if (room === undefined) return true;
    if (!clearOfTrack(track, s, sideways(track, s, o.side), 3)) return false;
    if (besideLane(lane, track, s, o.side) && !FIXED.has(o.kind)) return false;
    if (!besideHouse(track, o, s)) return false;
    return kept.every((k) => k.side !== o.side || !ROOM[k.kind] || gap(k.s, s) >= room + ROOM[k.kind]!);
  };
  const order = Object.keys(ROOM);
  const rank = (o: TrackObject): number => (order.includes(o.kind) ? order.indexOf(o.kind) : order.length);
  for (const o of [...all].sort((a, b) => rank(a) - rank(b))) {
    if (FIXED.has(o.kind)) {
      // liczba na tablicy i punkt pomiaru są prawdziwe tylko w swoim miejscu: zostaje zmiana strony albo rezygnacja
      const other = { ...o, side: -o.side as Side };
      if (free(o, o.s)) kept.push(o);
      else if (o.kind !== 'tablica' && o.kind !== 'drs-pomiar')
        omitted.push({ id: o.id, reason: 'brak wolnego miejsca' });
      else if (free(other, o.s)) kept.push(other);
      else omitted.push({ id: o.id, reason: 'brak wolnego miejsca po obu stronach toru' });
      continue;
    }
    // panel i posterunek są ważniejsze od strony toru, a ekran i kamera mają sens tylko po swojej
    const sides = o.kind === 'panel' || o.kind === 'posterunek' ? [o, { ...o, side: -o.side as Side }] : [o];
    const places = SHIFTS.flatMap((d) => sides.map((p) => ({ ...p, s: mod(p.s + d, track.length) })));
    // z wolnych miejsc ekran bierze to, z którego kamera wyścigu widzi go najdłużej
    const seen = (p: TrackObject): number =>
      seenFrom(track, p.s, p.side * (wallFace(track, p.s, p.side) + p.width / 2), p.width * 0.9, p.width);
    const found =
      o.kind === 'telebim'
        ? places
            .filter((p) => free(p, p.s))
            .reduce<TrackObject | undefined>((a, b) => (a && seen(a) >= seen(b) ? a : b), undefined)
        : places.find((p) => free(p, p.s));
    if (found) kept.push(found);
    else omitted.push({ id: o.id, reason: 'brak wolnego miejsca w promieniu 60 m' });
  }
  // kolejność jak w spisie, żeby ten sam tor dawał zawsze ten sam wynik
  const place = new Map(all.map((o, i) => [o.id, i]));
  return kept.sort((a, b) => place.get(a.id)! - place.get(b.id)!);
}

/** Pary obiektów po tej samej stronie, które stoją za blisko siebie, więc jeden zasłania drugi. */
export function crowded(
  track: Track,
  objects: readonly TrackObject[],
): Array<readonly [TrackObject, TrackObject, number]> {
  const out: Array<readonly [TrackObject, TrackObject, number]> = [];
  objects.forEach((a, i) => {
    for (const b of objects.slice(i + 1)) {
      if (a.side !== b.side || !ROOM[a.kind] || !ROOM[b.kind]) continue;
      const d = mod(a.s - b.s, track.length);
      const apart = Math.min(d, track.length - d);
      if (apart < ROOM[a.kind]! + ROOM[b.kind]!) out.push([a, b, apart]);
    }
  });
  return out;
}

/** Wolne miejsce wokół znaków, paneli, posterunków i ekranów: dokładnie tam, gdzie obiekty naprawdę stoją. */
export function clearings(track: Track, plan = planFor(track)): Array<readonly [number, Side, number]> {
  return objectsOf(track, { plan, lane: pitLane(track) }).objects.flatMap(({ kind, s, side }) =>
    CLEAR[kind] ? [[s, side, CLEAR[kind]!] as const] : [],
  );
}

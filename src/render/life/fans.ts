/**
 * Kto siedzi na trybunach: miejsca, grupy, ubrania i wolne krzesełka. Same dane z osobnego, stałego ziarna obrazu,
 * więc widownia jest zawsze taka sama, a wyścig nic o niej nie wie.
 */
import { mod } from '../../sim/track.ts';
import type { ScenePath } from '../scene/path.ts';
import type { CrowdStand } from '../scene/seats.ts';

/** Odstęp krzesełek i wolne miejsce z każdej strony przejścia oraz przy końcu rzędu (m). */
const PITCH = 0.56;
const AISLE = 0.62;
const EDGE = 0.4;
/** Długość kawałka trybuny, który karta rysuje albo pomija w całości (m). */
export const BLOCK = 22;
/** Zwykła część zajętych miejsc. */
const USUAL = 0.9;

export interface Fan {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  /** Kierunek siedzenia: kąt od osi x w stronę osi z (rad). */
  readonly yaw: number;
  /** Miejsce wzdłuż toru (m od linii startu). */
  readonly s: number;
  /** Własna liczba osoby, 0..1: od niej zależą opóźnienia i temperament. */
  readonly seed: number;
  readonly size: number;
  readonly shirt: string;
  readonly legs: string;
  readonly hat: string;
  readonly skin: string;
  /** Czapka z daszkiem. */
  readonly cap: boolean;
  /** Kolory flagi w ręce albo null. */
  readonly flag: readonly [string, string] | null;
}
export interface FanBlock {
  readonly stand: string;
  readonly fans: readonly Fan[];
}

/** Barwy klubów kibica. Żadna flaga nie jest jednolicie żółta, czerwona, zielona ani niebieska jak sygnał dla kierowców. */
const CLUBS: ReadonlyArray<{ readonly shirt: string; readonly flag: readonly [string, string] }> = [
  { shirt: '#c25240', flag: ['#5b2347', '#f3ead8'] },
  { shirt: '#7560ab', flag: ['#6d49c9', '#efeaf9'] },
  { shirt: '#35827b', flag: ['#0d5f5c', '#f3ead8'] },
  { shirt: '#cf8f5e', flag: ['#1d1e22', '#d98b4c'] },
  { shirt: '#8fb6ca', flag: ['#153a63', '#bfe3f2'] },
  { shirt: '#cf90a8', flag: ['#e58aad', '#24476f'] },
];
const SHIRTS = [
  '#e9e4d8',
  '#f4f1ea',
  '#c9ccd2',
  '#2b2e36',
  '#3f4654',
  '#8a93a0',
  '#9c4a3c',
  '#3e6a9a',
  '#4d7a5a',
  '#c9a15a',
  '#b7c4b0',
  '#6b5a78',
];
const LEGS = ['#2a2d35', '#3a4252', '#4b5a72', '#6a6458', '#23252b', '#8c8373'];
const HAIR = ['#2a2320', '#1c1a1a', '#5c3c22', '#7a5a38', '#b08a55', '#8b8782'];
const CAPS = ['#e9e4d8', '#22252c', '#c8402f', '#31507c', '#d9d2c0'];
const SKIN = ['#d9ae8b', '#c9946d', '#b27d58', '#80502f', '#e0ba98', '#5f3d2a'];

/** Kolejne liczby 0..1 z jednego ziarna, takie same w każdej przeglądarce. */
export function visualRandom(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
/** Ziarno z nazwy trybuny: dołożenie nowej trybuny nie zmienia ludzi na pozostałych. */
const seedOf = (name: string): number => {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
  return h >>> 0;
};

/** raise: ile metrów nad rzędem z danych są biodra siedzącej osoby. fill: widownia z planu toru, 0..1 po nazwie. */
export function fansOf(
  path: ScenePath,
  stands: readonly CrowdStand[],
  raise: number,
  fill: Readonly<Record<string, number>> = {},
): FanBlock[] {
  return stands.flatMap((stand) => (fill[stand.id] === 0 ? [] : fansOn(path, stand, raise, fill[stand.id] ?? USUAL)));
}

/** Ilu widzów ma każda trybuna, a gdy nie ma ich wcale, to dlaczego. Do kontroli toru. */
export interface Audience {
  readonly id: string;
  readonly fans: number;
  readonly reason: string | null;
}
export function audience(
  stands: readonly CrowdStand[],
  blocks: readonly FanBlock[],
  fill: Readonly<Record<string, number>> = {},
): Audience[] {
  const known = new Set(stands.map((s) => s.id));
  const out = stands.map(({ id, rows }) => {
    const fans = blocks.reduce((n, b) => n + (b.stand === id ? b.fans.length : 0), 0);
    const why = !rows.length
      ? 'trybuna nie ma rzędów'
      : fill[id] === 0
        ? 'pusta według planu toru'
        : 'rzędy są za krótkie';
    return { id, fans, reason: fans ? null : why };
  });
  for (const id of Object.keys(fill))
    if (!known.has(id)) out.push({ id, fans: 0, reason: 'plan toru podaje trybunę, której nie ma' });
  return out;
}

function fansOn(path: ScenePath, { id, s, rows, face }: CrowdStand, raise: number, fill: number): FanBlock[] {
  const random = visualRandom(seedOf(id));
  const pick = <V>(list: readonly V[]): V => list[Math.floor(random() * list.length)]!;
  const yaw = Math.atan2(face[1], face[0]);
  // wzdłuż rzędów: w tę stronę, w którą biegnie tor przy tej trybunie
  const [from, to] = [path.at(s[0]), path.at(s[1])];
  const long = mod(s[1] - s[0], path.len);
  const road = [to.x - from.x, to.z - from.z] as const;
  const across = road[0] ** 2 + road[1] ** 2 || 1;
  const place = (x: number, z: number): number => {
    const t = ((x - from.x) * road[0] + (z - from.z) * road[1]) / across;
    return mod(s[0] + Math.min(1, Math.max(0, t)) * long, path.len);
  };
  const side = [-face[1], face[0]] as const;
  // część trybuny bywa pełniejsza, a część luźniejsza
  const fullness = fill - 0.06 + random() * 0.12;
  const waves = [random() * 6.3, random() * 6.3] as const;
  const blocks = new Map<number, Fan[]>();
  const origin = rows[0]?.a ?? [0, 0, 0];
  for (const { a, b, aisles } of rows) {
    const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const length = Math.hypot(dx, dz);
    const seats = Math.floor((length - 2 * EDGE) / PITCH);
    const start = (length - (seats - 1) * PITCH) / 2;
    let group = 0;
    let club: (typeof CLUBS)[number] | null = null;
    for (let k = 0; k < seats; k++) {
      const along = start + k * PITCH;
      if (group <= 0) {
        // nowa grupa: od jednej do sześciu osób, często w tych samych barwach
        group = 1 + Math.floor(random() * random() * 6);
        club = random() < 0.42 ? pick(CLUBS) : null;
        const local = fullness + 0.09 * Math.sin(along * 0.11 + waves[0]) + 0.06 * Math.sin(a[1] * 0.9 + waves[1]);
        if (random() > local) group = -1;
      }
      if (group < 0) {
        // kilka wolnych miejsc między grupami
        group = random() < 0.4 ? -1 : 0;
        continue;
      }
      group--;
      if (aisles.some((t) => Math.abs(t * length - along) < AISLE)) continue;
      const t = along / length;
      const jitter = (random() - 0.5) * 0.12;
      const [x, z] = [a[0] + dx * t + side[0] * jitter, a[2] + dz * t + side[1] * jitter];
      const child = random() < 0.08;
      const fits = club && random() < 0.75;
      const cap = random() < 0.42;
      const hat = cap ? (club && random() < 0.6 ? club.shirt : pick(CAPS)) : pick(HAIR);
      const fan: Fan = {
        x,
        y: a[1] + dy * t + raise,
        z,
        yaw: yaw + (random() - 0.5) * 0.3,
        s: place(x, z),
        seed: random(),
        size: child ? 0.72 + random() * 0.08 : 0.93 + random() * 0.14,
        shirt: fits ? club!.shirt : pick(SHIRTS),
        legs: pick(LEGS),
        hat,
        skin: pick(SKIN),
        cap,
        flag: random() < (club ? 0.06 : 0.008) ? (club ?? pick(CLUBS)).flag : null,
      };
      const key = Math.floor(((x - origin[0]) * side[0] + (z - origin[2]) * side[1]) / BLOCK);
      const block = blocks.get(key);
      if (block) block.push(fan);
      else blocks.set(key, [fan]);
    }
  }
  return [...blocks.values()].map((fans) => ({ stand: id, fans }));
}

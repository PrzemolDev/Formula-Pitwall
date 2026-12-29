/**
 * Znaki i linie: tablice przed zakrętami, DRS, sektory, meta, numery pól startowych oraz oznaczenia alei serwisowej.
 * Położenia pochodzą z danych, których używa symulacja. Niczego nie dodają do zasad gry.
 */
import { along, type PitLane } from '../../sim/pit/lane.ts';
import { PIT } from '../../sim/pit/params.ts';
import { GRID } from '../../sim/params.ts';
import { mod, type Track } from '../../sim/track.ts';
import { inLane } from '../pit/where.ts';
import { distanceBoards } from '../scene/boards.ts';
import { WALL_MOUNT, type Ground } from './ground.ts';
import { FONT, Frame, type Atlas, type Decals, type Solids, type V3 } from './kit.ts';
import { placed, type Place, type Side, type TrackPlan } from './places.ts';

/** Odchylenie od pionu (rad): z helikoptera widać napis, a z toru nadal jest czytelny. */
export const TILT = 0.95;
/** Kamera patrzy na skos zza prawego boku auta, więc tablice są lekko obrócone w jej stronę. */
export const TURN = -0.22;
const STEEL = '#3a3e45';
const BACK = '#565b63';

export interface Kit {
  readonly solids: Solids;
  /** Oprawy lamp: świecą własnym światłem, bez wpływu słońca i cienia. */
  readonly glow: Solids;
  /** Napisy na tablicach. */
  readonly faces: Decals;
  /** Farba na asfalcie. */
  readonly paint: Decals;
  readonly atlas: Atlas;
  readonly ground: Ground;
  readonly plan: TrackPlan;
}

/** Kolory i wzory wspólne dla wszystkich torów. */
export function cells(a: Atlas) {
  const drs = (text: string, back: string, ink: string): string =>
    a.cell(`drs-${text}`, 256, 128, back, (x, w, h) => {
      x.fillStyle = ink;
      x.fillRect(0, 0, w, 10);
      x.fillRect(0, h - 10, w, 10);
      x.font = `900 ${text === 'DRS' ? 108 : 58}px ${FONT}`;
      x.fillText(text, w / 2, h * 0.55, w * 0.88);
    });
  const limit = (kmh: number, end: boolean): string =>
    a.cell(`limit-${kmh}-${end}`, 128, 128, '#f7f6f2', (x, w, h) => {
      x.strokeStyle = end ? '#55595f' : '#d5281c';
      x.lineWidth = 15;
      x.beginPath();
      x.arc(w / 2, h / 2, 50, 0, 7);
      x.stroke();
      x.fillStyle = end ? '#55595f' : '#0c0d0f';
      x.font = `900 62px ${FONT}`;
      x.fillText(`${kmh}`, w / 2, h * 0.54);
      if (!end) return;
      x.beginPath();
      x.moveTo(24, h - 24);
      x.lineTo(w - 24, 24);
      x.stroke();
    });
  return {
    white: a.cell('white', 16, 16, '#efeee8', () => undefined),
    orange: a.cell('orange', 16, 16, '#f0762b', () => undefined),
    distance: (text: string): string =>
      a.cell(`m-${text}`, 256, 128, '#f7f6f2', (x, w, h) => {
        if (text === '50') {
          x.fillStyle = '#e5402a';
          x.fillRect(0, 0, w, 14);
          x.fillRect(0, h - 14, w, 14);
        }
        x.fillStyle = '#0c0d0f';
        x.font = `900 122px ${FONT}`;
        x.fillText(text, w / 2, h * 0.55, w - 20);
      }),
    detection: drs('POMIAR', '#f7f6f2', '#0f5a35'),
    activation: drs('DRS', '#0f5a35', '#ffffff'),
    sector: (n: number): string => a.text(`S${n}`, '#2a2d33', '#f4f1ea', { w: 128, h: 96 }),
    finish: a.cell('finish', 256, 96, '#f7f6f2', (x, w, h) => {
      x.fillStyle = '#0c0d0f';
      for (let i = 0; i < 16; i++) for (const j of [0, 1]) if ((i + j) % 2) x.fillRect(i * 16, j * 10, 16, 10);
      x.font = `900 74px ${FONT}`;
      x.fillText('META', w / 2, h * 0.65, w * 0.9);
    }),
    pit: a.cell('pit', 256, 128, '#1c4fa0', (x, w, h) => {
      x.fillStyle = '#ffffff';
      x.font = `900 84px ${FONT}`;
      x.fillText('PIT', w * 0.36, h * 0.55);
      x.beginPath();
      x.moveTo(w * 0.94, h * 0.5);
      x.lineTo(w * 0.72, h * 0.2);
      x.lineTo(w * 0.72, h * 0.8);
      x.fill();
    }),
    limit,
    number: (n: number | string, back = '#17181b', ink = '#f4f1ea'): string =>
      a.text(`${n}`, back, ink, { w: 96, h: 96, size: 0.8 }),
    /** Cyfra malowana na asfalcie: tło jest przezroczyste. */
    painted: (text: string): string =>
      a.text(text, 'rgba(0,0,0,0)', '#efeee8', { w: 96, h: 96, size: 0.95, key: `p-${text}` }),
    post: (name: string): string =>
      a.text(name, '#f47b24', '#111214', { w: 128, h: 56, size: 0.86, key: `post-${name}` }),
    stand: (name: string): string =>
      a.text(name, '#17325c', '#ffffff', { w: 256, h: 64, size: 0.78, key: `stand-${name}` }),
  };
}
export type Cells = ReturnType<typeof cells>;

interface BoardLook {
  readonly width: number;
  readonly height: number;
  readonly foot?: number;
  readonly tilt?: number;
  readonly turn?: number;
}

/** Tablica z ramą, tyłem, dwiema nogami i zastrzałami, a przy ulicy z uchwytami na bandzie. */
export function board(kit: Kit, place: Place, cell: string, look: BoardLook): Frame {
  const { solids, faces, ground } = kit;
  const stand = ground.board(place, look.width);
  // na ulicy nie ma pobocza, więc tablica jest mniejsza i nie wystaje nad jezdnię
  const k = stand.wall ? 0.72 : 1;
  const [w, h] = [(look.width * k) / 2, look.height * k];
  const foot = (stand.wall ? WALL_MOUNT : (look.foot ?? 0.7)) + (place.up ?? 0);
  const base = ground.frame(place.s, place.side * stand.away, {
    yaw: (look.turn ?? TURN) + ground.turn(place.s) * 0.7,
  });
  const tilt = look.tilt ?? TILT;
  const face = base.tilted(0, foot, 0, tilt);
  solids.box(face, [-w - 0.07, w + 0.07], [-0.07, h + 0.07], [0, 0.1], STEEL);
  // tył z poprzeczkami, żeby z drugiej strony nie wyglądał jak pusta płyta
  for (const u of [0.25, 0.75]) solids.box(face, [-w, w], [h * u - 0.06, h * u + 0.06], [0.1, 0.18], BACK);
  faces.face(face, [-w, w], [0, h], -0.02, cell);
  for (const r of [-w * 0.72, w * 0.72]) {
    const top = face.at(r, h * 0.62, 0.12);
    const f = h * 0.62 * Math.sin(tilt) + 0.12 * Math.cos(tilt);
    solids.rod(base.at(r, stand.wall ? foot - 0.3 : 0, f), top, 0.06, STEEL);
    solids.rod(base.at(r, stand.wall ? foot - 0.25 : 0.1, f), face.at(r, h * 0.06, 0.1), 0.045, STEEL, 4);
  }
  return face;
}

/** Pasek farby wzdłuż toru: od, do, odległość od osi, szerokość. */
function stripe(kit: Kit, from: number, to: number, lat: (s: number) => number, width: number, cell: string): void {
  const n = Math.max(1, Math.round((to - from) / 5));
  const p = (s: number, side: number): V3 => {
    const q = kit.ground.path.at(s, lat(s) + side, 0.035);
    return [q.x, q.y, q.z];
  };
  for (let i = 0; i < n; i++) {
    const [a, b] = [from + ((to - from) * i) / n, from + ((to - from) * (i + 1)) / n];
    kit.paint.quad(p(a, -width / 2), p(a, width / 2), p(b, width / 2), p(b, -width / 2), cell);
  }
}

/** Napis albo znak na asfalcie, czytany w kierunku jazdy. */
function decal(kit: Kit, at: Frame, width: number, length: number, cell: string): void {
  const [w, l] = [width / 2, length / 2];
  kit.paint.quad(at.at(-w, 0, -l), at.at(w, 0, -l), at.at(w, 0, l), at.at(-w, 0, l), cell);
}

/** Tablice odległości. Dodatkowa 200 stoi tylko tam, gdzie hamowanie jest naprawdę długie. */
export function distances(kit: Kit, c: Cells, track: Track): void {
  const boards: Array<{ text: string; s: number; side: Side }> = [...distanceBoards(track)];
  for (const k of kit.plan.far) {
    const near = boards[k * 3]!;
    boards.push({ text: '200', s: mod(near.s - 50, track.length), side: near.side });
  }
  for (const b of boards) {
    const at = placed(kit.plan, `tablica-${b.text}-${Math.round(b.s)}`, b);
    if (at) board(kit, at, c.distance(b.text), { width: 4.8, height: 2.4 });
  }
}

export interface DrsMarks {
  readonly detection: number;
  readonly activation: number;
}

/** Strefy DRS tego wyścigu. Znak mówi, gdzie jest pomiar i strefa, a nie czy dane auto może otworzyć skrzydło. */
export function drsSigns(kit: Kit, c: Cells, zones: readonly DrsMarks[]): void {
  const { half } = kit.ground;
  const both = [-1, 1] as const;
  for (const z of zones) {
    const line = (s: number, width: number): void => stripe(kit, s, s + width, () => 0, half * 2 - 0.5, c.white);
    line(z.activation, 0.5);
    line(z.detection, 0.25);
    for (const side of both) {
      const spot = (kind: string, s: number): Place | null =>
        placed(kit.plan, `drs-${kind}-${Math.round(s)}-${side}`, { s, side });
      const start = spot('strefa', z.activation);
      if (start) board(kit, start, c.activation, { width: 5, height: 2.5 });
      const detect = side > 0 ? spot('pomiar', z.detection) : null;
      if (detect) board(kit, detect, c.detection, { width: 3.6, height: 1.8 });
    }
  }
}

/** Dyskretne tabliczki na bandzie: końce sektorów i meta. */
export function sectors(kit: Kit, c: Cells, track: Track): void {
  const marks = [
    ...track.sectorEnds.map((s, i) => ({ id: `sektor-${i + 1}`, s, cell: c.sector(i + 1), width: 1.7 })),
    { id: 'meta', s: 0.2, cell: c.finish, width: 3 },
  ];
  for (const m of marks) {
    for (const side of [-1, 1] as const) {
      const at = placed(kit.plan, `${m.id}-${side}`, { s: m.s, side });
      if (!at) continue;
      const wall = kit.ground.barrier(at.s, side);
      board(kit, { ...at, away: Math.min(wall + 0.3, kit.ground.half + 7) }, m.cell, {
        width: m.width,
        height: 1.15,
        foot: WALL_MOUNT,
      });
    }
    if (m.id !== 'meta') stripe(kit, m.s, m.s + 0.2, () => 0, kit.ground.half * 2 - 0.5, c.white);
  }
}

/** Numery pól startowych obok linii każdego pola. */
export function gridNumbers(kit: Kit, c: Cells, slots: number): void {
  const { ground } = kit;
  for (let k = 0; k < slots; k++) {
    const side = k % 2 ? 1 : -1;
    const s = -(GRID.first + k * GRID.spacing) + 2.3;
    const lat = side * Math.min(GRID.lateral + 1.95, ground.half - 1);
    decal(kit, ground.frame(s, lat, { up: 0.035 }), 0.95, 1.3, c.painted(`${k + 1}`));
  }
}

/** Wszystko, co w alei serwisowej jest namalowane albo stoi na znaku. */
export function pitSigns(kit: Kit, c: Cells, lane: PitLane, track: Track): void {
  const { ground, solids, faces } = kit;
  const { path, half } = ground;
  const at = (u: number, w: number, up = 0): Frame => {
    const p = inLane(path, lane, u, w);
    return Frame.facing({ x: p.x, y: p.y + up, z: p.z }, Math.atan2(p.tz, p.tx));
  };
  const s = (u: number): number => along(lane, lane.s, u);
  const { side, garages, limitFrom, limitTo } = lane;
  const kmh = lane.data.limitKmh;

  // ograniczenie: znak po obu stronach pasa i liczba na asfalcie, wartość z danych toru
  const city = path.cfg.city;
  const edge = city ? 4.9 : PIT.fastLane + 2.1;
  for (const [u, end] of [
    [limitFrom, false],
    [limitTo, true],
  ] as const) {
    const cell = c.limit(kmh, end);
    for (const w of [-edge, garages > 0 && !city ? edge + 5.2 : edge]) {
      const id = `limit-${end ? 'koniec' : 'start'}-${w < 0 ? 'lewy' : 'prawy'}`;
      if (kit.plan.off.includes(id)) continue;
      const base = at(u, w);
      const face = base.tilted(0, 1.9, 0, TILT);
      solids.box(face, [-0.85, 0.85], [0, 1.7], [0, 0.08], STEEL);
      faces.face(face, [-0.8, 0.8], [0.05, 1.65], -0.02, cell);
      solids.rod(base.at(0, 0, 0.75), face.at(0, 0.95, 0.06), 0.07, STEEL);
    }
    if (!end) for (const d of [7, 32]) decal(kit, at(u + d, 0, 0.05), 2.4, 3.2, c.painted(`${kmh}`));
  }

  // wjazd: tablica z kierunkiem i zakreskowany klin, który oddziela aleję od toru
  const entry = placed(kit.plan, 'wjazd-do-alei', { s: mod(s(lane.enter) - 45, track.length), side });
  if (entry) board(kit, entry, c.pit, { width: 3.6, height: 1.8 });
  const gore = (from: number, to: number): void => {
    // białą linię krawędzi jezdni i linię pasa rysują same nawierzchnie, a tu powstaje pole między nimi
    const inner = (u: number): number => Math.abs(along(lane, lane.lateral, u)) - 3.5;
    for (let u = from; u < to; u += 4) {
      const [a, b] = [inner(u), inner(u + 4)];
      if (Math.min(a, b) < half + 0.35 || Math.min(a, b) > half + 5.5) continue;
      if (Math.max(a, b) > half + 4.4 || mod(u - from, 8) >= 4) continue;
      const p = (v: number, lat: number): V3 => {
        const q = path.at(s(v), side * lat, 0.035);
        return [q.x, q.y, q.z];
      };
      const stripeQuad: [V3, V3, V3, V3] = [p(u, half + 0.4), p(u + 1.2, half + 0.4), p(u + 3.2, b), p(u + 2, a)];
      if (side > 0) stripeQuad.reverse();
      kit.paint.quad(...stripeQuad, c.white);
    }
  };
  gore(lane.enter, limitFrom);
  gore(Math.max(limitTo, lane.leave - 130), lane.n - 1);
  // wyjazd: linia, której kierowca trzyma się do bezpiecznego powrotu na tor
  const back = s(lane.leave);
  for (let m = back - 6; m < back + 50; m += 6) stripe(kit, m, m + 3.4, () => side * (half - 0.75), 0.2, c.white);

  // stanowiska: numer garażu na asfalcie i nad bramą
  lane.stalls.forEach((u, k) => {
    decal(kit, at(u + 4.6, PIT.stall, 0.07), 1.3, 1.6, c.painted(`${k + 1}`));
    // tabliczka wystaje znad bramy jak szyld, więc czyta ją kierowca w alei i kamera nad nim
    const sign = at(u - 3, PIT.garages - 0.55, 3.5).tilted(0, 0, 0, 0.75);
    solids.box(sign, [-0.66, 0.66], [-0.05, 1.25], [0, 0.08], STEEL);
    faces.face(sign, [-0.6, 0.6], [0, 1.2], -0.02, c.number(k + 1));
  });
}

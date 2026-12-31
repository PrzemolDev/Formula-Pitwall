/**
 * Znaki i linie: tablice przed zakrętami, DRS, sektory, meta, numery pól startowych oraz oznaczenia alei serwisowej.
 * Położenia pochodzą ze spisu obiektów, a ten z danych, których używa symulacja. Niczego nie dodają do zasad gry.
 *
 * Każdy znak ma dwa rozpoznania: z daleka sylwetkę, barwę i prosty wzór (czerwone pola pod liczbą, strzałki strefy
 * DRS, stoper nad pomiarem), a z bliska napis. Napisów niczym nie brudzimy: zużycie widać tylko na ramach i nogach.
 */
import { along, type PitLane } from '../../sim/pit/lane.ts';
import { PIT } from '../../sim/pit/params.ts';
import { GRID } from '../../sim/params.ts';
import { mod } from '../../sim/track.ts';
import { inLane } from '../pit/where.ts';
import { WALL_MOUNT, type Ground } from './ground.ts';
import { FONT, Frame, type Atlas, type Decals, type Solids, type V3 } from './kit.ts';
import type { Kind, TrackObject, Zone } from './objects.ts';
import type { Place, TrackPlan } from './places.ts';

/** Odchylenie od pionu (rad): z helikoptera widać napis, a z toru nadal jest czytelny. */
export const TILT = 0.95;
/** Kamera patrzy na skos zza prawego boku auta, więc tablice są lekko obrócone w jej stronę. */
export const TURN = -0.22;
const STEEL = '#3a3e45';
const BACK = '#565b63';
/** Ciemna rama odcina białą tablicę od żwiru i nieba, a ocynkowane nogi widać na trawie. */
const FRAME = '#17191d';
const EDGE = '#4b5159';
const ZINC = '#8e949c';
const CONCRETE = '#7f8389';
const CONCRETE_TOP = '#a4a7ab';

/** Znak do sprawdzenia: skąd go widać i jak duży jest na ekranie. */
export interface Spot {
  readonly id: string;
  readonly s: number;
  readonly side: -1 | 1;
  readonly face: readonly V3[];
  /** Jaką część wysokości zajmuje najważniejszy napis albo symbol. */
  readonly glyph: number;
}

export interface Kit {
  readonly solids: Solids;
  /** Ramy znaków, paneli i ekranów. Rozmycie ruchu je omija, bo kierowca wodzi za nimi wzrokiem i czyta napis. */
  readonly sharp: Solids;
  /** Cienkie elementy, które z daleka byłyby węższe niż piksel i migały: znikają przy oddaleniu. */
  readonly fine: Solids;
  /** Oprawy lamp: świecą własnym światłem, bez wpływu słońca i cienia. */
  readonly glow: Solids;
  /** Napisy na tablicach, zawsze ostre. */
  readonly signs: Decals;
  /** Drobne napisy na budkach, trybunach i zegarach, które rozmywają się razem z nimi. */
  readonly faces: Decals;
  /** Farba na asfalcie. */
  readonly paint: Decals;
  readonly atlas: Atlas;
  readonly ground: Ground;
  readonly plan: TrackPlan;
  /** Obiekty jednego rodzaju, już po ręcznych poprawkach. */
  readonly of: (kind: Kind) => readonly TrackObject[];
  readonly spots: Spot[];
}

/** Ile czerwonych pól stoi pod liczbą: im bliżej zakrętu, tym mniej. */
const FIELDS: Readonly<Record<string, number>> = { '200': 4, '150': 3, '100': 2, '50': 1 };
/** Barwy sektorów z minimapy. */
const SECTOR: Readonly<Record<string, string>> = { S1: '#64cbff', S2: '#b799ff', S3: '#ff9973' };

/** Kolory i wzory wspólne dla wszystkich torów. */
export function cells(a: Atlas) {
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
  const drs = (on: boolean): string =>
    a.cell(`drs-${on ? 'strefa' : 'wylaczony'}`, 320, 160, on ? '#07793c' : '#3a3e45', (x, w, h) => {
      const ink = on ? '#ffffff' : '#8d939b';
      x.strokeStyle = ink;
      x.lineWidth = 9;
      x.strokeRect(9, 9, w - 18, h - 18);
      x.fillStyle = ink;
      x.font = `900 ${on ? 104 : 118}px ${FONT}`;
      x.fillText('DRS', w / 2, on ? h * 0.42 : h * 0.54, w * 0.8);
      if (on) {
        // strzałki do przodu: strefa zaczyna się tutaj
        x.lineWidth = 11;
        for (let k = -2; k <= 2; k++) {
          x.beginPath();
          x.moveTo(w / 2 + k * 50 - 17, h - 22);
          x.lineTo(w / 2 + k * 50, h - 38);
          x.lineTo(w / 2 + k * 50 + 17, h - 22);
          x.stroke();
        }
        return;
      }
      x.strokeStyle = '#c23a2c';
      x.lineWidth = 13;
      x.beginPath();
      x.moveTo(26, h - 26);
      x.lineTo(w - 26, 26);
      x.stroke();
    });
  return {
    white: a.cell('white', 16, 16, '#efeee8', () => undefined),
    orange: a.cell('orange', 16, 16, '#f0762b', () => undefined),
    distance: (text: string): string =>
      a.cell(`m-${text}`, 256, 146, '#fbfaf6', (x, w, h) => {
        x.fillStyle = '#08090b';
        x.font = `900 122px ${FONT}`;
        x.fillText(text, w / 2, 62, w - 14);
        const n = FIELDS[text] ?? 0;
        x.fillStyle = '#c4160a';
        for (let k = 0; k < n; k++) {
          // skośne pola, takie samo odliczanie jak na znakach przed zjazdem
          const left = w / 2 + (k - n / 2) * 60 + 4;
          x.beginPath();
          x.moveTo(left + 11, h - 35);
          x.lineTo(left + 52, h - 35);
          x.lineTo(left + 41, h - 8);
          x.lineTo(left, h - 8);
          x.fill();
        }
      }),
    detection: a.cell('pomiar', 384, 116, '#101215', (x, w, h) => {
      x.strokeStyle = '#ffffff';
      x.lineWidth = 7;
      x.strokeRect(7, 7, w - 14, h - 14);
      x.fillStyle = '#ffffff';
      x.font = `900 82px ${FONT}`;
      x.fillText('POMIAR', w / 2, h * 0.55, w - 40);
    }),
    /** Stoper nad napisem POMIAR: okrągły kształt odróżnia go z daleka od prostokątnej tablicy DRS. */
    stopwatch: a.cell('stoper', 128, 128, 'rgba(0,0,0,0)', (x, w, h) => {
      const [u, v] = [w / 2, h / 2];
      const disc = (r: number, color: string): void => {
        x.fillStyle = color;
        x.beginPath();
        x.arc(u, v, r, 0, 7);
        x.fill();
      };
      disc(62, '#101215');
      disc(53, '#ffffff');
      x.strokeStyle = '#101215';
      x.lineCap = 'round';
      x.lineWidth = 12;
      x.beginPath();
      x.moveTo(u, v);
      x.lineTo(u, v - 34);
      x.moveTo(u, v);
      x.lineTo(u + 24, v + 14);
      x.stroke();
    }),
    activation: drs(true),
    closed: drs(false),
    sector: (text: string): string =>
      a.cell(text, 160, 112, '#17191d', (x, w, h) => {
        x.fillStyle = SECTOR[text] ?? '#ffffff';
        x.fillRect(0, h - 16, w, 16);
        x.fillStyle = '#ffffff';
        x.font = `900 92px ${FONT}`;
        x.fillText(text, w / 2, h * 0.47, w - 20);
      }),
    finish: a.cell('finish', 256, 96, '#f7f6f2', (x, w, h) => {
      x.fillStyle = '#0c0d0f';
      for (let i = 0; i < 16; i++) for (const j of [0, 1]) if ((i + j) % 2) x.fillRect(i * 16, j * 10, 16, 10);
      x.font = `900 74px ${FONT}`;
      x.fillText('META', w / 2, h * 0.65, w * 0.9);
    }),
    pit: (side: -1 | 1): string =>
      a.cell(`pit-${side}`, 256, 128, '#1c4fa0', (x, w, h) => {
        const at = (u: number): number => (side > 0 ? u : 1 - u) * w;
        x.strokeStyle = '#ffffff';
        x.lineWidth = 7;
        x.strokeRect(7, 7, w - 14, h - 14);
        x.fillStyle = '#ffffff';
        x.font = `900 84px ${FONT}`;
        x.fillText('PIT', at(0.38), h * 0.55);
        x.beginPath();
        x.moveTo(at(0.92), h * 0.5);
        x.lineTo(at(0.72), h * 0.2);
        x.lineTo(at(0.72), h * 0.8);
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
  /** Jaką część wysokości tablicy zajmują litery. */
  readonly glyph: number;
  /** Mała tabliczka: wisi na bandzie w pełnym rozmiarze, także tam, gdzie obok jest szerokie pobocze. */
  readonly low?: boolean;
}

interface Built {
  readonly face: Frame;
  /** Połowa szerokości i wysokość po dopasowaniu do miejsca. */
  readonly w: number;
  readonly h: number;
}

/**
 * Tablica: rama z ceowników wokół płyty, żebra z tyłu i dwie nogi w betonowych stopach. Przy ulicy zamiast nóg jest
 * maszt zaciśnięty na bandzie, z poprzeczką i zastrzałami.
 */
export function board(kit: Kit, place: Place & { readonly id?: string }, cell: string, look: BoardLook): Built {
  const { sharp, signs, ground } = kit;
  const beam = 0.13;
  const stand = look.low ? ground.onBarrier(place) : ground.board(place, look.width);
  // na ulicy nie ma pobocza, więc tablica jest mniejsza i nie wystaje nad jezdnię, a przy domu staje przed ścianą
  const usual = stand.wall && !look.low ? 0.72 : 1;
  const foot = (stand.wall ? WALL_MOUNT : (look.foot ?? 0.55)) + (place.up ?? 0);
  const yaw = (look.turn ?? TURN) + ground.turn(place.s) * 0.7;
  const tilt = look.tilt ?? TILT;
  const at = (away: number): Frame => ground.frame(place.s, place.side * away, { yaw });
  const half = (look.width * usual) / 2 + beam;
  const corners = at(stand.away)
    .tilted(0, foot, 0, tilt)
    .corners([-half, half], [-beam, look.height * usual + beam], 0);
  const { away, scale } = ground.beforeHouse(stand, place, corners);
  const k = usual * scale;
  const [w, h] = [(look.width * k) / 2, look.height * k];
  const base = at(away);
  const face = base.tilted(0, foot, 0, tilt);
  // płyta i cztery belki ramy; górna krawędź łapie światło, więc zarys widać także na ciemnym tle
  sharp.box(face, [-w, w], [0, h], [0.01, 0.07], BACK);
  sharp.box(face, [-w - beam, w + beam], [-beam, 0], [-0.07, 0.12], FRAME, EDGE);
  sharp.box(face, [-w - beam, w + beam], [h, h + beam], [-0.07, 0.12], FRAME, EDGE);
  for (const r of [-w - beam, w]) sharp.box(face, [r, r + beam], [0, h], [-0.07, 0.12], FRAME, EDGE);
  for (const u of [0.22, 0.78]) sharp.box(face, [-w, w], [h * u - 0.07, h * u + 0.07], [0.07, 0.17], ZINC);
  signs.face(face, [-w, w], [0, h], -0.02, cell);
  kit.spots.push({
    id: place.id ?? cell,
    s: place.s,
    side: place.side,
    face: face.corners([-w, w], [0, h], -0.02),
    glyph: look.glyph,
  });
  const rise = (u: number): number => h * u * Math.sin(tilt) + 0.17 * Math.cos(tilt);
  if (stand.wall) {
    // miejsce bandy w układzie tablicy: tam jest zacisk, a tablica może stać trochę obok
    const at = place.side * (ground.barrier(place.s, place.side) + 0.25 - away);
    for (const u of [0.18, 0.72]) {
      const f = rise(u);
      sharp.box(base, [at - 0.3, at + 0.3], [WALL_MOUNT - 0.62, WALL_MOUNT - 0.05], [f - 0.12, f + 0.12], STEEL, EDGE);
      sharp.rod(base.at(at, WALL_MOUNT - 0.1, f), face.at(at, h * u, 0.12), 0.06, ZINC);
      for (const r of [-w * 0.75, w * 0.75])
        sharp.rod(base.at(at, WALL_MOUNT - 0.05, f), face.at(r, h * u, 0.12), 0.035, ZINC, 4);
    }
    return { face, w, h };
  }
  const f = rise(0.68);
  for (const r of [-w * 0.72, w * 0.72]) {
    sharp.box(base, [r - 0.34, r + 0.34], [-0.1, 0.3], [f - 0.6, f + 0.6], CONCRETE, CONCRETE_TOP);
    sharp.box(base, [r - 0.13, r + 0.13], [0.3, 0.34], [f - 0.2, f + 0.2], STEEL);
    sharp.rod(base.at(r, 0.3, f), face.at(r, h * 0.68, 0.12), 0.075, ZINC, 6);
    sharp.rod(base.at(r, 0.3, f - 0.45), face.at(r, h * 0.1, 0.12), 0.05, ZINC, 5);
    sharp.rod(base.at(r, 0.34, f), face.at(r, h * 0.12, 0.12), 0.04, ZINC, 4);
  }
  return { face, w, h };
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
export function distances(kit: Kit, c: Cells): void {
  for (const b of kit.of('tablica'))
    board(kit, b, c.distance(b.text), { width: 4.5, height: 2.56, foot: 0.4, glyph: 0.6 });
}

export type DrsMarks = Zone;

/**
 * Tablice stref DRS tego wyścigu. Znak mówi, gdzie jest pomiar i strefa, a nie czy dane auto może otworzyć skrzydło. closed:
 * dyrekcja wyłączyła DRS albo wyścig jest zneutralizowany, więc tablica jest szara i przekreślona.
 * Końca strefy nie oznaczamy: to miejsce skrętu, a tam stoją już tablice odległości.
 */
export function drsSigns(kit: Kit, c: Cells, closed: boolean): void {
  for (const at of kit.of('drs-strefa'))
    board(kit, at, closed ? c.closed : c.activation, { width: 5, height: 2.5, glyph: 0.46 });
  if (closed) return;
  for (const at of kit.of('drs-pomiar')) {
    const { face, w, h } = board(kit, at, c.detection, { width: 4.5, height: 1.36, glyph: 0.5 });
    // tarcza stopera na wsporniku nad napisem
    const r = 0.78 * (w / 2.25);
    const up = h + 0.13 + r;
    kit.sharp.rod(face.at(0, up, 0.02), face.at(0, up, 0.13), r, FRAME, 22);
    kit.sharp.box(face, [-0.12, 0.12], [h, up], [0.05, 0.14], ZINC);
    kit.signs.face(face, [-r, r], [up - r, up + r], -0.02, c.stopwatch);
  }
}

/** Linie DRS na jezdni: początek strefy to szeroki pas, a pomiar to dwa cienkie, więc nie da się ich pomylić. */
export function drsLines(kit: Kit, c: Cells, zones: readonly DrsMarks[]): void {
  const across = kit.ground.half * 2 - 0.5;
  for (const z of zones) {
    stripe(kit, z.activation, z.activation + 0.55, () => 0, across, c.white);
    for (const s of [z.detection, z.detection + 0.45]) stripe(kit, s, s + 0.18, () => 0, across, c.white);
  }
}

/** Tabliczki na bandzie: początek sektora i meta, po obu stronach toru. */
export function sectors(kit: Kit, c: Cells): void {
  const { ground } = kit;
  const low = (at: TrackObject, cell: string, width: number, height: number): void =>
    void board(kit, at, cell, { width, height, foot: WALL_MOUNT, glyph: 0.56, low: true });
  for (const at of kit.of('sektor')) {
    low(at, c.sector(at.text), 2, 1.4);
    if (at.side < 0) stripe(kit, at.s, at.s + 0.2, () => 0, ground.half * 2 - 0.5, c.white);
  }
  for (const at of kit.of('meta')) low(at, c.finish, 3.2, 1.2);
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
export function pitSigns(kit: Kit, c: Cells, lane: PitLane): void {
  const { ground, sharp: solids, signs: faces } = kit;
  const { path, half } = ground;
  const at = (u: number, w: number, up = 0): Frame => {
    const p = inLane(path, lane, u, w);
    return Frame.facing({ x: p.x, y: p.y + up, z: p.z }, Math.atan2(p.tz, p.tx));
  };
  // napis na asfalcie leży razem z pochyłością, bo poziomy chowałby się do połowy w nawierzchni
  const laid = (u: number, up: number): Frame =>
    at(u, 0, up).tilted(0, 0, 0, -Math.atan((at(u + 1.6, 0).origin[1] - at(u - 1.6, 0).origin[1]) / 3.2));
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
    if (!end) for (const d of [7, 32]) decal(kit, laid(u + d, 0.06), 2.4, 3.2, c.painted(`${kmh}`));
  }

  // wjazd: tablica z kierunkiem i zakreskowany klin, który oddziela aleję od toru
  for (const entry of kit.of('wjazd-do-alei'))
    board(kit, entry, c.pit(entry.side), { width: 3.7, height: 1.85, glyph: 0.47 });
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

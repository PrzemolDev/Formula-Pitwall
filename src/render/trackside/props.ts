/** Otoczenie toru: drogi awaryjne, siatki, kamery, bramy, wozy techniczne, zegary i numery trybun. */
import * as THREE from 'three';
import { mod } from '../../sim/track.ts';
import { rng } from '../scene/geo.ts';
import type { CrowdStand } from '../scene/seats.ts';
import type { Ground } from './ground.ts';
import type { Frame, V3 } from './kit.ts';
import type { EscapeRoad, Place } from './places.ts';
import { TILT, TURN, type Cells, type Kit } from './signs.ts';

const STEEL = '#3a3e45';
const smooth = (t: number): number => t * t * (3 - 2 * t);

/** Położenie środka pasa w dowolnym miejscu między punktami planu. */
export function along({ points }: EscapeRoad, s: number): number {
  const k = points.findIndex(([to]) => to >= s);
  if (k <= 0) return points[k < 0 ? points.length - 1 : 0]![1];
  const [[a, from], [b, to]] = [points[k - 1]!, points[k]!];
  return from + (to - from) * smooth((s - a) / (b - a));
}

export function escapes(kit: Kit, c: Cells): void {
  const { ground, paint, solids, atlas, plan } = kit;
  // odcień i plamy jak na jezdni, bo droga ucieczki leży tuż obok niej
  const asphalt = atlas.cell('asfalt', 128, 128, '#716d68', (x, w, h) => {
    const r = rng(5);
    for (let i = 0; i < 26; i++) {
      const v = 92 + r() * 44;
      x.fillStyle = `rgba(${v + 4},${v},${v - 5},.16)`;
      x.beginPath();
      x.arc(r() * w, r() * h, 6 + r() * 16, 0, 7);
      x.fill();
    }
    for (let i = 0; i < 3200; i++) {
      const v = 66 + r() * 80;
      x.fillStyle = `rgba(${v + 3},${v},${v - 4},.5)`;
      x.fillRect(r() * w, r() * h, 2, 2);
    }
  });
  const arrow = atlas.cell('powrot', 96, 96, 'rgba(0,0,0,0)', (x) => {
    x.fillStyle = '#f4d23a';
    x.beginPath();
    for (const [a, b] of [
      [48, 4],
      [88, 46],
      [62, 46],
      [62, 92],
      [34, 92],
      [34, 46],
      [8, 46],
    ] as const)
      x.lineTo(a, b);
    x.fill();
  });
  plan.escapes.forEach((road, n) => {
    if (plan.off.includes(`droga-${n + 1}`)) return;
    const from = road.points[0]![0];
    const to = road.points.at(-1)![0];
    const side = Math.sign(road.points[0]![1]);
    const p = (s: number, off: number, up = 0.03): V3 => {
      const q = ground.at(s, along(road, s) + off, up);
      return [q.x, q.y, q.z];
    };
    const w = road.width / 2;
    for (let s = from; s < to; s += 3) {
      const e = Math.min(to, s + 3);
      if (road.kind === 'road') paint.quad(p(s, -w), p(s, w), p(e, w), p(e, -w), asphalt);
      for (const k of [-w, w - 0.16])
        paint.quad(p(s, k, 0.035), p(s, k + 0.16, 0.035), p(e, k + 0.16, 0.035), p(e, k, 0.035), c.white);
      // ukośne pasy pola wyłączonego
      if (road.kind === 'hatch')
        paint.quad(p(s, -w, 0.035), p(s + 0.8, -w, 0.035), p(e, w, 0.035), p(e - 0.8, w, 0.035), c.white);
    }
    for (const s of road.arrows) {
      // grot wskazuje skosem w stronę jezdni
      const f = ground.frame(s, along(road, s), { up: 0.04, yaw: -side * 0.45 });
      paint.quad(f.at(-0.9, 0, -1.8), f.at(0.9, 0, -1.8), f.at(0.9, 0, 1.8), f.at(-0.9, 0, 1.8), arrow);
    }
    if (!road.bollards) return;
    for (let s = from + 6; s < to - 4; s += 5) {
      const lat = along(road, s) + side * (w + 0.5);
      // auta w wyścigu odjeżdżają najdalej 10,4 m od osi, więc nigdy nie przejadą przez słupek
      if (Math.abs(lat) < 12.2) continue;
      const b = ground.frame(s, lat);
      solids.rod(b.at(0, 0, 0), b.at(0, 0.75, 0), 0.16, '#f0762b', 7);
      solids.rod(b.at(0, 0.4, 0), b.at(0, 0.58, 0), 0.17, '#f4f1ea', 7);
      solids.rod(b.at(0, 0.75, 0), b.at(0, 0.78, 0), 0.16, '#c5402d', 7);
    }
  });
}

/** Lampy w tunelu co 12 m po obu stronach. Przy wyjeździe są coraz rzadsze, bo wpada tam światło dzienne. */
export function tunnelLights({ ground, solids, glow, plan, of }: Kit): void {
  if (!plan.tunnel) return;
  const [from, to] = plan.tunnel;
  for (let s = Math.ceil(from / 12) * 12 + 6, k = 0; s < to; s += 12, k++) {
    if (s > to - 48 && k % 2) continue;
    for (const side of [-1, 1] as const) {
      // lampa ustępuje miejsca panelowi świetlnemu
      if (of('panel').some((p) => p.side === side && Math.abs(p.s - s) < 5)) continue;
      const b = ground.frame(s, side * (ground.barrier(s, side) + 0.1));
      solids.box(b, [-0.22, 0.22], [2.55, 2.75], [-1.7, 1.7], '#2b2f36');
      const r = -side * 0.12;
      glow.box(b, [r - 0.16, r + 0.16], [2.5, 2.78], [-1.55, 1.55], '#ffe9bd');
      for (const f of [-1.4, 1.4]) solids.rod(b.at(side * 0.3, 1.2, f), b.at(0, 2.6, f), 0.04, STEEL, 4);
    }
  }
}

/** Siatka ochronna nad bandą: jedna półprzezroczysta wstęga i słupki. */
export function fences(kit: Kit): THREE.Mesh | null {
  const { ground, solids, fine, plan } = kit;
  const position: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  plan.fences.forEach(([from, to, side], n) => {
    if (plan.off.includes(`siatka-${n + 1}`)) return;
    const point = (s: number, up: number, lean = 0): V3 => {
      const q = ground.at(s, side * (ground.barrier(mod(s, ground.path.len), side) + 0.6 - lean), up);
      return [q.x, q.y, q.z];
    };
    for (let s = from; s < to; s += 5) {
      const e = Math.min(to, s + 5);
      const k = position.length / 3;
      position.push(...point(s, 1), ...point(e, 1), ...point(e, 4.1, 0.4), ...point(s, 4.1, 0.4));
      const u = (e - s) / 1.4;
      uv.push(0, 0, u, 0, u, 2.2, 0, 2.2);
      index.push(k, k + 1, k + 2, k, k + 2, k + 3);
      solids.rod(point(s, 0), point(s, 4.1, 0.4), 0.06, '#8b9098', 4);
    }
    for (const up of [2.5, 4.1])
      for (let s = from; s < to; s += 5)
        fine.rod(
          point(s, up, up > 3 ? 0.4 : 0.2),
          point(Math.min(to, s + 5), up, up > 3 ? 0.4 : 0.2),
          0.03,
          '#8b9098',
          3,
        );
  });
  if (!index.length) return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const x = canvas.getContext('2d')!;
  x.strokeStyle = '#b9bec4';
  x.lineWidth = 3;
  for (let i = 0; i <= 64; i += 16) {
    x.moveTo(i, 0);
    x.lineTo(i, 64);
    x.moveTo(0, i);
    x.lineTo(64, i);
  }
  x.stroke();
  const map = new THREE.CanvasTexture(canvas);
  map.wrapS = map.wrapT = THREE.RepeatWrapping;
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  const material = new THREE.MeshStandardMaterial({
    map,
    transparent: true,
    opacity: 0.6,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(g, material);
  mesh.renderOrder = 13;
  mesh.frustumCulled = false;
  return mesh;
}

/** Podest kamery: układ na ziemi, skręcony ku torowi, i wysokość pomostu (m). */
export function cameraStand(ground: Ground, at: Place): { readonly b: Frame; readonly height: number } {
  const { city } = ground.path.cfg;
  const wall = ground.barrier(at.s, at.side);
  const lateral = at.side * (at.away ?? wall + (city ? 1.8 : 2.6));
  return { b: ground.frame(at.s, lateral, { yaw: at.side * 0.5, up: at.up ?? 0 }), height: city ? 2.2 : 4.6 };
}

const vanAway = (ground: Ground, at: Place): number => at.away ?? ground.barrier(at.s, at.side) + 3.4;

/** Dwie osoby między bandą a wozem technicznym. Wóz stoi, a one tylko patrzą na tor. */
export function crewSpots(ground: Ground, at: Place): Frame[] {
  const lateral = at.side * (vanAway(ground, at) - 1.75);
  return [-1.3, 0.2].map((along) =>
    ground.frame(at.s + along, lateral, { yaw: at.side * (along < 0 ? 0.35 : 0.8), up: at.up ?? 0 }),
  );
}

/** Rusztowanie z kamerą telewizyjną; na ulicy niski podest za bandą. */
export function cameras({ ground, solids, of }: Kit): void {
  for (const at of of('kamera')) {
    const { b, height: H } = cameraStand(ground, at);
    solids.truss(b, [0, 0, 0], [0, H, 0], 1.7, '#9aa0a8');
    solids.box(b, [-1.05, 1.05], [H, H + 0.12], [-1.05, 1.05], '#8b8f95');
    for (const r of [-1, 1]) solids.rod(b.at(r, H + 1.05, -1), b.at(r, H + 1.05, 1), 0.035, '#d9dadb', 4);
    solids.rod(b.at(-1, H + 1.05, 1), b.at(1, H + 1.05, 1), 0.035, '#d9dadb', 4);
    // sam statyw: kamera i operator się obracają, więc rysuje ich staff.ts
    solids.rod(b.at(0, H, -0.1), b.at(0, H + 1.2, -0.1), 0.07, STEEL);
  }
}

/** Wóz techniczny z wysięgnikiem, brama serwisowa i zegar. */
export function equipment(kit: Kit): void {
  const { ground, solids, faces, atlas } = kit;
  const city = ground.path.cfg.city;
  for (const at of kit.of('woz')) {
    const b = ground.frame(at.s, at.side * vanAway(ground, at), { up: at.up ?? 0 });
    solids.box(b, [-1.1, 1.1], [0.55, 1.3], [-2.4, 2.4], '#f2b21c', '#f7c43a');
    solids.box(b, [-0.95, 0.1], [1.3, 2.5], [-0.6, 0.9], '#26292e', '#f2b21c');
    solids.rod(b.at(0.55, 1.6, 2), b.at(0.55, 3.2, -3.4), 0.17, '#3a3e45', 6);
    solids.rod(b.at(0.55, 3.2, -3.4), b.at(0.55, 1.4, -3.6), 0.05, '#c8ccd0', 4);
    for (const r of [-1.05, 1.05])
      for (const f of [-1.55, 1.55]) solids.rod(b.at(r - 0.18, 0.55, f), b.at(r + 0.18, 0.55, f), 0.55, '#1b1c20', 9);
    solids.box(b, [-0.5, -0.3], [2.5, 2.68], [0.1, 0.3], '#f0762b');
  }
  for (const at of kit.of('brama')) {
    // skrzydło bramy w bandzie: żółto-czarne krawędzie i pomarańczowe pole miejsca usuwania aut
    const wall = ground.barrier(at.s, at.side);
    const b = ground.frame(at.s, at.side * (wall - 0.07));
    const inward = -at.side * 0.05;
    const [r0, r1] = [Math.min(0, inward), Math.max(0, inward)];
    solids.box(b, [r0, r1], [0.05, 1.12], [-2.6, 2.6], '#f0762b');
    for (let k = 0; k < 6; k++) {
      const u = 0.05 + k * 0.18;
      for (const f of [-3, 2.6]) solids.box(b, [r0, r1], [u, u + 0.18], [f, f + 0.4], k % 2 ? '#17181b' : '#f2cf2e');
    }
  }
  const clock = atlas.cell('zegar', 128, 128, '#f7f6f2', (x, w, h) => {
    x.strokeStyle = '#17181b';
    x.lineWidth = 7;
    x.beginPath();
    x.arc(w / 2, h / 2, 56, 0, 7);
    x.stroke();
    x.lineCap = 'round';
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      x.lineWidth = k % 3 ? 3 : 7;
      x.beginPath();
      x.moveTo(w / 2 + Math.sin(a) * 42, h / 2 - Math.cos(a) * 42);
      x.lineTo(w / 2 + Math.sin(a) * 50, h / 2 - Math.cos(a) * 50);
      x.stroke();
    }
    // trzecia po południu: zwyczajowa pora startu
    for (const [a, l, t] of [
      [Math.PI / 2, 26, 9],
      [0.08, 40, 6],
    ] as const) {
      x.lineWidth = t;
      x.beginPath();
      x.moveTo(w / 2, h / 2);
      x.lineTo(w / 2 + Math.sin(a) * l, h / 2 - Math.cos(a) * l);
      x.stroke();
    }
  });
  for (const at of kit.of('zegar')) {
    const wall = ground.barrier(at.s, at.side);
    const b = ground.frame(at.s, at.side * (at.away ?? wall + 1.6), { yaw: TURN });
    const face = b.tilted(0, city ? 3.2 : 4, 0, TILT);
    solids.rod(b.at(0, 0, 0.5), b.at(0, city ? 3.6 : 4.4, 0.5), 0.12, STEEL, 7);
    solids.box(face, [-1, 1], [-0.05, 1.95], [0.02, 0.2], STEEL);
    faces.face(face, [-0.93, 0.93], [0.02, 1.88], -0.02, clock);
  }
}

/** Tyle trybun ma własny numer: w atlasie znaków jest miejsce na kilkanaście, a małe trybuny i tak są w cieniu dużych. */
const NUMBERED = 10;

/** Numery największych trybun na ich przednich ścianach, od strony toru, w kolejności jazdy. */
export function standNumbers({ ground, solids, faces }: Kit, c: Cells): void {
  const { path } = ground;
  if (path.cfg.city) return;
  const long = ({ s: [from, to] }: CrowdStand): number => mod(to - from, path.len);
  const biggest = [...(path.stands ?? [])].sort((a, b) => long(b) - long(a)).slice(0, NUMBERED);
  const numbered = biggest.sort((a, b) => a.s[0] - b.s[0]);
  numbered.forEach((stand, i) => {
    const { s: [from, to], side, rows } = stand; // prettier-ignore
    const first = rows[0];
    if (!first) return;
    const label = c.stand(`TRYBUNA ${i + 1}`);
    const length = long(stand);
    for (const s of length > 160 ? [from + 30, to - 30] : [from + length / 2]) {
      // tablica wisi na przedniej ścianie, tuż przed pierwszym rzędem, ale nigdy bliżej niż za bandą
      const p = path.at(s);
      const lateral = ([x, , z]: readonly [number, number, number]): number => (z - p.z) * p.tx - (x - p.x) * p.tz;
      const [u, v] = [first.a, first.b].map((q) => (q[0] - p.x) * p.tx + (q[2] - p.z) * p.tz) as [number, number];
      const t = Math.min(1, Math.max(0, u === v ? 0.5 : u / (u - v)));
      const front = lateral(first.a) + (lateral(first.b) - lateral(first.a)) * t;
      const lat = side * Math.max(Math.abs(front) - 1, ground.barrier(s, side) + 1.6);
      const face = ground.frame(s, lat, { yaw: TURN }).tilted(0, 1.9, 0, TILT);
      solids.box(face, [-2.05, 2.05], [-0.05, 1.05], [0, 0.08], STEEL);
      faces.face(face, [-2, 2], [0, 1], -0.02, label);
      for (const r of [-1.7, 1.7])
        solids.rod(ground.frame(s, lat, { yaw: TURN }).at(r, 0, 0.45), face.at(r, 0.5, 0.06), 0.05, STEEL, 4);
    }
  });
}

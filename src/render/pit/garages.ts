/**
 * Garaże zespołów przy stanowiskach: wnętrze w barwach drużyny, sprzęt pod ścianą i tablica z danymi postoju. Wszystko
 * powstaje z danych alei, więc działa na każdym torze. Wnętrze to jedna płaska ściana, a głębię pokoju liczy karta
 * graficzna, więc nic nie wchodzi w budynek ani na jezdnię.
 */
import * as THREE from 'three';
import { along, type PitLane } from '../../sim/pit/lane.ts';
import { PIT } from '../../sim/pit/params.ts';
import { Geo } from '../scene/geo.ts';
import type { ScenePath } from '../scene/path.ts';
import { TYRES } from '../scene/tyre.ts';
import { TEAMS } from '../teams.ts';
import type { Compound } from '../../sim/pit/state.ts';
import type { BoardText } from './board.ts';
import type { V3 } from './moves.ts';
import { inLane } from './where.ts';

/** Wnętrze: wysokość i głębokość (m) oraz ile miejsca zostaje między garażami. */
const ROOM = { high: 3.22, deep: 6.5, wide: 13, between: 1.6 } as const;
/** Ściana garażu nie stoi dalej ani bliżej od środka stanowiska (m). */
const GATE = { least: 2.6, most: PIT.garages - PIT.stall } as const;
/** Tablica: lewy i prawy brzeg względem środka stanowiska, wysokość dolnej krawędzi, wymiary i odsunięcie od bramy. */
const BOARD = { from: -4.9, to: -2.3, low: 2.2, high: 0.95, off: 0.34 } as const;
const CELL = { w: 512, h: 188 } as const;

const interior = /* glsl */ `
  varying vec3 vRoom; varying vec3 vRay; varying vec3 vTwo;
  uniform float uLit;
  float line(float v, float at, float half_) { return 1.0 - smoothstep(half_, half_ + 0.02, abs(v - at)); }
  vec3 garage(vec3 one) {
    float W = vRoom.z * 0.5, x = vRoom.x, y = vRoom.y;
    vec3 d = normalize(vRay);
    d.z = max(d.z, 0.02);
    float tx = ((d.x > 0.0 ? W : -W) - x) / (abs(d.x) < 1e-4 ? 1e-4 : d.x);
    float ty = ((d.y > 0.0 ? ${ROOM.high.toFixed(2)} : 0.0) - y) / (abs(d.y) < 1e-4 ? 1e-4 : d.y);
    float tz = ${ROOM.deep.toFixed(2)} / d.z;
    float t = min(tx, min(ty, tz));
    vec3 h = vec3(x, y, 0.0) + d * t;
    vec3 white = vec3(0.62, 0.63, 0.65), dark = vec3(0.045, 0.047, 0.055), c;
    if (t == tz) {
      c = h.y < 1.0 ? one * 0.85 : white;
      c = mix(c, vTwo, line(h.y, 1.06, 0.05));
      c = mix(c, dark, step(abs(h.x), 1.0) * step(h.y, 2.15));
      vec2 cell = vec2(fract((abs(h.x) - 1.5) / 1.15), (h.y - 1.45) / 0.72);
      float on = step(1.5, abs(h.x)) * step(abs(h.x), min(4.95, W - 0.5)) * step(0.0, cell.y) * step(cell.y, 1.0);
      on *= step(0.08, cell.x) * step(cell.x, 0.92);
      float rows = step(0.45, fract(cell.y * 6.0)) * step(cell.x, 0.3 + 0.55 * fract(sin(floor(cell.y * 6.0) * 7.3 + floor((h.x) * 0.87)) * 43.7));
      c = mix(c, vec3(0.05, 0.12, 0.2) + rows * vec3(0.18, 0.42, 0.55), on);
    } else if (t == tx) {
      float seam = line(fract(h.z / 0.92), 0.5, 0.012 / 0.92);
      c = h.y < 1.05 ? mix(one * 0.8, dark, seam) : white * 0.86;
      c = mix(c, vTwo, line(h.y, 1.09, 0.035));
      vec2 q = vec2(fract((h.z - 0.6) / 0.76) - 0.5, fract((h.y - 1.25) / 0.76) - 0.5) * 0.76;
      float r = length(q), shelf = step(1.25, h.y) * step(h.y, 2.77) * step(0.6, h.z) * step(h.z, 5.16);
      c = mix(c, r < 0.2 ? vec3(0.3) : dark, shelf * step(r, 0.34));
    } else if (d.y > 0.0) {
      c = vec3(0.13);
      float strip = step(fract(h.z / 1.6), 0.14) * step(abs(h.x), W - 0.9);
      c += strip * vec3(1.9, 1.95, 2.0);
    } else {
      c = vec3(0.3, 0.31, 0.33);
      c = mix(c, one, line(abs(h.x), 2.3, 0.06) * step(0.4, h.z));
      c += step(fract((h.z + 0.2) / 1.6), 0.16) * step(abs(h.x), W - 1.0) * 0.1;
    }
    // przy ścianach i w głębi jest ciemniej
    float wall = min(W - abs(h.x), min(h.y, ${ROOM.high.toFixed(2)} - h.y));
    float near = t == tz ? wall : min(${ROOM.deep.toFixed(2)} - h.z, t == tx ? min(h.y, ${ROOM.high.toFixed(2)} - h.y) : W - abs(h.x));
    c *= (0.62 + 0.38 * smoothstep(0.0, 0.7, near)) * mix(1.0, 0.78, h.z / ${ROOM.deep.toFixed(2)});
    float jamb = max(step(W - 0.12, abs(x)), step(${(ROOM.high - 0.1).toFixed(2)}, y));
    return mix(c * uLit, vTwo * 0.35 + 0.02, jamb);
  }`;

export class Garages {
  readonly group = new THREE.Group();
  /** Od środka stanowiska do bramy garażu, po kolei dla każdego stanowiska. */
  gates: readonly number[] = [];
  private readonly lit = { value: 0.8 };
  private readonly rooms: THREE.MeshBasicMaterial;
  private readonly things = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.1 });
  private readonly idle: THREE.MeshBasicMaterial;
  private readonly live: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly page: CanvasRenderingContext2D;
  private corners: ReadonlyArray<readonly [V3, V3, V3, V3]> = [];
  private shown = '';

  constructor() {
    this.rooms = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.rooms.onBeforeCompile = (s) => {
      s.uniforms['uLit'] = this.lit;
      s.vertexShader = s.vertexShader
        .replace(
          '#include <common>',
          `#include <common>
          attribute vec3 aRoom; attribute vec3 aTwo; attribute vec4 aAxes;
          varying vec3 vRoom; varying vec3 vRay; varying vec3 vTwo;`,
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          vec3 off = position - cameraPosition;
          vRoom = aRoom; vTwo = aTwo;
          vRay = vec3(dot(off.xz, aAxes.xy), off.y, dot(off.xz, aAxes.zw));`,
        );
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>\n${interior}`)
        .replace('#include <color_fragment>', 'diffuseColor.rgb = garage(vColor);');
    };
    this.idle = new THREE.MeshBasicMaterial({ side: THREE.DoubleSide });
    const canvas = document.createElement('canvas');
    canvas.width = CELL.w;
    canvas.height = CELL.h;
    this.page = canvas.getContext('2d')!;
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    this.live = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }),
    );
  }

  /** Stawia garaże na torze. scenery: gotowe otoczenie, z którego odczytuje się, gdzie naprawdę stoją bramy. */
  setLane(path: ScenePath, lane: PitLane | null, scenery: THREE.Object3D): void {
    this.clear();
    if (!lane) return;
    const spots = lane.stalls.map((u, k) => {
      const before = u - (lane.stalls[k - 1] ?? u - (lane.stalls[k + 1]! - u));
      const after = (lane.stalls[k + 1] ?? u + before) - u;
      return { u, k, half: Math.min(ROOM.wide, Math.min(before, after) - ROOM.between) / 2 };
    });
    const at = (u: number, z: number, up: number): V3 => {
      const p = inLane(path, lane, u, PIT.stall + z);
      return [p.x, p.y + up, p.z];
    };
    this.gates = gatesOf(
      scenery,
      spots.map(({ u, half }) =>
        [-0.9, -0.45, 0, 0.45, 0.9].map((k) => [at(u + k * half, 1, 1.8), at(u + k * half, 6.5, 1.8)] as const),
      ),
    ).map((far) => Math.min(GATE.most, Math.max(GATE.least, 1 + far)));
    this.group.add(this.walls(lane, spots, at));
    const kit = new Geo();
    spots.forEach(({ u, k }) => equip(kit, k, this.gates[k]!, (x, up, z) => at(u + x, z, up), lane, u));
    const things = new THREE.Mesh(kit.build(), this.things);
    things.castShadow = things.receiveShadow = true;
    this.group.add(things);
    this.boards(spots, at);
  }

  private walls(
    lane: PitLane,
    spots: ReadonlyArray<{ u: number; k: number; half: number }>,
    at: (u: number, z: number, up: number) => V3,
  ): THREE.Mesh {
    const data: Record<'position' | 'color' | 'aRoom' | 'aTwo' | 'aAxes', number[]> = {
      ...{ position: [], color: [], aRoom: [], aTwo: [], aAxes: [] },
    };
    const index: number[] = [];
    for (const { u, k, half } of spots) {
      const team = TEAMS[k % TEAMS.length]!;
      const [one, two] = [new THREE.Color(team.c1), new THREE.Color(team.c2)];
      const parts = 6;
      for (let n = 0; n <= parts; n++)
        for (const up of [0, ROOM.high]) {
          const x = half * ((2 * n) / parts - 1);
          const [tx, tz] = [along(lane, lane.tx, u + x), along(lane, lane.tz, u + x)];
          data.position.push(...at(u + x, this.gates[k]! - 0.06, up + 0.01));
          data.color.push(one.r, one.g, one.b);
          data.aTwo.push(two.r, two.g, two.b);
          data.aRoom.push(x, up, half * 2);
          data.aAxes.push(tx, tz, -tz * lane.garages, tx * lane.garages);
          if (n < parts && up === 0) {
            const i = data.position.length / 3 - 1;
            index.push(i, i + 1, i + 2, i + 2, i + 1, i + 3);
          }
        }
    }
    const g = new THREE.BufferGeometry();
    for (const [name, list] of Object.entries(data))
      g.setAttribute(name, new THREE.Float32BufferAttribute(list, name === 'aAxes' ? 4 : 3));
    g.setIndex(index);
    return new THREE.Mesh(g, this.rooms);
  }

  /** Tablice: na pustym stanowisku nazwa zespołu, a przy oglądanym aucie dane postoju. */
  private boards(spots: ReadonlyArray<{ u: number; k: number }>, at: (u: number, z: number, up: number) => V3): void {
    const canvas = document.createElement('canvas');
    canvas.width = CELL.w * 2;
    canvas.height = CELL.h * 6;
    const x = canvas.getContext('2d')!;
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    this.corners = spots.map(({ u, k }) => {
      const z = this.gates[k]! - BOARD.off;
      const [cx, cy] = [(k % 2) * CELL.w, Math.floor(k / 2) * CELL.h];
      const team = TEAMS[k % TEAMS.length]!;
      x.save();
      x.translate(cx, cy);
      x.fillStyle = '#0c0e12';
      x.fillRect(0, 0, CELL.w, CELL.h);
      x.fillStyle = team.c1;
      x.fillRect(0, CELL.h - 22, CELL.w, 22);
      x.fillStyle = '#eef1f4';
      x.textAlign = 'center';
      x.font = '700 58px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
      x.fillText(team.name.toUpperCase(), CELL.w / 2, 84, CELL.w - 40);
      x.fillStyle = '#9aa4ae';
      x.font = '600 38px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
      x.fillText(`STANOWISKO ${k + 1}`, CELL.w / 2, 136, CELL.w - 40);
      x.restore();
      // napis czyta się od strony alei: jego lewy brzeg jest tam, gdzie lewa ręka patrzącego na garaże
      const [left, right] = lefty(at, u);
      const quad = [
        at(u + left, z, BOARD.low),
        at(u + right, z, BOARD.low),
        at(u + right, z, BOARD.low + BOARD.high),
        at(u + left, z, BOARD.low + BOARD.high),
      ] as const;
      const n = position.length / 3;
      for (const p of quad) position.push(...p);
      const [u0, u1] = [cx / canvas.width, (cx + CELL.w) / canvas.width];
      const [v0, v1] = [1 - (cy + CELL.h) / canvas.height, 1 - cy / canvas.height];
      uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
      index.push(n, n + 1, n + 2, n, n + 2, n + 3);
      return quad;
    });
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    this.idle.map?.dispose();
    this.idle.map = map;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    this.group.add(new THREE.Mesh(g, this.idle));
    this.live.geometry.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    this.live.geometry.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    this.live.geometry.setIndex([0, 1, 2, 0, 2, 3]);
    this.live.frustumCulled = false;
    this.group.add(this.live);
  }

  /** Wnętrza mają stałe światło, więc po zmroku i w ulewie wystarczy go mniej, żeby odcinały się od otoczenia. */
  setLight(night: boolean, rain: boolean): void {
    this.lit.value = night ? 0.5 : rain ? 0.62 : 0.74;
  }

  /** Dane postoju oglądanego auta na tablicy nad jego stanowiskiem; null: same nazwy zespołów. */
  show(box: number | null, text: BoardText | null): void {
    const quad = box === null ? undefined : this.corners[box];
    this.live.visible = !!quad && !!text;
    if (!quad || !text) return;
    const key = `${box} ${JSON.stringify(text)}`;
    if (key === this.shown) return;
    const position = this.live.geometry.getAttribute('position');
    const centre = this.corners[box!]!;
    // tuż przed tablicą z nazwą, od strony alei
    const [a, b] = [centre[0], centre[1]];
    const [dx, dz] = [b[0] - a[0], b[2] - a[2]];
    const l = Math.hypot(dx, dz);
    quad.forEach(([x, y, z], i) => position.setXYZ(i, x - (dz / l) * 0.02, y, z + (dx / l) * 0.02));
    position.needsUpdate = true;
    this.shown = key;
    paint(this.page, text);
    this.live.material.map!.needsUpdate = true;
  }

  private clear(): void {
    for (const o of [...this.group.children]) {
      this.group.remove(o);
      (o as THREE.Mesh).geometry.dispose();
    }
    this.shown = '';
    this.corners = this.gates = [];
  }

  dispose(): void {
    this.clear();
    this.idle.map?.dispose();
    this.live.material.map!.dispose();
    for (const m of [this.rooms, this.things, this.idle, this.live.material]) m.dispose();
  }
}

/** Kolejność brzegów tablicy taka, żeby napis nie był lustrzany. */
function lefty(at: (u: number, z: number, up: number) => V3, u: number): readonly [number, number] {
  const [a, b, front] = [at(u + BOARD.from, 0, 0), at(u + BOARD.to, 0, 0), at(u + BOARD.from, -1, 0)];
  // patrzący stoi po stronie front i ma lewy brzeg po swojej lewej ręce
  const cross = (b[0] - a[0]) * (front[2] - a[2]) - (b[2] - a[2]) * (front[0] - a[0]);
  return cross > 0 ? [BOARD.from, BOARD.to] : [BOARD.to, BOARD.from];
}

function paint(x: CanvasRenderingContext2D, { head, old, fresh, status, clock }: BoardText): void {
  const font = (weight: number, size: number): string =>
    `${weight} ${size}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
  x.fillStyle = '#0c0e12';
  x.fillRect(0, 0, CELL.w, CELL.h);
  x.textAlign = 'left';
  x.fillStyle = '#eef1f4';
  x.font = font(700, 44);
  x.fillText(head, 20, 48, CELL.w - 40);
  const tyre = (c: Compound, cx: number, faint: boolean): void => {
    x.globalAlpha = faint ? 0.45 : 1;
    x.beginPath();
    x.arc(cx, 98, 27, 0, 2 * Math.PI);
    x.lineWidth = 9;
    x.strokeStyle = TYRES[c].color;
    x.stroke();
    x.fillStyle = '#eef1f4';
    x.textAlign = 'center';
    x.font = font(700, 38);
    x.fillText(c, cx, 111);
    x.globalAlpha = 1;
  };
  if (fresh) {
    tyre(old, 54, true);
    x.fillStyle = '#9aa4ae';
    x.beginPath();
    x.moveTo(96, 84);
    x.lineTo(120, 98);
    x.lineTo(96, 112);
    x.fill();
    tyre(fresh, 162, false);
  } else tyre(old, 54, false);
  x.textAlign = 'right';
  x.fillStyle = '#eef1f4';
  x.font = font(700, 82);
  if (clock) x.fillText(`${clock} s`, CELL.w - 20, 126, 260);
  x.fillStyle = status === 'JEDŹ' ? '#1f9d55' : status.startsWith('POPRAWKA') ? '#c2561a' : '#26303b';
  x.fillRect(0, CELL.h - 48, CELL.w, 48);
  x.textAlign = 'center';
  x.fillStyle = '#ffffff';
  x.font = font(700, 36);
  x.fillText(status, CELL.w / 2, CELL.h - 12, CELL.w - 30);
}

/** Sprzęt pod ścianą: stojak z oponami w kocach, wózek z narzędziami, butle, gaśnica i rama tablicy. */
function equip(
  g: InstanceType<typeof Geo>,
  k: number,
  gate: number,
  at: (x: number, up: number, z: number) => V3,
  lane: PitLane,
  u: number,
): void {
  const { c1, c2 } = TEAMS[k % TEAMS.length]!;
  const angle = Math.atan2(-along(lane, lane.tz, u), along(lane, lane.tx, u));
  const box = (x: number, up: number, z: number, l: number, h: number, w: number, color: string, top = color): void => {
    const p = at(x, up, z);
    g.box(p[0], p[1], p[2], l, h, w, angle, color, top);
  };
  const steel = '#8b9096';
  const wall = gate - 0.5;
  // opony w kocach grzewczych: mieszanki nie widać, więc niczego nie zdradzają
  for (const row of [0, 1])
    for (const n of [0, 1, 2]) {
      const [x, up] = [-7.15 + n * 0.76, 0.42 + row * 0.8];
      g.tube(at(x, up, wall - 0.19), at(x, up, wall + 0.19), 0.35, '#23252a', 16);
      for (const [z, r, color] of [
        [wall - 0.2, 0.34, '#2f3238'],
        [wall - 0.215, 0.19, c1],
      ] as const)
        g.add(
          new THREE.CylinderGeometry(r, r, 0.02, 16),
          color,
          new THREE.Matrix4()
            .makeRotationY(angle)
            .setPosition(...at(x, up, z))
            .multiply(LYING),
        );
    }
  for (const x of [-7.55, -5.2]) for (const z of [-0.17, 0.17]) box(x, 0, wall + z, 0.05, 1.68, 0.05, steel);
  for (const up of [0.03, 0.83, 1.64]) box(-6.38, up, wall + 0.17, 2.4, 0.05, 0.05, steel);
  // wózek z szufladami
  box(-4.55, 0.12, wall + 0.05, 0.95, 0.86, 0.55, c1, '#2a2c31');
  for (const up of [0.3, 0.52, 0.74]) box(-4.55, up, wall - 0.235, 0.85, 0.025, 0.03, '#d7dade');
  for (const x of [-4.95, -4.15]) box(x, 0, wall - 0.12, 0.12, 0.13, 0.08, '#17181b');
  box(-4.7, 0.98, wall + 0.1, 0.42, 0.24, 0.05, '#17181b');
  // butle ze sprężonym powietrzem i gaśnica
  for (const [n, x] of [4.6, 4.86, 5.12].entries()) {
    g.tube(at(x, 0, gate - 0.24), at(x, 1.32, gate - 0.24), 0.115, n === 1 ? c2 : '#5b6067', 10);
    g.tube(at(x, 1.32, gate - 0.24), at(x, 1.46, gate - 0.24), 0.11, '#c9ccd0', 10, 0.03);
  }
  box(4.86, 0.6, gate - 0.37, 0.85, 0.06, 0.03, steel);
  g.tube(at(5.6, 0, gate - 0.2), at(5.6, 0.56, gate - 0.2), 0.085, '#c92a1f', 10);
  g.tube(at(5.6, 0.56, gate - 0.2), at(5.6, 0.68, gate - 0.2), 0.04, '#17181b', 8);
  // obudowa tablicy na dwóch ramionach
  const middle = (BOARD.from + BOARD.to) / 2;
  const wide = BOARD.to - BOARD.from;
  box(middle, BOARD.low - 0.05, gate - BOARD.off + 0.06, wide + 0.1, BOARD.high + 0.1, 0.08, '#15161a');
  for (const x of [BOARD.from + 0.5, BOARD.to - 0.5])
    g.tube(at(x, BOARD.low + 0.7, gate - BOARD.off + 0.1), at(x, BOARD.low + 1.0, gate + 0.1), 0.03, steel, 5);
}
const LYING = new THREE.Matrix4().makeRotationX(Math.PI / 2);

type Beam = readonly [from: V3, to: V3];
/** Jak daleko od początku każdej wiązki stoi pierwsza ściana otoczenia; liczy się najbliższa z całej grupy. */
function gatesOf(scenery: THREE.Object3D, groups: ReadonlyArray<readonly Beam[]>): number[] {
  const all = groups.flat().flat();
  const [x0, x1] = [Math.min(...all.map((p) => p[0])), Math.max(...all.map((p) => p[0]))];
  const [z0, z1] = [Math.min(...all.map((p) => p[2])), Math.max(...all.map((p) => p[2]))];
  const near: THREE.Triangle[] = [];
  scenery.updateMatrixWorld(true);
  scenery.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || (o as THREE.InstancedMesh).isInstancedMesh) return;
    const { index } = mesh.geometry;
    const p = mesh.geometry.getAttribute('position');
    if (!p) return;
    const count = index ? index.count : p.count;
    const v = (n: number): number => (index ? index.getX(n) : n);
    for (let n = 0; n + 2 < count; n += 3) {
      const [a, b, c] = [v(n), v(n + 1), v(n + 2)];
      const [ax, bx, cx] = [p.getX(a), p.getX(b), p.getX(c)];
      if ((ax < x0 && bx < x0 && cx < x0) || (ax > x1 && bx > x1 && cx > x1)) continue;
      const [az, bz, cz] = [p.getZ(a), p.getZ(b), p.getZ(c)];
      if ((az < z0 && bz < z0 && cz < z0) || (az > z1 && bz > z1 && cz > z1)) continue;
      const [ay, by, cy] = [p.getY(a), p.getY(b), p.getY(c)];
      // płaskie nawierzchnie nie są ścianami
      if (Math.max(ay, by, cy) - Math.min(ay, by, cy) < 0.8) continue;
      near.push(
        new THREE.Triangle(new THREE.Vector3(ax, ay, az), new THREE.Vector3(bx, by, bz), new THREE.Vector3(cx, cy, cz)),
      );
    }
  });
  const ray = new THREE.Ray();
  const hit = new THREE.Vector3();
  return groups.map((beams) =>
    Math.min(
      ...beams.map(([from, to]) => {
        ray.origin.set(...from);
        ray.direction.set(...to).sub(ray.origin);
        const long = ray.direction.length();
        ray.direction.divideScalar(long);
        let far = Infinity;
        for (const { a, b, c } of near)
          if (ray.intersectTriangle(a, b, c, false, hit)) far = Math.min(far, hit.distanceTo(ray.origin));
        return far <= long ? far : Infinity;
      }),
    ),
  );
}

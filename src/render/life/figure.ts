/**
 * Kibic złożony z kilkudziesięciu trójkątów: głowa, tułów, ręce i nogi, które się ruszają. Siedzi w początku układu
 * i patrzy w stronę +z. Biodra są na siedzisku, a stopy na stopniu pod nim: przy wstawaniu stopy zostają w miejscu,
 * a reszta ciała idzie w górę i nad nie.
 *
 * Atrybut body niesie: ile z ruchu wstawania dostaje wierzchołek (0 stopy i kolana, 1 biodra i wyżej), część ciała
 * i kolor. Same ruchy liczy karta graficzna (crowd.ts), osobno dla każdej osoby.
 */
import * as THREE from 'three';

/** Od siedziska do stopnia pod stopami i od bioder do kolan (m). */
export const SEAT = 0.42;
export const SHOULDER = { x: 0.2, y: 0.46 } as const;
export const HEAD = { y: 0.7, z: 0.02 } as const;
/** O ile biodra idą w górę i do przodu, gdy ktoś wstaje (m). */
export const RISE = { y: 0.44, z: 0.32 } as const;

export const PART = { legs: 0, torso: 1, head: 2, left: 3, right: 4, flag: 5 } as const;
export const TONE = { skin: 0, shirt: 1, legs: 2, hat: 3, shoes: 4, brim: 5, flagA: 6, flagB: 7, pole: 8 } as const;

type P3 = readonly [number, number, number];
interface Look {
  readonly part: number;
  readonly tone: number;
  /** Udział ruchu wstawania na początku i na końcu odcinka. */
  readonly up?: readonly [number, number];
}

class Shape {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly body: number[] = [];
  private readonly index: number[] = [];

  private vertex(p: P3, n: P3, up: number, { part, tone }: Look): number {
    const l = Math.hypot(...n) || 1;
    this.position.push(...p);
    this.normal.push(n[0] / l, n[1] / l, n[2] / l);
    this.body.push(up, part, tone);
    return this.position.length / 3 - 1;
  }
  /** Rura przez kolejne pierścienie: środek i dwie połówki szerokości, na boki i w głąb. */
  tube(rings: ReadonlyArray<readonly [centre: P3, wide: number, deep: number]>, sides: number, look: Look): void {
    const [first, last] = [rings[0]![0], rings.at(-1)![0]];
    const axis = new THREE.Vector3(last[0] - first[0], last[1] - first[1], last[2] - first[2]).normalize();
    const u = new THREE.Vector3(1, 0, 0).addScaledVector(axis, -axis.x).normalize();
    const v = new THREE.Vector3().crossVectors(axis, u);
    const [from, to] = look.up ?? [1, 1];
    const start = this.position.length / 3;
    rings.forEach(([c, wide, deep], r) => {
      const up = from + ((to - from) * r) / (rings.length - 1);
      for (let k = 0; k < sides; k++) {
        const a = ((k + 0.5) / sides) * Math.PI * 2;
        const [x, y] = [Math.cos(a), Math.sin(a)];
        const at = (i: 'x' | 'y' | 'z', o: number): number => o + u[i] * x * wide + v[i] * y * deep;
        this.vertex(
          [at('x', c[0]), at('y', c[1]), at('z', c[2])],
          [u.x * x + v.x * y, u.y * x + v.y * y, u.z * x + v.z * y],
          up,
          look,
        );
      }
    });
    for (let r = 0; r < rings.length - 1; r++)
      for (let k = 0; k < sides; k++) {
        const [a, b] = [start + r * sides + k, start + r * sides + ((k + 1) % sides)];
        this.index.push(a, b, b + sides, a, b + sides, a + sides);
      }
  }
  /** Głowa: dolna część w kolorze skóry, górna i tył w kolorze włosów albo czapki. */
  head(radius: number, around: number, levels: number): void {
    const { part, tone } = { part: PART.head, tone: TONE.skin };
    const start = this.position.length / 3;
    for (let j = 0; j <= levels; j++) {
      const b = (j / levels - 0.5) * Math.PI;
      for (let k = 0; k < around; k++) {
        const a = ((k + 0.5) / around) * Math.PI * 2;
        const n: P3 = [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)];
        const hair = n[1] > 0.3 || (n[2] < -0.2 && n[1] > -0.5);
        this.vertex([n[0] * radius * 0.88, HEAD.y + n[1] * radius * 1.12, HEAD.z + n[2] * radius], n, 1, {
          part,
          tone: hair ? TONE.hat : tone,
        });
      }
    }
    for (let j = 0; j < levels; j++)
      for (let k = 0; k < around; k++) {
        const [a, b] = [start + j * around + k, start + j * around + ((k + 1) % around)];
        if (j > 0) this.index.push(a, b, b + around);
        if (j < levels - 1) this.index.push(a, b + around, a + around);
      }
  }
  quad(points: readonly [P3, P3, P3, P3], n: P3, look: Look, tones?: readonly number[]): void {
    const k = this.position.length / 3;
    points.forEach((p, i) => this.vertex(p, n, 1, { ...look, tone: tones?.[i] ?? look.tone }));
    this.index.push(k, k + 1, k + 2, k, k + 2, k + 3);
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('body', new THREE.Float32BufferAttribute(this.body, 3));
    g.setIndex(this.index);
    return g;
  }
}

const { legs, torso, left, right, flag } = PART;

/** close: dokładniejsza postać na zbliżenia; bez tego sylwetka do środka planu. */
export function figure(close: boolean): THREE.BufferGeometry {
  const s = new Shape();
  const shirt = { part: torso, tone: TONE.shirt };
  s.tube(
    [
      [[0, -0.05, 0.02], 0.17, 0.13],
      [[0, 0.3, 0], 0.18, 0.12],
      [[0, 0.47, -0.01], 0.2, 0.1],
      [[0, 0.57, 0], close ? 0.07 : 0.05, 0.06],
    ],
    close ? 7 : 5,
    shirt,
  );
  const sides = close ? 5 : 3;
  for (const x of [-1, 1]) {
    const thigh = { part: legs, tone: TONE.legs, up: [1, 0] as const };
    s.tube([[[x * 0.09, 0, 0], 0.09, 0.09] as const, [[x * 0.12, 0.05, 0.42], 0.065, 0.065] as const], sides, thigh);
    const shin = { part: legs, tone: TONE.legs, up: [0, 0] as const };
    s.tube(
      [[[x * 0.12, 0.05, 0.42], 0.06, 0.06] as const, [[x * 0.12, -0.34, 0.38], 0.05, 0.05] as const],
      sides,
      shin,
    );
    if (close)
      s.tube(
        [[[x * 0.12, -0.38, 0.34], 0.05, 0.04] as const, [[x * 0.13, -0.38, 0.54], 0.045, 0.03] as const],
        4,
        { part: legs, tone: TONE.shoes, up: [0, 0] },
      );
    const part = x < 0 ? left : right;
    const at = (dx: number, y: number, z: number): P3 => [x * (SHOULDER.x + dx), y, z];
    s.tube([[at(0, 0.47, 0), 0.06, 0.06] as const, [at(0.06, 0.22, 0.08), 0.048, 0.048] as const], sides, {
      part,
      tone: TONE.shirt,
    });
    s.tube([[at(0.06, 0.23, 0.07), 0.042, 0.042] as const, [at(-0.07, 0.14, 0.27), 0.034, 0.034] as const], sides, {
      part,
      tone: TONE.skin,
    });
  }
  s.head(0.135, close ? 9 : 6, close ? 6 : 4);
  // daszek czapki; u osób bez czapki składa się do zera
  s.quad(
    [
      [-0.08, HEAD.y + 0.05, HEAD.z + 0.1],
      [0.08, HEAD.y + 0.05, HEAD.z + 0.1],
      [0.07, HEAD.y + 0.03, HEAD.z + 0.23],
      [-0.07, HEAD.y + 0.03, HEAD.z + 0.23],
    ],
    [0, 1, 0.2],
    { part: PART.head, tone: TONE.brim },
  );
  return s.build();
}

/** Flaga kibica w prawej ręce: drzewce i dwubarwne płótno, które faluje na wietrze. */
export function handFlag(): THREE.BufferGeometry {
  const s = new Shape();
  const [x, y, z] = [SHOULDER.x - 0.07, 0.14, 0.27];
  const look = { part: flag, tone: TONE.pole };
  s.quad(
    [
      [x - 0.012, y - 0.1, z],
      [x + 0.012, y - 0.1, z],
      [x + 0.012, y + 0.95, z],
      [x - 0.012, y + 0.95, z],
    ],
    [0, 0, 1],
    look,
  );
  const cols = 5;
  for (let k = 0; k < cols; k++) {
    const [a, b] = [k / cols, (k + 1) / cols].map((t) => x + t * 0.75) as [number, number];
    for (const [low, high, tone] of [
      [0.42, 0.68, TONE.flagB],
      [0.68, 0.94, TONE.flagA],
    ] as const)
      s.quad(
        [
          [a, y + low, z],
          [b, y + low, z],
          [b, y + high, z],
          [a, y + high, z],
        ],
        [0, 0, 1],
        { part: flag, tone },
      );
  }
  return s.build();
}

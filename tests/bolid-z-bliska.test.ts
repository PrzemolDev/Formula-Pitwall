/** Bolid na zbliżenia: te same części w tych samych miejscach co w wersji wyścigowej i felga z prawdziwymi szprychami. */
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { closeWheel } from '../src/render/scene/rim.ts';

interface Accessor {
  readonly bufferView: number;
  readonly byteOffset?: number;
  readonly componentType: number;
  readonly count: number;
  readonly type: string;
}
interface Document {
  readonly nodes: ReadonlyArray<{ name: string; mesh?: number; translation?: number[]; children?: number[] }>;
  readonly meshes: ReadonlyArray<{
    primitives: ReadonlyArray<{ indices: number; attributes: Record<string, number> }>;
  }>;
  readonly accessors: readonly Accessor[];
  readonly bufferViews: ReadonlyArray<{ byteOffset?: number; byteLength: number }>;
}
const read = (name: string): { doc: Document; body: Buffer; size: number } => {
  const file = readFileSync(new URL(`../src/render/scene/bolid/${name}.glb`, import.meta.url));
  const length = file.readUInt32LE(12);
  return {
    doc: JSON.parse(file.toString('utf8', 20, 20 + length)),
    body: file.subarray(28 + length),
    size: file.length,
  };
};
const race = read('race');
const close = read('close');
const trianglesOf = ({ doc }: typeof race, name: string): number =>
  doc.accessors[doc.meshes[doc.nodes.find((n) => n.name === name)!.mesh!]!.primitives[0]!.indices]!.count / 3;

/** Bryła z pliku, który trzyma zwykłe liczby bez pakowania. */
const geometryOf = ({ doc, body }: typeof race, name: string): THREE.BufferGeometry => {
  const numbers = (i: number): Float32Array | Uint16Array | Uint32Array => {
    const a = doc.accessors[i]!;
    const size = { SCALAR: 1, VEC2: 2, VEC3: 3 }[a.type]! * a.count;
    const at = body.byteOffset + (doc.bufferViews[a.bufferView]!.byteOffset ?? 0) + (a.byteOffset ?? 0);
    const Kind = { 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array }[a.componentType]!;
    return new Kind(body.buffer.slice(at, at + size * Kind.BYTES_PER_ELEMENT) as ArrayBuffer);
  };
  const { indices, attributes } = doc.meshes[doc.nodes.find((n) => n.name === name)!.mesh!]!.primitives[0]!;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(numbers(attributes['POSITION']!), 3));
  g.setAttribute('normal', new THREE.BufferAttribute(numbers(attributes['NORMAL']!), 3));
  g.setAttribute('uv', new THREE.BufferAttribute(numbers(attributes['TEXCOORD_0']!), 2));
  g.setIndex(new THREE.BufferAttribute(numbers(indices), 1));
  return g;
};

describe('plik na zbliżenia', () => {
  it('ma te same części w tych samych miejscach, więc zmiana wersji niczego nie przesuwa', () => {
    for (const node of race.doc.nodes) {
      const same = close.doc.nodes.find((n) => n.name === node.name);
      expect(same, node.name).toBeDefined();
      const [a, b] = [node.translation ?? [0, 0, 0], same!.translation ?? [0, 0, 0]];
      a.forEach((v, i) => expect(b[i], node.name).toBeCloseTo(v, 3));
    }
  });

  it('ma gęstsze skrzydła, lusterka i zawieszenie, a cały plik jest mniejszy od wyścigowego', () => {
    for (const part of ['Body', 'FrontWing', 'FrontWing_TipL', 'RearWing', 'RearWingFlap', 'Mirror_L', 'Upright_FL'])
      expect(trianglesOf(close, part), part).toBeGreaterThan(trianglesOf(race, part) * 2);
    expect(close.size).toBeLessThan(race.size);
    // koła składa gra, więc w pliku ich nie ma
    expect(trianglesOf(close, 'Wheel_FL')).toBe(1);
  });
});

describe('felga', () => {
  for (const name of ['Wheel_FL', 'Wheel_FR', 'Wheel_RL', 'Wheel_RR'])
    it(`${name}: mieści się w oponie i patrzy na zewnątrz auta`, () => {
      const old = geometryOf(race, name);
      const { geometry, plain } = closeWheel(old);
      old.computeBoundingBox();
      geometry.computeBoundingBox();
      for (const axis of ['x', 'y', 'z'] as const) {
        expect(geometry.boundingBox!.min[axis]).toBeGreaterThanOrEqual(old.boundingBox!.min[axis] - 1e-4);
        expect(geometry.boundingBox!.max[axis]).toBeLessThanOrEqual(old.boundingBox!.max[axis] + 1e-4);
      }
      const { position, normal, uv } = geometry.attributes;
      expect(position!.count / 3).toBeLessThan(2600);
      const out = name.endsWith('L') ? -1 : 1;
      let radius = 0;
      for (let i = 0; i < plain; i++) radius = Math.max(radius, Math.hypot(position!.getX(i), position!.getY(i)));
      const corner = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] as const;
      const [facing, wanted] = [new THREE.Vector3(), new THREE.Vector3()];
      for (let i = plain; i < position!.count; i += 3) {
        // szprychy są na samym końcu i nie wychodzą poza felgę
        corner.forEach((c, k) => {
          c.fromBufferAttribute(position!, i + k);
          expect(Math.hypot(c.x, c.y)).toBeLessThan(radius * 0.63);
        });
        // przednia strona trójkąta zgadza się z zapisaną normalną, a lico szprychy patrzy od auta
        facing.subVectors(corner[1], corner[0]).cross(wanted.subVectors(corner[2], corner[0]));
        wanted.fromBufferAttribute(normal!, i);
        expect(facing.dot(wanted)).toBeGreaterThan(0);
        expect(wanted.z * out).toBeGreaterThan(0);
        expect(wanted.length()).toBeCloseTo(1, 3);
      }
      for (let i = 0; i < uv!.count; i++) {
        expect(uv!.getX(i)).toBeGreaterThanOrEqual(0);
        expect(uv!.getX(i)).toBeLessThanOrEqual(1);
      }
    });

  it('napis na oponie zostaje tam, gdzie był', () => {
    const old = geometryOf(race, 'Wheel_RL');
    const { geometry } = closeWheel(old);
    const key = (g: THREE.BufferGeometry, i: number): string =>
      [g.attributes['position']!, g.attributes['uv']!]
        .flatMap((a) => [a.getX(i), a.getY(i)])
        .map((v) => v.toFixed(4))
        .join();
    const known = new Set(Array.from({ length: old.attributes['position']!.count }, (_, i) => key(old, i)));
    let same = 0;
    for (let i = 0; i < geometry.attributes['position']!.count; i++) if (known.has(key(geometry, i))) same++;
    expect(same).toBeGreaterThan(900);
  });
});

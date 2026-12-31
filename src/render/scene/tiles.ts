/**
 * Dzieli dużą bryłę całego miasta na kwadratowe kafle. Karta graficzna pomija kafle poza kadrem i poza mapą cienia, więc
 * tor z rozległym otoczeniem rysuje tylko to, co widać. Trójkąt trafia do kafla, w którym leży jego środek.
 */
import * as THREE from 'three';

/** Mniejszej bryły nie warto dzielić: każdy kafel to osobne polecenie rysowania. */
const WARTO = 6000;

export function tiles(g: THREE.BufferGeometry, size: number): THREE.BufferGeometry[] {
  const index = g.index;
  if (!index || index.count / 3 < WARTO) return [g];
  const p = g.getAttribute('position');
  const cells = new Map<string, number[]>();
  for (let i = 0; i < index.count; i += 3) {
    const v = [index.getX(i), index.getX(i + 1), index.getX(i + 2)];
    const key = [p.getX, p.getZ]
      .map((get) => Math.floor(v.reduce((sum, k) => sum + get.call(p, k), 0) / 3 / size))
      .join();
    const cell = cells.get(key);
    if (cell) cell.push(...v);
    else cells.set(key, [...v]);
  }
  if (cells.size < 2) return [g];
  return [...cells.values()].map((list) => {
    // kafel dostaje własne wierzchołki, żeby jego granice obejmowały tylko jego część miasta
    const own = new Map<number, number>();
    const indices = list.map((v) => {
      let k = own.get(v);
      if (k === undefined) own.set(v, (k = own.size));
      return k;
    });
    const part = new THREE.BufferGeometry();
    for (const [name, a] of Object.entries(g.attributes)) {
      const from = (a as THREE.BufferAttribute).array;
      const n = a.itemSize;
      const to = new (from.constructor as Float32ArrayConstructor)(own.size * n);
      for (const [old, k] of own) for (let j = 0; j < n; j++) to[k * n + j] = from[old * n + j]!;
      part.setAttribute(name, new THREE.BufferAttribute(to, n, a.normalized));
    }
    part.setIndex(indices);
    return part;
  });
}

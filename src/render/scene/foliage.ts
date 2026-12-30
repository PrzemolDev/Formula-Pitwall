/**
 * Korony drzew z kępek liści. Każda korona to kilkadziesiąt małych kart z obrazem gałązki, ustawionych na kształcie
 * dawnej bryły, więc zasłania to samo miejsce i ma podobną liczbę trójkątów. Światło liczy się tak, jakby korona była
 * pełna (normalne biegną od jej środka), a prześwity między liśćmi przepuszczają na ziemię plamy słońca.
 */
import * as THREE from 'three';
import { rng } from './geo.ts';
import { sway } from '../life/wind.ts';

/** Obraz ma cztery pola: dwie gałązki liściaste i dwie iglaste. r: jasność liścia, g: czy jest tu liść. */
const SIZE = 512;
export const LEAF = { uLeaf: { value: null as THREE.Texture | null } };

function leafTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const x = c.getContext('2d')!;
  x.fillStyle = 'rgb(120,0,0)';
  x.fillRect(0, 0, SIZE, SIZE);
  const half = SIZE / 2;
  const r = rng(31);
  for (let field = 0; field < 4; field++) {
    const [ox, oy] = [(field % 2) * half, Math.floor(field / 2) * half];
    x.save();
    x.beginPath();
    x.rect(ox + 3, oy + 3, half - 6, half - 6);
    x.clip();
    const needles = field > 1;
    const count = needles ? 520 : 1150;
    for (let i = 0; i < count; i++) {
      const light = Math.round(70 + 150 * (i / count) * (0.55 + 0.45 * r()) + 30 * r());
      x.fillStyle = x.strokeStyle = `rgb(${light},255,0)`;
      if (needles) {
        // gałąź biegnie od lewej (pień) do prawej, a igły zwężają się ku końcowi
        const t = r();
        const wide = (1 - t * 0.85) * half * 0.42;
        const [px, py] = [ox + 8 + t * (half - 34), oy + half / 2 + (r() - 0.5) * 2 * wide];
        x.lineWidth = 3 + r() * 3;
        x.beginPath();
        x.moveTo(px, py);
        x.lineTo(px + 9 + r() * 14, py + (py > oy + half / 2 ? 1 : -1) * (4 + r() * 11));
        x.stroke();
        continue;
      }
      const a = r() * 6.283;
      const lobe = 0.72 + 0.28 * Math.sin(a * 3 + field * 2) * Math.cos(a * 2);
      const d = Math.sqrt(r()) * half * 0.46 * lobe;
      x.save();
      x.translate(ox + half / 2 + Math.cos(a) * d, oy + half / 2 + Math.sin(a) * d);
      x.rotate(r() * 6.283);
      x.beginPath();
      x.ellipse(0, 0, 3.4 + r() * 3.2, 2.6 + r() * 2.2, 0, 0, 6.283);
      x.fill();
      x.restore();
    }
    x.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.anisotropy = 4;
  return t;
}

export type Crown = 'con' | 'a';

/** Zbiera karty; aR: miejsce na obrazie liści, 1 dla liścia i 0 dla pnia albo cienia w środku korony, faza. */
class Cards {
  private readonly position: number[] = [];
  private readonly normal: number[] = [];
  private readonly color: number[] = [];
  private readonly leaf: number[] = [];
  private readonly index: number[] = [];

  /** Karta o środku at, z bokami u i v, oświetlona jak powierzchnia o normalnej n. */
  card(at: THREE.Vector3, u: THREE.Vector3, v: THREE.Vector3, n: THREE.Vector3, field: number, shade: number): void {
    const first = this.position.length / 3;
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      this.position.push(at.x + u.x * a + v.x * b, at.y + u.y * a + v.y * b, at.z + u.z * a + v.z * b);
      this.normal.push(n.x, n.y, n.z);
      this.color.push(shade, shade, shade);
      this.leaf.push((field % 2) * 0.5 + (a + 1) * 0.25, Math.floor(field / 2) * 0.5 + (b + 1) * 0.25, 1, field);
    }
    this.index.push(first, first + 1, first + 2, first, first + 2, first + 3);
  }
  solid(g: THREE.BufferGeometry, shade: readonly [number, number, number]): void {
    const flat = g.index ? g.toNonIndexed() : g;
    const [p, n] = [flat.getAttribute('position'), flat.getAttribute('normal')];
    for (let i = 0; i < p.count; i++) {
      this.index.push(this.position.length / 3);
      this.position.push(p.getX(i), p.getY(i), p.getZ(i));
      this.normal.push(n.getX(i), n.getY(i), n.getZ(i));
      this.color.push(...shade);
      this.leaf.push(0, 0, 0, 0);
    }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setAttribute('aR', new THREE.Float32BufferAttribute(this.leaf, 4));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }
}

const BARK = [0.5, 0.42, 0.36] as const;

export function crownGeometry(kind: Crown): THREE.BufferGeometry {
  const r = rng(kind === 'con' ? 12 : 5);
  const cards = new Cards();
  const up = new THREE.Vector3(0, 1, 0);
  if (kind === 'con') {
    cards.solid(new THREE.CylinderGeometry(0.1, 0.2, 9, 5, 1, true).translate(0, 4.5, 0), BARK);
    cards.solid(new THREE.ConeGeometry(1.35, 9, 6, 1, true).translate(0, 5.6, 0), [0.2, 0.2, 0.2]);
    const tiers = 9;
    for (let t = 0; t < tiers; t++) {
      const k = t / (tiers - 1);
      const [long, y, arms] = [(2.9 - 2.35 * k) * (0.88 + 0.24 * r()), 1.7 + k * 8.1, t < 4 ? 6 : 4];
      for (let i = 0; i < arms; i++) {
        const a = ((i + t * 0.41 + r() * 0.25) / arms) * Math.PI * 2;
        const out = new THREE.Vector3(Math.cos(a), -0.42 - 0.3 * r(), Math.sin(a)).normalize();
        const side = new THREE.Vector3(-Math.sin(a), 0, Math.cos(a));
        const at = out
          .clone()
          .multiplyScalar(long / 2)
          .setY(y + (out.y * long) / 2);
        const n = new THREE.Vector3(out.x * 0.7, 0.9, out.z * 0.7).normalize();
        const shade = 0.6 + 0.5 * k + 0.2 * r();
        cards.card(
          at,
          out.clone().multiplyScalar(long / 2),
          side.multiplyScalar(long * 0.36 + 0.28),
          n,
          2 + (i % 2),
          shade,
        );
      }
    }
    return cards.build();
  }
  cards.solid(new THREE.CylinderGeometry(0.16, 0.26, 3.4, 5, 1, true).translate(0, 1.7, 0), BARK);
  for (const [x, y, z, size, count] of [
    [0, 4.6, 0, 3.5, 32],
    [1.6, 3.7, 1.2, 2.3, 14],
  ] as const) {
    const core = new THREE.IcosahedronGeometry(size * 0.7, 0).scale(1, 0.85, 1).translate(x, y, z);
    cards.solid(core, [0.3, 0.3, 0.3]);
    for (let i = 0; i < count; i++) {
      // równo rozłożone kierunki, gęściej u góry, bo stamtąd patrzy kamera
      const h = 1 - ((i + 0.5) / count) * 1.55;
      const a = i * 2.39996 + r() * 0.5;
      const flat = Math.sqrt(1 - h * h);
      const n = new THREE.Vector3(Math.cos(a) * flat, h, Math.sin(a) * flat);
      const reach = size * (0.7 + 0.22 * r());
      const at = new THREE.Vector3(x + n.x * reach, y + n.y * reach * 0.88, z + n.z * reach);
      const face = n
        .clone()
        // zwrócone ku górze, bo karta widziana z boku zamienia liście w długie kreski
        .add(new THREE.Vector3(r() - 0.5, 0.75 + r() * 0.6, r() - 0.5))
        .normalize();
      const u = new THREE.Vector3().crossVectors(Math.abs(face.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : up, face);
      u.normalize().applyAxisAngle(face, r() * 6.283);
      const v = new THREE.Vector3().crossVectors(face, u);
      const wide = size * (0.36 + 0.13 * r());
      const shade = 0.42 + 0.4 * (h * 0.5 + 0.5) + 0.34 * r();
      cards.card(at, u.multiplyScalar(wide), v.multiplyScalar(wide), n, i % 2, shade);
    }
  }
  return cards.build();
}

/** Wycina liść; krawędź ma szerokość jednego piksela, więc nie jest ani postrzępiona, ani rozmyta. */
export const LEAF_GLSL = `uniform sampler2D uLeaf;
  float leafLight=1.;
  float leafCut(vec4 at){ if(at.z<.5)return 1.; vec2 t=texture2D(uLeaf,at.xy).rg; leafLight=.20+.92*t.r; return (t.g-.40)/max(fwidth(t.g),.004)+.5; }`;

/** Materiał cienia: te same liście i ten sam wiatr, więc plamy światła na jezdni poruszają się razem z koroną. */
export function leafShadow(): THREE.MeshDepthMaterial {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, LEAF);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aR; varying vec4 vLeaf;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeaf=aR;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vLeaf; uniform sampler2D uLeaf;')
      .replace('#include <map_fragment>', 'if(vLeaf.z>.5&&texture2D(uLeaf,vLeaf.xy).g<.45)discard;');
  };
  m.customProgramCacheKey = () => 'liscie';
  sway(m, 'tree');
  return m;
}

/** Obraz liści powstaje raz na całą grę. */
export function prepareLeaves(): void {
  LEAF.uLeaf.value ??= leafTexture();
}

/**
 * Opona: jeden obraz z trzema wersjami, ostrą, ze smugami i w pełni rozmytą. Bryła koła jest w modelu bolidu.
 * Materiał płynnie przechodzi między nimi, więc rozmycie nie kosztuje dodatkowych obiektów.
 */
import * as THREE from 'three';

export interface Compound {
  readonly color: string;
  readonly name: string;
  /** Głęboki bieżnik opony deszczowej i szeroki pas barwy po obu stronach. */
  readonly tread?: boolean;
}

export const TYRES = {
  S: { color: '#e8392b', name: 'SOFT' },
  M: { color: '#f3c92b', name: 'MEDIUM' },
  H: { color: '#f2f0ea', name: 'HARD' },
  I: { color: '#3fae55', name: 'INTER', tread: true },
  W: { color: '#2f7fd6', name: 'WET', tread: true },
} as const satisfies Record<string, Compound>;

const SIZE = 512;
/** Tarcza na obrazie obejmuje bok opony (0..1 promienia) i rozłożony na zewnątrz bieżnik. */
const REACH = 1.75;
export { REACH as TYRE_REACH };
/** Szprychy narysowane na feldze. */
export const TYRE_SPOKES = 9;

const paintDisc = (x: CanvasRenderingContext2D, c: Compound): void => {
  const k = SIZE / 2 / REACH;
  const circle = (r: number, fill: string): void => {
    x.fillStyle = fill;
    x.beginPath();
    x.arc(0, 0, r * k, 0, 7);
    x.fill();
  };
  const arc = (r: number, w: number, from: number, to: number, color: string): void => {
    x.strokeStyle = color;
    x.lineWidth = w * k;
    x.beginPath();
    x.arc(0, 0, r * k, from, to);
    x.stroke();
  };
  x.fillStyle = '#1d1e20';
  x.fillRect(-SIZE / 2, -SIZE / 2, SIZE, SIZE);
  // bieżnik: delikatne smugi gumy, żeby obrót było widać także z góry
  for (let i = 0; i < 40; i++) {
    const a = (i * 2.399963) % (2 * Math.PI);
    arc(1.22 + ((i * 7) % 11) * 0.045, 0.035, a, a + 0.1 + (i % 4) * 0.05, i % 3 ? '#292a2d' : '#141517');
  }
  if (c.tread) {
    // klocki bieżnika rozdzielone rowkami: dwa obwodowe i skośne, które odprowadzają wodę na boki
    circle(REACH * 1.42, '#2b2d31');
    for (const r of [1.36, 1.56]) arc(r, 0.045, 0, 7, '#050607');
    x.strokeStyle = '#050607';
    x.lineWidth = 0.05 * k;
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * 2 * Math.PI;
      x.beginPath();
      x.moveTo(Math.cos(a) * 1.2 * k, Math.sin(a) * 1.2 * k);
      x.lineTo(Math.cos(a + 0.11) * 1.8 * k, Math.sin(a + 0.11) * 1.8 * k);
      x.stroke();
    }
    arc(1.13, 0.15, 0, 7, c.color);
  }
  // przerywany pasek mieszanki na barku, widoczny z góry
  else for (const a of [0, Math.PI]) arc(1.15, 0.12, a + 0.28, a + Math.PI - 0.28, c.color);
  circle(1, '#17181a');
  // bok opony: napisy i kolorowe łuki
  const word = (text: string, middle: number, color: string, size: number): void => {
    x.fillStyle = color;
    x.font = `800 ${size * k}px "Archivo Variable",Arial,sans-serif`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    const step = size * 0.98;
    [...text].forEach((letter, i) => {
      x.save();
      x.rotate(middle + (i - (text.length - 1) / 2) * step);
      x.fillText(letter, 0, -0.81 * k);
      x.restore();
    });
  };
  word(c.name, 0, c.color, 0.2);
  word('PITWALL', Math.PI, '#e9e6df', 0.17);
  for (const a of [0, Math.PI]) arc(0.81, c.tread ? 0.15 : 0.1, a - 0.42, a + 0.42, c.color);
  // felga
  circle(0.62, '#8d9197');
  circle(0.575, '#0c0d0f');
  x.strokeStyle = '#c9ccd1';
  x.lineCap = 'round';
  for (let i = 0; i < TYRE_SPOKES; i++) {
    const a = (i / TYRE_SPOKES) * 2 * Math.PI;
    x.lineWidth = 0.065 * k;
    x.beginPath();
    x.moveTo(Math.cos(a) * 0.12 * k, Math.sin(a) * 0.12 * k);
    x.lineTo(Math.cos(a) * 0.57 * k, Math.sin(a) * 0.57 * k);
    x.stroke();
  }
  circle(0.15, '#c9ccd1');
  circle(0.09, '#e8392b');
};

/** Średnia obrazu po obrocie o podany kąt: każde przejście podwaja liczbę uśrednionych położeń. */
const smear = (from: HTMLCanvasElement, angle: number): HTMLCanvasElement => {
  let now = from;
  for (let part = angle / 2; part > 0.012; part /= 2) {
    const next = document.createElement('canvas');
    next.width = next.height = SIZE;
    const x = next.getContext('2d')!;
    x.drawImage(now, 0, 0);
    x.globalAlpha = 0.5;
    x.translate(SIZE / 2, SIZE / 2);
    x.rotate(part);
    x.drawImage(now, -SIZE / 2, -SIZE / 2);
    now = next;
  }
  return now;
};

const textures = new Map<string, THREE.CanvasTexture>();
export function tyreTexture(c: Compound): THREE.CanvasTexture {
  const ready = textures.get(c.name);
  if (ready) return ready;
  const sharp = document.createElement('canvas');
  sharp.width = sharp.height = SIZE;
  const x = sharp.getContext('2d')!;
  x.translate(SIZE / 2, SIZE / 2);
  paintDisc(x, c);
  const atlas = document.createElement('canvas');
  atlas.width = SIZE * 3;
  atlas.height = SIZE;
  const a = atlas.getContext('2d')!;
  [sharp, smear(sharp, 0.55), smear(sharp, 2 * Math.PI)].forEach((im, i) => a.drawImage(im, i * SIZE, 0));
  const t = new THREE.CanvasTexture(atlas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.flipY = false; // układ UV z modelu bolidu
  textures.set(c.name, t);
  return t;
}

export interface TyreMaterial extends THREE.MeshStandardMaterial {
  blur: { value: number };
}

export function tyreMaterial(c: Compound): TyreMaterial {
  const m = new THREE.MeshStandardMaterial({
    map: tyreTexture(c),
    roughness: 0.78,
    side: THREE.DoubleSide,
  }) as TyreMaterial;
  m.blur = { value: 0 };
  m.onBeforeCompile = (shader) => {
    shader.uniforms['uBlur'] = m.blur;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uBlur;')
      .replace(
        '#include <map_fragment>',
        `vec2 tyreUv = vec2(vMapUv.x / 3.0, vMapUv.y);
        vec3 tyreSharp = texture2D(map, tyreUv).rgb;
        vec3 tyreSmear = texture2D(map, tyreUv + vec2(1.0 / 3.0, 0.0)).rgb;
        vec3 tyreFull = texture2D(map, tyreUv + vec2(2.0 / 3.0, 0.0)).rgb;
        diffuseColor.rgb *= mix(mix(tyreSharp, tyreSmear, min(uBlur, 1.0)), tyreFull, max(uBlur - 1.0, 0.0));`,
      );
  };
  m.customProgramCacheKey = () => 'opona';
  return m;
}

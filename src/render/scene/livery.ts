/**
 * Malowanie bolidu: trzy kolory, wzór, sponsorzy, numer i kask. Tekstura powstaje raz, na karcie graficznej,
 * po wybraniu wyglądu. Podczas jazdy nic dodatkowo nie kosztuje.
 */
import * as THREE from 'three';
import { isPicture, PLACES, type Look, type Place } from '../../look/look.ts';

/** Zakres rzutu malowania z góry, w metrach od środka rozstawu osi. */
const LX = 2.9;
const LZ = 1.05;

type Vec = readonly [number, number, number];
/** c: środek napisu, u: kierunek pisania, v: góra liter, n: strona, na której leży, size: szerokość i wysokość (m). */
interface Spot {
  readonly c: Vec;
  readonly u: Vec;
  readonly v: Vec;
  readonly n: Vec;
  readonly size: readonly [number, number];
  readonly depth: number;
}
const pair = ([x, y, z]: Vec, size: Spot['size'], depth: number): Spot[] =>
  [-1, 1].map((s) => ({ c: [x, y, s * z], u: [s, 0, 0], v: [0, 1, 0], n: [0, 0, s], size, depth }));
/** Napisy na wierzchu czyta się od przodu bolidu. */
const top = (c: Vec, size: Spot['size']): Spot => ({
  c,
  u: [0, 0, -1],
  v: [-1, 0, 0],
  n: [0, 1, 0],
  size,
  depth: 0.12,
});
const SPOTS: Readonly<Record<Place, readonly Spot[]>> = {
  boki: pair([-0.17, 0.47, 0.5], [1, 0.25], 0.25),
  pokrywa: pair([-0.92, 0.77, 0.16], [0.68, 0.17], 0.2),
  tyl: [top([-2.215, 0.89, 0], [0.98, 0.19])],
  przod: [-1, 1].map((s) => top([2.6, 0.19, s * 0.42], [0.46, 0.15])),
  nos: [top([1.2, 0.72, 0], [0.32, 0.12])],
  plytkiTyl: pair([-2.15, 0.87, 0.57], [0.5, 0.13], 0.1),
  plytkiPrzod: pair([2.3, 0.33, 0.65], [0.34, 0.12], 0.12),
};
const ALL = PLACES.flatMap((k, cell) => SPOTS[k].map((spot) => ({ ...spot, cell })));

const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: w === 1 })!];
};
const luminance = (color: string): number => {
  const { r, g, b } = new THREE.Color(color);
  return r * 0.3 + g * 0.6 + b * 0.1;
};
const readable = (background: string): string => (luminance(background) > 0.32 ? '#131416' : '#ffffff');
const FONT = '"Archivo Variable","Arial Black",Arial,sans-serif';

type Points = ReadonlyArray<readonly [number, number]>;
/** Wzór w rzucie z góry, przód po prawej. */
function drawPattern(x: CanvasRenderingContext2D, w: number, h: number, t: Look): void {
  const X = (m: number): number => ((m + LX) / (2 * LX)) * w;
  const Y = (m: number): number => ((m + LZ) / (2 * LZ)) * h;
  const poly = (points: Points, color: string): void => {
    x.fillStyle = color;
    x.beginPath();
    for (const [a, b] of points) x.lineTo(X(a), Y(b));
    x.fill();
  };
  const both = (points: Points, color: string): void => {
    poly(points, color);
    poly(
      points.map(([a, b]) => [a, -b]),
      color,
    );
  };
  /** Prostokąt od a do b wzdłuż auta i od c do d w bok. */
  const bar = (a: number, b: number, c: number, d: number): Points => [
    [a, c],
    [a, d],
    [b, d],
    [b, c],
  ];
  /** Linia łamana zapisana jako kolejne liczby: x, z, x, z... */
  const line = (...v: number[]): Points => v.flatMap((a, i) => (i % 2 ? [] : [[a, v[i + 1]!] as const]));
  const flank = line(0.5, 0.66, 0.5, 0.78, -1.8, 0.54, -1.8, 0.44);
  x.fillStyle = t.c1;
  x.fillRect(0, 0, w, h);
  switch (t.p) {
    case 'comet':
      both(line(2.9, 0, 2.9, 0.3, 0.9, 0.12, 0.1, 0.5, -1.2, 0.62, -2.9, 0.5, -2.9, 0.22, -1.1, 0.2, 0.3, 0.1), t.c2);
      both(line(0.45, 0.42, 0.2, 0.72, -1.7, 0.52, -2.9, 0.34, -2.9, 0.28, -1.2, 0.44), t.c3);
      break;
    case 'chevron':
      for (let i = 0; i < 6; i++) {
        const a = 1.5 - i * 0.78;
        const arrow = line(a, 0, a - 0.7, 1.05, a - 1, 1.05, a - 0.3, 0, a - 1, -1.05, a - 0.7, -1.05);
        poly(arrow, i % 2 ? t.c3 : t.c2);
      }
      poly(line(2.9, -0.3, 2.9, 0.3, 2.35, 0.3, 2.55, 0, 2.35, -0.3), t.c2);
      break;
    case 'split':
      poly(line(2.9, 0, 2.9, 1.05, -2.9, 1.05, -2.9, -0.25, -1, 0), t.c2);
      poly(line(2.9, -0.02, 2.9, 0.03, -1, 0.03, -2.9, -0.2, -2.9, -0.27, -1, -0.02), t.c3);
      break;
    case 'waves':
      both(line(1.1, 0.05, 0.4, 0.3, -0.2, 0.34, -1, 0.28, -2.9, 0.42, -2.9, 1.05, 0.2, 1.05, 0.55, 0.6), t.c2);
      both(
        line(0.9, 0.1, 0.3, 0.36, -0.3, 0.42, -1.2, 0.36, -2.9, 0.5, -2.9, 0.58, -1.2, 0.43, -0.3, 0.5, 0.3, 0.44),
        t.c3,
      );
      poly(line(2.9, -0.1, 2.9, 0.1, 1.2, 0.06, 1.2, -0.06), t.c3);
      break;
    case 'ring':
      x.lineWidth = (0.16 * w) / (2 * LX);
      x.strokeStyle = t.c2;
      for (const [a, r] of [
        [-0.55, 0.95],
        [1.9, 0.5],
        [-2.3, 0.5],
      ] as const) {
        x.beginPath();
        x.arc(X(a), Y(0), (r * w) / (2 * LX), 0, 7);
        x.stroke();
      }
      poly(bar(2.9, 2.4, -1.05, 1.05), t.c3);
      both(line(0.5, 0.5, 0.5, 1.05, -1.8, 1.05, -1.5, 0.55), t.c3);
      break;
    case 'stripe':
      poly(bar(2.9, -2.9, -0.13, 0.13), t.c2);
      both(bar(2.9, -2.9, 0.17, 0.22), t.c3);
      both(flank, t.c2);
      break;
    case 'solid':
      both(flank, t.c2);
  }
}

/** Średni kolor wzoru pod miejscem na sponsora: od niego zależy, czy napis będzie jasny, czy ciemny. */
function under(pattern: HTMLCanvasElement, { c, n, size }: Spot): string {
  const [hx, hz] = n[1] > 0.5 ? [size[1] / 2, size[0] / 2] : [size[0] / 2, 0.03];
  const kx = pattern.width / (2 * LX);
  const kz = pattern.height / (2 * LZ);
  const [, one] = canvas(1, 1);
  one.drawImage(pattern, (c[0] - hx + LX) * kx, (c[2] - hz + LZ) * kz, 2 * hx * kx, 2 * hz * kz, 0, 0, 1, 1);
  const [r, g, b] = one.getImageData(0, 0, 1, 1).data;
  return `rgb(${r},${g},${b})`;
}

const CELL = { w: 1024, h: 256 };

/** Napis albo obrazek wpisany w prostokąt o proporcjach miejsca na bolidzie, bez zniekształcania. */
function fit(x: CanvasRenderingContext2D, cell: number, what: string | ImageBitmap, aspect: number, ink: string): void {
  const { w, h } = CELL;
  x.save();
  x.beginPath();
  x.rect(0, cell * h, w, h);
  x.clip();
  x.translate(w / 2, (cell + 0.5) * h);
  x.scale(1, (h * aspect) / w);
  /** Wysokość miejsca w pikselach, w skali jego szerokości. */
  const room = w / aspect;
  if (typeof what !== 'string') {
    const k = Math.min((w * 0.96) / what.width, (room * 0.96) / what.height);
    x.imageSmoothingQuality = 'high';
    x.drawImage(what, (-what.width * k) / 2, (-what.height * k) / 2, what.width * k, what.height * k);
  } else {
    let size = room * 0.92;
    x.font = `900 ${size}px ${FONT}`;
    size *= Math.min(1, (w * 0.95) / x.measureText(what).width);
    x.font = `900 ${size}px ${FONT}`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.fillStyle = ink;
    // cienki obrys w przeciwnym odcieniu, bo pod napisem mogą się spotkać dwa kolory wzoru
    x.strokeStyle = readable(ink);
    x.lineWidth = size * 0.09;
    x.lineJoin = 'round';
    x.strokeText(what, 0, size * 0.04);
    x.fillText(what, 0, size * 0.04);
  }
  x.restore();
}

const finish = <T extends THREE.Texture>(t: T): T => {
  t.flipY = false; // układ UV z glTF
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};

/** Numer i dwa razy nazwisko, w układzie naklejek modelu. */
export function numberTexture(look: Look, number: number, name: string): THREE.Texture {
  const [c, x] = canvas(512, 512);
  const ink = readable(look.c1);
  const put = (text: string, left: number, y: number, w: number, h: number, line: number): void => {
    if (!text) return;
    x.save();
    x.font = `900 100px ${FONT}`;
    x.textAlign = 'center';
    x.textBaseline = 'middle';
    x.lineJoin = 'round';
    const m = x.measureText(text);
    const k = Math.min((h * 0.86) / (m.actualBoundingBoxAscent + m.actualBoundingBoxDescent), 2.4);
    x.translate(left + w / 2, y + h / 2);
    x.scale(Math.min(k, (w * 0.88) / m.width), k);
    const base = (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
    if (line) {
      x.strokeStyle = readable(ink);
      x.lineWidth = line;
      x.strokeText(text, 0, base);
    }
    x.fillStyle = ink;
    x.fillText(text, 0, base);
    x.restore();
  };
  put(String(number), 172, 276, 168, 204, 16);
  put(name.toLocaleUpperCase('pl'), 68, 42, 376, 50, 0);
  put(name.toLocaleUpperCase('pl'), 68, 126, 376, 52, 0);
  const t = finish(new THREE.CanvasTexture(c));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; // UV numeru wychodzą poza zakres 0-1
  return t;
}

/** Kask w rzucie z góry, wizjer z przodu. */
export function helmetTexture([a, b]: Look['helmet']): THREE.Texture {
  const [c, x] = canvas(128, 128);
  const disc = (r: number): void => {
    x.beginPath();
    x.arc(20, 32, r, 0, 7);
    x.fill();
  };
  x.scale(2, 2);
  x.fillStyle = a;
  x.fillRect(0, 0, 64, 64);
  x.fillStyle = b;
  x.fillRect(0, 26, 64, 12);
  disc(12);
  x.fillStyle = a;
  disc(6);
  x.fillStyle = '#101216';
  x.beginPath();
  x.moveTo(50, 8);
  x.quadraticCurveTo(60, 32, 50, 56);
  x.lineTo(64, 56);
  x.lineTo(64, 8);
  x.fill();
  return finish(new THREE.CanvasTexture(c));
}

export type Pictures = ReadonlyMap<Place, ImageBitmap>;
/** Rozpakowuje obrazki sponsorów. Uszkodzony obrazek pomija, a miejsce zostaje puste. */
export async function readPictures(look: Look): Promise<Pictures> {
  const out = new Map<Place, ImageBitmap>();
  await Promise.all(
    PLACES.map(async (k) => {
      const sponsor = look.sponsors[k];
      if (!sponsor || !('image' in sponsor) || !isPicture(sponsor.image)) return;
      const bytes = Uint8Array.from(atob(sponsor.image.split(',')[1]!), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' })).catch(() => null);
      if (image) out.set(k, image);
    }),
  );
  return out;
}

const VERTEX = `
  varying vec3 vP; varying vec3 vN; varying vec2 vT; uniform vec2 shift;
  void main() {
    vP = (modelMatrix * vec4(position, 1.0)).xyz;
    vN = mat3(modelMatrix) * normal;
    vT = uv;
    gl_Position = vec4(uv * 2.0 - 1.0 + shift, 0.0, 1.0);
  }`;
/** Strefy: czerwona to nadwozie, zielona skrzydła (malowane tylko z wierzchu), niebieska drobne elementy. */
const FRAGMENT = `
  #define N ${ALL.length}
  varying vec3 vP; varying vec3 vN; varying vec2 vT;
  uniform sampler2D plain, zones, pattern, logos; uniform vec3 trim;
  uniform vec3 pc[N], pu[N], pv[N], pn[N], ps[N]; uniform float cell[N];
  void main() {
    vec3 n = normalize(vN), z = texture2D(zones, vT).rgb, col = texture2D(plain, vT).rgb;
    vec2 at = vec2(vP.x / ${(2 * LX).toFixed(2)} + 0.5, 0.5 - vP.z / ${(2 * LZ).toFixed(2)});
    vec3 paint = texture2D(pattern, at).rgb;
    float wing = z.g * smoothstep(-0.35, -0.1, n.y);
    col = mix(col, paint, smoothstep(0.35, 0.65, z.r));
    col = mix(col, paint, smoothstep(0.35, 0.65, wing));
    col = mix(col, trim, smoothstep(0.35, 0.65, z.b));
    float can = step(0.5, max(z.r, z.g));
    for (int i = 0; i < N; i++) {
      vec3 d = vP - pc[i];
      vec2 q = vec2(dot(d, pu[i]) / ps[i].x, dot(d, pv[i]) / ps[i].y) + 0.5;
      if (can < 0.5 || min(q.x, q.y) < 0.0 || max(q.x, q.y) > 1.0) continue;
      if (dot(n, pn[i]) < 0.3 || abs(dot(d, pn[i])) > ps[i].z) continue;
      vec2 from = vec2(q.x, (cell[i] + 1.0 - q.y) / ${PLACES.length}.0);
      vec4 s = textureGrad(logos, from, dFdx(from), dFdy(from));
      col = mix(col, s.rgb, s.a);
    }
    gl_FragColor = vec4(col, 1.0);
  }`;

/** Wersja modelu przygotowana do malowania. */
export interface Paintable {
  /** Bryły, które dzielą teksturę karoserii, ustawione w układzie bolidu. */
  readonly parts: readonly THREE.Mesh[];
  readonly ground: THREE.Texture;
  readonly zones: THREE.Texture;
  /** Rozmiar tekstury malowania. */
  readonly size: number;
}

export class LiveryPainter {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly camera = new THREE.Camera();
  private readonly material: THREE.ShaderMaterial;
  private readonly scenes = new Map<Paintable, THREE.Scene>();

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    const list = (of: (s: (typeof ALL)[number]) => Vec): { value: THREE.Vector3[] } => ({
      value: ALL.map((s) => new THREE.Vector3(...of(s))),
    });
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: THREE.DoubleSide,
      depthTest: false,
      depthWrite: false,
      toneMapped: false,
      uniforms: {
        plain: { value: null },
        zones: { value: null },
        pattern: { value: null },
        logos: { value: null },
        trim: { value: new THREE.Color() },
        shift: { value: new THREE.Vector2() },
        pc: list((s) => s.c),
        pu: list((s) => s.u),
        pv: list((s) => s.v),
        pn: list((s) => s.n),
        ps: list((s) => [...s.size, s.depth]),
        cell: { value: ALL.map((s) => s.cell) },
      },
    });
  }

  /** Tekstura karoserii dla każdej wersji modelu. Wynik zwalnia się przez dispose(). */
  paint(levels: readonly Paintable[], look: Look, pictures: Pictures): THREE.WebGLRenderTarget[] {
    const [plan, px] = canvas(2048, 742);
    drawPattern(px, 2048, 742, look);
    const [sheet, sx] = canvas(CELL.w, CELL.h * PLACES.length);
    PLACES.forEach((k, cell) => {
      const sponsor = look.sponsors[k];
      const what = pictures.get(k) ?? (sponsor && 'text' in sponsor ? sponsor.text : null);
      const spot = SPOTS[k][0]!;
      if (what) fit(sx, cell, what, spot.size[0] / spot.size[1], readable(under(plan, spot)));
    });
    const texture = (c: HTMLCanvasElement): THREE.CanvasTexture => {
      const t = new THREE.CanvasTexture(c);
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = 4;
      return t;
    };
    const pattern = texture(plan);
    const logos = texture(sheet);
    logos.flipY = false;
    const u = this.material.uniforms;
    u['pattern']!.value = pattern;
    u['logos']!.value = logos;
    u['trim']!.value.set(look.c3);
    const out = levels.map((level) => {
      u['plain']!.value = level.ground;
      u['zones']!.value = level.zones;
      return this.bake(level);
    });
    pattern.dispose();
    logos.dispose();
    return out;
  }

  private bake(level: Paintable): THREE.WebGLRenderTarget {
    const { renderer: r } = this;
    let scene = this.scenes.get(level);
    if (!scene) {
      scene = new THREE.Scene();
      for (const part of level.parts) {
        const m = new THREE.Mesh(part.geometry, this.material);
        part.matrix.decompose(m.position, m.quaternion, m.scale);
        m.frustumCulled = false;
        scene.add(m);
      }
      this.scenes.set(level, scene);
    }
    const target = new THREE.WebGLRenderTarget(level.size, level.size, {
      colorSpace: THREE.SRGBColorSpace,
      depthBuffer: false,
      generateMipmaps: true,
      minFilter: THREE.LinearMipmapLinearFilter,
      anisotropy: 8,
    });
    const before = {
      target: r.getRenderTarget(),
      auto: r.autoClear,
      color: r.getClearColor(new THREE.Color()),
      alpha: r.getClearAlpha(),
      shadow: r.shadowMap.enabled,
    };
    r.shadowMap.enabled = false;
    r.setRenderTarget(target);
    r.setClearColor('#141416', 1);
    r.clear();
    r.autoClear = false;
    // najpierw kopie przesunięte o półtora piksela (zapas na krawędziach wysp UV), na końcu właściwy obraz
    for (const [dx, dy] of [
      [3, 3],
      [-3, 3],
      [3, -3],
      [-3, -3],
      [0, 0],
    ] as const) {
      this.material.uniforms['shift']!.value.set(dx / level.size, dy / level.size);
      r.render(scene, this.camera);
    }
    r.setRenderTarget(before.target);
    r.autoClear = before.auto;
    r.setClearColor(before.color, before.alpha);
    r.shadowMap.enabled = before.shadow;
    return target;
  }

  dispose(): void {
    this.material.dispose();
  }
}

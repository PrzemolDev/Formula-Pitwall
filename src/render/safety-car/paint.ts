/**
 * Malowanie Safety Cara. Obraz powstaje przy wczytaniu, więc napisy są ostre, a plik gry nie rośnie o tekstury.
 *
 * Każda strona auta ma na obrazie własny prostokąt w skali 355 pikseli na metr. Ten sam układ ma skrypt budujący bryłę
 * (car.py w paczce modelu), więc nie wolno zmieniać go tylko w jednym miejscu.
 */
import * as THREE from 'three';

const ATLAS = 2048;
const S = 355;
/** Zakres długości auta na obrazie: tył i przód, w metrach od połowy rozstawu osi. */
const X0 = -2.47;
const X1 = 2.31;
const TOP = 1.3;
const HALF = 1.03;

export interface SafetyCarColours {
  readonly body: string;
  readonly graphic: string;
  readonly text: string;
}
/** Czarne auto z czerwoną grafiką, tak jak Safety Car jeżdżący w F1 od lipca 2026. Napisy są własne. */
export const COLOURS: SafetyCarColours = { body: '#0f1115', graphic: '#d3141b', text: '#f7f5f0' };

/** Barwa, chropowatość i metaliczność części, które nie są malowane. Kolejność jak SWATCH w car.py. */
const PARTS: ReadonlyArray<readonly [string, number, number]> = [
  ['body', 0.2, 0],
  ['#0f1012', 0.55, 0], // włókno węglowe
  ['#08090a', 0.7, 0], // czarne wnęki
  ['#17181a', 0.85, 0],
  ['#6d7178', 0.32, 0.85], // felga
  ['#24262a', 0.4, 0.8],
  ['#a30f16', 0.35, 0],
  ['#1c1d21', 0.9, 0], // fotel
  ['#4a4f5c', 0.85, 0], // kombinezon
  ['#f2f0ea', 0.25, 0], // kask
  ['#0a0b0d', 0.08, 0.2],
  ['#b98a6a', 0.8, 0],
  ['#1b1c1e', 0.88, 0], // bieżnik
  ['graphic', 0.3, 0],
  ['#eceae4', 0.35, 0],
  ['#d5d8dd', 0.2, 0.7],
];

type Ctx = CanvasRenderingContext2D;
type Point = readonly [number, number];

const FONT = '"Archivo Variable","Arial Black",Arial,sans-serif';

function path(x: Ctx, points: readonly Point[], close = true): void {
  x.beginPath();
  points.forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b)));
  if (close) x.closePath();
}

/** Napis o podanej szerokości i wysokości w metrach, ze środkiem w podanym punkcie. */
function words(
  x: Ctx,
  text: string,
  cx: number,
  cy: number,
  width: number,
  height: number,
  angle = 0,
  slant = 0,
): void {
  x.save();
  x.translate(cx, cy);
  x.rotate(angle);
  if (slant) x.transform(1, 0, -slant, 1, 0, 0);
  // litery mierzy się w dużym rozmiarze, bo przeglądarki zaokrąglają bardzo małe czcionki
  x.font = `900 100px ${FONT}`;
  const m = x.measureText(text);
  const tall = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  x.scale(width / m.width, height / tall);
  x.textAlign = 'center';
  x.fillText(text, 0, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  x.restore();
}

/** Bok: rysunek w metrach (x auta, wysokość), a lewa strona dostaje odbicie wszystkiego poza napisami. */
function paintSide(x: Ctx, c: SafetyCarColours, right: boolean): void {
  const at = (px: number, y: number): Point => [right ? px - X0 : X1 - px, TOP - y];
  const shape = (points: readonly Point[]): Point[] => points.map(([a, b]) => at(a, b));
  x.fillStyle = c.body;
  x.fillRect(0, 0, X1 - X0, TOP);
  // czerwona fala: od progu za przednim kołem, przez drzwi, po całe tylne nadkole
  x.fillStyle = c.graphic;
  path(
    x,
    shape([
      [0.92, 0.2],
      [-0.35, 0.34],
      [-0.98, 0.62],
      [-1.28, 1.3],
      [-2.3, 1.3],
      [-2.3, 0.2],
    ]),
  );
  x.fill();
  path(
    x,
    shape([
      [0.98, 0.3],
      [-0.16, 0.44],
      [-0.77, 0.7],
      [-1.02, 1.3],
      [-1.12, 1.3],
      [-0.87, 0.67],
      [-0.24, 0.4],
      [0.96, 0.265],
    ]),
  );
  x.fill();
  x.fillStyle = c.body;
  path(
    x,
    shape([
      [-1.72, 1.3],
      [-1.62, 0.8],
      [-1.95, 0.42],
      [-2.03, 0.42],
      [-1.72, 0.8],
      [-1.82, 1.3],
    ]),
  );
  x.fill();
  path(
    x,
    shape([
      [-2.47, 1.3],
      [-2.2, 1.3],
      [-2.14, 0.735],
      [-2.47, 0.735],
    ]),
  );
  x.fill();
  // szczeliny drzwi, klapki paliwa i błotnika
  x.strokeStyle = '#000';
  x.lineWidth = 0.007;
  path(
    x,
    shape([
      [0.6, 0.955],
      [0.63, 0.8],
      [0.57, 0.6],
      [0.5, 0.3],
      [0.44, 0.225],
      [-0.52, 0.225],
      [-0.66, 0.34],
      [-0.72, 0.6],
      [-0.66, 0.8],
      [-0.62, 0.955],
    ]),
    false,
  );
  x.stroke();
  if (right) {
    x.beginPath();
    x.arc(...at(-1.6, 0.8), 0.075, 0, 7);
    x.stroke();
  }
  path(
    x,
    shape([
      [1.98, 0.66],
      [1.76, 0.72],
    ]),
    false,
  );
  x.stroke();
  // jasna krawędź przy szczelinie udaje jej głębokość
  x.strokeStyle = 'rgba(255,255,255,.10)';
  x.lineWidth = 0.004;
  path(
    x,
    shape([
      [0.592, 0.955],
      [0.622, 0.8],
      [0.562, 0.6],
      [0.492, 0.3],
    ]),
    false,
  );
  x.stroke();
  x.fillStyle = c.text;
  const [tx, ty] = at(-0.03, 0.655);
  words(x, 'SAFETY CAR', tx, ty, 1.12, 0.15, 0, 0.18);
  const [px, py] = at(-1.35, 0.835);
  words(x, 'PITWALL', px, py, 0.34, 0.048, 0, 0.18);
}

function paintTop(x: Ctx, c: SafetyCarColours): void {
  const at = (px: number, z: number): Point => [px - X0, z + HALF];
  const both = (points: readonly Point[], draw: () => void): void => {
    for (const s of [1, -1]) {
      path(
        x,
        points.map(([a, b]) => at(a, b * s)),
      );
      draw();
    }
  };
  x.fillStyle = c.body;
  x.fillRect(0, 0, X1 - X0, 2 * HALF);
  x.fillStyle = c.graphic;
  // tylne nadkola łączą się z falą na boku
  both(
    [
      [-1.12, 1.03],
      [-1.2, 0.72],
      [-1.5, 0.6],
      [-2.05, 0.5],
      [-2.47, 0.44],
      [-2.47, 1.03],
    ],
    () => x.fill(),
  );
  x.fillStyle = c.body;
  both(
    [
      [-1.64, 1.03],
      [-1.68, 0.8],
      [-2.1, 0.62],
      [-2.2, 0.62],
      [-1.78, 0.82],
      [-1.74, 1.03],
    ],
    () => x.fill(),
  );
  // tylna krawędź zostaje czarna, żeby czerwone światła były czytelne
  x.fillRect(...at(-2.47, -HALF), 0.27, 2 * HALF);
  // maska: dwa pasy zbiegające się do nosa
  x.fillStyle = c.graphic;
  both(
    [
      [2.31, 0.32],
      [2.31, 0.47],
      [1.0, 0.73],
      [0.7, 0.8],
      [0.7, 0.72],
      [1.02, 0.63],
    ],
    () => x.fill(),
  );
  both(
    [
      [2.31, 0.27],
      [2.31, 0.295],
      [1.0, 0.585],
      [0.7, 0.68],
      [0.7, 0.65],
      [1.0, 0.565],
    ],
    () => x.fill(),
  );
  // szczeliny maski i klapy bagażnika
  x.strokeStyle = '#000';
  x.lineWidth = 0.007;
  path(
    x,
    [
      at(1.0, -0.79),
      at(1.6, -0.77),
      at(2.02, -0.64),
      at(2.13, -0.4),
      at(2.16, 0),
      at(2.13, 0.4),
      at(2.02, 0.64),
      at(1.6, 0.77),
      at(1.0, 0.79),
    ],
    false,
  );
  x.stroke();
  path(x, [at(-1.95, -0.56), at(-2.33, -0.62), at(-2.36, 0), at(-2.33, 0.62), at(-1.95, 0.56)], false);
  x.stroke();
  x.fillStyle = c.text;
  // maska czytelna z przodu, dach czytelny z helikoptera lecącego za autem
  words(x, 'SAFETY CAR', ...at(1.72, 0), 0.9, 0.13, -Math.PI / 2);
  words(x, 'SAFETY', ...at(-0.43, 0), 0.78, 0.18, Math.PI / 2);
  words(x, 'CAR', ...at(-0.67, 0), 0.46, 0.18, Math.PI / 2);
}

function paintEnds(x: Ctx, c: SafetyCarColours, front: boolean): void {
  x.fillStyle = c.body;
  x.fillRect(0, 0, 2 * HALF, 1.02);
  const at = (z: number, y: number): Point => [z + HALF, 1.11 - y];
  if (front) {
    x.fillStyle = c.graphic;
    for (const s of [1, -1]) {
      path(x, [at(0.32 * s, 0.72), at(0.47 * s, 0.72), at(0.47 * s, 0.6), at(0.32 * s, 0.6)]);
      x.fill();
    }
    return;
  }
  x.fillStyle = c.graphic;
  for (const s of [1, -1]) {
    path(x, [at(0.6 * s, 0.735), at(1.03 * s, 0.735), at(1.03 * s, 0.2), at(0.76 * s, 0.2)]);
    x.fill();
  }
  x.fillStyle = c.text;
  words(x, 'SAFETY CAR', ...at(0, 0.665), 0.92, 0.105);
  x.strokeStyle = '#000';
  x.lineWidth = 0.007;
  path(x, [at(-0.62, 0.92), at(-0.6, 0.76), at(0.6, 0.76), at(0.62, 0.92)], false);
  x.stroke();
}

/** Opona i felga dla lekkiej wersji, a przy blur = true rozmyta tarcza dla obu wersji. Promień 1 to bieżnik. */
function paintWheel(x: Ctx, blur: boolean): void {
  const ring = (r: number, fill: string): void => {
    x.fillStyle = fill;
    x.beginPath();
    x.arc(0, 0, r, 0, 7);
    x.fill();
  };
  ring(1.05, '#1b1c1e');
  if (blur) {
    // średnia barwa napisów i ramion rozłożona po okręgu
    x.lineWidth = 0.075;
    x.strokeStyle = '#3a3a3b';
    x.beginPath();
    x.arc(0, 0, 0.84, 0, 7);
    x.stroke();
    const g = x.createRadialGradient(0, 0, 0, 0, 0, 0.69);
    for (const [at, color] of [
      [0, '#7b1a1c'],
      [0.09, '#7b1a1c'],
      [0.1, '#5d6167'],
      [0.24, '#54585e'],
      [0.5, '#34373b'],
      [0.86, '#2b2d31'],
      [0.92, '#4c5056'],
      [1, '#33363a'],
    ] as const)
      g.addColorStop(at, color);
    x.fillStyle = g;
    x.beginPath();
    x.arc(0, 0, 0.69, 0, 7);
    x.fill();
    return;
  }
  // napisy na boku opony obracają się razem z nią
  x.fillStyle = '#f3efe4';
  x.font = `800 100px ${FONT}`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  for (const middle of [0, Math.PI])
    [...'PITWALL'].forEach((letter, i) => {
      x.save();
      x.rotate(middle + (i - 3) * 0.135);
      x.translate(0, -0.84);
      x.scale(0.00125, 0.00125);
      x.fillText(letter, 0, 0);
      x.restore();
    });
  x.strokeStyle = '#d3141b';
  x.lineWidth = 0.045;
  for (const middle of [0, Math.PI]) {
    x.beginPath();
    x.arc(0, 0, 0.84, middle - 0.5, middle + 0.5);
    x.stroke();
  }
  // felga lekkiej wersji
  ring(0.69, '#5c6067');
  ring(0.64, '#0c0d0f');
  x.strokeStyle = '#7d8188';
  x.lineCap = 'round';
  for (let i = 0; i < 10; i++) {
    const a = Math.floor(i / 2) * ((2 * Math.PI) / 5) + (i % 2 ? 0.27 : -0.27) - Math.PI / 2;
    x.lineWidth = 0.075;
    x.beginPath();
    x.moveTo(Math.cos(a) * 0.12, Math.sin(a) * 0.12);
    x.lineTo(Math.cos(a) * 0.65, Math.sin(a) * 0.65);
    x.stroke();
  }
  ring(0.13, '#7d8188');
  ring(0.06, '#d3141b');
}

function canvas(size: number, draw: (x: Ctx) => void): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const x = c.getContext('2d')!;
  x.scale(size / ATLAS, size / ATLAS);
  draw(x);
  return c;
}

/** Rysuje fragment obrazu we własnych jednostkach i nie pozwala mu wyjść poza swój prostokąt. */
function part(x: Ctx, ox: number, oy: number, w: number, h: number, scale: number, draw: () => void): void {
  x.save();
  x.beginPath();
  x.rect(ox, oy, w, h);
  x.clip();
  x.translate(ox, oy);
  x.scale(scale, scale);
  draw();
  x.restore();
}

const swatch = (i: number): Point => [1704 + 56 * (i % 6), 700 + 56 * Math.floor(i / 6)];

const texture = (image: HTMLCanvasElement, colour: boolean): THREE.CanvasTexture => {
  const t = new THREE.CanvasTexture(image);
  t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.flipY = false; // układ UV z glTF
  t.anisotropy = 8;
  return t;
};

/** size: bok obrazu w pikselach. 2048 do oglądania z bliska, 1024 na słabszy komputer. */
export function paintSafetyCar(
  size: number,
  colours: SafetyCarColours = COLOURS,
): { map: THREE.Texture; surface: THREE.Texture } {
  const named = (c: string): string => (c === 'body' ? colours.body : c === 'graphic' ? colours.graphic : c);
  const map = canvas(size, (x) => {
    x.fillStyle = colours.body;
    x.fillRect(0, 0, ATLAS, ATLAS);
    part(x, 0, 0, 1700, 468, S, () => paintSide(x, colours, true));
    part(x, 0, 470, 1700, 468, S, () => paintSide(x, colours, false));
    part(x, 0, 940, 1700, 742, S, () => paintTop(x, colours));
    part(x, 0, 1684, 742, 364, S, () => paintEnds(x, colours, true));
    part(x, 744, 1684, 742, 364, S, () => paintEnds(x, colours, false));
    part(x, 1490, 1684, 558, 150, 300, () => {
      x.fillStyle = colours.body;
      x.fillRect(0, 0, 1.86, 0.5);
      x.fillStyle = colours.graphic;
      for (const left of [0, 1.86 - 0.3]) x.fillRect(left, 0, 0.3, 0.5);
      x.fillStyle = colours.text;
      words(x, 'SAFETY CAR', 0.93, 0.185, 1.12, 0.115);
    });
    for (const [oy, blur] of [
      [0, false],
      [344, true],
    ] as const)
      part(x, 1704, oy, 340, 340, 1, () => {
        x.translate(170, 170);
        x.scale(164, 164);
        paintWheel(x, blur);
      });
    PARTS.forEach(([colour], i) => {
      x.fillStyle = named(colour);
      x.fillRect(...swatch(i), 56, 56);
    });
  });
  // czerwony kanał to lakier bezbarwny, zielony to chropowatość, a niebieski to metaliczność
  const level = (rough: number, metal: number, coat = 0): string =>
    `rgb(${coat * 255},${Math.round(rough * 255)},${Math.round(metal * 255)})`;
  const surface = canvas(512, (x) => {
    x.fillStyle = level(PARTS[0]![1], PARTS[0]![2], 1);
    x.fillRect(0, 0, ATLAS, ATLAS);
    x.fillStyle = level(0.75, 0);
    x.fillRect(1704, 0, 344, 684);
    PARTS.forEach(([, rough, metal], i) => {
      x.fillStyle = level(rough, metal, i ? 0 : 1);
      x.fillRect(...swatch(i), 56, 56);
    });
  });
  return { map: texture(map, true), surface: texture(surface, false) };
}

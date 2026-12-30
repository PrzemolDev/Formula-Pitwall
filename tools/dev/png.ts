/** Odczyt i zapis PNG bez bibliotek: do sprawdzania zrzutów i liczenia różnic między obrazami. */
import { deflateSync, inflateSync } from 'node:zlib';

export interface Picture {
  readonly width: number;
  readonly height: number;
  /** RGB, trzy bajty na punkt. */
  readonly rgb: Uint8Array;
}
const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

export function readPng(file: Buffer): Picture {
  if (!file.subarray(0, 8).equals(SIGNATURE)) throw new Error('To nie jest plik PNG.');
  let [width, height, channels] = [0, 0, 0];
  const parts: Buffer[] = [];
  for (let at = 8; at < file.length;) {
    const size = file.readUInt32BE(at);
    const type = file.toString('latin1', at + 4, at + 8);
    const body = file.subarray(at + 8, at + 8 + size);
    if (type === 'IHDR') {
      [width, height] = [body.readUInt32BE(0), body.readUInt32BE(4)];
      channels = { 2: 3, 6: 4 }[body[9]!] ?? 0;
      if (body[8] !== 8 || !channels || body[12]) throw new Error('Nieobsługiwany rodzaj PNG.');
    } else if (type === 'IDAT') parts.push(body);
    at += size + 12;
  }
  const raw = inflateSync(Buffer.concat(parts));
  const row = width * channels;
  if (!width || raw.length !== (row + 1) * height) throw new Error('PNG jest ucięty albo ma zły rozmiar.');
  const px = new Uint8Array(row * height);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)]!;
    const from = y * (row + 1) + 1;
    const to = y * row;
    for (let i = 0; i < row; i++) {
      const left = i >= channels ? px[to + i - channels]! : 0;
      const up = y ? px[to + i - row]! : 0;
      const corner = y && i >= channels ? px[to + i - row - channels]! : 0;
      let add = 0;
      if (filter === 1) add = left;
      else if (filter === 2) add = up;
      else if (filter === 3) add = (left + up) >> 1;
      else if (filter === 4) {
        const p = left + up - corner;
        const [a, b, c] = [Math.abs(p - left), Math.abs(p - up), Math.abs(p - corner)];
        add = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      px[to + i] = raw[from + i]! + add;
    }
  }
  if (channels === 3) return { width, height, rgb: px };
  const rgb = new Uint8Array(width * height * 3);
  for (let i = 0, k = 0; i < px.length; i += 4) for (let c = 0; c < 3; c++) rgb[k++] = px[i + c]!;
  return { width, height, rgb };
}

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (data: Buffer): number => {
  let c = 0xffffffff;
  for (const b of data) c = TABLE[(c ^ b) & 255]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
export function writePng({ width, height, rgb }: Picture): Buffer {
  const chunk = (type: string, body: Buffer): Buffer => {
    const data = Buffer.concat([Buffer.from(type, 'latin1'), body]);
    const [size, sum] = [Buffer.alloc(4), Buffer.alloc(4)];
    size.writeUInt32BE(body.length);
    sum.writeUInt32BE(crc(data));
    return Buffer.concat([size, data, sum]);
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 2, 0, 0, 0], 8);
  // różnica względem punktu wyżej (filtr 2) zmniejsza plik gry mniej więcej o połowę
  const row = width * 3;
  const raw = Buffer.alloc((row + 1) * height);
  for (let y = 0; y < height; y++) {
    const to = y * (row + 1);
    raw[to] = y ? 2 : 0;
    for (let i = 0; i < row; i++) raw[to + 1 + i] = rgb[y * row + i]! - (y ? rgb[(y - 1) * row + i]! : 0);
  }
  return Buffer.concat([
    SIGNATURE,
    chunk('IHDR', head),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Jasność i rozrzut: pusta klatka ma prawie jeden kolor. */
export function look({ width, height, rgb }: Picture): { mean: number; spread: number; colours: number } {
  let [sum, squares] = [0, 0];
  const seen = new Set<number>();
  const n = width * height;
  for (let i = 0; i < rgb.length; i += 3) {
    const v = rgb[i]! * 0.2126 + rgb[i + 1]! * 0.7152 + rgb[i + 2]! * 0.0722;
    sum += v;
    squares += v * v;
    if (i % 21 === 0) seen.add(((rgb[i]! >> 3) << 10) | ((rgb[i + 1]! >> 3) << 5) | (rgb[i + 2]! >> 3));
  }
  const mean = sum / n;
  return {
    mean: +mean.toFixed(1),
    spread: +Math.sqrt(Math.max(0, squares / n - mean * mean)).toFixed(1),
    colours: seen.size,
  };
}

/** Powód, dla którego zrzut jest nieprawidłowy, albo null. */
export function badPicture(file: Buffer | null, width: number, height: number): string | null {
  if (!file?.length) return 'brak pliku z obrazem';
  let p: Picture;
  try {
    p = readPng(file);
  } catch (e) {
    return (e as Error).message;
  }
  if (p.width !== width || p.height !== height) return `rozmiar ${p.width}×${p.height} zamiast ${width}×${height}`;
  const { mean, spread, colours } = look(p);
  if (spread < 3 || colours < 12) return `pusta klatka: jasność ${mean}, rozrzut ${spread}, kolorów ${colours}`;
  return null;
}

/** Pomniejszenie przez uśrednienie kwadratów `by` × `by`. */
export function shrink({ width, height, rgb }: Picture, by: number): Picture {
  const [w, h] = [Math.floor(width / by), Math.floor(height / by)];
  const out = new Uint8Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++)
      for (let c = 0; c < 3; c++) {
        let sum = 0;
        for (let v = 0; v < by; v++)
          for (let u = 0; u < by; u++) sum += rgb[((y * by + v) * width + x * by + u) * 3 + c]!;
        out[(y * w + x) * 3 + c] = Math.round(sum / (by * by));
      }
  return { width: w, height: h, rgb: out };
}

/** Obrazy tej samej wysokości obok siebie. */
export function sideBySide(pictures: readonly Picture[]): Picture {
  const { height } = pictures[0]!;
  const width = pictures.reduce((sum, p) => sum + p.width, 0);
  const rgb = new Uint8Array(width * height * 3);
  let left = 0;
  for (const p of pictures) {
    for (let y = 0; y < height; y++)
      rgb.set(p.rgb.subarray(y * p.width * 3, (y + 1) * p.width * 3), (y * width + left) * 3);
    left += p.width;
  }
  return { width, height, rgb };
}

const ROWS = ['u góry', 'w środku', 'u dołu'];
const COLUMNS = ['po lewej', 'na środku', 'po prawej'];
/**
 * Procent punktów, które różnią się o więcej niż tolerance w którymkolwiek kolorze, obraz różnic i miejsce, w którym
 * zmieniło się najwięcej (jedno z dziewięciu pól).
 */
export function difference(
  a: Picture,
  b: Picture,
  tolerance = 12,
): { percent: number; map: Picture; worst: { where: string; percent: number } } {
  if (a.width !== b.width || a.height !== b.height) throw new Error('Obrazy mają różne rozmiary.');
  const map = new Uint8Array(a.rgb.length);
  const places = new Uint32Array(9);
  let changed = 0;
  for (let i = 0, n = 0; i < a.rgb.length; i += 3, n++) {
    const d = Math.max(
      Math.abs(a.rgb[i]! - b.rgb[i]!),
      Math.abs(a.rgb[i + 1]! - b.rgb[i + 1]!),
      Math.abs(a.rgb[i + 2]! - b.rgb[i + 2]!),
    );
    if (d > tolerance) {
      changed++;
      const [x, y] = [n % a.width, Math.floor(n / a.width)];
      places[Math.floor((y * 3) / a.height) * 3 + Math.floor((x * 3) / a.width)]!++;
      map.set([255, 40, 40], i);
    } else map.fill(a.rgb[i + 1]! >> 2, i, i + 3);
  }
  const points = a.rgb.length / 3;
  const most = places.indexOf(Math.max(...places));
  return {
    percent: +((100 * changed) / points).toFixed(3),
    map: { width: a.width, height: a.height, rgb: map },
    worst: {
      where: `${ROWS[Math.floor(most / 3)]} ${COLUMNS[most % 3]}`,
      percent: +((900 * places[most]!) / points).toFixed(1),
    },
  };
}

const LUMA = [0.2126, 0.7152, 0.0722] as const;
/**
 * Podobieństwo budowy obrazu (SSIM) w kwadratach 8 × 8: 1 to ten sam obraz. Zmiana samej jasności prawie go nie rusza,
 * a zniknięcie kształtu tak. Służy tylko do ustawienia zmian w kolejności, nigdy do ich odrzucenia.
 */
export function ssim(a: Picture, b: Picture): { mean: number; worst: number } {
  if (a.width !== b.width || a.height !== b.height) throw new Error('Obrazy mają różne rozmiary.');
  const SIDE = 8;
  const n = SIDE * SIDE;
  const grey = (p: Picture, i: number): number =>
    p.rgb[i]! * LUMA[0] + p.rgb[i + 1]! * LUMA[1] + p.rgb[i + 2]! * LUMA[2];
  let [sum, count, worst] = [0, 0, 1];
  for (let y = 0; y + SIDE <= a.height; y += SIDE)
    for (let x = 0; x + SIDE <= a.width; x += SIDE) {
      let [ma, mb, aa, bb, ab] = [0, 0, 0, 0, 0];
      for (let v = 0; v < SIDE; v++)
        for (let u = 0; u < SIDE; u++) {
          const i = ((y + v) * a.width + x + u) * 3;
          const [p, q] = [grey(a, i), grey(b, i)];
          ma += p;
          mb += q;
          aa += p * p;
          bb += q * q;
          ab += p * q;
        }
      ma /= n;
      mb /= n;
      const [va, vb, cov] = [aa / n - ma * ma, bb / n - mb * mb, ab / n - ma * mb];
      const s = ((2 * ma * mb + 6.5) * (2 * cov + 58.5)) / ((ma * ma + mb * mb + 6.5) * (va + vb + 58.5));
      sum += s;
      count++;
      worst = Math.min(worst, s);
    }
  return { mean: +(sum / Math.max(1, count)).toFixed(4), worst: +worst.toFixed(3) };
}

/**
 * Najmocniej zmieniony mały kwadrat obrazu. Tylne światło albo numer to kilkadziesiąt punktów, więc w procencie całego
 * obrazu ich zniknięcia nie widać, a tutaj tak.
 */
export function smallest(
  a: Picture,
  b: Picture,
  tolerance = 12,
  side = 12,
): { percent: number; x: number; y: number; count: number } {
  const columns = Math.ceil(a.width / side);
  const places = new Uint16Array(columns * Math.ceil(a.height / side));
  for (let i = 0, n = 0; i < a.rgb.length; i += 3, n++)
    if (
      Math.abs(a.rgb[i]! - b.rgb[i]!) > tolerance ||
      Math.abs(a.rgb[i + 1]! - b.rgb[i + 1]!) > tolerance ||
      Math.abs(a.rgb[i + 2]! - b.rgb[i + 2]!) > tolerance
    )
      places[Math.floor(Math.floor(n / a.width) / side) * columns + Math.floor((n % a.width) / side)]!++;
  let most = 0;
  let count = 0;
  for (let i = 0; i < places.length; i++) {
    if (places[i]! > places[most]!) most = i;
    if (places[i]! >= (side * side) / 4) count++;
  }
  return {
    percent: +((100 * places[most]!) / (side * side)).toFixed(1),
    ...{ x: (most % columns) * side, y: Math.floor(most / columns) * side, count },
  };
}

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
  const raw = Buffer.alloc((width * 3 + 1) * height);
  for (let y = 0; y < height; y++) raw.set(rgb.subarray(y * width * 3, (y + 1) * width * 3), y * (width * 3 + 1) + 1);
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

/** Procent punktów, które różnią się o więcej niż tolerance w którymkolwiek kolorze, i obraz różnic. */
export function difference(a: Picture, b: Picture, tolerance = 12): { percent: number; map: Picture } {
  if (a.width !== b.width || a.height !== b.height) throw new Error('Obrazy mają różne rozmiary.');
  const map = new Uint8Array(a.rgb.length);
  let changed = 0;
  for (let i = 0; i < a.rgb.length; i += 3) {
    const d = Math.max(...[0, 1, 2].map((c) => Math.abs(a.rgb[i + c]! - b.rgb[i + c]!)));
    if (d > tolerance) {
      changed++;
      map.set([255, 40, 40], i);
    } else map.fill(a.rgb[i + 1]! >> 2, i, i + 3);
  }
  return { percent: +((300 * changed) / a.rgb.length).toFixed(3), map: { width: a.width, height: a.height, rgb: map } };
}

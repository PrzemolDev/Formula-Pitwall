/** Obrazek gracza na sponsora: przycięty, zmniejszony i zapisany od nowa jako mały PNG. */
import { IMAGE_SIDE, isPicture } from '../look/look.ts';

const LARGEST_FILE = 20e6;
const SIDES = [IMAGE_SIDE, 384, 256, 192, 128, 96];

const canvas = (w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] => {
  const c = document.createElement('canvas');
  [c.width, c.height] = [Math.max(1, Math.round(w)), Math.max(1, Math.round(h))];
  const x = c.getContext('2d', { willReadFrequently: true })!;
  x.imageSmoothingQuality = 'high';
  return [c, x];
};

/**
 * Rysuje obrazek od nowa, więc znikają ukryte dane z pliku (na przykład miejsce zrobienia zdjęcia), i przycina puste,
 * przezroczyste brzegi. Rzuca błąd z komunikatem dla gracza.
 */
export async function readPicture(file: Blob): Promise<string> {
  if (file.size > LARGEST_FILE) throw new Error('Obrazek jest za duży. Wybierz plik do 20 MB.');
  const from = await createImageBitmap(file).catch(() => null);
  if (!from) throw new Error('Tego pliku nie da się wczytać. Użyj obrazka PNG, JPG albo WebP.');
  const scale = Math.min(1, 1024 / Math.max(from.width, from.height));
  const [full, x] = canvas(from.width * scale, from.height * scale);
  x.drawImage(from, 0, 0, full.width, full.height);
  from.close();
  const { data } = x.getImageData(0, 0, full.width, full.height);
  let [x0, x1, y0, y1] = [full.width, -1, full.height, -1];
  for (let i = 0; i < data.length / 4; i++) {
    if (data[i * 4 + 3]! < 9) continue;
    const [px, py] = [i % full.width, Math.floor(i / full.width)];
    [x0, x1, y0, y1] = [Math.min(x0, px), Math.max(x1, px), Math.min(y0, py), Math.max(y1, py)];
  }
  if (x1 < 0) throw new Error('Ten obrazek jest cały przezroczysty.');
  const [w, h] = [x1 - x0 + 1, y1 - y0 + 1];
  for (const side of SIDES) {
    const k = Math.min(1, side / Math.max(w, h));
    const [small, y] = canvas(w * k, h * k);
    y.drawImage(full, x0, y0, w, h, 0, 0, small.width, small.height);
    const text = small.toDataURL('image/png');
    if (isPicture(text)) return text;
  }
  throw new Error('Tego obrazka nie udało się zmniejszyć. Wybierz prostszy.');
}

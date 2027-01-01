/** Napis z prostokątów na ścianie modelu, literami 5 na 7 pól. Dzięki temu model nie potrzebuje obrazków. */
import type { P3, Siatka } from './glb.ts';

const LITERY: Readonly<Record<string, string>> = {
  A: '01110100011000111111100011000110001',
  B: '11110100011000111110100011000111110',
  E: '11111100001000011110100001000011111',
  I: '01110001000010000100001000010001110',
  K: '10001100101010011000101001001010001',
  M: '10001110111010110101100011000110001',
  N: '10001110011010110011100011000110001',
  O: '01110100011000110001100011000101110',
  P: '11110100011000111110100001000010000',
  R: '11110100011000111110101001001010001',
  S: '01111100001000001110000010000111110',
  Y: '10001100010101000100001000010000100',
  Z: '11111000010001000100010001000011111',
  Ł: '01000010000101001100110000100001111',
  Ń: '00010111001100110101100111000110001',
};

/**
 * Pisze wyrazy od punktu `od` w kierunku `dx` (jednostkowy, w poziomie, patrząc na ścianę w prawo) literami o
 * wysokości `h`. Zwraca długość napisu w metrach.
 */
export function napis(
  s: Siatka,
  tekst: string,
  od: P3,
  dx: readonly [number, number],
  h: number,
  kolor: string,
): number {
  const m = h / 7;
  let u = 0;
  for (const znak of tekst) {
    const wzor = LITERY[znak];
    if (wzor)
      for (let w = 0; w < 7; w++) {
        const wiersz = wzor.slice(w * 5, w * 5 + 5);
        for (const ciag of wiersz.matchAll(/1+/g)) {
          const [a, b] = [u + ciag.index * m, u + (ciag.index + ciag[0].length) * m];
          const [gora, dol] = [od[1] + h - w * m, od[1] + h - (w + 1) * m];
          const q = (x: number, y: number): P3 => [od[0] + dx[0] * x, y, od[2] + dx[1] * x];
          s.sciana([q(a, dol), q(b, dol), q(b, gora), q(a, gora)], kolor);
        }
      }
    u += (wzor ? 6 : 3) * m;
  }
  return u - m;
}

/**
 * Mosty obok toru: druga jezdnia, tramwaj, kładka. Mapa zna ich przebieg, a wysokość bierze się z terenu przy
 * przyczółkach, bo model terenu nie ma mostów i w środku rzeki pokazuje wodę.
 */
import { Kratki, naOdcinek, odleglosc, type Pkt } from './pomoc.ts';
import type { DrogaMapy } from './mapa.ts';

/** Tyle metrów nad ziemią droga staje się mostem: niżej to nasyp i droga leży na terenie. */
export const NAD_ZIEMIA = 1.2;
const KROK = 4;

/** Rodzaj: 0 jezdnia, 1 dla pieszych, 2 szyny; po pięć liczb na próbkę: x, z, wysokość, skraj lewy i prawy (dm). */
export type Most = readonly [rodzaj: 0 | 1 | 2, probki: readonly number[]];

/** Jezdnia rozpięta nad dołkami: liczby w miejscu zamieniają się na górną otoczkę. Końce zostają. */
export function rozepnij(h: number[]): number[] {
  const k = h.length - 1;
  for (let j = 0; j < k;) {
    let do_ = j + 1;
    for (let q = j + 2; q <= k; q++) if ((h[q]! - h[j]!) * (do_ - j) > (h[do_]! - h[j]!) * (q - j)) do_ = q;
    for (let q = j + 1; q < do_; q++) h[q] = h[j]! + ((h[do_]! - h[j]!) * (q - j)) / (do_ - j);
    j = do_;
  }
  return h;
}

export interface Rozpieta {
  readonly klasa: DrogaMapy['klasa'];
  readonly szerokosc: number;
  readonly linia: readonly Pkt[];
  /** Wysokość drogi i ziemi pod nią w kolejnych punktach (m nad linią startu). */
  readonly wysoko: readonly number[];
  readonly ziemia: readonly number[];
}

/** Drogi na mostach, sklejone z kawałków mapy, co 4 m. */
export function rozpiete(
  drogi: ReadonlyArray<{ klasa: DrogaMapy['klasa']; szerokosc: number; linia: readonly Pkt[] }>,
  teren: (q: Pkt) => number | null,
): Rozpieta[] {
  // mapa dzieli most na kawałki, a wysokość ma sens tylko od przyczółka do przyczółka
  const czesci = drogi.map((d) => ({ ...d, linia: [...d.linia] }));
  for (let zmiana = true; zmiana;) {
    zmiana = false;
    for (let i = 0; i < czesci.length && !zmiana; i++)
      for (let k = 0; k < czesci.length; k++) {
        const [a, b] = [czesci[i]!, czesci[k]!];
        if (i === k || a.klasa !== b.klasa || odleglosc(a.linia.at(-1)!, b.linia[0]!) > 0.3) continue;
        a.linia.push(...b.linia.slice(1));
        czesci.splice(k, 1);
        zmiana = true;
        break;
      }
  }
  return czesci.flatMap((d) => {
    const linia: Pkt[] = [d.linia[0]!];
    for (let i = 1; i < d.linia.length; i++) {
      const [a, b] = [d.linia[i - 1]!, d.linia[i]!];
      const ile = Math.max(1, Math.ceil(odleglosc(a, b) / KROK));
      for (let k = 1; k <= ile; k++) linia.push([a[0] + ((b[0] - a[0]) * k) / ile, a[1] + ((b[1] - a[1]) * k) / ile]);
    }
    const ziemia = linia.map(teren);
    if (ziemia.length < 3 || ziemia.some((v) => v === null)) return [];
    const z = ziemia as number[];
    const wysoko = rozepnij([...z]);
    return wysoko.some((h, i) => h - z[i]! > NAD_ZIEMIA) ? [{ ...d, linia, wysoko, ziemia: z }] : [];
  });
}

/** Czy punkt leży na mapie pod płytą mostu albo na jej skraju: balustrada z mapy nie może stanąć na wodzie. */
export const podMostem = (q: Pkt, mosty: readonly Rozpieta[]): boolean =>
  mosty.some((o) =>
    o.linia.some(
      (p, i) =>
        i > 0 && o.wysoko[i]! - o.ziemia[i]! > NAD_ZIEMIA && naOdcinek(q, o.linia[i - 1]!, p)[1] < o.szerokosc / 2 + 4,
    ),
  );

/** Kawałki linii leżące na ziemi: to, co wisi w powietrzu, nie może być namalowane na trawie i wodzie pod mostem. */
export function naZiemi(linia: readonly Pkt[], mosty: readonly Rozpieta[]): Pkt[][] {
  const wisi = (q: Pkt): boolean =>
    mosty.some((o) =>
      o.linia.some(
        (p, i) => i > 0 && o.wysoko[i]! - o.ziemia[i]! > NAD_ZIEMIA && naOdcinek(q, o.linia[i - 1]!, p)[1] < 1,
      ),
    );
  const out: Pkt[][] = [[]];
  for (let i = 0; i < linia.length; i++) {
    const [a, b] = [linia[i]!, linia[i + 1]];
    const ile = b ? Math.max(1, Math.ceil(odleglosc(a, b) / KROK)) : 1;
    for (let k = 0; k < ile; k++) {
      const q: Pkt = b ? [a[0] + ((b[0] - a[0]) * k) / ile, a[1] + ((b[1] - a[1]) * k) / ile] : a;
      if (!wisi(q)) out.at(-1)!.push(q);
      else if (out.at(-1)!.length) out.push([]);
    }
  }
  return out.filter((r) => r.length > 1);
}

/** Płyty obok toru. Miejsce zajęte przez tor z bandami zostaje wolne, chyba że droga biegnie wyraźnie wyżej. */
export function mosty(
  drogi: readonly Rozpieta[],
  tor: ReadonlyArray<{ q: Pkt; r: number; h: number }>,
  daleko: number,
): Most[] {
  const siatka = new Kratki<(typeof tor)[number]>(24);
  for (const o of tor) siatka.dodaj(o.q, o.q, o);
  const out: Most[] = [];
  for (const d of drogi) {
    const rodzaj =
      d.klasa === 'kolej' || d.klasa === 'tramwaj' ? 2 : d.klasa === 'chodnik' || d.klasa === 'deptak' ? 1 : 0;
    let teraz: number[] = [];
    const koniec = (): void => {
      if (teraz.length >= 10) out.push([rodzaj, teraz]);
      teraz = [];
    };
    d.linia.forEach((q, i) => {
      const [a, b] = [d.linia[Math.max(0, i - 1)]!, d.linia[Math.min(d.linia.length - 1, i + 1)]!];
      const l = odleglosc(a, b) || 1;
      const n: Pkt = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
      // kawałek mostu urwany na mapie nad skarpą zacząłby się za nisko: równa się wtedy do mostu toru obok
      const obok = [...siatka.blisko(q, 30)].filter((o) => odleglosc(q, o.q) < 30 && o.h > d.wysoko[i]!);
      const h = Math.max(d.wysoko[i]!, ...obok.filter((o) => o.h - d.wysoko[i]! < 4).map((o) => o.h));
      const zajete = (p: Pkt): boolean =>
        [...siatka.blisko(p, 14)].some((o) => odleglosc(p, o.q) < o.r && Math.abs(h - o.h) < 4);
      const skraj = (strona: number): number => {
        let w = 0;
        while (w < d.szerokosc / 2 && !zajete([q[0] + n[0] * strona * (w + 0.5), q[1] + n[1] * strona * (w + 0.5)]))
          w += 0.5;
        return Math.min(w, d.szerokosc / 2);
      };
      if (![...siatka.blisko(q, daleko)].some((o) => odleglosc(q, o.q) < daleko) || zajete(q)) return koniec();
      const [lewo, prawo] = [skraj(-1), skraj(1)];
      if (lewo + prawo < 1.5) return koniec();
      teraz.push(...[q[0], q[1], h, lewo, prawo].map((v) => Math.round(v * 10)));
    });
    koniec();
  }
  return out;
}

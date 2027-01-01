/**
 * Aleja serwisowa: z wjazdu, wyjazdu i kilku punktów pośrednich na oś szybkiego pasa ze stanowiskami. Aleja może biec
 * tuż przy torze albo zupełnie inną drogą, na przykład przez plac za rzędem domów.
 */
import type { PitData } from '../../src/sim/pit/data.ts';
import { halfAt, type Track } from '../../src/sim/track.ts';
import type { Boksy } from './format.ts';
import { clamp, cm, dlugosc, mod, naOdcinek, odleglosc, type Pkt } from './pomoc.ts';
import type { LonLat } from './uklad.ts';
import { naTorze } from './weekend.ts';

/** Oś alei zaczyna się i kończy na jezdni, tyle metrów od jej krawędzi. */
const NA_TORZE = 1.9;
/** Na tylu metrach auto zjeżdża z jezdni i na nią wraca. */
const ZJAZD = 26;
/**
 * Ogranicznik kończy się tyle metrów za ostatnim garażem. W połowie tej drogi czeka Safety Car, a auto z ostatniego
 * stanowiska musi zdążyć przed nim zjechać na szybki pas.
 */
const ZA_GARAZAMI = 42;
/** Bliżej siebie stanowisk nie da się obsłużyć, gdy zjadą wszyscy naraz: auto nie ominie sąsiada. */
const NAJGESCIEJ = 14;
/** Odstęp w nowym projekcie, taki sam jak na gotowych torach gry. */
const ODSTEP = 15.3;

export interface Aleja {
  readonly dane: PitData;
  readonly osie: readonly Pkt[];
  /** Metry alei, na których stoją garaże, i droga toru przy wjeździe i wyjeździe. */
  readonly garaze: readonly [number, number];
  readonly wjazd: number;
  readonly wyjazd: number;
  readonly uwagi: readonly string[];
}

/** Zaokrągla rogi łamanej łukami o podanym promieniu, a gdy brak miejsca, mniejszymi. */
export function zaokraglij(p: readonly Pkt[], promien: number): Pkt[] {
  const out: Pkt[] = [p[0]!];
  for (let i = 1; i < p.length - 1; i++) {
    const [a, b, c] = [p[i - 1]!, p[i]!, p[i + 1]!];
    const [la, lc] = [odleglosc(a, b), odleglosc(b, c)];
    if (la < 0.01 || lc < 0.01) continue;
    const [ux, uz, vx, vz] = [(a[0] - b[0]) / la, (a[1] - b[1]) / la, (c[0] - b[0]) / lc, (c[1] - b[1]) / lc];
    const kat = Math.acos(clamp(ux * vx + uz * vz, -1, 1));
    if (Math.PI - kat < 0.02) {
      out.push(b);
      continue;
    }
    const t = Math.tan(kat / 2);
    const d = Math.min(promien / t, la * 0.48, lc * 0.48);
    const r = d * t;
    // środek łuku leży na dwusiecznej
    const [hx, hz] = [ux + vx, uz + vz];
    const h = Math.hypot(hx, hz);
    const o: Pkt = [b[0] + ((hx / h) * r) / Math.sin(kat / 2), b[1] + ((hz / h) * r) / Math.sin(kat / 2)];
    const [s, e]: [Pkt, Pkt] = [
      [b[0] + ux * d, b[1] + uz * d],
      [b[0] + vx * d, b[1] + vz * d],
    ];
    const od = Math.atan2(s[1] - o[1], s[0] - o[0]);
    const obrot = mod(Math.atan2(e[1] - o[1], e[0] - o[0]) - od + Math.PI, 2 * Math.PI) - Math.PI;
    const ile = Math.max(2, Math.ceil((Math.abs(obrot) * r) / 1.5));
    for (let k = 0; k <= ile; k++)
      out.push([o[0] + r * Math.cos(od + (obrot * k) / ile), o[1] + r * Math.sin(od + (obrot * k) / ile)]);
  }
  out.push(p.at(-1)!);
  return out;
}

const co = (p: readonly Pkt[], krok: number): Pkt[] => {
  const L = dlugosc(p);
  const n = Math.max(2, Math.round(L / krok));
  const out: Pkt[] = [];
  let [k, w] = [0, 0];
  for (let i = 0; i <= n; i++) {
    const s = (i * L) / n;
    while (k < p.length - 2 && w + odleglosc(p[k]!, p[k + 1]!) < s) w += odleglosc(p[k]!, p[++k]!);
    const d = odleglosc(p[k]!, p[k + 1]!) || 1;
    const t = clamp((s - w) / d, 0, 1);
    out.push([p[k]![0] + (p[k + 1]![0] - p[k]![0]) * t, p[k]![1] + (p[k + 1]![1] - p[k]![1]) * t]);
  }
  return out;
};

export function budujAleje(t: Track, b: Boksy, metry: (p: LonLat) => Pkt, wysokosc: (p: Pkt) => number): Aleja {
  const uwagi: string[] = [];
  const strona = b.strona === 'prawa' ? 1 : -1;
  const garaze = b.garaze === 'prawa' ? 1 : -1;
  const L = t.length;
  const obok = (s: number, lat: number): Pkt => {
    const i = Math.round(mod(s, L) / t.ds) % t.n;
    return [t.x[i]! - t.tz[i]! * lat, t.z[i]! + t.tx[i]! * lat];
  };
  const [wjazd, wyjazd] = [naTorze(t, metry(b.wjazd))[0], naTorze(t, metry(b.wyjazd))[0]];
  const brzeg = (s: number): number => strona * (halfAt(t, s) - NA_TORZE);
  const przy = strona * b.odToru;
  // tuż przy torze oś idzie równolegle do jezdni; bez punktów pośrednich tak samo biegnie cała aleja
  const srodek: Pkt[] = [];
  if (b.przez.length) srodek.push(...b.przez.map(metry));
  else {
    const droga = mod(wyjazd - wjazd, L);
    for (let d = ZJAZD; d <= droga - ZJAZD; d += 10) srodek.push(obok(wjazd + d, przy));
  }
  const rogi: Pkt[] = [
    obok(wjazd - 8, brzeg(wjazd - 8)),
    obok(wjazd, brzeg(wjazd)),
    ...srodek,
    obok(wyjazd, brzeg(wyjazd)),
    obok(wyjazd + 8, brzeg(wyjazd + 8)),
  ];
  const osie = co(zaokraglij(rogi, b.promien), 2.5);
  const dlug = dlugosc(osie);

  // stanowiska stoją równo wokół wskazanego środka
  const s0 = metry(b.srodek);
  let [od, w, przySrodku] = [Infinity, 0, 0];
  for (let i = 0; i + 1 < osie.length; i++) {
    const [u, d] = naOdcinek(s0, osie[i]!, osie[i + 1]!);
    const l = odleglosc(osie[i]!, osie[i + 1]!);
    if (d < od) [od, przySrodku] = [d, w + u * l];
    w += l;
  }
  const rzad = (b.stanowiska - 1) * b.odstep;
  const pierwsze = przySrodku - rzad / 2;
  const stalls = Array.from({ length: b.stanowiska }, (_, i) => cm(pierwsze + i * b.odstep));
  if (b.odstep < NAJGESCIEJ) uwagi.push(`Stanowiska stoją co ${b.odstep} m, a potrzeba co najmniej ${NAJGESCIEJ} m.`);
  const garazeOdDo: [number, number] = [pierwsze - b.odstep / 2, pierwsze + rzad + b.odstep / 2];

  // aleja mija przedłużenie linii startu raz: tam, gdzie auto przejechało tę samą część drogi co po torze, poza stanowiskami
  const przed = mod(-wjazd, L);
  const calosc = mod(wyjazd - wjazd, L);
  if (przed >= calosc) uwagi.push('Linia startu musi leżeć między wjazdem do alei a wyjazdem z niej.');
  let line = clamp(przed / calosc, 0.1, 0.9) * dlug;
  const [a, z] = [garazeOdDo[0] - 22, garazeOdDo[1] + 14];
  if (line > a && line < z) line = line - a < z - line && a > 60 ? a : z;

  const points = osie.map((p): readonly [number, number, number] => [cm(p[0]), cm(p[1]), cm(wysokosc(p))]);
  const dane: PitData = {
    ...{ side: strona, garages: garaze, limitKmh: b.ograniczenie },
    ...{
      limitFrom: cm(Math.max(20, garazeOdDo[0] - 40)),
      limitTo: cm(Math.min(dlug - 20, garazeOdDo[1] + ZA_GARAZAMI)),
    },
    ...{ line: cm(line), length: cm(dlug), stalls, points },
  };
  return { dane, osie, garaze: garazeOdDo, wjazd, wyjazd, uwagi };
}

/**
 * Propozycja boksów w miejscu wskazanym na mapie: aleja biegnie równolegle do toru po tej stronie, po której leży to
 * miejsce, a rząd garaży ma środek naprzeciw niego. Autor może potem przesunąć każdy punkt.
 */
export function proponujBoksy(t: Track, gdzie: Pkt, mapa: (p: Pkt) => LonLat): Boksy {
  const [s, d] = naTorze(t, gdzie);
  const i = Math.round(s / t.ds) % t.n;
  const lat = -(gdzie[0] - t.x[i]!) * t.tz[i]! + (gdzie[1] - t.z[i]!) * t.tx[i]!;
  const strona = lat < 0 ? 'lewa' : 'prawa';
  const znak = lat < 0 ? -1 : 1;
  const odToru = cm(clamp(d, halfAt(t, s) + 6.5, 40));
  const obok = (m: number, w: number): LonLat => {
    const k = Math.round(mod(m, t.length) / t.ds) % t.n;
    return mapa([t.x[k]! - t.tz[k]! * w, t.z[k]! + t.tx[k]! * w]);
  };
  const polowa = (9 * ODSTEP) / 2;
  return {
    ...{ strona, garaze: strona, wjazd: obok(s - polowa - 95, 0), wyjazd: obok(s + polowa + 95, 0), przez: [] },
    ...{ promien: 16, odToru, stanowiska: 10, odstep: ODSTEP, srodek: obok(s, znak * odToru), ograniczenie: 80 },
    plac: [
      obok(s - polowa - 20, znak * (odToru + 5)),
      obok(s + polowa + 20, znak * (odToru + 5)),
      obok(s + polowa + 20, znak * (odToru + 42)),
      obok(s - polowa - 20, znak * (odToru + 42)),
    ],
    obiekty: [],
  };
}

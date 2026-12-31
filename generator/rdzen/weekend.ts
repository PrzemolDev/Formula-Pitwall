/**
 * Weekend Grand Prix na gotowej osi: zakręty, sektory, DRS i liczba okrążeń. Wszystko, czego autor nie ustawił sam,
 * generator proponuje z geometrii i z czasu próbnego okrążenia, które jedno auto przejeżdża prawdziwą symulacją gry.
 */
import type { Track, TrackSource } from '../../src/sim/track.ts';
import type { Weekend } from './format.ts';
import { clamp, mod, roznica, wygladz, type Pkt } from './pomoc.ts';
import type { Przejazd } from './przejazd.ts';
import type { LonLat } from './uklad.ts';

/** Łuk o promieniu mniejszym niż tyle metrów jest zakrętem, a większym częścią prostej. */
const ZAKRET = 110;
/** Zakręt musi skręcić przynajmniej o tyle radianów, żeby dostać numer. */
const SKRET = 0.3;
/** Krótsza prosta nie dostaje DRS. */
const PROSTA_DRS = 450;
/** Na węższej ulicy DRS nie ma sensu, bo nie da się na niej minąć rywala. */
const SZEROKO_DRS = 8.5;

export interface Zakret {
  readonly nazwa: string;
  readonly strona: 'L' | 'R';
  readonly od: number;
  readonly do: number;
  /** Miejsce największego skrętu i najmniejszy promień osi jezdni (m). */
  readonly s: number;
  readonly promien: number;
  readonly kat: number;
}
export interface Prosta {
  readonly od: number;
  readonly dlugosc: number;
}
export interface PlanWeekendu {
  readonly zakrety: readonly Zakret[];
  readonly proste: readonly Prosta[];
  readonly corners: TrackSource['corners'];
  readonly drs: TrackSource['drs'];
  readonly sektory: readonly [number, number];
  /** Czas jednego okrążenia bez rywali (s) i liczba okrążeń Grand Prix. */
  readonly okrazenie: number;
  readonly okrazenia: number;
  readonly uwagi: readonly string[];
}

export function zakrety(t: Track, nazwa: (s: number) => string): Zakret[] {
  const { n, ds } = t;
  const K = wygladz(t.curvature, () => 8, ds);
  const w = (i: number): number => (Math.abs(K[mod(i, n)]!) > 1 / ZAKRET ? Math.sign(K[mod(i, n)]!) : 0);
  let start = 0;
  while (start < n && w(start) !== 0) start++;
  const luki: Array<{ a: number; b: number; z: number }> = [];
  for (let i = start; i < start + n; i++) {
    const z = w(i);
    if (!z) continue;
    const o = luki.at(-1);
    // przerwa do 20 m w tym samym kierunku to dalej ten sam zakręt
    if (o && o.z === z && (i - o.b) * ds <= 20) o.b = i;
    else luki.push({ a: i, b: i, z });
  }
  const out = luki.flatMap(({ a, b, z }): Zakret[] => {
    let [kat, najw, gdzie] = [0, 0, a];
    for (let i = a; i <= b; i++) {
      const k = Math.abs(K[mod(i, n)]!);
      kat += k * ds;
      if (k > najw) [najw, gdzie] = [k, i];
    }
    if (kat < SKRET) return [];
    return [{ nazwa: '', strona: z > 0 ? 'R' : 'L', od: a * ds, do: b * ds, s: gdzie * ds, promien: 1 / najw, kat }];
  });
  const L = n * ds;
  const kolejne = out
    .map((c) => ({ ...c, od: mod(c.od, L), do: mod(c.do, L), s: mod(c.s, L) }))
    .sort((p, q) => p.s - q.s);
  const nazwy = kolejne.map((c) => nazwa(c.s));
  return kolejne.map((c, i) => {
    const ile = nazwy.filter((v) => v === nazwy[i]).length;
    const ktory = nazwy.slice(0, i + 1).filter((v) => v === nazwy[i]).length;
    return { ...c, nazwa: ile > 1 ? `${nazwy[i]} ${ktory}` : nazwy[i]! };
  });
}

/** Odcinki między zakrętami, od najdłuższego. */
export function proste(z: readonly Zakret[], L: number): Prosta[] {
  if (!z.length) return [{ od: 0, dlugosc: L }];
  return z
    .map((c, i) => ({
      od: c.do,
      dlugosc: z.length > 1 ? mod(z[(i + 1) % z.length]!.od - c.do, L) : L - mod(c.do - c.od, L),
    }))
    .sort((a, b) => b.dlugosc - a.dlugosc);
}

/** Droga na torze najbliższa punktowi z mapy i odległość od osi (m). */
export function naTorze(t: Pick<Track, 'x' | 'z' | 'n' | 'ds'>, p: Pkt): [s: number, d: number] {
  let [d, i] = [Infinity, 0];
  for (let k = 0; k < t.n; k++) {
    const e = Math.hypot(t.x[k]! - p[0], t.z[k]! - p[1]);
    if (e < d) [d, i] = [e, k];
  }
  return [i * t.ds, d];
}

export function planujWeekend(
  t: Track,
  w: Weekend,
  metry: (p: LonLat) => Pkt,
  { zakret: nazwa, ulica }: { readonly zakret: (s: number) => string; readonly ulica: (s: number) => string },
  { czas, okrazenie }: Pick<Przejazd, 'czas' | 'okrazenie'>,
): PlanWeekendu {
  const L = t.length;
  const uwagi: string[] = [];
  let zak = zakrety(t, nazwa);
  // nazwy autora wygrywają z proponowanymi, gdy zakręt nadal jest w tym miejscu
  for (const c of w.zakrety) {
    const [s] = naTorze(t, metry(c.gdzie));
    const k = zak.reduce((b, z, i) => (Math.abs(roznica(z.s, s, L)) < Math.abs(roznica(zak[b]!.s, s, L)) ? i : b), 0);
    if (zak[k] && Math.abs(roznica(zak[k].s, s, L)) < 60)
      zak = zak.map((z, i) => (i === k ? { ...z, nazwa: c.nazwa } : z));
    else uwagi.push(`Zakręt „${c.nazwa}” nie leży już na trasie, jego nazwa jest pominięta.`);
  }
  const lista = proste(zak, L);

  // zakresy szukania szczytu: od połowy drogi za poprzednim zakrętem, ale najdalej 60 m przed łukiem
  const corners = zak.map((z, i) => {
    const przed = zak[mod(i - 1, zak.length)]!;
    const po = zak[(i + 1) % zak.length]!;
    const a = zak.length > 1 ? mod(z.od - przed.do, L) / 2 : 60;
    const b = zak.length > 1 ? mod(po.od - z.do, L) / 2 : 60;
    const od = z.s - mod(z.s - z.od, L) - clamp(a - 2, 0, 60);
    const doo = z.s + mod(z.do - z.s, L) + clamp(b - 2, 0, 30);
    return {
      name: z.nazwa,
      turns: z.strona,
      from: Math.max(0, Math.round(od)),
      to: Math.min(Math.round(L) - 1, Math.round(doo)),
    };
  });

  let sektory: [number, number];
  if (w.sektory)
    sektory = w.sektory.map((p) => Math.round(naTorze(t, metry(p))[0])).sort((a, b) => a - b) as [number, number];
  else
    sektory = [1, 2].map((k) => {
      // granica sektora wypada na prostej, najbliżej jednej trzeciej czasu okrążenia
      let [best, s] = [Infinity, (k * L) / 3];
      for (let i = 0; i < t.n; i++) {
        const luz = Math.min(
          ...zak.map((z) =>
            mod(i * t.ds - z.od, L) <= mod(z.do - z.od, L)
              ? 0
              : Math.min(mod(z.od - i * t.ds, L), mod(i * t.ds - z.do, L)),
          ),
          40,
        );
        const zle = Math.abs(czas[i]! - (k * okrazenie) / 3) + (luz < 40 ? (40 - luz) / 8 : 0);
        if (zle < best) [best, s] = [zle, i * t.ds];
      }
      return Math.round(s);
    }) as [number, number];

  const szeroko = (s: number): number => 2 * (t.halves ? t.halves[Math.round(mod(s, L) / t.ds) % t.n]! : t.halfWidth);
  const strefy = w.drs
    ? w.drs.map((d) => ({
        name: d.nazwa,
        detection: naTorze(t, metry(d.pomiar))[0],
        activation: naTorze(t, metry(d.poczatek))[0],
      }))
    : lista
        .filter((p) => p.dlugosc >= PROSTA_DRS)
        .slice(0, 3)
        .flatMap((p) => {
          let ile = 0;
          for (let d = 0; d < p.dlugosc; d += 10) if (szeroko(p.od + d) >= SZEROKO_DRS) ile += 10;
          if (ile < 0.8 * p.dlugosc) {
            uwagi.push(`Prosta od ${Math.round(p.od)} m ma ${Math.round(p.dlugosc)} m, ale jest za wąska na DRS.`);
            return [];
          }
          const przed = zak.find((z) => z.do === p.od);
          // pomiar przed ostatnim zakrętem, otwarcie skrzydła dopiero po jego wyjściu
          return [
            {
              name: ulica(mod(p.od + p.dlugosc / 2, L)),
              detection: mod((przed?.od ?? p.od) - 60, L),
              activation: mod(p.od + 70, L),
            },
          ];
        })
        .sort((a, b) => a.activation - b.activation);
  if (!w.drs && !strefy.length)
    uwagi.push(`Najdłuższa prosta ma ${Math.round(lista[0]?.dlugosc ?? 0)} m: tor nie dostaje DRS.`);
  return {
    zakrety: zak,
    proste: lista,
    corners,
    sektory,
    drs: strefy.map((d) => ({
      name: d.name,
      detection: [null, Math.round(d.detection)],
      activation: [null, Math.round(d.activation)],
    })),
    okrazenie,
    // tak jak w przepisach: najmniej okrążeń, które dają ponad 305 km
    okrazenia: w.okrazenia ?? Math.ceil(305000 / L),
    uwagi,
  };
}

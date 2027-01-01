/** Ciężkie liczenie edytora w osobnym wątku przeglądarki, żeby mapa nie stawała w czasie budowania toru. */
import { halfAt, LANES } from '../../src/sim/track.ts';
import { proponujBoksy } from '../rdzen/boksy.ts';
import type { Boksy, Projekt } from '../rdzen/format.ts';
import { PUSTA_MAPA, wczytajMape, zDachami, zPomiarami } from '../rdzen/mapa.ts';
import { zrobPaczke } from '../rdzen/paczka.ts';
import { garaze, planSvg } from '../rdzen/plan.ts';
import type { Pkt } from '../rdzen/pomoc.ts';
import { pomiary, raport, type Pomiary } from '../rdzen/raport.ts';
import { zRondami } from '../rdzen/ronda.ts';
import { sprawdzTrase, zbudujISprawdz, type Uwaga } from '../rdzen/sprawdz.ts';
import { wczytajSiatke } from '../rdzen/teren.ts';
import { podklad, samaOs, type GotowyTor, type Podklad } from '../rdzen/tor.ts';
import type { LonLat } from '../rdzen/uklad.ts';
import type { PlanWeekendu } from '../rdzen/weekend.ts';

/** Tor w liczbach, które da się przesłać do mapy. */
export interface Podglad {
  readonly klucz: string;
  readonly n: number;
  readonly ds: number;
  readonly L: number;
  readonly x: Float64Array;
  readonly z: Float64Array;
  /** Krawędzie jezdni, bandy (NaN: przerwa) i tor jazdy AI: po lewej i po prawej, na przemian x i z. */
  readonly krawedzie: readonly [Float64Array, Float64Array];
  readonly bandy: readonly [Float64Array, Float64Array];
  readonly linia: Float64Array;
  /** Zapasowe tory jazdy do walki obok siebie. */
  readonly inne: readonly Float64Array[];
  readonly szerokosc: Float64Array;
  readonly wysokosci: Float64Array;
  readonly zTerenu: boolean;
  readonly predkosc: Float64Array;
  readonly odchylenie: Float64Array;
  readonly slad: readonly Pkt[];
  readonly weekend: PlanWeekendu;
  readonly pomiary: Pomiary;
  readonly aleja: {
    readonly osie: readonly Pkt[];
    readonly garaze: ReturnType<typeof garaze>;
    readonly wjazd: number;
    readonly wyjazd: number;
  } | null;
  readonly stop: number;
  readonly usuniete: readonly string[];
}
export interface SzybkaOs {
  readonly x: Float64Array;
  readonly z: Float64Array;
  readonly pol: Float64Array;
}

export type Zadanie =
  | {
      typ: 'dane';
      nr: number;
      odniesienie: LonLat;
      mapa: unknown;
      pomiary: unknown;
      dachy: unknown;
      ronda: unknown;
      teren: unknown;
    }
  | { typ: 'tor'; nr: number; projekt: Projekt; klucz: string }
  | { typ: 'boksy'; nr: number; projekt: Projekt; klucz: string; gdzie: LonLat }
  | { typ: 'paczka'; nr: number; projekt: Projekt; klucz: string; modele: Record<string, string> }
  | { typ: 'plan'; nr: number; projekt: Projekt; klucze: string[]; boksy: boolean }
  | { typ: 'raport'; nr: number; projekt: Projekt; klucze: string[] };
export type Wynik =
  | { typ: 'dane'; nr: number }
  | { typ: 'os'; nr: number; klucz: string; os: SzybkaOs | null; uwagi: Uwaga[] }
  | { typ: 'tor'; nr: number; klucz: string; podglad: Podglad | null; uwagi: Uwaga[]; czas: number }
  | { typ: 'boksy'; nr: number; boksy: Boksy }
  | { typ: 'tekst'; nr: number; tekst: string; id: string }
  | { typ: 'blad'; nr: number; tekst: string };

let po: Podklad | null = null;
/** Ostatnio zbudowane warianty: eksport zaraz po zmianie nie liczy ich drugi raz. */
const gotowe = new Map<string, { zapis: string; tor: GotowyTor | null; uwagi: Uwaga[] }>();
let najnowszy = 0;

const wyslij = (w: Wynik): void => (postMessage as (m: unknown) => void)(w);
const oddech = (): Promise<void> => new Promise((r) => setTimeout(r));

function zbuduj(projekt: Projekt, klucz: string): { tor: GotowyTor | null; uwagi: Uwaga[] } {
  const zapis = JSON.stringify([projekt.id, projekt.nazwa, projekt.warianty[klucz]]);
  const jest = gotowe.get(klucz);
  if (jest?.zapis === zapis) return jest;
  const w = { zapis, ...zbudujISprawdz(projekt, klucz, po!) };
  gotowe.set(klucz, w);
  return w;
}
const pewny = (projekt: Projekt, klucz: string): GotowyTor => {
  const { tor, uwagi } = zbuduj(projekt, klucz);
  if (!tor) throw new Error(uwagi.find((u) => u.poziom === 'blad')?.tekst ?? 'Toru nie da się jeszcze zbudować.');
  return tor;
};

function podglad(klucz: string, g: GotowyTor): Podglad {
  const { track: t } = g;
  const linia = (lat: (i: number) => number): Float64Array => {
    const p = new Float64Array(t.n * 2);
    for (let i = 0; i < t.n; i++) {
      const w = lat(i);
      p[i * 2] = t.x[i]! - t.tz[i]! * w;
      p[i * 2 + 1] = t.z[i]! + t.tx[i]! * w;
    }
    return p;
  };
  const pol = (i: number): number => halfAt(t, i * t.ds);
  const banda = (q: 0 | 1): Float64Array => {
    const zapis = g.source.walls?.[q];
    return linia((i) => {
      const v = zapis?.[Math.floor(i / 2) % zapis.length];
      return v === undefined || v < 0 ? NaN : ((q ? 1 : -1) * v) / 10;
    });
  };
  return {
    ...{ klucz, n: t.n, ds: t.ds, L: t.length, x: t.x, z: t.z },
    krawedzie: [linia((i) => -pol(i)), linia(pol)],
    bandy: [banda(0), banda(1)],
    linia: linia((i) => t.lanes[0].lat[i]!),
    inne: LANES.filter((k) => k === -1 || k === 1).map((k) => linia((i) => t.lanes[k].lat[i]!)),
    szerokosc: Float64Array.from({ length: t.n }, (_, i) => 2 * pol(i)),
    wysokosci: Float64Array.from(g.wysokosci, (v) => v / 100 + g.poziom),
    ...{ zTerenu: g.zTerenu, predkosc: g.jazda.predkosc, odchylenie: g.odchylenie, slad: g.trasa.linia },
    ...{ weekend: g.weekend, pomiary: pomiary(g), stop: g.info.stop, usuniete: g.usuniete.map((d) => d.id) },
    aleja: g.aleja ? { osie: g.aleja.osie, garaze: garaze(g), wjazd: g.aleja.wjazd, wyjazd: g.aleja.wyjazd } : null,
  };
}

async function zrob(z: Zadanie): Promise<void> {
  if (z.typ === 'dane') {
    const mapa = z.mapa ? wczytajMape(z.mapa) : PUSTA_MAPA;
    gotowe.clear();
    po = podklad(
      { odniesienie: z.odniesienie },
      {
        mapa: zRondami(zDachami(z.pomiary ? zPomiarami(mapa, z.pomiary) : mapa, z.dachy), z.ronda),
        teren: z.teren ? await wczytajSiatke(z.teren as Parameters<typeof wczytajSiatke>[0]) : null,
      },
    );
    return wyslij({ typ: 'dane', nr: z.nr });
  }
  if (!po) throw new Error('Mapa projektu nie jest jeszcze wczytana.');
  if (z.typ === 'tor') {
    // z serii szybkich zmian liczy się tylko ostatnia
    await oddech();
    if (z.nr !== najnowszy) return;
    const start = performance.now();
    const w = z.projekt.warianty[z.klucz]!;
    const { os } = w.trasa.punkty.length > 1 ? samaOs(po, w) : { os: null };
    wyslij({
      ...{ typ: 'os', nr: z.nr, klucz: z.klucz, uwagi: sprawdzTrase(po, z.projekt, z.klucz) },
      os: os ? { x: os.X, z: os.Z, pol: os.pol } : null,
    });
    await oddech();
    if (z.nr !== najnowszy) return;
    const { tor, uwagi } = zbuduj(z.projekt, z.klucz);
    return wyslij({
      ...{ typ: 'tor', nr: z.nr, klucz: z.klucz, uwagi, czas: performance.now() - start },
      podglad: tor ? podglad(z.klucz, tor) : null,
    });
  }
  if (z.typ === 'boksy') {
    const bez = { ...z.projekt.warianty[z.klucz]!, boksy: null };
    const { tor } = zbuduj({ ...z.projekt, warianty: { ...z.projekt.warianty, [z.klucz]: bez } }, z.klucz);
    if (!tor) throw new Error('Najpierw domknij trasę bez błędów, potem wskaż boksy.');
    return wyslij({ typ: 'boksy', nr: z.nr, boksy: proponujBoksy(tor.track, po.u.metry(z.gdzie), po.u.mapa) });
  }
  if (z.typ === 'paczka') {
    const g = pewny(z.projekt, z.klucz);
    const p = zrobPaczke(g, z.projekt.warianty[z.klucz]!, po, z.modele);
    return wyslij({ typ: 'tekst', nr: z.nr, id: g.id, tekst: JSON.stringify(p) });
  }
  const tory = z.klucze.map((klucz) => ({
    klucz,
    tor: pewny(z.projekt, klucz),
    uwagi: zbuduj(z.projekt, klucz).uwagi,
  }));
  if (z.typ === 'plan') {
    const pary = tory.map(({ klucz, tor }) => [klucz, tor] as const);
    const opcje = { tytul: z.projekt.nazwa, podtytul: z.projekt.miejsce };
    if (!z.boksy)
      return wyslij({ typ: 'tekst', nr: z.nr, id: z.projekt.id, tekst: planSvg(z.projekt, po, pary, opcje) });
    const g = tory[0]!.tor;
    if (!g.aleja) throw new Error('Ten wariant nie ma jeszcze boksów.');
    const [xs, zs] = [g.aleja.osie.map((q) => q[0]), g.aleja.osie.map((q) => q[1])];
    const wycinek = [Math.min(...xs) - 60, Math.min(...zs) - 40, Math.max(...xs) + 60, Math.max(...zs) + 40] as const;
    const tekst = planSvg(z.projekt, po, pary.slice(0, 1), { ...opcje, wycinek, boksy: true });
    return wyslij({ typ: 'tekst', nr: z.nr, id: z.projekt.id, tekst });
  }
  wyslij({ typ: 'tekst', nr: z.nr, id: z.projekt.id, tekst: raport(z.projekt, po, tory) });
}

let kolejka = Promise.resolve();
addEventListener('message', ({ data }: MessageEvent<Zadanie>) => {
  if (data.typ === 'tor') najnowszy = data.nr;
  kolejka = kolejka.then(() =>
    zrob(data).catch((e: unknown) =>
      wyslij({ typ: 'blad', nr: data.nr, tekst: e instanceof Error ? e.message : String(e) }),
    ),
  );
});

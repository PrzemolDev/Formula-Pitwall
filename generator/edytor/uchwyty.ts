/** Punkty, które w danym kroku można złapać i przesunąć na mapie. */
import { odleglosc } from '../rdzen/pomoc.ts';
import type { LonLat } from '../rdzen/uklad.ts';
import { wariant, type Krok, type Sciezka, type Stan } from './stan.ts';

export interface Uchwyt {
  /** Pole z położeniem w projekcie. */
  readonly sciezka: Sciezka;
  /** Element listy, który uchwyt zaznacza. */
  readonly wybor: string;
  readonly gdzie: LonLat;
  readonly znak: string;
  readonly kolor: string;
  readonly opis?: string;
  readonly kwadrat?: boolean;
  /** Promień koła dookoła uchwytu (m). */
  readonly zasieg?: number;
}

let pamiec: { projekt: unknown; podglad: unknown; klucz: string; krok: Krok; lista: Uchwyt[] } | null = null;
export function uchwyty(s: Stan): Uchwyt[] {
  if (!s.projekt) return [];
  if (
    pamiec?.projekt === s.projekt &&
    pamiec.podglad === s.podglad &&
    pamiec.klucz === s.klucz &&
    pamiec.krok === s.krok
  )
    return pamiec.lista;
  const lista = policz(s);
  pamiec = { projekt: s.projekt, podglad: s.podglad, klucz: s.klucz, krok: s.krok, lista };
  return lista;
}

function policz(s: Stan): Uchwyt[] {
  const w = wariant(s);
  const out: Uchwyt[] = [];
  const zListy = <T extends { readonly gdzie: LonLat }>(
    lista: Sciezka,
    dane: readonly T[],
    znak: string | ((v: T, i: number) => string),
    kolor: string | ((v: T) => string),
    dodatek: (v: T) => Partial<Uchwyt> = () => ({}),
  ): void =>
    dane.forEach((v, i) =>
      out.push({
        ...{ sciezka: [...lista, i, 'gdzie'], wybor: [...lista, i].join('.'), gdzie: v.gdzie },
        znak: typeof znak === 'string' ? znak : znak(v, i),
        kolor: typeof kolor === 'string' ? kolor : kolor(v),
        ...dodatek(v),
      }),
    );
  if (s.krok === 2) {
    const kolory = { jezdnia: '#e0332b', deptak: '#c9820a', lacznik: '#b23fd0' };
    zListy(['trasa', 'wylaczone'], w.trasa.wylaczone, '×', '#444', (v) => ({ zasieg: v.promien, opis: v.powod }));
    zListy(
      ['trasa', 'punkty'],
      w.trasa.punkty,
      (_, i) => String(i + 1),
      (v) => kolory[v.droga],
      (v) => (v.nazwa ? { opis: v.nazwa } : {}),
    );
  }
  if (s.krok === 3) {
    const a = w.asfalt;
    const opis = (v: { opis?: string }): Partial<Uchwyt> => (v.opis ? { opis: v.opis } : {});
    zListy(['asfalt', 'szerokosci'], a.szerokosci, '↔', '#2f6fdb', opis);
    zListy(['asfalt', 'przesuniecia'], a.przesuniecia, '⇄', '#17916b', opis);
    zListy(['asfalt', 'luki'], a.luki, '◠', '#8a5cc2', opis);
    zListy(['asfalt', 'bariery'], a.bariery, '‖', '#d0342c', opis);
    zListy(['asfalt', 'szykany'], a.szykany, 'S', '#c9820a', opis);
  }
  if (s.krok === 4) {
    const { weekend: q, boksy: b } = w;
    const jeden = (
      sciezka: Sciezka,
      gdzie: LonLat | null | undefined,
      znak: string,
      kolor: string,
      opis: string,
    ): void => {
      if (gdzie) out.push({ sciezka, wybor: sciezka.join('.'), gdzie, znak, kolor, opis });
    };
    if (b) {
      b.plac.forEach((gdzie, i) =>
        out.push({
          ...{
            sciezka: ['boksy', 'plac', i],
            wybor: `boksy.plac.${i}`,
            gdzie,
            znak: '',
            kolor: '#8d877c',
            kwadrat: true,
          },
        }),
      );
      b.przez.forEach((gdzie, i) =>
        out.push({
          ...{
            sciezka: ['boksy', 'przez', i],
            wybor: `boksy.przez.${i}`,
            gdzie,
            znak: String(i + 1),
            kolor: '#5a5d63',
          },
        }),
      );
      jeden(['boksy', 'wjazd'], b.wjazd, 'W', '#17916b', 'wjazd do boksów');
      jeden(['boksy', 'wyjazd'], b.wyjazd, 'Z', '#17916b', 'wyjazd z boksów');
      // znak stoi tam, gdzie naprawdę wypada środek rzędu, także gdy aleję poprowadzono inną drogą
      const a = s.podglad?.aleja;
      const n = a?.garaze.length ?? 0;
      const [x, z] = [0, 1].map((k) => (a?.garaze ?? []).reduce((w, g) => w + g.srodek[k]! / n, 0)) as [number, number];
      const naAlei = a?.osie.reduce((w, q) => (odleglosc(q, [x, z]) < odleglosc(w, [x, z]) ? q : w));
      jeden(['boksy', 'srodek'], naAlei && s.po ? s.po.u.mapa(naAlei) : b.srodek, 'G', '#c96a2b', 'środek garaży');
      zListy(['boksy', 'obiekty'], b.obiekty, '■', '#37475c', (v) => ({ opis: v.nazwa, kwadrat: true }));
    }
    jeden(['weekend', 'start'], q.start, '⚑', '#111', 'linia startu');
    q.sektory?.forEach((g, i) => jeden(['weekend', 'sektory', i], g, `S${i + 1}`, '#2f6fdb', ''));
    zListy(['weekend', 'zakrety'], q.zakrety, 'n', '#c9820a', (v) => ({ opis: v.nazwa }));
    q.drs?.forEach((d, i) => {
      out.push(
        {
          ...{ sciezka: ['weekend', 'drs', i, 'pomiar'], wybor: `weekend.drs.${i}`, gdzie: d.pomiar },
          ...{ znak: 'P', kolor: '#8a5cc2' },
        },
        {
          ...{ sciezka: ['weekend', 'drs', i, 'poczatek'], wybor: `weekend.drs.${i}`, gdzie: d.poczatek },
          ...{ znak: 'D', kolor: '#17916b' },
        },
      );
    });
  }
  if (s.krok === 5) {
    const o = w.otoczenie;
    zListy(['otoczenie', 'modele'], o.modele, 'M', '#8a5cc2', (v) => ({ opis: v.nazwa }));
    zListy(['otoczenie', 'trybuny'], o.trybuny, 'T', '#c96a2b', (v) => ({ opis: v.nazwa }));
    zListy(['otoczenie', 'moduly'], o.moduly, '■', '#37475c', (v) => ({ opis: v.nazwa, kwadrat: true }));
    zListy(['otoczenie', 'szczegoly'], o.szczegoly, '★', '#c9820a', (v) => ({
      ...(v.opis ? { opis: v.opis } : {}),
      zasieg: v.dlugosc / 2,
    }));
    zListy(['otoczenie', 'widoki'], o.widoki ?? [], '◉', '#17916b', (v) => ({ opis: v.nazwa }));
    o.puste.forEach((p, k) =>
      p.obrys.forEach((gdzie, i) =>
        out.push({
          ...{ sciezka: ['otoczenie', 'puste', k, 'obrys', i], wybor: `otoczenie.puste.${k}`, gdzie, znak: '' },
          ...{ kolor: '#e0332b', kwadrat: true },
        }),
      ),
    );
  }
  return out;
}

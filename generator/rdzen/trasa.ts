/** Trasa klikana na mapie: od punktu do punktu po ulicach albo dorysowaną linią. Wynik to surowy ślad, jeszcze bez wygładzania. */
import type { Wariant } from './format.ts';
import { Graf, type Kawalek, type Zaczep } from './graf.ts';
import type { DrogaMapy } from './mapa.ts';
import { odleglosc, type Pkt } from './pomoc.ts';

export interface OdcinekTrasy {
  /** Metry surowego śladu od pierwszego punktu trasy. */
  readonly od: number;
  readonly do: number;
  readonly droga: DrogaMapy | null;
  readonly rodzaj: 'jezdnia' | 'deptak' | 'lacznik';
  /** Nazwa dorysowanej drogi, jeśli autor ją nadał. */
  readonly nazwa?: string;
}
export interface Przerwa {
  /** Numer punktu, do którego nie da się dojść. */
  readonly punkt: number;
  readonly gdzie: Pkt;
  readonly dokad: Pkt;
  readonly powod: string;
}
export interface Trasa {
  readonly linia: readonly Pkt[];
  readonly odcinki: readonly OdcinekTrasy[];
  readonly dlugosc: number;
  readonly przerwy: readonly Przerwa[];
  readonly zamknieta: boolean;
  /** Miejsca punktów trasy po dociągnięciu do ulic. */
  readonly punkty: readonly Pkt[];
}

export function wyznacz(graf: Graf, { trasa }: Pick<Wariant, 'trasa'>): Trasa {
  const { punkty, zamknieta } = trasa;
  const wylaczone = trasa.wylaczone.map((w) => [graf.u.metry(w.gdzie), w.promien] as const);
  const n = punkty.length;
  const linia: Pkt[] = [];
  const odcinki: OdcinekTrasy[] = [];
  const przerwy: Przerwa[] = [];
  let L = 0;
  let dorysowana: string | undefined;
  const dodaj = ({ droga, linia: p }: Kawalek, lacznik: boolean): void => {
    const od = L;
    p.forEach((q) => {
      const o = linia.at(-1);
      const d = o ? odleglosc(o, q) : 0;
      if (o && d < 0.01) return;
      linia.push(q);
      L += d;
    });
    const rodzaj =
      lacznik || !droga ? 'lacznik' : droga.klasa === 'deptak' || droga.klasa === 'chodnik' ? 'deptak' : 'jezdnia';
    const nazwa = lacznik && dorysowana ? { nazwa: dorysowana } : {};
    if (L > od) odcinki.push({ od, do: L, droga: lacznik ? null : droga, rodzaj, ...nazwa });
  };
  const wolno = (i: number) =>
    (punkty[i]!.droga === 'deptak' || punkty[(i + 1) % n]!.droga === 'deptak' ? 'deptak' : 'jezdnia') as
      'deptak' | 'jezdnia';
  /* punkt na końcu łącznika może leżeć poza siecią: zostaje tam, gdzie wskazał go autor */
  const zaczepy: Array<Zaczep | null> = punkty.map((p, i) =>
    graf.zaczep(p.gdzie, wolno(i), p.droga === 'lacznik' || punkty[(i + 1) % n]!.droga === 'lacznik' ? 8 : 60),
  );
  const miejsca = punkty.map((p, i): Pkt => zaczepy[i]?.miejsce ?? graf.u.metry(p.gdzie));
  const ile = zamknieta ? n : n - 1;
  for (let k = 0; k < ile; k++) {
    const j = (k + 1) % n;
    const p = punkty[j]!;
    const [a, b] = [miejsca[k]!, miejsca[j]!];
    dorysowana = p.droga === 'lacznik' ? (p.ulica ?? dorysowana) : undefined;
    if (p.droga === 'lacznik') {
      dodaj({ droga: null, linia: [a, b] }, true);
      continue;
    }
    const [z, na] = [zaczepy[k], zaczepy[j]];
    const droga = z && na ? graf.droga(z, na, p.droga, { podPrad: p.podPrad ?? false, wylaczone }) : null;
    if (droga) droga.forEach((d) => dodaj(d, false));
    else {
      const powod = !z || !na ? 'punkt leży za daleko od ulicy' : 'w danych nie ma połączenia między tymi punktami';
      przerwy.push({ punkt: j, gdzie: a, dokad: b, powod });
      if (!linia.length) linia.push(a);
      /* przerwa zostaje widoczna: ślad przeskakuje, ale odcinek nie udaje ulicy */
      dodaj({ droga: null, linia: [a, b] }, true);
    }
  }
  if (zamknieta && linia.length > 2 && odleglosc(linia[0]!, linia.at(-1)!) < 0.01) linia.pop();
  return { linia, odcinki, dlugosc: L, przerwy, zamknieta, punkty: miejsca };
}

/** Ulice po kolei z długościami, bez powtórzeń tej samej nazwy pod rząd. */
export function ulice(t: Trasa): Array<{ nazwa: string; od: number; do: number; rodzaj: OdcinekTrasy['rodzaj'] }> {
  const out: Array<{ nazwa: string; od: number; do: number; rodzaj: OdcinekTrasy['rodzaj'] }> = [];
  for (const o of t.odcinki) {
    const nazwa = o.droga
      ? (o.droga.nazwa ?? (o.droga.rondo ? 'rondo' : 'droga bez nazwy'))
      : (o.nazwa ?? 'łącznik dorysowany');
    const w = out.at(-1);
    if (w && w.nazwa === nazwa && w.rodzaj === o.rodzaj) w.do = o.do;
    else out.push({ nazwa, od: o.od, do: o.do, rodzaj: o.rodzaj });
  }
  return out;
}

/** Trasa w drugą stronę. Sposób dojścia należy do odcinka, więc przechodzi na jego drugi koniec. */
export function odwroc<T extends Wariant['trasa']>(t: T): T {
  const p = t.punkty;
  const n = p.length;
  if (!n) return t;
  // pętla dalej zaczyna się w tym samym punkcie, a trasa otwarta w dotychczasowym ostatnim
  let u: string | undefined;
  const nazwy = p.map((q) => (u = q.droga === 'lacznik' ? (q.ulica ?? u) : undefined));
  const kolejne = p.map((_, i) => (t.zamknieta ? (n - i) % n : n - 1 - i));
  return {
    ...t,
    punkty: kolejne.map((k, i) => {
      const { podPrad: _stary, droga: _dawna, ulica: _nazwa, ...reszta } = p[k]!;
      const nr = (k + 1) % n;
      const odcinek = !t.zamknieta && i === 0 ? null : p[nr]!;
      const ulica = odcinek && nazwy[nr] ? { ulica: nazwy[nr] } : {};
      return {
        ...reszta,
        droga: odcinek?.droga ?? 'jezdnia',
        ...(odcinek?.podPrad ? { podPrad: true } : {}),
        ...ulica,
      };
    }),
  };
}

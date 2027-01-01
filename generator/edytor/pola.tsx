/** Klocki paneli: pola liczbowe, listy poprawek i przyciski, które czekają na kliknięcie mapy. */
import { useEffect, useState, type ReactNode } from 'react';
import type { Pkt } from '../rdzen/pomoc.ts';
import type { LonLat } from '../rdzen/uklad.ts';
import { dodaj, odczytaj, ustaw, usun, useStan, wariant, zmien, type Narzedzie, type Sciezka } from './stan.ts';

export const mapa = { pokaz: (_p: Pkt): void => undefined, calosc: (): void => undefined };

export function Liczba(p: {
  etykieta: string;
  jednostka?: string;
  wartosc: number | null | undefined;
  min?: number;
  max?: number;
  krok?: number;
  zmiana: (v: number) => void;
}): ReactNode {
  const { wartosc, min = -1e6, max = 1e6, krok = 1 } = p;
  const napis = wartosc === null || wartosc === undefined ? '' : String(Math.round(wartosc * 1000) / 1000);
  const [tekst, setTekst] = useState(napis);
  useEffect(() => setTekst(napis), [napis]);
  const przyjmij = (t: string): void => {
    const v = Number(t.replace(',', '.'));
    if (t.trim() && Number.isFinite(v) && v >= min && v <= max) p.zmiana(v);
  };
  return (
    <label className="pole">
      <span>{p.etykieta}</span>
      <span className="z-jednostka">
        <input
          type="number"
          value={tekst}
          {...{ min, max, step: krok }}
          onChange={(e) => {
            setTekst(e.target.value);
            przyjmij(e.target.value);
          }}
          onBlur={() => setTekst(napis)}
        />
        {p.jednostka && <i>{p.jednostka}</i>}
      </span>
    </label>
  );
}
export function Tekst(p: {
  etykieta: string;
  wartosc: string;
  zmiana: (v: string) => void;
  podpowiedz?: string;
}): ReactNode {
  return (
    <label className="pole szerokie">
      <span>{p.etykieta}</span>
      <input value={p.wartosc} placeholder={p.podpowiedz} onChange={(e) => p.zmiana(e.target.value)} />
    </label>
  );
}
export function Wybor<T extends string>(p: {
  etykieta: string;
  wartosc: T;
  opcje: ReadonlyArray<readonly [T, string]>;
  zmiana: (v: T) => void;
  szeroki?: boolean;
}): ReactNode {
  return (
    <label className={p.szeroki ? 'pole szerokie' : 'pole'}>
      <span>{p.etykieta}</span>
      <select value={p.wartosc} onChange={(e) => p.zmiana(e.target.value as T)}>
        {p.opcje.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Przycisk, po którym następne kliknięcie mapy wykonuje czynność. */
export function Wskaz(p: Narzedzie & { tekst: string; mocny?: boolean }): ReactNode {
  const { narzedzie } = useStan();
  const czynny = narzedzie?.id === p.id;
  return (
    <button
      type="button"
      className={`${p.mocny ? 'mocny ' : ''}${czynny ? 'czynny' : ''}`}
      aria-pressed={czynny}
      onClick={() => zmien({ narzedzie: czynny ? null : p })}
    >
      {czynny ? 'Kliknij na mapie…' : p.tekst}
    </button>
  );
}

export type Pole =
  | { typ: 'liczba'; pole: string; etykieta: string; jednostka?: string; min?: number; max?: number; krok?: number }
  | { typ: 'tekst'; pole: string; etykieta: string }
  | { typ: 'wybor'; pole: string; etykieta: string; opcje: ReadonlyArray<readonly [string, string]> };
export function PolaElementu({ sciezka, pola }: { sciezka: Sciezka; pola: readonly Pole[] }): ReactNode {
  useStan();
  const v = odczytaj(wariant(), sciezka) as Record<string, unknown> | undefined;
  if (!v) return null;
  return (
    <div className="pola">
      {pola.map((q) => {
        const s = [...sciezka, q.pole];
        if (q.typ === 'liczba')
          return <Liczba key={q.pole} {...q} wartosc={v[q.pole] as number} zmiana={(x) => ustaw(s, x)} />;
        if (q.typ === 'tekst')
          return (
            <Tekst
              key={q.pole}
              etykieta={q.etykieta}
              wartosc={(v[q.pole] as string | undefined) ?? ''}
              zmiana={(x) => ustaw(s, x)}
            />
          );
        return (
          <Wybor
            key={q.pole}
            etykieta={q.etykieta}
            opcje={q.opcje}
            wartosc={String(v[q.pole])}
            zmiana={(x) => ustaw(s, x)}
          />
        );
      })}
    </div>
  );
}

/** Lista poprawek jednego rodzaju. Nowa powstaje przez kliknięcie miejsca na mapie. */
export function Lista(p: {
  tytul: string;
  opis: string;
  lista: Sciezka;
  dodajTekst: string;
  podpowiedz: string;
  nowy: (gdzie: LonLat) => unknown;
  nazwa: (v: never, i: number) => string;
  pola: readonly Pole[];
  dodatek?: (sciezka: Sciezka, i: number) => ReactNode;
}): ReactNode {
  const s = useStan();
  const dane = (odczytaj(wariant(s), p.lista) ?? []) as ReadonlyArray<{ gdzie?: LonLat }>;
  const id = p.lista.join('.');
  return (
    <section>
      <h3>
        {p.tytul} {dane.length > 0 && <small>{dane.length}</small>}
      </h3>
      <p className="opis">{p.opis}</p>
      <ul className="lista">
        {dane.map((v, i) => {
          const klucz = `${id}.${i}`;
          const otwarty = s.zaznaczone === klucz;
          return (
            <li key={klucz} className={otwarty ? 'otwarty' : ''}>
              <div className="wiersz">
                <button
                  type="button"
                  className="nazwa"
                  aria-expanded={otwarty}
                  onClick={() => {
                    zmien({ zaznaczone: otwarty ? null : klucz });
                    if (!otwarty && v.gdzie) mapa.pokaz(s.po!.u.metry(v.gdzie) as Pkt);
                  }}
                >
                  {p.nazwa(v as never, i)}
                </button>
                <button type="button" className="kosz" onClick={() => usun(p.lista, i)}>
                  Usuń
                </button>
              </div>
              {otwarty && <PolaElementu sciezka={[...p.lista, i]} pola={p.pola} />}
              {otwarty && p.dodatek?.([...p.lista, i], i)}
            </li>
          );
        })}
      </ul>
      <Wskaz id={id} tekst={p.dodajTekst} podpowiedz={p.podpowiedz} klik={(g) => dodaj(p.lista, p.nowy(g))} />
    </section>
  );
}

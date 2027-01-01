/** Edytor torów: siedem kroków po lewej, mapa albo gra na środku, uwagi i pomiary po prawej. */
import '@fontsource-variable/archivo/wdth.css';
import { useEffect, useRef, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import type { Uwaga } from '../rdzen/sprawdz.ts';
import {
  KrokAsfalt,
  KrokOtoczenie,
  KrokProjekt,
  KrokTest,
  KrokTrasa,
  KrokWeekend,
  KrokZapis,
  oknoGry,
  Pomiary,
} from './kroki.tsx';
import { MapaEdytora } from './mapa.ts';
import { Start } from './nowy.tsx';
import { mapa as doMapy } from './pola.tsx';
import { Profil } from './profil.tsx';
import {
  cofnij,
  niezapisany,
  otworz,
  pilnuj,
  pobierzStan,
  ponow,
  usun,
  useStan,
  wybierzWariant,
  zapiszNaDysk,
  zmien,
  zmienWariant,
  type Krok,
} from './stan.ts';
import './styl.css';

const KROKI: ReadonlyArray<readonly [Krok, string, () => ReactNode]> = [
  [1, 'Projekt', KrokProjekt],
  [2, 'Trasa', KrokTrasa],
  [3, 'Asfalt', KrokAsfalt],
  [4, 'Weekend GP', KrokWeekend],
  [5, 'Otoczenie', KrokOtoczenie],
  [6, 'Przejazd', KrokTest],
  [7, 'Zapis i eksport', KrokZapis],
];
export let mapaEdytora: MapaEdytora | null = null;

function Mapa(): ReactNode {
  const el = useRef<HTMLCanvasElement>(null);
  const { projekt, po, podglad } = useStan();
  useEffect(() => {
    const m = new MapaEdytora(el.current!);
    mapaEdytora = m;
    doMapy.pokaz = (p) => m.pokaz(p);
    doMapy.calosc = () => m.calosc();
    return () => m.zamknij();
  }, []);
  const id = projekt?.id;
  // kadr ustawia się na miasto, a potem raz na gotowy tor
  const policzony = !!podglad;
  const ustawiony = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!po || ustawiony.current === id) return;
    mapaEdytora?.calosc();
    if (policzony) ustawiony.current = id;
  }, [id, po, policzony]);
  return (
    <canvas
      ref={el}
      className="mapa"
      tabIndex={0}
      aria-label="Mapa toru. Kółko myszy przybliża, przeciąganie przesuwa."
    />
  );
}

const POZIOMY: Readonly<Record<Uwaga['poziom'], string>> = {
  blad: 'Błąd',
  ostrzezenie: 'Uwaga',
  info: 'Zmiana',
};
/** Budynki znikają tylko w grze i w tym wariancie. W danych miasta zostają, a zmiana jest widoczna na liście. */
const usunDomy = (domy: readonly string[]): void =>
  zmienWariant((w) => ({
    ...w,
    otoczenie: {
      ...w.otoczenie,
      budynki: [
        ...w.otoczenie.budynki.filter((b) => !domy.includes(b.id)),
        ...domy.map((id) => ({
          ...(w.otoczenie.budynki.find((b) => b.id === id) ?? { id, powod: 'miejsce na boksy' }),
          usun: true,
        })),
      ],
    },
  }));
function Uwagi(): ReactNode {
  const { uwagi, liczy, podglad } = useStan();
  const pokaz = (u: Uwaga): void => {
    if (u.gdzie) mapaEdytora?.pokaz(u.gdzie, 3);
    if (u.s !== null) oknoGry()?.miejsce(u.s);
  };
  const ile = (p: Uwaga['poziom']): number => uwagi.filter((u) => u.poziom === p).length;
  return (
    <section>
      <h3>Kontrola toru</h3>
      {!uwagi.length && <p className="opis">{liczy ? 'Sprawdzam…' : podglad ? 'Bez uwag.' : 'Zacznij od trasy.'}</p>}
      {uwagi.length > 0 && (
        <p className="opis">
          Błędy: {ile('blad')}, ostrzeżenia: {ile('ostrzezenie')}, zmiany wobec miasta: {ile('info')}.
        </p>
      )}
      <ul className="uwagi">
        {uwagi.map((u, i) => (
          <li key={i}>
            <button type="button" className={u.poziom} disabled={!u.gdzie} onClick={() => pokaz(u)}>
              <b>{POZIOMY[u.poziom]}</b> {u.tekst}
            </button>
            {u.domy && (
              <button type="button" onClick={() => usunDomy(u.domy!)}>
                Usuń te budynki w grze
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Pasek(): ReactNode {
  const s = useStan();
  const p = s.projekt!;
  return (
    <header>
      <b className="tytul">{p.nazwa}</b>
      <div className="warianty" role="group" aria-label="Wariant toru">
        {Object.entries(p.warianty).map(([k, w]) => (
          <button key={k} type="button" aria-pressed={k === s.klucz} title={w.nazwa} onClick={() => wybierzWariant(k)}>
            {k}
          </button>
        ))}
      </div>
      <div className="przelacznik" role="group" aria-label="Co pokazuje mapa">
        <button type="button" aria-pressed={!s.wyscig} onClick={() => zmien({ wyscig: false })}>
          Rzeczywistość
        </button>
        <button type="button" aria-pressed={s.wyscig} onClick={() => zmien({ wyscig: true })}>
          Wyścig
        </button>
      </div>
      <button type="button" onClick={() => mapaEdytora?.calosc()}>
        Cały tor
      </button>
      <span className="luz" />
      <button type="button" disabled={!s.wstecz.length} onClick={cofnij}>
        Cofnij
      </button>
      <button type="button" disabled={!s.naprzod.length} onClick={ponow}>
        Ponów
      </button>
      <button type="button" className={niezapisany(s) ? 'mocny' : ''} onClick={() => pilnuj(zapiszNaDysk())}>
        {niezapisany(s) ? 'Zapisz zmiany' : 'Zapisane'}
      </button>
    </header>
  );
}

function Edytor(): ReactNode {
  const s = useStan();
  const Panel = KROKI.find(([k]) => k === s.krok)![2];
  useEffect(() => {
    const klawisz = (e: KeyboardEvent): void => {
      const pisze = e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement;
      const skrot = e.ctrlKey || e.metaKey;
      if (skrot && e.code === 'KeyS') {
        e.preventDefault();
        pilnuj(zapiszNaDysk());
      } else if (skrot && !pisze && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) ponow();
        else cofnij();
      } else if (skrot && !pisze && e.code === 'KeyY') {
        e.preventDefault();
        ponow();
      } else if (e.key === 'Escape') zmien({ narzedzie: null, zaznaczone: null, budynek: null });
      else if (e.key === 'Delete' && !pisze) {
        const [, lista, nr] = /^(.+)\.(\d+)$/.exec(pobierzStan().zaznaczone ?? '') ?? [];
        // granice sektorów są zawsze dwie, więc ich się nie kasuje
        if (lista && lista !== 'weekend.sektory') usun(lista.split('.'), Number(nr));
      }
    };
    const wyjscie = (e: BeforeUnloadEvent): void => {
      if (niezapisany()) e.preventDefault();
    };
    window.addEventListener('keydown', klawisz);
    window.addEventListener('beforeunload', wyjscie);
    return () => {
      window.removeEventListener('keydown', klawisz);
      window.removeEventListener('beforeunload', wyjscie);
    };
  }, []);
  return (
    <div className="uklad">
      <Pasek />
      <nav aria-label="Kroki">
        {KROKI.map(([k, t]) => (
          <button
            key={k}
            type="button"
            aria-current={k === s.krok ? 'step' : undefined}
            onClick={() => zmien({ krok: k, narzedzie: null, zaznaczone: null, budynek: null })}
          >
            <i>{k}</i> {t}
          </button>
        ))}
      </nav>
      <div className="panel" key={`${s.krok}-${s.klucz}`}>
        <Panel />
      </div>
      <main>
        <Mapa />
        {s.gra && <iframe id="gra3d" title="Próba toru w grze" src={s.gra} allow="fullscreen; autoplay" />}
        {s.narzedzie && !s.gra && (
          <p className="wskazowka">
            {s.narzedzie.podpowiedz} <button onClick={() => zmien({ narzedzie: null })}>Koniec (Esc)</button>
          </p>
        )}
      </main>
      <Profil />
      <aside>
        <Pomiary />
        <Uwagi />
      </aside>
    </div>
  );
}

function Wszystko(): ReactNode {
  const s = useStan();
  return (
    <>
      {s.projekt ? <Edytor /> : <Start />}
      {s.praca && (
        <p className="praca" role="status">
          {s.praca}
        </p>
      )}
      {s.komunikat && (
        <p className={`komunikat ${s.komunikat.zly ? 'zly' : ''}`} role={s.komunikat.zly ? 'alert' : 'status'}>
          {s.komunikat.tekst} <button onClick={() => zmien({ komunikat: null })}>Zamknij</button>
        </p>
      )}
    </>
  );
}

const id = new URLSearchParams(location.search).get('projekt');
if (id) pilnuj(otworz(id));
createRoot(document.getElementById('edytor')!).render(<Wszystko />);

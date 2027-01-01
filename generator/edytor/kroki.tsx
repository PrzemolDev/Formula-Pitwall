/** Panele siedmiu kroków. Każdy zmienia tylko projekt; liczeniem i rysowaniem zajmują się wątek roboczy i mapa. */
import type { ReactNode } from 'react';
import type {
  Boksy,
  ModelGlb,
  ObiektBoksow,
  PoprawkaBariery,
  PoprawkaLuku,
  PoprawkaOsi,
  PoprawkaSzerokosci,
  PunktTrasy,
  StrefaDrs,
  Szykana,
  Trybuna,
} from '../rdzen/format.ts';
import { mod, type Pkt } from '../rdzen/pomoc.ts';
import { czasOkrazenia } from '../rdzen/raport.ts';
import { odwroc, ulice } from '../rdzen/trasa.ts';
import type { LonLat } from '../rdzen/uklad.ts';
import { Lista, Liczba, mapa, PolaElementu, Tekst, Wskaz, Wybor } from './pola.tsx';
import {
  dodaj,
  nowyWariant,
  odczytaj,
  pilnuj,
  pobierzStan,
  powiedz,
  ustaw,
  usun,
  useStan,
  wariant,
  wybierzWariant,
  zapisz,
  zapiszNaDysk,
  zlec,
  zmien,
  zmienProjekt,
  zmienWariant,
} from './stan.ts';

export const l = (v: number, po = 0): string => v.toFixed(po).replace('.', ',');
const STRONY = [
  ['lewa', 'lewa'],
  ['prawa', 'prawa'],
] as const;

/** Miejsce na mapie dla metra gotowego toru. */
export function miejsceToru(s: number): { metry: Pkt; mapa: LonLat } | null {
  const { podglad: g, po } = pobierzStan();
  if (!g || !po) return null;
  const i = Math.round(mod(s, g.L) / g.ds) % g.n;
  const metry: Pkt = [g.x[i]!, g.z[i]!];
  return { metry, mapa: po.u.mapa(metry) };
}

// ---------- 1. projekt ----------
export function KrokProjekt(): ReactNode {
  const s = useStan();
  const p = s.projekt!;
  return (
    <>
      <section>
        <h3>Projekt</h3>
        <div className="pola">
          <Tekst etykieta="Nazwa toru" wartosc={p.nazwa} zmiana={(nazwa) => zmienProjekt({ ...p, nazwa }, 'nazwa')} />
          <Tekst
            etykieta="Miejsce"
            wartosc={p.miejsce}
            zmiana={(miejsce) => zmienProjekt({ ...p, miejsce }, 'miejsce')}
          />
          <Wybor
            szeroki
            etykieta="Rodzaj toru"
            wartosc={p.rodzaj}
            opcje={[
              ['uliczny', 'uliczny: po istniejących ulicach'],
              ['mieszany', 'mieszany: ulice i własne odcinki'],
              ['wlasny', 'własny: dorysowany w całości'],
            ]}
            zmiana={(rodzaj) => zmienProjekt({ ...p, rodzaj })}
          />
        </div>
      </section>
      <section>
        <h3>Dane mapy</h3>
        {s.mapa.warstwy.map((w, i) => (
          <details key={i}>
            <summary>
              {w.nazwa} <small>{w.pewnosc}</small>
            </summary>
            <dl>
              <dt>Źródło</dt>
              <dd>{w.zrodlo}</dd>
              <dt>Stan i pobranie</dt>
              <dd>
                {w.stan || 'nie podano'}, {w.pobrano || 'nie podano'}
              </dd>
              <dt>Licencja</dt>
              <dd>{w.licencja}</dd>
              <dt>Dokładność</dt>
              <dd>{w.dokladnosc}</dd>
            </dl>
          </details>
        ))}
        <p className="opis">
          Projekt trzyma te dane w pliku, więc działa bez internetu i zawsze daje ten sam tor. Punkt odniesienia:{' '}
          {p.odniesienie[1]}, {p.odniesienie[0]}.
        </p>
      </section>
      <a className="przycisk" href="./">
        Inny projekt albo nowy tor
      </a>
    </>
  );
}

// ---------- 2. trasa ----------
const DROGI = [
  ['jezdnia', 'ulicami'],
  ['deptak', 'ulicami i deptakiem'],
  ['lacznik', 'dorysowaną linią'],
] as const;
export function KrokTrasa(): ReactNode {
  const s = useStan();
  const w = wariant(s);
  const { punkty, zamknieta } = w.trasa;
  const nr = /^trasa\.punkty\.(\d+)$/.exec(s.zaznaczone ?? '')?.[1];
  const i = nr === undefined ? null : Number(nr);
  const punkt = i === null ? null : punkty[i];
  const dopisz =
    (droga: PunktTrasy['droga']) =>
    (gdzie: LonLat): void => {
      const teraz = wariant().trasa;
      // kliknięcie pierwszego punktu domyka pętlę
      const po = pobierzStan().po!;
      const [a, b] = teraz.punkty.length > 2 ? [po.u.metry(teraz.punkty[0]!.gdzie), po.u.metry(gdzie)] : [null, null];
      if (a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < 14) {
        zmienWariant((v) => ({ ...v, trasa: { ...v.trasa, zamknieta: true } }));
        zmien({ narzedzie: null });
        return powiedz('Pętla domknięta.');
      }
      dodaj(['trasa', 'punkty'], { gdzie, droga });
    };
  return (
    <>
      <section>
        <h3>Wyznacz trasę</h3>
        <p className="opis">
          Klikaj kolejne skrzyżowania, a linia poprowadzi się po ulicach. Kliknij pierwszy punkt, żeby domknąć pętlę.
          Gotowe punkty można przeciągać, a kliknięcie w linię dokłada nowy.
        </p>
        <div className="rzad">
          <Wskaz
            id="trasa-ulica"
            mocny
            tekst="Klikaj skrzyżowania"
            podpowiedz="Klikaj kolejne skrzyżowania. Pierwszy punkt domyka pętlę."
            trwale
            klik={dopisz('jezdnia')}
          />
          <Wskaz
            id="trasa-deptak"
            tekst="Prowadź też deptakiem"
            podpowiedz="Następne odcinki mogą iść deptakiem i chodnikiem."
            trwale
            klik={dopisz('deptak')}
          />
          <Wskaz
            id="trasa-lacznik"
            tekst="Dorysuj łącznik"
            podpowiedz="Kliknij koniec łącznika. Powstanie prosta linia, której nie ma w mieście."
            klik={dopisz('lacznik')}
          />
        </div>
        <div className="rzad">
          <button
            type="button"
            disabled={punkty.length < 3}
            onClick={() => zmienWariant((v) => ({ ...v, trasa: { ...v.trasa, zamknieta: !zamknieta } }))}
          >
            {zamknieta ? 'Otwórz pętlę' : 'Domknij pętlę'}
          </button>
          <button
            type="button"
            disabled={punkty.length < 2}
            onClick={() => zmienWariant((v) => ({ ...v, trasa: odwroc(v.trasa) }))}
          >
            Odwróć kierunek
          </button>
        </div>
      </section>
      {punkt && i !== null && (
        <section className="wybrane">
          <h3>Punkt {i + 1}</h3>
          <div className="pola">
            <Tekst
              etykieta="Nazwa"
              wartosc={punkt.nazwa ?? ''}
              podpowiedz="na przykład rondo Gliwickie"
              zmiana={(v) => ustaw(['trasa', 'punkty', i, 'nazwa'], v || undefined)}
            />
            <Wybor
              etykieta="Dojazd do tego punktu"
              wartosc={punkt.droga}
              opcje={DROGI}
              zmiana={(v) => ustaw(['trasa', 'punkty', i, 'droga'], v)}
            />
            {punkt.droga === 'lacznik' && (
              <Tekst
                etykieta="Nazwa dorysowanej drogi"
                wartosc={punkt.ulica ?? ''}
                podpowiedz="na przykład Las"
                zmiana={(v) => ustaw(['trasa', 'punkty', i, 'ulica'], v || undefined)}
              />
            )}
          </div>
          <label className="znacznik">
            <input
              type="checkbox"
              checked={punkt.podPrad ?? false}
              onChange={(e) => ustaw(['trasa', 'punkty', i, 'podPrad'], e.target.checked || undefined)}
            />
            Dojazd pod prąd, także na rondzie
          </label>
          <button type="button" className="kosz" onClick={() => usun(['trasa', 'punkty'], i)}>
            Usuń punkt
          </button>
        </section>
      )}
      <Lista
        tytul="Miejsca wyłączone"
        opis="Trasa omija te koła. Tak wymusisz inną ulicę albo drugą stronę ronda."
        lista={['trasa', 'wylaczone']}
        dodajTekst="Wyłącz miejsce"
        podpowiedz="Kliknij miejsce, przez które trasa ma nie jechać."
        nowy={(gdzie) => ({ gdzie, promien: 15, powod: 'objazd' })}
        nazwa={(v: { powod: string }) => v.powod}
        pola={[
          { typ: 'liczba', pole: 'promien', etykieta: 'Promień', jednostka: 'm', min: 3, max: 200 },
          { typ: 'tekst', pole: 'powod', etykieta: 'Powód' },
        ]}
      />
      {s.trasa && (
        <section>
          <h3>Przebieg</h3>
          <ol className="przebieg">
            {ulice(s.trasa)
              .filter((u) => u.do - u.od > 8)
              .map((u, k) => (
                <li key={k} className={u.rodzaj}>
                  {u.nazwa} <small>{l(u.do - u.od)} m</small>
                </li>
              ))}
          </ol>
        </section>
      )}
    </>
  );
}

// ---------- 3. asfalt ----------
const m = (v: number): string => `${l(v, v % 1 ? 1 : 0)} m`;
export function KrokAsfalt(): ReactNode {
  const s = useStan();
  const a = wariant(s).asfalt;
  const ogolne = (pole: keyof typeof a, etykieta: string, min: number, max: number, krok = 0.5): ReactNode => (
    <Liczba
      {...{ etykieta, min, max, krok }}
      jednostka="m"
      wartosc={a[pole] as number}
      zmiana={(v) => ustaw(['asfalt', pole], v)}
    />
  );
  const DLUGOSC = [
    { typ: 'liczba', pole: 'dlugosc', etykieta: 'Długość odcinka', jednostka: 'm', min: 2, max: 2000 },
    { typ: 'liczba', pole: 'przejscie', etykieta: 'Łagodne przejście', jednostka: 'm', min: 0, max: 200 },
    { typ: 'tekst', pole: 'opis', etykieta: 'Opis' },
  ] as const;
  return (
    <>
      <section>
        <h3>Cały tor</h3>
        <div className="pola">
          {ogolne('szerokosc', 'Szerokość jezdni', 6.4, 20)}
          {ogolne('wygladzenie', 'Wygładzenie osi', 2, 45, 1)}
          {ogolne('najmniejszyPromien', 'Najciaśniejszy łuk', 7, 40)}
          {ogolne('bariera', 'Bariera od krawędzi', 0.3, 6, 0.1)}
          {ogolne('odDomu', 'Zapas do ściany domu', 0.2, 5, 0.1)}
        </div>
        <p className="opis">
          Przy domach jezdnia zwęża się sama. Poniższe poprawki są przypięte do miejsc na mapie, więc zmiana jednego
          zakrętu nie rusza pozostałych.
        </p>
      </section>
      <Lista
        tytul="Szerokość w miejscu"
        opis="Poszerza albo zwęża jezdnię na wybranym odcinku."
        lista={['asfalt', 'szerokosci']}
        dodajTekst="Zmień szerokość"
        podpowiedz="Kliknij środek odcinka, na którym zmienia się szerokość."
        nowy={(gdzie): PoprawkaSzerokosci => ({ gdzie, dlugosc: 60, przejscie: 30, szerokosc: a.szerokosc + 2 })}
        nazwa={(v: PoprawkaSzerokosci) => `${v.opis || 'Szerokość'}: ${m(v.szerokosc)}`}
        pola={[
          { typ: 'liczba', pole: 'szerokosc', etykieta: 'Szerokość', jednostka: 'm', min: 6.4, max: 20, krok: 0.5 },
          ...DLUGOSC,
        ]}
      />
      <Lista
        tytul="Wygładzenie zakrętu"
        opis="Większy promień łagodzi zakręt i bardziej ścina jego wierzchołek."
        lista={['asfalt', 'luki']}
        dodajTekst="Wygładź zakręt"
        podpowiedz="Kliknij zakręt."
        nowy={(gdzie): PoprawkaLuku => ({ gdzie, dlugosc: 40, przejscie: 30, promien: 22 })}
        nazwa={(v: PoprawkaLuku) => `${v.opis || 'Łuk'}: ${m(v.promien)}`}
        pola={[
          { typ: 'liczba', pole: 'promien', etykieta: 'Wygładzenie', jednostka: 'm', min: 2, max: 60 },
          ...DLUGOSC,
        ]}
      />
      <Lista
        tytul="Przesunięcie jezdni"
        opis="Odsuwa oś od środka ulicy: liczba dodatnia w prawo, ujemna w lewo, patrząc w stronę jazdy."
        lista={['asfalt', 'przesuniecia']}
        dodajTekst="Przesuń jezdnię"
        podpowiedz="Kliknij środek przesuwanego odcinka."
        nowy={(gdzie): PoprawkaOsi => ({ gdzie, dlugosc: 40, przejscie: 30, wBok: 3 })}
        nazwa={(v: PoprawkaOsi) =>
          `${v.opis || 'Przesunięcie'}: ${m(Math.abs(v.wBok))} w ${v.wBok < 0 ? 'lewo' : 'prawo'}`
        }
        pola={[
          { typ: 'liczba', pole: 'wBok', etykieta: 'W bok', jednostka: 'm', min: -15, max: 15, krok: 0.5 },
          ...DLUGOSC,
        ]}
      />
      <Lista
        tytul="Bariery"
        opis="Odsuwa barierę od jezdni albo ją usuwa."
        lista={['asfalt', 'bariery']}
        dodajTekst="Zmień barierę"
        podpowiedz="Kliknij środek odcinka bariery."
        nowy={(gdzie): PoprawkaBariery => ({ gdzie, dlugosc: 40, przejscie: 20, strona: 'obie', odstep: 3 })}
        nazwa={(v: PoprawkaBariery) =>
          `${v.opis || 'Bariera'}: ${v.odstep === null ? 'brak' : m(v.odstep)}, strona ${v.strona}`
        }
        pola={[
          {
            ...{ typ: 'wybor', pole: 'strona', etykieta: 'Strona toru' },
            opcje: [...STRONY, ['obie', 'obie']],
          },
          { typ: 'liczba', pole: 'odstep', etykieta: 'Od krawędzi', jednostka: 'm', min: 0.3, max: 6, krok: 0.1 },
          ...DLUGOSC,
        ]}
        dodatek={(q) => {
          const v = odczytaj(wariant(), q) as PoprawkaBariery;
          return (
            <label className="znacznik">
              <input
                type="checkbox"
                checked={v.odstep === null}
                onChange={(e) => ustaw([...q, 'odstep'], e.target.checked ? null : 2)}
              />
              Bez bariery na tym odcinku
            </label>
          );
        }}
      />
      <Lista
        tytul="Szykany"
        opis="Jezdnia odchodzi w bok i wraca."
        lista={['asfalt', 'szykany']}
        dodajTekst="Dodaj szykanę"
        podpowiedz="Kliknij środek szykany."
        nowy={(gdzie): Szykana => ({ gdzie, wBok: 5, dlugosc: 70 })}
        nazwa={(v: Szykana, i) => v.opis || `Szykana ${i + 1}: ${m(Math.abs(v.wBok))}`}
        pola={[
          { typ: 'liczba', pole: 'wBok', etykieta: 'W bok', jednostka: 'm', min: -15, max: 15, krok: 0.5 },
          { typ: 'liczba', pole: 'dlugosc', etykieta: 'Długość', jednostka: 'm', min: 30, max: 300 },
          { typ: 'tekst', pole: 'opis', etykieta: 'Opis' },
        ]}
      />
    </>
  );
}

// ---------- 4. weekend ----------
const OBIEKTY: ReadonlyArray<readonly [ObiektBoksow['rodzaj'], string, dl: number, sz: number, wys: number]> = [
  ['trybuna', 'Trybuna', 80, 14, 12],
  ['kontrola', 'Centrum kontroli wyścigu', 14, 12, 18],
  ['podium', 'Podium', 14, 8, 6],
  ['vip', 'Strefa VIP', 40, 14, 9],
  ['ciezarowki', 'Ciężarówki zespołów', 110, 16, 4],
  ['medyczny', 'Centrum medyczne', 16, 10, 5],
];
export function KrokWeekend(): ReactNode {
  const s = useStan();
  const w = wariant(s);
  const { weekend: q, boksy: b } = w;
  const g = s.podglad;
  const tor = (v: number): LonLat => miejsceToru(v)!.mapa;
  const proponuj = (gdzie: LonLat): void =>
    pilnuj(
      zlec({ typ: 'boksy', projekt: s.projekt!, klucz: s.klucz, gdzie }, 'boksy').then(({ boksy }) => {
        ustaw(['boksy'], { ...boksy, obiekty: b?.obiekty ?? [] } satisfies Boksy);
        powiedz('Boksy postawione. Przeciągnij punkty, żeby je dopasować.');
      }),
    );
  return (
    <>
      <section>
        <h3>Start i kierunek</h3>
        <div className="rzad">
          <Wskaz
            id="start"
            mocny
            tekst={q.start ? 'Przestaw linię startu' : 'Wskaż linię startu'}
            podpowiedz="Kliknij miejsce linii startu na torze."
            klik={(p) => ustaw(['weekend', 'start'], p)}
          />
          <button type="button" onClick={() => zmienWariant((v) => ({ ...v, trasa: odwroc(v.trasa) }))}>
            Odwróć kierunek jazdy
          </button>
        </div>
        <p className="opis">
          {q.start ? 'Start stoi tam, gdzie go wskazano. ' : 'Start wybiera generator, na najdłuższej prostej. '}
          Siatka na 10 aut ustawia się za linią. Start można przesuwać niezależnie od boksów.
        </p>
      </section>
      <section>
        <h3>Sektory</h3>
        <p className="opis">
          {q.sektory
            ? 'Granice ustawione ręcznie, przeciągnij S1 i S2.'
            : 'Generator dzieli okrążenie na trzy części podobne czasem.'}
        </p>
        <button
          type="button"
          disabled={!g}
          onClick={() => ustaw(['weekend', 'sektory'], q.sektory ? null : g!.weekend.sektory.map(tor))}
        >
          {q.sektory ? 'Wróć do propozycji' : 'Ustaw ręcznie'}
        </button>
      </section>
      <section>
        <h3>DRS</h3>
        <p className="opis">
          {q.drs === null
            ? g
              ? g.weekend.drs.length
                ? `Generator proponuje: ${g.weekend.drs.map((d) => d.name).join(', ')}.`
                : 'Żadna prosta nie nadaje się na DRS, więc tor go nie ma.'
              : 'Strefy pokażą się po policzeniu toru.'
            : q.drs.length
              ? 'Strefy ustawione ręcznie. P to pomiar odstępu, D to otwarcie skrzydła.'
              : 'Tor bez DRS, na Twoje życzenie.'}
        </p>
        <div className="rzad">
          {q.drs === null ? (
            <>
              <button
                type="button"
                disabled={!g}
                onClick={() =>
                  ustaw(
                    ['weekend', 'drs'],
                    g!.weekend.drs.map((d): StrefaDrs => ({
                      nazwa: d.name,
                      pomiar: tor(d.detection[1]),
                      poczatek: tor(d.activation[1]),
                    })),
                  )
                }
              >
                Ustaw ręcznie
              </button>
              <button type="button" onClick={() => ustaw(['weekend', 'drs'], [])}>
                Tor bez DRS
              </button>
            </>
          ) : (
            <button type="button" onClick={() => ustaw(['weekend', 'drs'], null)}>
              Wróć do propozycji
            </button>
          )}
        </div>
        {q.drs !== null && (
          <>
            <ul className="lista">
              {q.drs.map((d, i) => (
                <li key={i} className={s.zaznaczone === `weekend.drs.${i}` ? 'otwarty' : ''}>
                  <div className="wiersz">
                    <input
                      aria-label="Nazwa strefy"
                      value={d.nazwa}
                      onChange={(e) => ustaw(['weekend', 'drs', i, 'nazwa'], e.target.value)}
                    />
                    <button type="button" className="kosz" onClick={() => usun(['weekend', 'drs'], i)}>
                      Usuń
                    </button>
                  </div>
                </li>
              ))}
            </ul>
            <Wskaz
              id="drs"
              tekst="Dodaj strefę"
              podpowiedz="Kliknij miejsce otwarcia skrzydła. Pomiar odstępu stanie 150 m wcześniej."
              klik={(p, punkt) => {
                const t = pobierzStan().podglad;
                if (!t) return powiedz('Poczekaj, aż tor się policzy.', true);
                let [d, i] = [Infinity, 0];
                for (let k = 0; k < t.n; k++) {
                  const e = Math.hypot(t.x[k]! - punkt[0], t.z[k]! - punkt[1]);
                  if (e < d) [d, i] = [e, k];
                }
                dodaj(['weekend', 'drs'], {
                  nazwa: 'Prosta',
                  pomiar: tor(i * t.ds - 150),
                  poczatek: p,
                } satisfies StrefaDrs);
              }}
            />
          </>
        )}
      </section>
      <section>
        <h3>Boksy</h3>
        <div className="rzad">
          <Wskaz
            id="boksy"
            mocny={!b}
            tekst={b ? 'Postaw boksy od nowa' : 'Wskaż miejsce na boksy'}
            podpowiedz="Kliknij obok toru miejsce, w którym ma stać środek garaży."
            klik={proponuj}
          />
          {b && (
            <button type="button" className="kosz" onClick={() => ustaw(['boksy'], null)}>
              Usuń boksy
            </button>
          )}
        </div>
        {b && (
          <>
            <PolaElementu
              sciezka={['boksy']}
              pola={[
                { typ: 'liczba', pole: 'stanowiska', etykieta: 'Stanowiska', min: 5, max: 12 },
                {
                  typ: 'liczba',
                  pole: 'odstep',
                  etykieta: 'Co ile metrów',
                  jednostka: 'm',
                  min: 14,
                  max: 25,
                  krok: 0.5,
                },
                { typ: 'liczba', pole: 'ograniczenie', etykieta: 'Ograniczenie', jednostka: 'km/h', min: 40, max: 80 },
                {
                  typ: 'liczba',
                  pole: 'odToru',
                  etykieta: 'Aleja od osi toru',
                  jednostka: 'm',
                  min: 9,
                  max: 60,
                  krok: 0.5,
                },
                { typ: 'liczba', pole: 'promien', etykieta: 'Łuki alei', jednostka: 'm', min: 8, max: 60 },
                { typ: 'wybor', pole: 'garaze', etykieta: 'Garaże po stronie', opcje: STRONY },
              ]}
            />
            <p className="opis">
              W i Z to wjazd i wyjazd, G to środek garaży, szare kwadraty wyznaczają wyrównany plac. Punkty z numerami
              prowadzą aleję inną drogą niż tuż przy torze.
              {s.podglad?.aleja ? ` Postój kosztuje około ${l(s.podglad.stop)} s.` : ''}
            </p>
            <div className="rzad">
              <Wskaz
                id="przez"
                tekst="Dodaj punkt alei"
                podpowiedz="Klikaj po kolei punkty, którymi ma biec aleja od wjazdu do wyjazdu."
                trwale
                klik={(p) => dodaj(['boksy', 'przez'], p)}
              />
              <button type="button" disabled={!b.przez.length} onClick={() => ustaw(['boksy', 'przez'], [])}>
                Aleja przy torze
              </button>
            </div>
            <Lista
              tytul="Obiekty przy boksach"
              opis="Trybuna, podium, padok i reszta kompleksu."
              lista={['boksy', 'obiekty']}
              dodajTekst="Postaw obiekt"
              podpowiedz="Kliknij środek obiektu."
              nowy={(gdzie) => obiekt('trybuna', gdzie)}
              nazwa={(v: ObiektBoksow) => v.nazwa}
              pola={POLA_OBIEKTU}
              dodatek={(sc) => <RodzajObiektu sciezka={sc} lista={OBIEKTY} />}
            />
          </>
        )}
      </section>
      <section>
        <h3>Zakręty</h3>
        {g && (
          <ol className="przebieg">
            {g.weekend.zakrety.map((z, i) => (
              <li key={i}>
                <button type="button" className="nazwa" onClick={() => mapa.pokaz(miejsceToru(z.s)!.metry)}>
                  {z.nazwa}{' '}
                  <small>
                    {z.strona === 'L' ? 'lewo' : 'prawo'}, promień {l(z.promien)} m
                  </small>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const nazwa = prompt('Nazwa zakrętu', z.nazwa)?.trim();
                    if (nazwa) dodaj(['weekend', 'zakrety'], { nazwa, gdzie: tor(z.s) });
                  }}
                >
                  Zmień nazwę
                </button>
              </li>
            ))}
          </ol>
        )}
      </section>
      <section>
        <h3>Wyścig</h3>
        <div className="pola">
          <Liczba
            etykieta="Okrążenia Grand Prix"
            wartosc={q.okrazenia ?? g?.weekend.okrazenia}
            {...{ min: 1, max: 200 }}
            zmiana={(v) => ustaw(['weekend', 'okrazenia'], v)}
          />
          <Liczba
            etykieta="Zużycie opon"
            wartosc={q.asfalt?.zuzycie ?? 0.75}
            {...{ min: 0.3, max: 1.5, krok: 0.05 }}
            zmiana={(v) => ustaw(['weekend', 'asfalt'], { zuzycie: v, grzanie: q.asfalt?.grzanie ?? 0.5 })}
          />
        </div>
        <label className="znacznik">
          <input
            type="checkbox"
            checked={s.warstwy.linie}
            onChange={(e) => zmien({ warstwy: { ...s.warstwy, linie: e.target.checked } })}
          />
          Pokaż linie jazdy AI (żółta: najszybsza, niebieskie: do walki)
        </label>
      </section>
    </>
  );
}
const POLA_OBIEKTU = [
  { typ: 'tekst', pole: 'nazwa', etykieta: 'Nazwa' },
  { typ: 'liczba', pole: 'obrot', etykieta: 'Obrót', jednostka: '°', min: -360, max: 360 },
  { typ: 'liczba', pole: 'dlugosc', etykieta: 'Długość', jednostka: 'm', min: 1, max: 400 },
  { typ: 'liczba', pole: 'szerokosc', etykieta: 'Szerokość', jednostka: 'm', min: 0.2, max: 80 },
  { typ: 'liczba', pole: 'wysokosc', etykieta: 'Wysokość', jednostka: 'm', min: 0.5, max: 60, krok: 0.5 },
] as const;
type Wzor = typeof OBIEKTY;
const MODULY: Wzor = [
  ['bariera', 'Bariera', 20, 0.6, 1],
  ['ogrodzenie', 'Ogrodzenie', 30, 0.1, 2.5],
  ['tablica', 'Tablica hamowania', 2, 0.2, 2.6],
  ['swiatla', 'Brama ze światłami', 14, 0.5, 7],
  ['maszt', 'Maszt oświetleniowy', 3, 0.5, 14],
];
/** Nowy obiekt stoi od razu równolegle do toru. */
function obiekt(rodzaj: ObiektBoksow['rodzaj'], gdzie: LonLat): ObiektBoksow {
  const [, nazwa, dlugosc, szerokosc, wysokosc] = [...OBIEKTY, ...MODULY].find(([r]) => r === rodzaj)!;
  const { podglad: g, po } = pobierzStan();
  let obrot = 0;
  if (g && po) {
    const [x, z] = po.u.metry(gdzie);
    let [d, i] = [Infinity, 0];
    for (let k = 0; k < g.n; k++) {
      const e = Math.hypot(g.x[k]! - x, g.z[k]! - z);
      if (e < d) [d, i] = [e, k];
    }
    const j = (i + 1) % g.n;
    obrot = Math.round(mod((Math.atan2(g.z[j]! - g.z[i]!, g.x[j]! - g.x[i]!) * 180) / Math.PI + 90, 360));
  }
  return { rodzaj, nazwa, gdzie, obrot, dlugosc, szerokosc, wysokosc };
}
function RodzajObiektu({ sciezka, lista }: { sciezka: ReadonlyArray<string | number>; lista: Wzor }): ReactNode {
  const v = odczytaj(wariant(), sciezka) as ObiektBoksow;
  return (
    <Wybor
      etykieta="Rodzaj"
      wartosc={v.rodzaj}
      opcje={lista.map(([r, t]) => [r, t] as const)}
      zmiana={(r) => ustaw(sciezka, { ...obiekt(r, v.gdzie), obrot: v.obrot })}
    />
  );
}

// ---------- 5. otoczenie ----------
export function KrokOtoczenie(): ReactNode {
  const s = useStan();
  const o = wariant(s).otoczenie;
  const dom = s.budynek ? s.mapa.budynki.find((b) => b.id === s.budynek) : null;
  const nrZmiany = o.budynki.findIndex((b) => b.id === s.budynek);
  const zmiana = o.budynki[nrZmiany];
  const zmienDom = (z: object): void => {
    const nowa = { ...(zmiana ?? { id: s.budynek!, powod: 'decyzja autora' }), ...z };
    if (zmiana) ustaw(['otoczenie', 'budynki', nrZmiany], nowa);
    else zmienWariant((w) => ({ ...w, otoczenie: { ...w.otoczenie, budynki: [...w.otoczenie.budynki, nowa] } }));
  };
  const wczytajModel = (plik: File, wstawDo: (nazwa: string) => void): void => {
    const nazwa = `${plik.name
      .toLowerCase()
      .replace(/\.glb$/, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')}.glb`;
    pilnuj(
      zapisz(`modele/${s.projekt!.id}/${nazwa}`, plik).then(() => {
        wstawDo(nazwa);
        powiedz(`Model ${nazwa} jest w projekcie.`);
      }),
    );
  };
  const wybierzPlik = (wstawDo: (nazwa: string) => void): ReactNode => (
    <label className="przycisk">
      Wczytaj model GLB
      <input
        type="file"
        accept=".glb"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) wczytajModel(f, wstawDo);
          e.target.value = '';
        }}
      />
    </label>
  );
  return (
    <>
      <section>
        <h3>Zasięg miasta</h3>
        <div className="pola">
          <Liczba
            etykieta="Budynki do"
            jednostka="m od toru"
            wartosc={o.pas}
            {...{ min: 30, max: 800, krok: 10 }}
            zmiana={(v) => ustaw(['otoczenie', 'pas'], v)}
          />
        </div>
        <p className="opis">
          Dalsze domy nie trafiają do gry. Bandy, siatki, tablice hamowania i lampy nocne stawia generator.
        </p>
      </section>
      <section className={dom ? 'wybrane' : ''}>
        <h3>{dom ? (dom.nazwa ?? 'Wybrany budynek') : 'Budynki'}</h3>
        {!dom && (
          <p className="opis">Kliknij budynek na mapie, żeby go usunąć, zmienić albo zastąpić własnym modelem.</p>
        )}
        {dom && (
          <>
            <p className="opis">
              Wysokość z danych: {dom.wysokosc ? `${l(dom.wysokosc, 1)} m` : 'brak, przyjęta domyślna'}
              {dom.pewnosc ? ` (${dom.pewnosc})` : ''}.
            </p>
            <div className="pola">
              <Liczba
                etykieta="Wysokość w grze"
                jednostka="m"
                wartosc={zmiana?.wysokosc ?? dom.wysokosc}
                {...{ min: 2, max: 200, krok: 0.5 }}
                zmiana={(wysokosc) => zmienDom({ wysokosc })}
              />
              <Tekst etykieta="Powód zmiany" wartosc={zmiana?.powod ?? ''} zmiana={(powod) => zmienDom({ powod })} />
            </div>
            <div className="rzad">
              <button type="button" onClick={() => zmienDom({ usun: !zmiana?.usun })}>
                {zmiana?.usun ? 'Przywróć budynek' : 'Usuń w grze'}
              </button>
              {wybierzPlik((plik) => {
                const [x, z] = srodekObrysu(dom.obrys);
                dodaj(['otoczenie', 'modele'], {
                  ...{ plik, nazwa: dom.nazwa ?? plik.replace('.glb', ''), gdzie: [x, z] as const },
                  ...{ obrot: 0, skala: 1, uniesienie: 0, zamiast: dom.id },
                } satisfies ModelGlb);
              })}
              {zmiana && (
                <button type="button" className="kosz" onClick={() => usun(['otoczenie', 'budynki'], nrZmiany)}>
                  Cofnij zmiany
                </button>
              )}
            </div>
          </>
        )}
      </section>
      <Lista
        tytul="Własne modele"
        opis="Model stoi na ziemi w swoim punkcie odniesienia. Kamera w grze odsuwa się przy modelach blisko toru."
        lista={['otoczenie', 'modele']}
        dodajTekst="Postaw model jeszcze raz"
        podpowiedz="Kliknij miejsce dla kopii ostatniego modelu."
        nowy={(gdzie) => {
          const ostatni = o.modele.at(-1);
          if (!ostatni) return { plik: 'brak.glb', nazwa: 'Model', gdzie, obrot: 0, skala: 1, uniesienie: 0 };
          const { zamiast: _budynek, ...reszta } = ostatni;
          return { ...reszta, gdzie };
        }}
        nazwa={(v: ModelGlb) => v.nazwa}
        pola={[
          { typ: 'tekst', pole: 'nazwa', etykieta: 'Nazwa' },
          { typ: 'liczba', pole: 'obrot', etykieta: 'Obrót', jednostka: '°', min: -360, max: 360 },
          { typ: 'liczba', pole: 'skala', etykieta: 'Skala', min: 0.01, max: 100, krok: 0.05 },
          { typ: 'liczba', pole: 'uniesienie', etykieta: 'Nad ziemią', jednostka: 'm', min: -20, max: 60, krok: 0.1 },
        ]}
        dodatek={(q) => {
          const v = odczytaj(wariant(), q) as ModelGlb;
          return (
            <>
              {wybierzPlik((plik) => ustaw([...q, 'plik'], plik))}
              <label className="znacznik">
                <input
                  type="checkbox"
                  checked={v.widok !== false && !v.bezKamery}
                  disabled={v.widok === false}
                  onChange={(e) => ustaw([...q, 'bezKamery'], e.target.checked ? undefined : true)}
                />
                Kamera odsuwa się, żeby pokazać ten budynek
              </label>
              <label className="znacznik">
                <input
                  type="checkbox"
                  checked={v.widok !== false}
                  onChange={(e) => ustaw([...q, 'widok'], e.target.checked ? undefined : false)}
                />
                Jest na liście miejsc do zwiedzania
              </label>
            </>
          );
        }}
      />
      <Lista
        tytul="Trybuny przy torze"
        opis="Stają tuż za barierą po wybranej stronie."
        lista={['otoczenie', 'trybuny']}
        dodajTekst="Dodaj trybunę"
        podpowiedz="Kliknij odcinek toru, przy którym ma stać trybuna."
        nowy={(gdzie): Trybuna => ({ nazwa: 'Trybuna', gdzie, strona: 'prawa', dlugosc: 60, rzedy: 8 })}
        nazwa={(v: Trybuna) => v.nazwa}
        pola={[
          { typ: 'tekst', pole: 'nazwa', etykieta: 'Nazwa' },
          { typ: 'wybor', pole: 'strona', etykieta: 'Strona toru', opcje: STRONY },
          { typ: 'liczba', pole: 'dlugosc', etykieta: 'Długość', jednostka: 'm', min: 10, max: 400 },
          { typ: 'liczba', pole: 'rzedy', etykieta: 'Rzędy', min: 3, max: 20 },
        ]}
      />
      <Lista
        tytul="Elementy przy torze"
        opis="Dodatkowe bariery, ogrodzenia, tablice, światła i maszty. To dekoracje: auta się od nich nie odbijają."
        lista={['otoczenie', 'moduly']}
        dodajTekst="Postaw element"
        podpowiedz="Kliknij miejsce elementu."
        nowy={(gdzie) => obiekt('tablica', gdzie)}
        nazwa={(v: ObiektBoksow) => v.nazwa}
        pola={POLA_OBIEKTU}
        dodatek={(sc) => <RodzajObiektu sciezka={sc} lista={MODULY} />}
      />
      <Lista
        tytul="Odcinki z detalami"
        opis="Domy dostają tu gzymsy, witryny i lukarny."
        lista={['otoczenie', 'szczegoly']}
        dodajTekst="Dodaj odcinek"
        podpowiedz="Kliknij środek odcinka."
        nowy={(gdzie) => ({ gdzie, dlugosc: 200, opis: 'pierzeja' })}
        nazwa={(v: { opis?: string }) => v.opis || 'Odcinek z detalami'}
        pola={[
          { typ: 'liczba', pole: 'dlugosc', etykieta: 'Długość', jednostka: 'm', min: 20, max: 600 },
          { typ: 'tekst', pole: 'opis', etykieta: 'Opis' },
        ]}
      />
      <Lista
        tytul="Obszary bez budynków"
        opis="Teren oczyszczony w grze, na przykład po dawnej fabryce. Przeciągnij czerwone kwadraty."
        lista={['otoczenie', 'puste']}
        dodajTekst="Oczyść teren"
        podpowiedz="Kliknij środek terenu."
        nowy={([x, z]) => ({
          powod: 'teren pod wyścig',
          obrys: [
            [x - 0.0004, z + 0.00025],
            [x + 0.0004, z + 0.00025],
            [x + 0.0004, z - 0.00025],
            [x - 0.0004, z - 0.00025],
          ],
        })}
        nazwa={(v: { powod: string }) => v.powod}
        pola={[{ typ: 'tekst', pole: 'powod', etykieta: 'Powód' }]}
      />
    </>
  );
}
const srodekObrysu = (o: readonly LonLat[]): [number, number] => {
  const n = o.length;
  return [o.reduce((a, p) => a + p[0], 0) / n, o.reduce((a, p) => a + p[1], 0) / n];
};

// ---------- 6. test ----------
/** Sterowanie próbą w ramce: ten sam obiekt wystawia generator/uruchom.tsx. */
interface OknoGry {
  podglad?: { kamera(k: string): void; pauza(): boolean; miejsce(s: number): void };
}
export const oknoGry = (): OknoGry['podglad'] =>
  (document.querySelector<HTMLIFrameElement>('#gra3d')?.contentWindow as OknoGry | null | undefined)?.podglad;

async function modeleProjektu(): Promise<Record<string, string>> {
  const p = pobierzStan().projekt!;
  const pliki = [...new Set(wariant().otoczenie.modele.map((v) => v.plik))];
  const pary = await Promise.all(
    pliki.map(async (plik) => {
      const r = await fetch(`/api/modele/${p.id}/${plik}`);
      if (!r.ok) return [];
      const b = new Uint8Array(await r.arrayBuffer());
      let t = '';
      for (let i = 0; i < b.length; i += 0x8000) t += String.fromCharCode(...b.subarray(i, i + 0x8000));
      return [[plik, btoa(t)] as const];
    }),
  );
  return Object.fromEntries(pary.flat());
}
async function paczka(): Promise<{ adres: string; nazwa: string; tekst: string }> {
  const s = pobierzStan();
  zmien({ praca: 'Buduję miasto do gry…' });
  const modele = await modeleProjektu();
  const { tekst, id } = await zlec({ typ: 'paczka', projekt: s.projekt!, klucz: s.klucz, modele }, 'tekst');
  await zapisz(`wynik/${s.projekt!.id}/${id}.json`, tekst);
  zmien({ praca: null });
  return { adres: `/api/wynik/${s.projekt!.id}/${id}.json`, nazwa: `${id}.json`, tekst };
}
export function KrokTest(): ReactNode {
  const s = useStan();
  const bledy = s.uwagi.filter((u) => u.poziom === 'blad').length;
  const uruchom = (opcje: Record<string, string>): void =>
    pilnuj(
      paczka().then(({ adres }) =>
        zmien({ gra: `gra.html?${new URLSearchParams({ paczka: adres, v: String(Date.now()), ...opcje })}` }),
      ),
    );
  return (
    <>
      <section>
        <h3>Przejedź tor</h3>
        <p className="opis">
          To prawdziwa gra z pełną fizyką, nie animacja. Pierwsze wczytanie miasta trwa kilkanaście sekund.
        </p>
        <div className="rzad pionowo">
          {(
            [
              ['Okrążenie za bolidem', { auta: '5', okrazenia: '3', kamera: 'za' }],
              ['Okrążenie z kokpitu', { auta: '5', okrazenia: '3', kamera: 'board' }],
              ['Przelot z góry', { auta: '5', okrazenia: '3', kamera: 'przelot' }],
              ['Wyścig 10 aut', { auta: '10', okrazenia: '5' }],
              ['Wyścig w ulewie', { auta: '10', okrazenia: '5', pogoda: 'rain' }],
              ['Wyścig nocny', { auta: '10', okrazenia: '5', pora: 'night' }],
            ] as const
          ).map(([tekst, opcje], i) => (
            <button
              key={tekst}
              type="button"
              className={i ? '' : 'mocny'}
              disabled={!!s.praca || s.liczy || !s.podglad}
              onClick={() => uruchom(opcje)}
            >
              {tekst}
            </button>
          ))}
        </div>
        {bledy > 0 && <p className="opis">Tor ma jeszcze błędy, lista jest po prawej. Przejazd może się nie udać.</p>}
      </section>
      {s.gra && (
        <section>
          <h3>Widok w grze</h3>
          <div className="rzad">
            <button type="button" className="mocny" onClick={() => oknoGry()?.pauza()}>
              Zatrzymaj albo wznów
            </button>
            {(
              [
                ['za', 'Za bolidem'],
                ['board', 'Kokpit'],
                ['heli', 'Śmigłowiec'],
                ['side', 'Pobocze'],
                ['przelot', 'Przelot'],
              ] as const
            ).map(([k, t]) => (
              <button key={k} type="button" onClick={() => oknoGry()?.kamera(k)}>
                {t}
              </button>
            ))}
          </div>
          <button type="button" onClick={() => zmien({ gra: null })}>
            Wróć do mapy
          </button>
        </section>
      )}
      <p className="opis">Kliknięcie uwagi po prawej przenosi do miejsca problemu, na mapie i w widoku 3D.</p>
    </>
  );
}

// ---------- 7. zapis ----------
function pobierzPlik(nazwa: string, d: Blob): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(d);
  a.download = nazwa;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function svgNaPng(svg: string): Promise<Blob> {
  const obraz = new Image();
  obraz.src = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
  await obraz.decode();
  const k = 2400 / Math.max(obraz.width, obraz.height);
  const plotno = Object.assign(document.createElement('canvas'), {
    width: Math.round(obraz.width * k),
    height: Math.round(obraz.height * k),
  });
  plotno.getContext('2d')!.drawImage(obraz, 0, 0, plotno.width, plotno.height);
  URL.revokeObjectURL(obraz.src);
  return new Promise((ok, zle) => plotno.toBlob((b) => (b ? ok(b) : zle(new Error('Nie udało się zapisać PNG.')))));
}
export function KrokZapis(): ReactNode {
  const s = useStan();
  const p = s.projekt!;
  const w = wariant(s);
  const klucze = Object.keys(p.warianty);
  const plan = (boksy: boolean, png: boolean): void =>
    pilnuj(
      (async () => {
        zmien({ praca: 'Rysuję plan…' });
        const { tekst } = await zlec({ typ: 'plan', projekt: p, klucze: boksy ? [s.klucz] : klucze, boksy }, 'tekst');
        const nazwa = `${p.id}${boksy ? `-${s.klucz.toLowerCase()}-boksy` : '-plan'}.${png ? 'png' : 'svg'}`;
        const d = png ? await svgNaPng(tekst) : new Blob([tekst], { type: 'image/svg+xml' });
        await zapisz(`wynik/${p.id}/${nazwa}`, d);
        pobierzPlik(nazwa, d);
        zmien({ praca: null });
      })(),
    );
  return (
    <>
      <section>
        <h3>Projekt</h3>
        <button type="button" className="mocny" onClick={() => pilnuj(zapiszNaDysk())}>
          Zapisz projekt
        </button>
        <p className="opis">
          Plik <code>tory-wlasne/{p.id}/projekt.json</code>. Zawiera trasę i wszystkie ręczne poprawki.
        </p>
      </section>
      <section>
        <h3>Wariant {s.klucz}</h3>
        <div className="pola">
          <Tekst etykieta="Nazwa" wartosc={w.nazwa} zmiana={(v) => ustaw(['nazwa'], v)} />
          <Tekst etykieta="Opis" wartosc={w.opis} zmiana={(v) => ustaw(['opis'], v)} />
        </div>
        <div className="rzad">
          <button
            type="button"
            onClick={() => {
              const nazwa = prompt('Nazwa nowego wariantu', `Kopia: ${w.nazwa}`)?.trim();
              if (nazwa) nowyWariant(nazwa);
            }}
          >
            Zapisz kopię jako nowy wariant
          </button>
          <button type="button" disabled={p.glowny === s.klucz} onClick={() => zmienProjekt({ ...p, glowny: s.klucz })}>
            Ustaw jako główny
          </button>
          <button
            type="button"
            className="kosz"
            disabled={klucze.length < 2}
            onClick={() => {
              const { [s.klucz]: _zbedny, ...reszta } = p.warianty;
              const glowny = p.glowny === s.klucz ? Object.keys(reszta)[0]! : p.glowny;
              zmienProjekt({ ...p, warianty: reszta, glowny });
              wybierzWariant(glowny);
              powiedz('Wariant usunięty. Cofnij przywraca go z powrotem.');
            }}
          >
            Usuń wariant
          </button>
        </div>
      </section>
      <section>
        <h3>Eksport</h3>
        <div className="rzad pionowo">
          <button
            type="button"
            disabled={!s.podglad}
            onClick={() =>
              pilnuj(
                paczka().then(({ nazwa, tekst }) => {
                  pobierzPlik(nazwa, new Blob([tekst], { type: 'application/json' }));
                  powiedz(`Paczka gry zapisana, ${l(tekst.length / 1e6, 1)} MB.`);
                }),
              )
            }
          >
            Paczka toru dla gry
          </button>
          <button type="button" onClick={() => plan(false, false)}>
            Plan wszystkich wariantów (SVG)
          </button>
          <button type="button" onClick={() => plan(false, true)}>
            Plan wszystkich wariantów (PNG)
          </button>
          <button type="button" disabled={!w.boksy} onClick={() => plan(true, true)}>
            Boksy z góry (PNG)
          </button>
          <button
            type="button"
            onClick={() =>
              pilnuj(
                (async () => {
                  zmien({ praca: 'Piszę raport…' });
                  const { tekst } = await zlec({ typ: 'raport', projekt: p, klucze }, 'tekst');
                  await zapisz(`wynik/${p.id}/raport.md`, tekst);
                  pobierzPlik(`${p.id}-raport.md`, new Blob([tekst], { type: 'text/markdown' }));
                  zmien({ praca: null });
                })(),
              )
            }
          >
            Raport z pomiarami
          </button>
        </div>
        <p className="opis">
          Pliki trafiają też do <code>tory-wlasne/{p.id}/wynik</code>.
        </p>
      </section>
    </>
  );
}

export function Pomiary(): ReactNode {
  const { podglad: g, liczy, czas } = useStan();
  if (!g) return liczy ? <p className="opis">Liczę tor…</p> : null;
  const q = g.pomiary;
  const wiersze: ReadonlyArray<readonly [string, string]> = [
    ['Długość', `${l(q.dlugosc)} m`],
    ['Okrążenie', czasOkrazenia(g.weekend.okrazenie)],
    ['Zakręty', String(g.weekend.zakrety.length)],
    ['Najwyższa prędkość', `${l(q.najszybciej)} km/h`],
    ['Najwężej', `${l(q.najwezej[0], 1)} m`],
    ['Najciaśniejszy łuk', `${l(q.najciasniej, 1)} m`],
    ['Różnica wysokości', g.zTerenu ? `${l(q.roznica, 1)} m` : 'brak danych'],
    ['Odejście od osi ulic', `do ${l(q.odchylenie, 1)} m`],
  ];
  return (
    <>
      <dl className="pomiary">
        {wiersze.map(([a, b]) => (
          <div key={a}>
            <dt>{a}</dt>
            <dd>{b}</dd>
          </div>
        ))}
      </dl>
      {!g.zTerenu && <p className="ostrzezenie">Brak danych o wysokości: profil jest płaski i tymczasowy.</p>}
      <p className="opis">{liczy ? 'Liczę po ostatniej zmianie…' : `Policzone w ${l(czas / 1000, 1)} s.`}</p>
    </>
  );
}

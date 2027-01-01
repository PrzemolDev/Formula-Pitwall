/** Stan edytora: projekt z historią zmian, wybrany krok i to, co policzył wątek roboczy. */
import { useSyncExternalStore } from 'react';
import { kopiaWariantu, zapiszProjekt, type Projekt, type Wariant } from '../rdzen/format.ts';
import { PUSTA_MAPA, wczytajMape, zDachami, zPomiarami, type Mapa } from '../rdzen/mapa.ts';
import type { Pkt } from '../rdzen/pomoc.ts';
import { zRondami } from '../rdzen/ronda.ts';
import type { Uwaga } from '../rdzen/sprawdz.ts';
import { podklad, type Podklad } from '../rdzen/tor.ts';
import { wyznacz, type Trasa } from '../rdzen/trasa.ts';
import type { LonLat } from '../rdzen/uklad.ts';
import type { Podglad, SzybkaOs, Wynik, Zadanie } from './praca.ts';

export type Krok = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export type Sciezka = ReadonlyArray<string | number>;
/** Czynność, która czeka na kliknięcie mapy. */
export interface Narzedzie {
  readonly id: string;
  readonly podpowiedz: string;
  readonly klik: (gdzie: LonLat, metry: Pkt) => void;
  /** Zostaje włączone po kliknięciu, na przykład przy wyznaczaniu trasy. */
  readonly trwale?: boolean;
}
export interface Stan {
  readonly projekt: Projekt | null;
  readonly klucz: string;
  readonly krok: Krok;
  readonly wstecz: readonly Projekt[];
  readonly naprzod: readonly Projekt[];
  readonly zapisany: string;
  readonly mapa: Mapa;
  readonly po: Podklad | null;
  readonly trasa: Trasa | null;
  readonly os: SzybkaOs | null;
  readonly podglad: Podglad | null;
  readonly uwagi: readonly Uwaga[];
  readonly liczy: boolean;
  readonly czas: number;
  readonly narzedzie: Narzedzie | null;
  /** Zaznaczony uchwyt albo element listy, jako ścieżka połączona kropkami. */
  readonly zaznaczone: string | null;
  readonly budynek: string | null;
  readonly wyscig: boolean;
  readonly warstwy: Readonly<Record<'budynki' | 'zmiany' | 'linie' | 'szkic', boolean>>;
  readonly komunikat: { readonly tekst: string; readonly zly: boolean } | null;
  readonly praca: string | null;
  readonly gra: string | null;
}
const PUSTY: Stan = {
  ...{ projekt: null, klucz: 'A', krok: 1, wstecz: [], naprzod: [], zapisany: '', mapa: PUSTA_MAPA, po: null },
  ...{ trasa: null, os: null, podglad: null, uwagi: [], liczy: false, czas: 0, narzedzie: null, zaznaczone: null },
  ...{ budynek: null, wyscig: true, komunikat: null, praca: null, gra: null },
  warstwy: { budynki: true, zmiany: true, linie: false, szkic: true },
};

let stan = PUSTY;
const sluchacze = new Set<() => void>();
export const pobierzStan = (): Stan => stan;
export const nasluchuj = (f: () => void): (() => void) => {
  sluchacze.add(f);
  return () => sluchacze.delete(f);
};
export const zmien = (z: Partial<Stan>): void => {
  stan = { ...stan, ...z };
  sluchacze.forEach((f) => f());
};
export const useStan = (): Stan => useSyncExternalStore(nasluchuj, pobierzStan);
export const wariant = (s: Stan = stan): Wariant => s.projekt!.warianty[s.klucz]!;

let gasnie: ReturnType<typeof setTimeout> | undefined;
export function powiedz(tekst: string, zly = false): void {
  clearTimeout(gasnie);
  zmien({ komunikat: { tekst, zly } });
  if (!zly) gasnie = setTimeout(() => zmien({ komunikat: null }), 5000);
}
/** Pokazuje błąd zamiast gubić go w konsoli. */
export const pilnuj = (p: Promise<unknown>): void =>
  void p.catch((e: unknown) => {
    zmien({ praca: null });
    powiedz(e instanceof Error ? e.message : String(e), true);
  });

// ---------- wątek roboczy ----------
let watek: Worker | null = null;
let numer = 0;
const czekaja = new Map<number, { ok: (w: Wynik) => void; zle: (e: Error) => void }>();
function robotnik(): Worker {
  if (watek) return watek;
  watek = new Worker(new URL('./praca.ts', import.meta.url), { type: 'module' });
  watek.onmessage = ({ data: w }: MessageEvent<Wynik>) => {
    if (w.typ === 'os' || w.typ === 'tor') {
      if (w.nr !== liczony || w.klucz !== stan.klucz) return;
      if (w.typ === 'os') zmien({ os: w.os, uwagi: w.uwagi });
      else zmien({ podglad: w.podglad, uwagi: w.uwagi, liczy: false, czas: w.czas, os: null });
      return;
    }
    const c = czekaja.get(w.nr);
    czekaja.delete(w.nr);
    if (w.typ === 'blad') {
      if (w.nr === liczony) zmien({ liczy: false });
      if (c) c.zle(new Error(w.tekst));
      else powiedz(w.tekst, true);
    } else c?.ok(w);
  };
  watek.onerror = (e) => powiedz(`Generator przerwał pracę: ${e.message}`, true);
  return watek;
}
type BezNumeru<T> = T extends { nr: number } ? Omit<T, 'nr'> : never;
export const zlec = <T extends Wynik['typ']>(z: BezNumeru<Zadanie>, _typ: T): Promise<Extract<Wynik, { typ: T }>> =>
  new Promise((ok, zle) => {
    const nr = ++numer;
    czekaja.set(nr, { ok: ok as (w: Wynik) => void, zle });
    robotnik().postMessage({ ...z, nr });
  });

let liczony = 0;
let zwloka: ReturnType<typeof setTimeout> | undefined;
/** Trasa pokazuje się od razu, a pełny tor chwilę po ostatniej zmianie. */
function przelicz(odRazu = false): void {
  const { projekt, klucz, po } = stan;
  if (!projekt || !po) return;
  const w = projekt.warianty[klucz]!;
  zmien({ trasa: w.trasa.punkty.length ? wyznacz(po.graf, w) : null, liczy: w.trasa.punkty.length > 1 });
  clearTimeout(zwloka);
  zwloka = setTimeout(
    () => {
      liczony = ++numer;
      robotnik().postMessage({ typ: 'tor', nr: liczony, projekt, klucz } satisfies Zadanie);
    },
    odRazu ? 0 : 450,
  );
}

// ---------- zmiany projektu ----------
let ostatnia = { co: '', kiedy: 0 };
/** Każda zmiana trafia do historii; seria zmian tego samego pola to jeden krok cofania. */
export function zmienProjekt(p: Projekt, co = ''): void {
  const teraz = Date.now();
  const razem = co !== '' && co === ostatnia.co && teraz - ostatnia.kiedy < 1200;
  ostatnia = { co, kiedy: teraz };
  zmien({
    projekt: p,
    wstecz: razem || !stan.projekt ? stan.wstecz : [...stan.wstecz.slice(-199), stan.projekt],
    naprzod: [],
  });
  przelicz();
}
export function zmienWariant(f: (w: Wariant) => Wariant, co = ''): void {
  const p = stan.projekt!;
  zmienProjekt({ ...p, warianty: { ...p.warianty, [stan.klucz]: f(wariant()) } }, co);
}
export function cofnij(): void {
  const p = stan.wstecz.at(-1);
  if (!p || !stan.projekt) return;
  ostatnia = { co: '', kiedy: 0 };
  zmien({
    ...{ projekt: p, wstecz: stan.wstecz.slice(0, -1), naprzod: [stan.projekt, ...stan.naprzod], zaznaczone: null },
    klucz: p.warianty[stan.klucz] ? stan.klucz : p.glowny,
  });
  przelicz();
}
export function ponow(): void {
  const [p, ...reszta] = stan.naprzod;
  if (!p || !stan.projekt) return;
  zmien({
    ...{ projekt: p, wstecz: [...stan.wstecz, stan.projekt], naprzod: reszta, zaznaczone: null },
    klucz: p.warianty[stan.klucz] ? stan.klucz : p.glowny,
  });
  przelicz();
}

/** Wartość pod ścieżką i kopia obiektu ze zmienioną wartością. */
export const odczytaj = (o: unknown, s: Sciezka): unknown =>
  s.reduce<unknown>((v, k) => (v as Record<string | number, unknown> | null | undefined)?.[k], o);
export function wstaw<T>(o: T, [k, ...reszta]: Sciezka, v: unknown): T {
  if (k === undefined) return v as T;
  const kopia = (Array.isArray(o) ? [...(o as unknown[])] : { ...o }) as Record<string | number, unknown>;
  const nowa = wstaw(kopia[k], reszta, v);
  if (nowa === undefined) delete kopia[k];
  else kopia[k] = nowa;
  return kopia as T;
}
export const ustaw = (s: Sciezka, v: unknown): void => zmienWariant((w) => wstaw(w, s, v), s.join('.'));
export function dodaj(lista: Sciezka, v: unknown): void {
  const dawna = (odczytaj(wariant(), lista) as readonly unknown[] | null | undefined) ?? [];
  zmienWariant((w) => wstaw(w, lista, [...dawna, v]));
  zmien({ zaznaczone: [...lista, dawna.length].join('.') });
}
export function usun(lista: Sciezka, nr: number): void {
  const dawna = odczytaj(wariant(), lista) as readonly unknown[];
  zmienWariant((w) =>
    wstaw(
      w,
      lista,
      dawna.filter((_, i) => i !== nr),
    ),
  );
  zmien({ zaznaczone: null });
}

// ---------- wczytywanie i zapis ----------
export async function api<T>(adres: string, init?: RequestInit): Promise<T> {
  const r = await fetch(`/api/${adres}`, init);
  const d = (await r.json().catch(() => null)) as (T & { blad?: string }) | null;
  if (!r.ok || !d) throw new Error(d?.blad ?? 'Serwer edytora nie odpowiada. Sprawdź, czy jego okno jest otwarte.');
  return d;
}
const albo = async (adres: string): Promise<unknown> => {
  const r = await fetch(`/api/${adres}`);
  return r.ok ? ((await r.json()) as unknown) : null;
};
export const zapisz = (adres: string, d: BodyInit, metoda = 'PUT'): Promise<unknown> =>
  api(adres, { method: metoda, body: d });

export async function otworz(id: string): Promise<void> {
  zmien({ ...PUSTY, praca: 'Wczytuję projekt…' });
  const [projekt, mapa, pomiary, dachy, ronda, teren] = await Promise.all([
    api<Projekt>(`projekt/${id}`),
    albo(`zrodla/${id}/mapa.json`),
    albo(`zrodla/${id}/pomiary.json`),
    albo(`zrodla/${id}/dachy.json`),
    albo(`zrodla/${id}/ronda.json`),
    albo(`zrodla/${id}/teren.json`),
  ]);
  const m = mapa ? wczytajMape(mapa) : PUSTA_MAPA;
  const pelna = zRondami(zDachami(pomiary ? zPomiarami(m, pomiary) : m, dachy), ronda);
  zmien({
    ...{ projekt, klucz: projekt.glowny, zapisany: zapiszProjekt(projekt), mapa: pelna },
    po: podklad(projekt, { mapa: pelna, teren: null }),
    krok: projekt.warianty[projekt.glowny]!.trasa.punkty.length ? 3 : 2,
    praca: null,
  });
  history.replaceState(null, '', `?projekt=${id}`);
  await zlec({ typ: 'dane', odniesienie: projekt.odniesienie, mapa, pomiary, dachy, ronda, teren }, 'dane');
  przelicz(true);
}
export async function zapiszNaDysk(): Promise<void> {
  const p = stan.projekt!;
  const tekst = zapiszProjekt(p);
  await zapisz(`projekt/${p.id}`, tekst);
  zmien({ zapisany: tekst });
  powiedz('Projekt zapisany.');
}
export const niezapisany = (s: Stan = stan): boolean => !!s.projekt && zapiszProjekt(s.projekt) !== s.zapisany;

export function wybierzWariant(klucz: string): void {
  zmien({ klucz, podglad: null, os: null, uwagi: [], zaznaczone: null, narzedzie: null, budynek: null, gra: null });
  przelicz(true);
}
export function nowyWariant(nazwa: string): void {
  const { projekt, klucz } = kopiaWariantu(stan.projekt!, stan.klucz, nazwa);
  zmienProjekt(projekt);
  wybierzWariant(klucz);
}

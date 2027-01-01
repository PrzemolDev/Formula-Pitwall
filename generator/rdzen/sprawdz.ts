/**
 * Samodzielna kontrola toru. Każda uwaga ma miejsce na mapie, więc edytor może tam przenieść kamerę. Błąd znaczy, że toru
 * nie da się uczciwie uruchomić; ostrzeżenie, że da się, ale autor powinien o czymś wiedzieć; reszta to spis zmian.
 */
import { along, buildLane, uOf } from '../../src/sim/pit/lane.ts';
import { halfAt } from '../../src/sim/track.ts';
import type { Projekt } from './format.ts';
import { przeciecia } from './os.ts';
import { dlugosc, Kratki, mod, odleglosc, przeciecie, roznica, srodek, wWielokacie, type Pkt } from './pomoc.ts';
import { NiePrzejezdna, samaOs, zbudujTor, type GotowyTor, type Podklad } from './tor.ts';
import { naTorze } from './weekend.ts';

export interface Uwaga {
  readonly kod: string;
  readonly poziom: 'blad' | 'ostrzezenie' | 'info';
  readonly tekst: string;
  /** Miejsce w metrach projektu i metr toru, jeśli uwaga dotyczy konkretnego miejsca. */
  readonly gdzie: Pkt | null;
  readonly s: number | null;
  /** Budynki, które trzeba usunąć w grze, żeby uwaga zniknęła. */
  readonly domy?: readonly string[];
}
const m0 = (v: number): string => `${Math.round(v)} m`;
const m1 = (v: number): string => `${(Math.round(v * 10) / 10).toFixed(1).replace('.', ',')} m`;

/** Najostrzejszy łuk osi (m), który bolid jeszcze przejedzie bez ocierania się o bandy. */
const NAJCIASNIEJ = 8;
/** Za wąsko na bolid i na dwa auta obok siebie (m). */
const JEDNO_AUTO = 5;
const DWA_AUTA = 7;

/** Uwagi do samej trasy, zanim powstanie z niej tor. */
export function sprawdzTrase(p: Podklad, pr: Projekt, klucz: string): Uwaga[] {
  const w = pr.warianty[klucz]!;
  const out: Uwaga[] = [];
  const dodaj = (kod: string, poziom: Uwaga['poziom'], tekst: string, gdzie: Pkt | null): void =>
    void out.push({ kod, poziom, tekst, gdzie, s: null });
  if (w.trasa.punkty.length < 2) {
    dodaj('trasa-pusta', 'blad', 'Trasa nie ma jeszcze dwóch punktów.', null);
    return out;
  }
  const { trasa, domy } = samaOs(p, { ...w, trasa: { ...w.trasa, zamknieta: w.trasa.zamknieta } });
  if (!w.trasa.zamknieta) {
    const [a, b] = [trasa.punkty[0]!, trasa.punkty.at(-1)!];
    const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    dodaj('petla', 'blad', `Pętla nie jest zamknięta: od końca do początku brakuje ${m0(d)}.`, b);
  }
  for (const q of trasa.przerwy) dodaj('przerwa', 'blad', `Przerwa przed punktem ${q.punkt + 1}: ${q.powod}.`, q.gdzie);
  // dorysowany łącznik nie może po cichu przejść przez dom, wodę ani tory kolejowe
  const linia = trasa.linia;
  const wezMetry = (od: number, d0: number): Pkt[] => {
    const wynik: Pkt[] = [];
    let s = 0;
    linia.forEach((q, i) => {
      if (i) s += Math.hypot(q[0] - linia[i - 1]![0], q[1] - linia[i - 1]![1]);
      if (s >= od - 0.01 && s <= d0 + 0.01) wynik.push(q);
    });
    return wynik;
  };
  const kolej = p.mapa.drogi
    .filter((d) => d.klasa === 'kolej' && !d.poziom)
    .map((d) => d.linia.map((q): Pkt => p.u.metry(q)));
  const woda = p.mapa.obszary.filter((a) => a.klasa === 'woda').map((a) => a.obrys.map((q): Pkt => p.u.metry(q)));
  // łącznik klikany kilkoma punktami to dla autora jedna droga, więc dostaje jeden wpis
  const zloty: Array<{ od: number; do: number }> = [];
  for (const o of trasa.odcinki) {
    if (o.rodzaj !== 'lacznik' || trasa.przerwy.some((q) => q.gdzie === wezMetry(o.od, o.do)[0])) continue;
    const poprzedni = zloty.at(-1);
    if (poprzedni && o.od - poprzedni.do < 0.02) poprzedni.do = o.do;
    else zloty.push({ od: o.od, do: o.do });
  }
  for (const o of zloty) {
    const l = wezMetry(o.od, o.do);
    if (l.length < 2) continue;
    dodaj('lacznik', 'info', `Dorysowany łącznik ${m0(dlugosc(l))}: tej drogi nie ma w mieście.`, l[0]!);
    for (let i = 1; i < l.length; i++) {
      const [a, b] = [l[i - 1]!, l[i]!];
      const ile = Math.max(2, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 2));
      let [dom, mokro]: [boolean, boolean] = [false, false];
      for (let k = 0; k <= ile; k++) {
        const q: Pkt = [a[0] + ((b[0] - a[0]) * k) / ile, a[1] + ((b[1] - a[1]) * k) / ile];
        if (!dom && domy.some((d) => Math.abs(d.obrys[0]![0] - q[0]) < 200 && wWielokacie(q, d.obrys))) {
          dom = true;
          dodaj('lacznik-dom', 'blad', 'Łącznik przechodzi przez budynek.', q);
        }
        if (!mokro && woda.some((r) => wWielokacie(q, r))) {
          mokro = true;
          dodaj('lacznik-woda', 'ostrzezenie', 'Łącznik przechodzi przez wodę: potrzebny byłby most.', q);
        }
      }
    }
  }
  for (const o of trasa.odcinki) {
    if (o.droga?.poziom) continue;
    const l = wezMetry(o.od, o.do);
    for (const t of kolej)
      for (let i = 1; i < t.length; i++)
        for (let k = 1; k < l.length; k++) {
          const c = przeciecie(l[k - 1]!, l[k]!, t[i - 1]!, t[i]!);
          if (c) dodaj('kolej', 'blad', 'Trasa przecina tory kolejowe na tym samym poziomie.', l[k]!);
        }
  }
  return out;
}

/** Uwagi do gotowego toru. */
export function sprawdzTor(g: GotowyTor, p: Podklad, pr: Projekt, klucz: string): Uwaga[] {
  const w = pr.warianty[klucz]!;
  const { track: t, os } = g;
  const { n, ds, length: L } = t;
  const out: Uwaga[] = [];
  const miejsce = (s: number): Pkt => {
    const i = Math.round(mod(s, L) / ds) % n;
    return [t.x[i]!, t.z[i]!];
  };
  const dodaj = (kod: string, poziom: Uwaga['poziom'], tekst: string, s: number | null, gdzie?: Pkt | null): void =>
    void out.push({ kod, poziom, tekst, s, gdzie: gdzie ?? (s === null ? null : miejsce(s)) });
  /** Ciągłe odcinki, na których warunek jest spełniony, z najgorszym miejscem. */
  const odcinki = (v: (i: number) => number, prog: number): Array<{ s: number; dl: number; min: number }> => {
    const lista: Array<{ s: number; dl: number; min: number; do: number }> = [];
    for (let i = 0; i < n; i++) {
      const x = v(i);
      if (x >= prog) continue;
      const o = lista.at(-1);
      if (o && i - o.do <= 6) {
        o.dl += (i - o.do) * ds;
        o.do = i;
        if (x < o.min) [o.min, o.s] = [x, i * ds];
      } else lista.push({ s: i * ds, dl: ds, min: x, do: i });
    }
    return lista;
  };

  // przecięcia i odcinki, na których tor jedzie dwa razy tą samą ulicą
  const wysoko = (s: number): number => {
    const m = g.surowe[Math.round(mod(s, L) / ds) % n]!;
    return g.trasa.odcinki.find((o) => m >= o.od && m <= o.do)?.droga?.poziom ?? 0;
  };
  // dwa splecione odcinki przecinają się wiele razy, a autorowi wystarczy jedna uwaga na miejsce
  const zgloszone: Pkt[] = [];
  const nowe = (q: Pkt): boolean => {
    if (zgloszone.some((w) => odleglosc(w, q) < 30)) return false;
    zgloszone.push(q);
    return true;
  };
  for (const [a, b, q] of przeciecia(t.x, t.z, ds)) {
    if (!nowe(q)) continue;
    const [pa, pb] = [wysoko(a), wysoko(b)];
    if (pa === pb)
      dodaj('przeciecie', 'blad', `Tor przecina sam siebie na jednym poziomie (${m0(a)} i ${m0(b)}).`, a, q);
    else dodaj('wiadukt', 'info', `Tor przechodzi nad sobą na innym poziomie (${m0(a)} i ${m0(b)}).`, a, q);
  }
  const kratki = new Kratki<number>(20);
  for (let i = 0; i < n; i++) kratki.dodaj([t.x[i]!, t.z[i]!], [t.x[i]!, t.z[i]!], i);
  const obok = odcinki((i) => {
    let d = Infinity;
    for (const j of kratki.blisko([t.x[i]!, t.z[i]!], 16)) {
      if (Math.abs(roznica(i * ds, j * ds, L)) < 70 || wysoko(i * ds) !== wysoko(j * ds)) continue;
      const razem = halfAt(t, i * ds) + halfAt(t, j * ds);
      d = Math.min(d, Math.hypot(t.x[i]! - t.x[j]!, t.z[i]! - t.z[j]!) - razem);
    }
    return d;
  }, 0.6);
  for (const o of obok)
    if (o.dl > 8 && nowe(miejsce(o.s)))
      dodaj('powtorka', 'blad', `Dwa odcinki toru zajmują to samo miejsce na długości ${m0(o.dl)}.`, o.s);

  // zakręty, szerokość i ściany
  const luk = odcinki((i) => 1 / Math.max(1e-6, Math.abs(t.curvature[i]!)), NAJCIASNIEJ);
  for (const o of luk)
    dodaj('ciasny', o.min < 6 ? 'blad' : 'ostrzezenie', `Bardzo ciasny zakręt: promień osi ${m1(o.min)}.`, o.s);
  const szer = (i: number): number => 2 * halfAt(t, i * ds);
  for (const o of odcinki(szer, DWA_AUTA))
    dodaj(
      'wasko',
      o.min < JEDNO_AUTO ? 'blad' : 'ostrzezenie',
      `Wąsko: ${m1(o.min)} na długości ${m0(o.dl)}, ${g.ulica(o.s)}. Dwa auta obok siebie się tu nie zmieszczą.`,
      o.s,
    );
  const trafione = new Set<string>();
  const domy = new Kratki<GotowyTor['domy'][number]>(40);
  for (const d of g.domy) {
    const [xs, zs] = [d.obrys.map((q) => q[0]), d.obrys.map((q) => q[1])];
    domy.dodaj([Math.min(...xs), Math.min(...zs)], [Math.max(...xs), Math.max(...zs)], d);
  }
  const wDomu = (q: Pkt): GotowyTor['domy'][number] | undefined =>
    [...domy.blisko(q, 1)].find((d) => wWielokacie(q, d.obrys));
  for (let i = 0; i < n; i++)
    for (const d of [-1, -0.5, 0, 0.5, 1]) {
      const o = d * halfAt(t, i * ds);
      const q: Pkt = [t.x[i]! - t.tz[i]! * o, t.z[i]! + t.tx[i]! * o];
      const dom = wDomu(q);
      if (!dom || trafione.has(dom.id)) continue;
      trafione.add(dom.id);
      dodaj('dom', 'blad', `Jezdnia wchodzi w budynek${dom.b.nazwa ? ` „${dom.b.nazwa}”` : ''}.`, i * ds, q);
    }
  g.source.walls?.forEach((strona, k) => {
    strona.forEach((v, i) => {
      if (v >= 0 && v / 10 < halfAt(t, i * 2 * ds) - 0.01)
        dodaj('banda', 'blad', `Bariera ${k ? 'z prawej' : 'z lewej'} stoi na jezdni.`, i * 2 * ds);
    });
  });
  const otwarte = [0, 1].map((k) => (g.source.walls?.[k] ?? []).filter((v) => v < 0).length * 2 * ds);
  if (otwarte[0]! + otwarte[1]! > 400 && pr.rodzaj === 'uliczny')
    dodaj('bez-band', 'ostrzezenie', `Na ${m0(otwarte[0]! + otwarte[1]!)} nie ma barier.`, null);

  // wysokości
  if (!g.zTerenu) dodaj('plasko', 'ostrzezenie', 'Brakuje danych o wysokości: profil jest płaski i tymczasowy.', null);
  const spad = odcinki((i) => -Math.abs(g.wysokosci[(i + 8) % n]! - g.wysokosci[i]!) / (8 * ds), -12);
  for (const o of spad)
    dodaj(
      'stromo',
      'ostrzezenie',
      `Stromo: ${Math.round(-o.min)}% na długości ${m0(o.dl + 20)}, ${g.ulica(o.s)}.`,
      o.s,
    );
  if (g.mostow) dodaj('mosty', 'info', `Mosty i wiadukty na trasie: ${g.mostow}.`, null);

  // weekend
  const [s1, s2] = g.weekend.sektory;
  if (!(s1 > 0 && s1 < s2 && s2 < L)) dodaj('sektory', 'blad', 'Końce sektorów są w złej kolejności.', s1);
  else
    [s1, s2 - s1, L - s2].forEach((d, i) => {
      if (d < L * 0.12) dodaj('sektor-krotki', 'ostrzezenie', `Sektor ${i + 1} ma tylko ${m0(d)}.`, [0, s1, s2][i]!);
    });
  for (const d of g.source.drs) {
    const [a, b] = [d.detection[1], d.activation[1]];
    const droga = mod(b - a, L);
    if (droga > 700) dodaj('drs', 'blad', `DRS „${d.name}”: pomiar nie leży tuż przed początkiem strefy.`, b);
    if (g.weekend.zakrety.some((z) => mod(b - z.od, L) < mod(z.do - z.od, L)))
      dodaj('drs-zakret', 'ostrzezenie', `DRS „${d.name}” zaczyna się w zakręcie.`, b);
  }
  if (!g.source.drs.length) dodaj('bez-drs', 'info', 'Tor nie ma strefy DRS.', null);
  // dziesięć pól startowych co 8 m musi się zmieścić na prostej przed linią
  for (let d = 4; d < 92; d += ds) {
    const i = Math.round(mod(-d, L) / ds) % n;
    if (Math.abs(t.curvature[i]!) < 1 / 90) continue;
    dodaj('pola', 'ostrzezenie', `Pola startowe wchodzą w zakręt ${m0(d)} przed linią. Przesuń start dalej.`, -d);
    break;
  }
  for (const u of g.weekend.uwagi) dodaj('weekend', 'ostrzezenie', u, null);
  for (const u of g.os.odpiete)
    dodaj('odpiete', 'ostrzezenie', `Poprawka nie działa, bo trasa tędy nie idzie: ${u}.`, null);

  // boksy
  const { aleja, pit } = g;
  if (!pit || !aleja) dodaj('bez-boksow', 'ostrzezenie', 'Tor nie ma boksów, więc wyścig pójdzie bez postojów.', null);
  else {
    const lane = buildLane(t, pit);
    const punkt = (u: number): Pkt => {
      const i = Math.max(0, Math.min(lane.n - 1, Math.round(u)));
      return [lane.x[i]!, lane.z[i]!];
    };
    for (const u of aleja.uwagi) dodaj('aleja', 'blad', u, null, punkt(0));
    if (lane.enter > 90 || lane.leave < lane.length - 90)
      dodaj(
        'aleja-tor',
        'blad',
        'Aleja za długo biegnie po torze zamiast obok niego. Odsuń jej punkty przy wjeździe i wyjeździe.',
        null,
        punkt(lane.enter > 90 ? lane.enter : lane.leave),
      );
    const [pierwsze, ostatnie] = [pit.stalls[0]!, pit.stalls.at(-1)!];
    if (pierwsze < lane.enter + 25 || ostatnie + 20 > lane.leave)
      dodaj(
        'stanowiska',
        'blad',
        'Do części stanowisk nie da się dojechać: rząd nie mieści się w alei.',
        null,
        punkt(pierwsze),
      );
    for (const u of pit.stalls) {
      const [a, b] = [Math.round(Math.max(0, u - 7)), Math.round(Math.min(lane.n - 1, u + 7))];
      const skret = Math.abs(lane.tx[a]! * lane.tz[b]! - lane.tz[a]! * lane.tx[b]!);
      if (skret < 0.09) continue;
      dodaj(
        'stanowisko-luk',
        'blad',
        'Stanowisko leży na łuku alei. Przesuń środek rzędu na prosty odcinek.',
        null,
        punkt(u),
      );
      break;
    }
    if ((pit.limitTo - ostatnie) / 2 < 18)
      dodaj(
        'safety-car',
        'ostrzezenie',
        'Za ostatnim stanowiskiem jest mało miejsca na Safety Car.',
        null,
        punkt(ostatnie),
      );
    // przed wjazdem aleja trzyma się krawędzi jezdni; gdy ścina zakręt w poprzek, auta nie trafiają w nią wcale
    const wjazd = lane.entry > t.length / 2 ? lane.entry - t.length : lane.entry;
    const odSrodka = (s: number): number => lane.side * along(lane, lane.lateral, uOf(lane, s));
    const najblizej = Math.min(...Array.from({ length: 15 }, (_, i) => odSrodka(wjazd - 1 - i)));
    if (odSrodka(wjazd) - najblizej > 1)
      dodaj(
        'wjazd-w-poprzek',
        'blad',
        'Wjazd do alei przecina jezdnię w zakręcie i auta go nie złapią. Przesuń wjazd przed zakręt i dodaj punkt alei zaraz za nim, na wprost.',
        lane.entry,
      );
    // aleja nie przecina toru: poza wjazdem i wyjazdem trzyma się z dala od jezdni
    for (let u = Math.round(lane.enter) + 30; u < lane.leave - 60; u += 3) {
      const [s, d] = naTorze(t, punkt(u));
      if (d > halfAt(t, s) + 1.5) continue;
      dodaj('aleja-przecina', 'blad', 'Aleja przecina tor albo wchodzi na jezdnię.', s, punkt(u));
      break;
    }
    const zle = new Map<string, string>();
    let pierwszyDom: Pkt | null = null;
    for (let u = 0; u < lane.n; u += 2)
      for (const bok of [-2.5, 0, 2.5]) {
        const i = Math.min(lane.n - 1, u);
        const dom = wDomu([lane.x[i]! - lane.tz[i]! * bok, lane.z[i]! + lane.tx[i]! * bok]);
        if (!dom || zle.has(dom.id)) continue;
        zle.set(dom.id, dom.b.nazwa ?? '');
        pierwszyDom ??= punkt(u);
      }
    if (zle.size) {
      const nazwy = [...zle.values()].filter(Boolean);
      const tekst = `Aleja serwisowa wchodzi w budynki: ${zle.size}${nazwy.length ? ` (${nazwy.join(', ')})` : ''}.`;
      out.push({ ...{ kod: 'aleja-dom', poziom: 'blad', tekst, s: null }, gdzie: pierwszyDom, domy: [...zle.keys()] });
    }
    // źle obrócona trybuna albo budynek nie może stać w poprzek toru
    for (const o of w.boksy!.obiekty) {
      const [x, z] = p.u.metry(o.gdzie);
      const kat = ((o.obrot - 90) * Math.PI) / 180;
      const [c, n] = [Math.cos(kat), Math.sin(kat)];
      const [L, W] = [o.dlugosc / 2, o.szerokosc / 2];
      const rogi = [-L, L].flatMap((l) => [-W, W].map((b) => [l, b] as const));
      const obrys: Pkt[] = [];
      for (let l = -L; l <= L; l += Math.max(1, o.dlugosc / 60)) obrys.push([l, -W], [l, 0], [l, W]);
      for (const [l, b] of [...obrys, ...rogi]) {
        const q: Pkt = [x + c * l - n * b, z + n * l + c * b];
        const [s, d] = naTorze(t, q);
        if (d > halfAt(t, s) + 1) continue;
        dodaj('obiekt-na-torze', 'blad', `${o.nazwa}: stoi na torze. Przesuń ten obiekt albo go obróć.`, s, q);
        break;
      }
    }
    if (!w.boksy!.plac.length)
      dodaj('plac', 'ostrzezenie', 'Boksy nie mają placu: teren nie zostanie wyrównany.', null, punkt(pierwsze));
  }

  // zmiany wobec miasta
  if (g.usuniete.length)
    dodaj('usuniete', 'info', `Budynki usunięte w grze: ${g.usuniete.length}.`, null, srodek(g.usuniete[0]!.obrys));
  let przeszkod = 0;
  let pierwsza: Pkt | null = null;
  for (const o of p.mapa.przeszkody) {
    const q = p.u.metry(o.gdzie);
    const [s, d] = naTorze(t, q);
    if (d > halfAt(t, s) + w.asfalt.bariera) continue;
    przeszkod++;
    pierwsza ??= q;
  }
  if (przeszkod)
    dodaj('przeszkody', 'info', `Słupki, donice i pomniki do zdjęcia na czas zawodów: ${przeszkod}.`, null, pierwsza);
  const deptak = g.trasa.odcinki.filter((o) => o.rodzaj === 'deptak').reduce((a, o) => a + o.do - o.od, 0);
  if (deptak > 1) dodaj('deptak', 'info', `Tor biegnie deptakiem i placami przez ${m0(deptak)}.`, null);
  const wzorem = Math.max(...os.odchylenie);
  if (wzorem > 12) dodaj('odchylenie', 'info', `Oś wyścigowa odchodzi od osi ulic najwyżej o ${m1(wzorem)}.`, null);
  return out;
}

const WAGA: Readonly<Record<Uwaga['poziom'], number>> = { blad: 0, ostrzezenie: 1, info: 2 };
/** Buduje tor i sprawdza go w całości. Gdy trasy nie da się jeszcze przejechać, zwraca same uwagi do niej. */
export function zbudujISprawdz(pr: Projekt, klucz: string, p: Podklad): { tor: GotowyTor | null; uwagi: Uwaga[] } {
  const uwagi = sprawdzTrase(p, pr, klucz);
  let tor: GotowyTor | null = null;
  if (!uwagi.some((u) => ['trasa-pusta', 'petla', 'przerwa'].includes(u.kod)))
    try {
      tor = zbudujTor(pr, klucz, p);
      uwagi.push(...sprawdzTor(tor, p, pr, klucz));
    } catch (e) {
      const tekst = e instanceof Error ? e.message : String(e);
      if (!(e instanceof NiePrzejezdna)) console.error(e);
      uwagi.push({
        kod: 'budowa',
        poziom: 'blad',
        tekst: `Toru nie udało się zbudować: ${tekst}`,
        gdzie: null,
        s: null,
      });
    }
  return { tor, uwagi: uwagi.sort((a, b) => WAGA[a.poziom] - WAGA[b.poziom]) };
}

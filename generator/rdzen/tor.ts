/**
 * Z projektu na tor w zapisie gry: nitka, szerokości, bandy, zakręty, sektory, DRS, aleja i wysokości. Wszystko, co
 * leży obok jezdni, mierzy się od nitki policzonej już przez grę (buildTrack), a nie od wejściowej osi. Dzięki temu
 * edytor i gra pokazują dokładnie ten sam tor.
 */
import { rozepnij } from './mosty.ts';
import { buildTrack, halfAt, type Track, type TrackInfo, type TrackSource } from '../../src/sim/track.ts';
import type { PitData } from '../../src/sim/pit/data.ts';
import type { Walls } from '../../src/sim/walls.ts';
import { budujAleje, type Aleja } from './boksy.ts';
import type { Projekt, Wariant } from './format.ts';
import { Graf } from './graf.ts';
import type { BudynekMapy, Mapa } from './mapa.ts';
import { domyWMetrach, osToru, sciany, type Os, type Sciany } from './os.ts';
import { clamp, cm, gladko, mod, roznica, rowno, srodek, wWielokacie, wygladz, type Pkt } from './pomoc.ts';
import { odczyt, type Siatka } from './teren.ts';
import { zRondami } from './ronda.ts';
import { przejazd, type Przejazd } from './przejazd.ts';
import { ulice, wyznacz, type Trasa } from './trasa.ts';
import { doPL1992, uklad, type Uklad } from './uklad.ts';
import { naTorze, planujWeekend, proste, zakrety, type PlanWeekendu } from './weekend.ts';

/** Gra dzieli tor na odcinki tej długości. */
const KROK = 2.5;
/** Dalej niż tyle metrów od osi toru gra nie szuka bandy. */
const DALEKA_BANDA = 10.4;
/** Najmniejszy odstęp bandy od krawędzi jezdni, gdy dom stoi tuż obok (m). */
const CIASNA_BANDA = 0.3;

export interface Dane {
  readonly mapa: Mapa;
  readonly teren: Siatka | null;
}
/** Rzeczy wspólne dla wszystkich wariantów projektu, liczone raz. */
export interface Podklad {
  readonly u: Uklad;
  readonly graf: Graf;
  readonly mapa: Mapa;
  readonly teren: Siatka | null;
  readonly domy: ReadonlyArray<{ readonly id: string; readonly obrys: readonly Pkt[]; readonly b: BudynekMapy }>;
  /** Wyspy rond w metrach: tor i bandy omijają je tak jak domy. */
  readonly wyspy: ReadonlyArray<{ readonly id: string; readonly obrys: readonly Pkt[] }>;
}
export function podklad(p: Pick<Projekt, 'odniesienie'>, d: Dane): Podklad {
  const u = uklad(p.odniesienie);
  const mapa = d.mapa.ronda ? d.mapa : zRondami(d.mapa);
  const wyspy = mapa.ronda!.map((r, i) => ({ id: `wyspa ${i}`, obrys: r.wyspa.map((q): Pkt => u.metry(q)) }));
  return { u, graf: new Graf(mapa, u), mapa, teren: d.teren, domy: domyWMetrach(mapa.budynki, u), wyspy };
}

export interface GotowyTor {
  readonly id: string;
  readonly nazwa: string;
  readonly source: TrackSource;
  readonly info: TrackInfo;
  readonly pit: PitData | null;
  readonly track: Track;
  /** Wysokość jezdni w próbkach toru (cm nad poziomem linii startu) i wysokość linii startu nad poziomem morza (m). */
  readonly wysokosci: readonly number[];
  readonly poziom: number;
  /** false: brak danych o wysokości, profil jest płaski i tymczasowy. */
  readonly zTerenu: boolean;
  readonly trasa: Trasa;
  readonly os: Os;
  readonly aleja: Aleja | null;
  readonly weekend: PlanWeekendu;
  readonly jazda: Przejazd;
  readonly sciany: Sciany;
  /** Domy, które zostają, i domy usunięte przez autora. */
  readonly domy: Podklad['domy'];
  readonly usuniete: Podklad['domy'];
  /** Numer próbki osi (co 1 m) dla próbki toru i metry surowego śladu. */
  readonly surowe: Float64Array;
  readonly odchylenie: Float64Array;
  /** Ulica w danym miejscu toru. */
  readonly ulica: (s: number) => string;
  readonly mostow: number;
}

export class NiePrzejezdna extends Error {}

/** Oś samej trasy, bez reszty toru: do szybkiego podglądu w edytorze. */
export function samaOs(
  p: Podklad,
  w: Wariant,
): { trasa: Trasa; os: Os | null; sciany: Sciany; domy: Podklad['domy']; usuniete: Podklad['domy'] } {
  const puste = w.otoczenie.puste.map((o) => o.obrys.map((q) => p.u.metry(q)));
  const usun = new Set(w.otoczenie.budynki.filter((b) => b.usun).map((b) => b.id));
  const znika = (d: Podklad['domy'][number]): boolean =>
    usun.has(d.id) || puste.some((o) => wWielokacie(srodek(d.obrys), o));
  const domy = p.domy.filter((d) => !znika(d));
  const usuniete = p.domy.filter(znika);
  const mur = sciany([...domy, ...p.wyspy], p.wyspy);
  const trasa = wyznacz(p.graf, w);
  const os =
    w.trasa.zamknieta && trasa.linia.length > 2 && trasa.dlugosc > 100 ? osToru(trasa.linia, w.asfalt, p.u, mur) : null;
  return { trasa, os, sciany: mur, domy, usuniete };
}

export function zbudujTor(pr: Projekt, klucz: string, p: Podklad): GotowyTor {
  const w = pr.warianty[klucz];
  if (!w) throw new Error(`Projekt nie ma wariantu ${klucz}.`);
  const { trasa, os, sciany: mur, domy, usuniete } = samaOs(p, w);
  if (!w.trasa.zamknieta || !os) throw new NiePrzejezdna('Trasa nie jest jeszcze zamkniętą pętlą.');
  if (trasa.przerwy.length) throw new NiePrzejezdna(`Trasa ma przerwę: ${trasa.przerwy[0]!.powod}.`);

  const id = `${pr.id}-${klucz.toLowerCase()}`;
  const nazwa = `${pr.nazwa} ${klucz}`;
  const metry = p.u.metry;

  // linia startu jest zerową próbką nitki
  let start = 0;
  const jakTor = { x: os.X, z: os.Z, n: os.n, ds: os.ds };
  if (w.weekend.start) start = Math.round(naTorze(jakTor, metry(w.weekend.start))[0] / os.ds);
  else {
    const { K } = nitka(os);
    const z = zakrety({ ...jakTor, curvature: K } as unknown as Track, () => '');
    const p0 = proste(z, os.n * os.ds)[0]!;
    start = Math.round(mod(p0.od + p0.dlugosc * 0.55, os.n * os.ds) / os.ds) % os.n;
  }
  const od = (i: number): number => (start + i) % os.n;
  const punkty = Array.from({ length: os.n }, (_, i): Pkt => [os.X[od(i)]!, os.Z[od(i)]!]);
  const L0 = os.n * os.ds;
  const n = Math.round(L0 / KROK);
  const [x, z, L] = rowno(punkty, n);
  const zOsi = (A: ArrayLike<number>, i: number): number => A[od(Math.round((i * os.n) / n) % os.n)]!;
  const halves = Array.from({ length: n }, (_, i) => cm(zOsi(os.pol, i)));

  const szkielet: TrackSource = {
    ...{ id, name: nazwa, line: { x: Array.from(x, cm), z: Array.from(z, cm) }, smoothing: 3, officialLength: cm(L) },
    ...{ sectorEnds: [L / 3, (2 * L) / 3], halfWidth: w.asfalt.szerokosc / 2, halves, apart: 3 },
    asphalt: { wear: w.weekend.asfalt?.zuzycie ?? 0.75, heat: w.weekend.asfalt?.grzanie ?? 0.5, rain: 0.88 },
    ...{ recovery: w.weekend.odzysk ?? 0.35, drs: [] },
    // gra musi znać choć jeden zakręt; prawdziwą listę wstawia dopiero plan weekendu
    corners: [{ name: '', turns: 'R', from: 0, to: Math.floor(L) - 1 }],
  };
  const golas = buildTrack(szkielet);

  const spis = ulice(trasa);
  const surowe = Float64Array.from({ length: n }, (_, i) => zOsi(os.surowe, i));
  const ulica = (s: number): string => {
    const m = surowe[Math.round(mod(s, golas.length) / golas.ds) % n]!;
    return spis.find((o) => m >= o.od && m <= o.do)?.nazwa ?? 'trasa';
  };

  const { wysokosci, poziom, zTerenu, mostow } = profil(golas, p, trasa, surowe);
  const naZiemi = (q: Pkt): number => {
    if (!p.teren) return 0;
    const h = odczyt(p.teren, ...doPL1992(p.u.mapa(q)));
    return h === null ? 0 : h - poziom;
  };
  const aleja = w.boksy ? budujAleje(golas, w.boksy, metry, naZiemi) : null;
  const opis: TrackInfo = {
    id,
    name: nazwa,
    length: Math.round(L),
    lap: 80,
    laps: 60,
    medium: 0.75,
    stop: 20,
    traffic: 4,
  };
  const jazda = przejazd(szkielet, opis);
  if (!jazda) throw new NiePrzejezdna('Próbne auto nie przejechało okrążenia, więc na tym torze nie da się ścigać.');
  // zakręt nazywa rondo, na którym leży, a poza rondami ulica, w którą się skręca
  const zakret = (s: number): string => {
    for (const d of [0, 10, -10, 20, -20, 30, -30])
      if (/^rondo/i.test(ulica(s + d))) return ulica(s + d).replace(/^rondo/, 'Rondo');
    const u1 = [22, 12, 0].map((d) => ulica(s + d)).find((v) => !/^(łącznik|droga bez)/.test(v)) ?? 'Łącznik';
    return u1.length > 22 ? u1.split(' ').at(-1)! : u1;
  };
  const weekend = planujWeekend(golas, w.weekend, metry, { zakret, ulica }, jazda);
  const walls = bandy(golas, w, mur, aleja, metry);
  const source: TrackSource = {
    ...szkielet,
    corners: weekend.corners,
    drs: weekend.drs,
    sectorEnds: weekend.sektory,
    walls,
  };
  const track = buildTrack(source);
  return {
    ...{
      id,
      nazwa,
      source,
      pit: aleja?.dane ?? null,
      track,
      wysokosci,
      poziom,
      zTerenu,
      trasa,
      os,
      aleja,
      weekend,
      jazda,
    },
    ...{ sciany: mur, domy, usuniete, surowe, ulica, mostow },
    odchylenie: Float64Array.from({ length: n }, (_, i) => zOsi(os.odchylenie, i)),
    info: {
      ...{ ...opis, lap: Math.round(weekend.okrazenie), laps: weekend.okrazenia },
      ...(aleja ? { stop: stopSekund(aleja, golas) } : {}),
    },
  };
}

const nitka = (os: Os): { K: Float64Array } => {
  const K = new Float64Array(os.n);
  for (let i = 0; i < os.n; i++) {
    const [a, b] = [mod(i - 2, os.n), (i + 2) % os.n];
    const [ax, az, bx, bz] = [os.X[i]! - os.X[a]!, os.Z[i]! - os.Z[a]!, os.X[b]! - os.X[i]!, os.Z[b]! - os.Z[i]!];
    K[i] = (2 * (ax * bz - az * bx)) / (Math.hypot(ax, az) * Math.hypot(bx, bz) * Math.hypot(ax + bx, az + bz) || 1);
  }
  return { K };
};

/** Ile sekund zabiera przejazd aleją z krótkim postojem w porównaniu z jazdą po torze. */
function stopSekund(a: Aleja, t: Track): number {
  const { limitFrom, limitTo, limitKmh, length } = a.dane;
  const wAlei = (limitTo - limitFrom) / (limitKmh / 3.6) + (length - limitTo + limitFrom) / 28;
  return Math.round((wAlei - mod(a.wyjazd - a.wjazd, t.length) / 65 + 5) * 10) / 10;
}

/** Wysokości jezdni: teren pod osią, wygładzony; most biegnie prosto od przyczółka do przyczółka. */
function profil(
  t: Track,
  p: Podklad,
  trasa: Trasa,
  surowe: Float64Array,
): Pick<GotowyTor, 'wysokosci' | 'poziom' | 'zTerenu' | 'mostow'> {
  const { n, ds } = t;
  const zera = { wysokosci: new Array<number>(n).fill(0), poziom: 0, zTerenu: false, mostow: 0 };
  if (!p.teren) return zera;
  const H = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    // średnia z trzech miejsc w poprzek jezdni: krawężnik albo rów obok nie przechyla profilu
    const h = [-3, 0, 3].map((d) =>
      odczyt(p.teren!, ...doPL1992(p.u.mapa([t.x[i]! - t.tz[i]! * d, t.z[i]! + t.tx[i]! * d]))),
    );
    const znane = h.filter((v): v is number => v !== null);
    if (!znane.length) return zera;
    H[i] = znane.reduce((a, b) => a + b, 0) / znane.length;
  }
  const most = Uint8Array.from(surowe, (m) =>
    trasa.odcinki.some((o) => (o.droga?.poziom ?? 0) > 0 && m >= o.od - 8 && m <= o.do + 8) ? 1 : 0,
  );
  // skarpa przyczółka też należy do mostu: inaczej jezdnia zaczynałaby go w dołku
  const skarpa = (i: number, krok: 1 | -1): void => {
    for (let j = i, d = 0; d < 30 && !most[mod(j + krok, n)]; d += ds) {
      j = mod(j + krok, n);
      if (H[mod(j + krok, n)]! - H[j]! < 0.12 * ds) return;
      most[j] = 1;
    }
  };
  const brzegi = Array.from(most, (v, i) => [i, v && !most[mod(i - 1, n)], v && !most[(i + 1) % n]] as const);
  for (const [i, pierwszy, ostatni] of brzegi) {
    if (pierwszy) skarpa(i, -1);
    if (ostatni) skarpa(i, 1);
  }
  let mostow = 0;
  for (let i = 0; i < n; i++) {
    if (!most[i] || most[mod(i - 1, n)]) continue;
    let k = 1;
    while (k < n && most[(i + k) % n]) k++;
    // droga z mostem bywa na mapie dłuższa od samego mostu, więc jezdnia opiera się też na terenie po drodze
    const h = Array.from({ length: k + 2 }, (_, j) => H[mod(i - 1 + j, n)]!);
    rozepnij(h);
    for (let q = 1; q <= k; q++) H[mod(i - 1 + q, n)] = h[q]!;
    mostow++;
  }
  const Y = wygladz(H, () => 22, ds);
  const poziom = cm(Y[0]!);
  return { wysokosci: Array.from(Y, (v) => Math.round((v - poziom) * 100)), poziom, zTerenu: true, mostow };
}

/** Bandy w zapisie gry: decymetry od osi co drugą próbkę, ujemne tam, gdzie bandy nie ma. */
function bandy(t: Track, w: Wariant, mur: Sciany, aleja: Aleja | null, metry: Podklad['u']['metry']): Walls {
  const { n, ds, length: L } = t;
  const poprawki = w.asfalt.bariery.map((b) => ({ b, s: naTorze(t, metry(b.gdzie)) })).filter(({ s }) => s[1] < 45);
  const strona = (side: -1 | 1): number[] => {
    const D = new Float64Array(n);
    const brak = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      const half = halfAt(t, i * ds);
      let odstep = w.asfalt.bariera;
      for (const { b, s } of poprawki) {
        if (b.strona !== 'obie' && (b.strona === 'prawa' ? 1 : -1) !== side) continue;
        const d = Math.abs(roznica(i * ds, s[0], L));
        if (b.odstep === null) brak[i] = d <= b.dlugosc / 2 ? 1 : brak[i]!;
        else
          odstep +=
            (b.odstep - odstep) * gladko((b.dlugosc / 2 + (b.przejscie ?? 30) - d) / Math.max(b.przejscie ?? 30, 0.1));
      }
      const [sciana] = mur.mierz([t.x[i]!, t.z[i]!], t.tx[i]!, t.tz[i]!, side, 1.6);
      D[i] = Math.max(half + CIASNA_BANDA, Math.min(half + odstep, sciana - w.asfalt.odDomu * 0.6, DALEKA_BANDA));
    }
    // w zwężeniu banda schodzi do środka przed domem, a nie dopiero przy jego rogu
    const nisko = D.map((_, i) => Math.min(...[-2, -1, 0, 1, 2].map((k) => D[mod(i + k, n)]!)));
    const G = wygladz(nisko, () => 6, ds).map((v, i) =>
      clamp(Math.min(v, D[i]!), halfAt(t, i * ds) + CIASNA_BANDA, DALEKA_BANDA),
    );
    if (aleja && aleja.dane.side === side) {
      // przy wjeździe i wyjeździe aleja przechodzi przez linię bandy: tam jest przerwa
      for (const [x, z] of aleja.osie) {
        const [s, d] = naTorze(t, [x, z]);
        if (d > halfAt(t, s) + 4.6) continue;
        const i = Math.round(s / ds);
        for (let k = -3; k <= 3; k++) brak[mod(i + k, n)] = 1;
      }
    }
    return Array.from({ length: Math.round(n / 2) }, (_, k) => {
      const i = (k * 2) % n;
      return brak[i] ? -Math.round(DALEKA_BANDA * 10) : Math.floor(G[i]! * 10 + 1e-6);
    });
  };
  return [strona(-1), strona(1)];
}

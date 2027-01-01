/**
 * Z surowego śladu ulic na oś toru wyścigowego: wygładzone zakręty, szerokość, która mieści się między domami,
 * szykany i ręczne poprawki. Surowy ślad zostaje obok, a odchylenie od niego jest mierzone w każdym miejscu.
 */
import type { Asfalt, Miejsce } from './format.ts';
import type { BudynekMapy } from './mapa.ts';
import {
  clamp,
  dolem,
  gladko,
  kierunki,
  klatka,
  Kratki,
  lerp,
  mod,
  naOdcinek,
  odleglosc,
  przeciecie,
  rowno,
  roznica,
  wWielokacie,
  wygladz,
  type Pkt,
} from './pomoc.ts';
import type { LonLat, Uklad } from './uklad.ts';

/** Do tylu metrów od osi szukamy ścian. */
const DALEKO = 30;
/** Poprawka działa tylko wtedy, gdy trasa przechodzi najdalej tyle metrów od miejsca, do którego jest przypięta. */
const PRZYPIECIE = 45;
/** Najwęższa jezdnia, po której przejedzie bolid z małym zapasem po bokach (m). */
export const NAJWEZIEJ = 6.4;

export interface Sciany {
  /** Odległość od osi do pierwszej ściany w bok od punktu, najdalej DALEKO; do tego dochodzi numer budynku. */
  mierz(p: Pkt, tx: number, tz: number, strona: -1 | 1, wzdluz: number): [number, string | null];
  /** Czy punkt leży na wyspie ronda albo bliżej jej brzegu niż `zapas`. */
  naWyspie(p: Pkt, zapas: number): boolean;
}

type Obrysy = ReadonlyArray<{ readonly id: string; readonly obrys: readonly Pkt[] }>;
export function sciany(budynki: Obrysy, wyspy: Obrysy = []): Sciany {
  const ronda = klatka(wyspy.map((w) => w.obrys));
  const k = new Kratki<readonly [Pkt, Pkt, string]>(20);
  for (const { id, obrys } of budynki)
    obrys.forEach((a, i) => {
      const b = obrys[(i + 1) % obrys.length]!;
      k.dodaj(a, b, [a, b, id]);
    });
  return {
    naWyspie: (p, zapas) =>
      [...ronda.blisko(p, zapas)].some(
        (r) => wWielokacie(p, r) || r.some((a, i) => naOdcinek(p, a, r[(i + 1) % r.length]!)[1] < zapas),
      ),
    mierz: (p, tx, tz, strona, wzdluz) => {
      const [nx, nz] = [-tz * strona, tx * strona];
      let [d, kto]: [number, string | null] = [DALEKO, null];
      const srodek: Pkt = [p[0] + (nx * DALEKO) / 2, p[1] + (nz * DALEKO) / 2];
      for (const [a, b, id] of k.blisko(srodek, DALEKO / 2 + wzdluz)) {
        // pasek w poprzek toru o szerokości 2 * wzdluz: liczy się każda ściana, która w niego wchodzi
        const [ua, ub] = [a, b].map((q) => (q[0] - p[0]) * tx + (q[1] - p[1]) * tz) as [number, number];
        const [va, vb] = [a, b].map((q) => (q[0] - p[0]) * nx + (q[1] - p[1]) * nz) as [number, number];
        if (Math.min(ua, ub) > wzdluz || Math.max(ua, ub) < -wzdluz) continue;
        const na = (u: number): number =>
          Math.abs(ub - ua) < 1e-9
            ? Math.min(va, vb)
            : va + ((vb - va) * (clamp(u, Math.min(ua, ub), Math.max(ua, ub)) - ua)) / (ub - ua);
        const v = Math.min(na(-wzdluz), na(wzdluz));
        const w = Math.max(na(-wzdluz), na(wzdluz));
        if (w <= 0) continue;
        if (Math.max(0, v) < d) [d, kto] = [Math.max(0, v), id];
      }
      return [d, kto];
    },
  };
}

export interface Os {
  /** Punkty co około 1 m: oś wyścigowa i odpowiadające im miejsca surowego śladu. */
  readonly n: number;
  readonly ds: number;
  readonly X: Float64Array;
  readonly Z: Float64Array;
  /** Droga po surowym śladzie i odchylenie od niego (m). */
  readonly surowe: Float64Array;
  readonly odchylenie: Float64Array;
  /** Połowa szerokości jezdni. */
  readonly pol: Float64Array;
  /** Miejsce do ścian po lewej i po prawej od osi, bez usuniętych budynków. */
  readonly wolne: readonly [Float64Array, Float64Array];
  /** Poprawki, które nie działają, bo trasa już tamtędy nie idzie. */
  readonly odpiete: readonly string[];
}

const strefa = (d: number, m: { readonly dlugosc: number; readonly przejscie?: number }): number =>
  gladko((m.dlugosc / 2 + (m.przejscie ?? 30) - Math.abs(d)) / Math.max(m.przejscie ?? 30, 0.1));

export function osToru(surowa: readonly Pkt[], a: Asfalt, u: Uklad, s: Sciany): Os {
  const [X0, Z0, L] = rowno(
    surowa,
    Math.max(64, Math.round(surowa.reduce((v, p, i) => v + odleglosc(p, surowa[(i + 1) % surowa.length]!), 0))),
  );
  const n = X0.length;
  const ds = L / n;
  const odpiete: string[] = [];
  const gdzie = (p: LonLat, co: string): number | null => {
    const q = u.metry(p);
    let [d, i] = [Infinity, 0];
    for (let k = 0; k < n; k++) {
      const e = odleglosc(q, [X0[k]!, Z0[k]!]);
      if (e < d) [d, i] = [e, k];
    }
    if (d <= PRZYPIECIE) return i * ds;
    odpiete.push(co);
    return null;
  };
  /** Poprawki z siłą 0..1 w każdej próbce surowego śladu. */
  const wplyw = <T extends Miejsce>(lista: readonly T[], co: string): Array<[T, Float64Array]> =>
    lista.flatMap((m, k): Array<[T, Float64Array]> => {
      const s0 = gdzie(m.gdzie, `${co} ${k + 1}${m.opis ? ` (${m.opis})` : ''}`);
      return s0 === null ? [] : [[m, Float64Array.from({ length: n }, (_, i) => strefa(roznica(i * ds, s0, L), m))]];
    });

  // promień wygładzania: zwykły, poprawiony przez autora i podniesiony tam, gdzie zakręt wychodzi za ciasny
  const R = new Float64Array(n).fill(a.wygladzenie);
  for (const [m, w] of wplyw(a.luki, 'łuk')) w.forEach((v, i) => (R[i] = R[i]! + (m.promien - R[i]!) * v));
  const wlasne = new Float64Array(n);
  for (const [m, w] of wplyw(a.przesuniecia, 'przesunięcie osi'))
    w.forEach((v, i) => (wlasne[i] = wlasne[i]! + m.wBok * v));
  a.szykany.forEach((c, k) => {
    const s0 = gdzie(c.gdzie, `szykana ${k + 1}${c.opis ? ` (${c.opis})` : ''}`);
    if (s0 === null) return;
    for (let i = 0; i < n; i++)
      wlasne[i] = wlasne[i]! + c.wBok * gladko(1 - Math.abs(roznica(i * ds, s0, L)) / (c.dlugosc / 2));
  });
  const cel = new Float64Array(n).fill(a.szerokosc / 2);
  for (const [m, w] of wplyw(a.szerokosci, 'szerokość'))
    w.forEach((v, i) => (cel[i] = cel[i]! + (m.szerokosc / 2 - cel[i]!) * v));

  let [X, Z] = [X0, Z0];
  for (let r = 0; r < 14; r++) {
    X = wygladz(X0, (i) => R[i]!, ds);
    Z = wygladz(Z0, (i) => R[i]!, ds);
    const { K } = kierunki(X, Z, ds);
    const KS = wygladz(K, () => 3, ds);
    const ciasno = new Set<number>();
    for (let i = 0; i < n; i++)
      if (Math.abs(KS[i]!) * a.najmniejszyPromien > 1)
        for (let k = -Math.round(R[i]!); k <= R[i]!; k++) ciasno.add(mod(i + k, n));
    if (!ciasno.size) break;
    for (const i of ciasno) R[i] = Math.min(45, R[i]! * 1.18);
    R.set(wygladz(R, () => 8, ds));
  }

  // przesunięcie w bok: najpierw wola autora, a potem elastyczna taśma. Ściany odpychają oś, a za ciasny łuk ją prostuje.
  const pol = Float64Array.from(cel);
  const zapas = Math.min(a.bariera, 0.3) + a.odDomu;
  const wolne: [Float64Array, Float64Array] = [new Float64Array(n), new Float64Array(n)];
  const start = kierunki(X, Z, ds);
  let PX: Float64Array = X.map((x, i) => x - start.TZ[i]! * wlasne[i]!);
  let PZ: Float64Array = Z.map((z, i) => z + start.TX[i]! * wlasne[i]!);
  // wygładzanie ścina rondo przez środek wyspy, a stamtąd taśma nie wie, w którą stronę uciekać: tam oś wraca na jezdnię
  const naWyspie = Float64Array.from(PX, (x, i) => (s.naWyspie([x, PZ[i]!], cel[i]! * 0.6) ? 1 : 0));
  if (naWyspie.some((v) => v > 0)) {
    const sila = wygladz(
      naWyspie.map((_, i) => Math.max(...Array.from({ length: 17 }, (_q, k) => naWyspie[mod(i + k - 8, n)]!))),
      () => 7,
      ds,
    );
    PX = PX.map((x, i) => lerp(x, X0[i]!, sila[i]!));
    PZ = PZ.map((z, i) => lerp(z, Z0[i]!, sila[i]!));
  }
  const [WX, WZ] = [PX, PZ];
  let czynne = new Uint8Array(n).fill(1);
  for (let r = 0; r < 60; r++) {
    const { TX, TZ, K } = kierunki(PX, PZ, ds);
    const KS = wygladz(K, () => 3, ds, czynne);
    const krok = new Float64Array(n);
    const nastepne = new Uint8Array(n);
    let ruch = 0;
    for (let i = 0; i < n; i++) {
      if (!czynne[i]) continue;
      const q: Pkt = [PX[i]!, PZ[i]!];
      const l = (wolne[0][i] = s.mierz(q, TX[i]!, TZ[i]!, -1, 1.2)[0]);
      const p = (wolne[1][i] = s.mierz(q, TX[i]!, TZ[i]!, 1, 1.2)[0]);
      const trzeba = cel[i]! + zapas;
      krok[i] = l + p < 2 * trzeba ? (p - l) / 2 : l < trzeba ? trzeba - l : p < trzeba ? p - trzeba : 0;
      const luk = Math.abs(KS[i]!) * a.najmniejszyPromien;
      if (Math.abs(krok[i]!) < 0.08 && luk <= 1) continue;
      ruch = Math.max(ruch, Math.abs(krok[i]!), luk > 1 ? 0.1 : 0);
      for (let k = -25; k <= 25; k++) nastepne[mod(i + k, n)] = 1;
    }
    if (!ruch) break;
    // z każdym krokiem dokładniej: najpierw łagodne odsunięcie całej okolicy, na końcu pojedyncze miejsca
    const zasieg = Math.max(5, 14 - r * 0.4);
    const pchnij = wygladz(krok, () => zasieg, ds, czynne);
    const [GX, GZ] = [wygladz(PX, () => 13, ds, czynne), wygladz(PZ, () => 13, ds, czynne)];
    const [QX, QZ] = [Float64Array.from(PX), Float64Array.from(PZ)];
    for (let i = 0; i < n; i++) {
      if (!czynne[i]) continue;
      // odstęp od ściany jest ważniejszy niż promień łuku, więc prostowanie słabnie
      const w = clamp(Math.abs(KS[i]!) * a.najmniejszyPromien - 0.8, 0, 1) * (r < 45 ? 0.6 : 0.2) + 0.05;
      let [x, z] = [
        lerp(PX[i]!, GX[i]!, w) - TZ[i]! * pchnij[i]! * 0.8,
        lerp(PZ[i]!, GZ[i]!, w) + TX[i]! * pchnij[i]! * 0.8,
      ];
      const daleko = Math.hypot(x - WX[i]!, z - WZ[i]!);
      if (daleko > 12) [x, z] = [lerp(WX[i]!, x, 12 / daleko), lerp(WZ[i]!, z, 12 / daleko)];
      [QX[i], QZ[i]] = [x, z];
    }
    [PX, PZ] = [QX, QZ];
    czynne = nastepne;
  }
  // przesunięcie zmienia odstępy, więc jeszcze raz równo; surowe miejsce każdej próbki przelicza się razem z nią
  const punkty = Array.from(PX, (x, i): Pkt => [x, PZ[i]!]);
  const [FX, FZ, FL] = rowno(punkty, Math.round(punkty.reduce((v, p, i) => v + odleglosc(p, punkty[(i + 1) % n]!), 0)));
  const m = FX.length;
  const fds = FL / m;
  const surowe = new Float64Array(m);
  const odchylenie = new Float64Array(m);
  const wPol = new Float64Array(m);
  for (let i = 0, j = 0, tu = 0, droga = 0; i < m; i++) {
    const q: Pkt = [FX[i]!, FZ[i]!];
    let best = Infinity;
    // miejsce wynika z przebytej drogi, a nie z samej bliskości: trasa może wracać tą samą ulicą albo się przecinać
    for (let l = 0; tu < n - 1 && droga + (l = odleglosc(punkty[tu]!, punkty[tu + 1]!)) <= i * fds; tu++) droga += l;
    const od0 = tu;
    for (let k = -3; k <= 3; k++) {
      const c = mod(od0 + k, n);
      const e = odleglosc(q, [PX[c]!, PZ[c]!]);
      if (e < best) [best, j] = [e, c];
    }
    let od = Infinity;
    for (let k = -25; k <= 25; k++) {
      const c = mod(j + k, n);
      const [t, e] = naOdcinek(q, [X0[c]!, Z0[c]!], [X0[(c + 1) % n]!, Z0[(c + 1) % n]!]);
      if (e < od) [od, surowe[i]] = [e, mod((c + t) * ds, L)];
    }
    odchylenie[i] = od;
    wPol[i] = pol[j]!;
  }
  const { TX, TZ } = kierunki(FX, FZ, fds);
  const miejsce = ([-1, 1] as const).map((strona) =>
    FX.map((x, i) => s.mierz([x, FZ[i]!], TX[i]!, TZ[i]!, strona, 1.2)[0]),
  ) as [Float64Array, Float64Array];
  // szerokość nigdy nie wchodzi w ścianę; przejścia są łagodne, a zwężenie zaczyna się przed ciasnym miejscem
  const wejdzie = wPol.map((v, i) =>
    Math.min(v, Math.max(NAJWEZIEJ / 2 - 0.6, Math.min(miejsce[0][i]!, miejsce[1][i]!) - zapas)),
  );
  return { n: m, ds: fds, X: FX, Z: FZ, surowe, odchylenie, pol: dolem(wejdzie, 7, fds), wolne: miejsce, odpiete };
}

/** Czy oś przecina samą siebie: pary dróg wzdłuż toru. */
export function przeciecia(X: ArrayLike<number>, Z: ArrayLike<number>, ds: number): Array<[number, number, Pkt]> {
  const n = X.length;
  const k = new Kratki<number>(20);
  const p = (i: number): Pkt => [X[i % n]!, Z[i % n]!];
  for (let i = 0; i < n; i++) k.dodaj(p(i), p(i + 1), i);
  const out: Array<[number, number, Pkt]> = [];
  for (let i = 0; i < n; i++)
    for (const j of k.blisko(p(i), 6)) {
      if (j <= i + 2 || (i === 0 && j === n - 1) || n - j + i <= 2) continue;
      const c = przeciecie(p(i), p(i + 1), p(j), p(j + 1));
      if (c) out.push([(i + c[0]) * ds, (j + c[1]) * ds, [p(i)[0], p(i)[1]]]);
    }
  return out;
}

export const domyWMetrach = (
  b: readonly BudynekMapy[],
  u: Uklad,
): Array<{ id: string; obrys: Pkt[]; b: BudynekMapy }> =>
  b.map((d) => ({ id: d.id, obrys: d.obrys.map((q): Pkt => u.metry(q)), b: d }));

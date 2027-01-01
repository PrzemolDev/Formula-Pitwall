/** Sieć ulic i droga po niej. Dwie drogi łączą się tylko we wspólnym punkcie mapy, więc wiadukt nie styka się z ulicą pod nim. */
import type { Droga } from './format.ts';
import { JEZDNIE, PIESZE, type DrogaMapy, type Mapa } from './mapa.ts';
import { Kratki, naOdcinek, odleglosc, type Pkt } from './pomoc.ts';
import type { LonLat, Uklad } from './uklad.ts';

interface Kraw {
  readonly do: number;
  readonly droga: DrogaMapy;
  readonly dlugosc: number;
  /** Zgodnie z linią na mapie. */
  readonly wprzod: boolean;
}
interface Odcinek {
  readonly a: number;
  readonly b: number;
  readonly droga: DrogaMapy;
}
export interface Zaczep {
  readonly miejsce: Pkt;
  /** Końce odcinka, na którym leży miejsce; ten sam punkt dwa razy, gdy to skrzyżowanie albo załamanie ulicy. */
  readonly a: number;
  readonly b: number;
  readonly droga: DrogaMapy;
  readonly odleglosc: number;
}
/** Kawałek przebytej drogi: łamana w metrach i ulica, po której idzie. Bez ulicy: linia dorysowana przez autora. */
export interface Kawalek {
  readonly droga: DrogaMapy | null;
  readonly linia: readonly Pkt[];
}

const KOSZT: Readonly<Record<DrogaMapy['klasa'], number>> = {
  ...{ glowna: 1, zbiorcza: 1, lokalna: 1, osiedlowa: 1.05, wewnetrzna: 2.5 },
  ...{ deptak: 1, chodnik: 1.6, schody: Infinity, kolej: Infinity, tramwaj: Infinity },
};

export class Graf {
  readonly wezly: Pkt[] = [];
  private readonly krawedzie: Kraw[][] = [];
  private readonly odcinki = new Kratki<Odcinek>(40);
  readonly u: Uklad;
  constructor(mapa: Mapa, u: Uklad) {
    this.u = u;
    const numery = new Map<string, number>();
    const wezel = (p: LonLat): number => {
      const k = `${p[0].toFixed(7)},${p[1].toFixed(7)}`;
      let i = numery.get(k);
      if (i === undefined) {
        numery.set(k, (i = this.wezly.length));
        this.wezly.push(u.metry(p));
        this.krawedzie.push([]);
      }
      return i;
    };
    for (const droga of mapa.drogi) {
      if (!Number.isFinite(KOSZT[droga.klasa])) continue;
      for (let k = 1, a = wezel(droga.linia[0]!); k < droga.linia.length; k++) {
        const b = wezel(droga.linia[k]!);
        if (a === b) continue;
        const l = odleglosc(this.wezly[a]!, this.wezly[b]!);
        this.krawedzie[a]!.push({ do: b, droga, dlugosc: l, wprzod: true });
        this.krawedzie[b]!.push({ do: a, droga, dlugosc: l, wprzod: false });
        this.odcinki.dodaj(this.wezly[a]!, this.wezly[b]!, { a, b, droga });
        a = b;
      }
    }
  }

  private static wolno(d: DrogaMapy, jak: Droga): boolean {
    return JEZDNIE.has(d.klasa) || (jak === 'deptak' && PIESZE.has(d.klasa));
  }

  /** Najbliższe miejsce na sieci dróg; załamanie ulicy albo skrzyżowanie wygrywa, gdy leży tuż obok. */
  zaczep(gdzie: LonLat, jak: Droga, zasieg = 60): Zaczep | null {
    const p = this.u.metry(gdzie);
    let best: Zaczep | null = null;
    for (const { a, b, droga } of this.odcinki.blisko(p, zasieg)) {
      if (!Graf.wolno(droga, jak)) continue;
      const [A, B] = [this.wezly[a]!, this.wezly[b]!];
      const [t, d] = naOdcinek(p, A, B);
      if (d > zasieg || (best && d >= best.odleglosc)) continue;
      const miejsce: Pkt = [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t];
      const koniec = [a, b].find((k) => odleglosc(this.wezly[k]!, miejsce) < 4);
      best =
        koniec === undefined
          ? { miejsce, a, b, droga, odleglosc: d }
          : { miejsce: this.wezly[koniec]!, a: koniec, b: koniec, droga, odleglosc: d };
    }
    return best;
  }

  /** Najkrótsza droga między dwoma miejscami albo null, gdy sieć jest w tym miejscu przerwana. */
  droga(
    z: Zaczep,
    na: Zaczep,
    jak: Droga,
    o: { podPrad?: boolean; wylaczone?: ReadonlyArray<readonly [Pkt, number]> } = {},
  ): Kawalek[] | null {
    if (z.droga === na.droga && z.a !== z.b && z.a === na.a && z.b === na.b)
      return [{ droga: z.droga, linia: [z.miejsce, na.miejsce] }];
    const n = this.wezly.length;
    const koszt = new Float64Array(n).fill(Infinity);
    const skad = new Int32Array(n).fill(-1);
    const czym: Array<DrogaMapy | null> = new Array<DrogaMapy | null>(n).fill(null);
    const kopiec: Array<[number, number]> = [];
    const wloz = (v: number, k: number): void => {
      let i = kopiec.push([v, k]) - 1;
      while (i) {
        const r = (i - 1) >> 1;
        if (kopiec[r]![0] <= kopiec[i]![0]) break;
        [kopiec[r], kopiec[i]] = [kopiec[i]!, kopiec[r]!];
        i = r;
      }
    };
    const wyjmij = (): [number, number] => {
      const w = kopiec[0]!;
      const o_ = kopiec.pop()!;
      if (kopiec.length) {
        kopiec[0] = o_;
        for (let i = 0; ;) {
          const [l, r] = [2 * i + 1, 2 * i + 2];
          let m = i;
          if (l < kopiec.length && kopiec[l]![0] < kopiec[m]![0]) m = l;
          if (r < kopiec.length && kopiec[r]![0] < kopiec[m]![0]) m = r;
          if (m === i) break;
          [kopiec[m], kopiec[i]] = [kopiec[i]!, kopiec[m]!];
          i = m;
        }
      }
      return w;
    };
    const zle = (d: DrogaMapy, wprzod: boolean): boolean =>
      !Graf.wolno(d, jak) || (!!d.rondo && !o.podPrad && d.kierunek !== 0 && (d.kierunek === 1) !== wprzod);
    const zamkniete = (p: Pkt): boolean => (o.wylaczone ?? []).some(([q, r]) => odleglosc(p, q) < r);
    for (const [k, wprzod] of [
      [z.a, false],
      [z.b, true],
    ] as const)
      if (z.a === z.b || !zle(z.droga, wprzod)) {
        const d = odleglosc(z.miejsce, this.wezly[k]!);
        if (d < koszt[k]!) {
          koszt[k] = d;
          czym[k] = z.a === z.b ? null : z.droga;
          wloz(d, k);
        }
      }
    const cel = (k: number): number =>
      k === na.a && (na.a === na.b || !zle(na.droga, true))
        ? odleglosc(this.wezly[k]!, na.miejsce)
        : k === na.b && !zle(na.droga, false)
          ? odleglosc(this.wezly[k]!, na.miejsce)
          : Infinity;
    let [koniec, ile] = [-1, Infinity];
    while (kopiec.length) {
      const [v, k] = wyjmij();
      if (v >= ile) break;
      if (v > koszt[k]!) continue;
      if (v + cel(k) < ile) [koniec, ile] = [k, v + cel(k)];
      for (const e of this.krawedzie[k]!) {
        if (zle(e.droga, e.wprzod) || (o.wylaczone?.length && zamkniete(this.wezly[e.do]!))) continue;
        const w = v + e.dlugosc * KOSZT[e.droga.klasa];
        if (w >= koszt[e.do]! - 1e-9) continue;
        koszt[e.do] = w;
        skad[e.do] = k;
        czym[e.do] = e.droga;
        wloz(w, e.do);
      }
    }
    if (koniec < 0) return null;
    const kroki: Array<[Pkt, DrogaMapy]> = [];
    for (let k = koniec; k >= 0; k = skad[k]!) kroki.unshift([this.wezly[k]!, czym[k] ?? z.droga]);
    if (na.a !== na.b) kroki.push([na.miejsce, na.droga]);
    const out: Array<{ droga: DrogaMapy; linia: Pkt[] }> = [];
    let ostatni: Pkt = z.miejsce;
    for (const [p, droga] of kroki) {
      if (odleglosc(p, ostatni) < 0.01) continue;
      const w = out.at(-1);
      if (w && w.droga === droga) w.linia.push(p);
      else out.push({ droga, linia: [ostatni, p] });
      ostatni = p;
    }
    return out;
  }
}

/** Mapa edytora na płótnie: miasto, trasa, tor i uchwyty do przesuwania. Wszystko w metrach projektu. */
import { SZEROKOSC } from '../rdzen/swiat.ts';
import { mod, wWielokacie, type Pkt } from '../rdzen/pomoc.ts';
import type { LonLat } from '../rdzen/uklad.ts';
import type { KlasaDrogi, KlasaObszaru } from '../rdzen/mapa.ts';
import type { Podklad } from '../rdzen/tor.ts';
import { nasluchuj, pobierzStan, ustaw, zmien, zmienWariant, type Stan } from './stan.ts';
import { uchwyty, type Uchwyt } from './uchwyty.ts';

const TLO: Readonly<Record<KlasaObszaru, string>> = {
  ...{ zielen: '#d9e6ca', las: '#c5dab4', plac: '#ece5d8', parking: '#e4e1db', woda: '#b3d3e5', kolej: '#ddd8d1' },
  zabudowa: '#ece9e2',
};
const DROGI: ReadonlyArray<readonly [KlasaDrogi, string]> = [
  ['chodnik', '#f4efe5'],
  ['schody', '#d8cab5'],
  ['deptak', '#f1dfc4'],
  ['wewnetrzna', '#fbfaf7'],
  ['osiedlowa', '#ffffff'],
  ['lokalna', '#ffffff'],
  ['zbiorcza', '#fffdf4'],
  ['glowna', '#fff6d8'],
];

interface Podloze {
  readonly po: Podklad;
  readonly obszary: ReadonlyArray<readonly [string, Path2D]>;
  readonly drogi: ReadonlyArray<readonly [string, number, Path2D]>;
  readonly kolej: Path2D;
  readonly domy: Path2D;
}
const lamana = (d: Path2D, p: readonly Pkt[], zamknij = false): void => {
  p.forEach(([x, z], i) => (i ? d.lineTo(x, z) : d.moveTo(x, z)));
  if (zamknij) d.closePath();
};
const zTablicy = (p: Float64Array, zamknij = true): Path2D => {
  const d = new Path2D();
  let pisze = false;
  const n = p.length / 2;
  for (let i = 0; i < n + (zamknij ? 1 : 0); i++) {
    const [x, z] = [p[(i % n) * 2]!, p[(i % n) * 2 + 1]!];
    if (Number.isNaN(x)) {
      pisze = false;
      continue;
    }
    if (pisze) d.lineTo(x, z);
    else d.moveTo(x, z);
    pisze = true;
  }
  return d;
};

export class MapaEdytora {
  private readonly c: CanvasRenderingContext2D;
  private readonly plotno: HTMLCanvasElement;
  private x = 0;
  private z = 0;
  /** Piksele na metr. */
  private skala = 0.4;
  private podloze: Podloze | null = null;
  private czeka = false;
  private mysz: Pkt | null = null;
  private lapie: { u: Uchwyt; gdzie: Pkt } | null = null;
  private wskazany: number | null = null;
  private readonly koniec: Array<() => void> = [];

  constructor(plotno: HTMLCanvasElement) {
    this.plotno = plotno;
    this.c = plotno.getContext('2d')!;
    const r = new ResizeObserver(() => this.rysujPotem());
    r.observe(plotno);
    this.koniec.push(
      () => r.disconnect(),
      nasluchuj(() => this.rysujPotem()),
    );
    this.sterowanie();
    this.rysujPotem();
  }
  zamknij(): void {
    this.koniec.forEach((f) => f());
  }

  private get wymiary(): [number, number] {
    return [this.plotno.clientWidth, this.plotno.clientHeight];
  }
  private naEkran([x, z]: Pkt): Pkt {
    const [w, h] = this.wymiary;
    return [(x - this.x) * this.skala + w / 2, (z - this.z) * this.skala + h / 2];
  }
  private zEkranu([a, b]: Pkt): Pkt {
    const [w, h] = this.wymiary;
    return [(a - w / 2) / this.skala + this.x, (b - h / 2) / this.skala + this.z];
  }
  pokaz([x, z]: Pkt, skala = Math.max(this.skala, 1.6)): void {
    [this.x, this.z, this.skala] = [x, z, skala];
    this.rysujPotem();
  }
  /** Cały tor albo, gdy go nie ma, całe miasto. */
  calosc(): void {
    const s = pobierzStan();
    const p: Pkt[] = [];
    if (s.podglad) for (let i = 0; i < s.podglad.n; i += 10) p.push([s.podglad.x[i]!, s.podglad.z[i]!]);
    else if (s.trasa && s.trasa.linia.length > 1) p.push(...s.trasa.linia);
    else for (const b of s.po?.graf.wezly ?? []) p.push(b);
    if (!p.length) return;
    let [x0, x1, z0, z1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of p) [x0, x1, z0, z1] = [Math.min(x0, x), Math.max(x1, x), Math.min(z0, z), Math.max(z1, z)];
    const [w, h] = this.wymiary;
    this.pokaz([(x0 + x1) / 2, (z0 + z1) / 2], Math.min(w / (x1 - x0 + 160), h / (z1 - z0 + 160)));
  }
  /** Miejsce wskazane na profilu pod mapą. */
  wskaz(i: number | null): void {
    this.wskazany = i;
    this.rysujPotem();
  }

  private sterowanie(): void {
    const el = this.plotno;
    const miejsce = (e: MouseEvent): Pkt => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };
    let start: { p: Pkt; x: number; z: number; ruszyl: boolean } | null = null;
    const na = <K extends keyof HTMLElementEventMap>(
      t: K,
      f: (e: HTMLElementEventMap[K]) => void,
      o?: AddEventListenerOptions,
    ): void => {
      el.addEventListener(t, f, o);
      this.koniec.push(() => el.removeEventListener(t, f, o));
    };
    na(
      'wheel',
      (e) => {
        e.preventDefault();
        const p = miejsce(e);
        const przed = this.zEkranu(p);
        this.skala = Math.min(40, Math.max(0.03, this.skala * Math.exp(-e.deltaY * 0.0015)));
        const po = this.zEkranu(p);
        [this.x, this.z] = [this.x + przed[0] - po[0], this.z + przed[1] - po[1]];
        this.rysujPotem();
      },
      { passive: false },
    );
    na('pointerdown', (e) => {
      if (e.button) return;
      el.focus();
      el.setPointerCapture(e.pointerId);
      const p = miejsce(e);
      start = { p, x: this.x, z: this.z, ruszyl: false };
      const u = pobierzStan().narzedzie?.trwale || !pobierzStan().narzedzie ? this.uchwytPod(p) : null;
      if (u) {
        this.lapie = { u, gdzie: this.zEkranu(p) };
        zmien({ zaznaczone: u.wybor });
      }
    });
    na('pointermove', (e) => {
      const p = miejsce(e);
      this.mysz = this.zEkranu(p);
      if (start && Math.hypot(p[0] - start.p[0], p[1] - start.p[1]) > 4) start.ruszyl = true;
      if (start?.ruszyl) {
        if (this.lapie) this.lapie.gdzie = this.mysz;
        else {
          this.x = start.x - (p[0] - start.p[0]) / this.skala;
          this.z = start.z - (p[1] - start.p[1]) / this.skala;
        }
      }
      el.style.cursor = this.lapie || this.uchwytPod(p) ? 'grab' : pobierzStan().narzedzie ? 'crosshair' : 'default';
      this.rysujPotem();
    });
    na('pointerup', (e) => {
      const [byl, l] = [start, this.lapie];
      [start, this.lapie] = [null, null];
      const po = pobierzStan().po;
      if (!byl || !po) return;
      if (l) {
        if (byl.ruszyl) ustaw(l.u.sciezka, po.u.mapa(l.gdzie));
        // przy wyznaczaniu trasy kliknięcie istniejącego punktu też jest kliknięciem: pierwszy domyka pętlę
        else pobierzStan().narzedzie?.klik(l.u.gdzie, po.u.metry(l.u.gdzie));
        return;
      }
      if (!byl.ruszyl) this.klik(this.zEkranu(miejsce(e)));
      this.rysujPotem();
    });
    na('pointerleave', () => {
      this.mysz = null;
      this.rysujPotem();
    });
  }
  private uchwytPod(p: Pkt): Uchwyt | null {
    const s = pobierzStan();
    if (!s.po) return null;
    let [najlepszy, d]: [Uchwyt | null, number] = [null, 13];
    for (const u of uchwyty(s)) {
      const q = this.naEkran(s.po.u.metry(u.gdzie));
      const e = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (e < d) [najlepszy, d] = [u, e];
    }
    return najlepszy;
  }
  private klik(m: Pkt): void {
    const s = pobierzStan();
    const po = s.po;
    if (!po) return;
    const gdzie = po.u.mapa(m) as LonLat;
    if (s.narzedzie) {
      const n = s.narzedzie;
      if (!n.trwale) zmien({ narzedzie: null });
      return n.klik(gdzie, m);
    }
    if (s.krok === 2 && s.trasa && this.wstawPunkt(s, m, gdzie)) return;
    if (s.krok === 5) {
      const dom = po.domy.find((d) => Math.abs(d.obrys[0]![0] - m[0]) < 400 && wWielokacie(m, d.obrys));
      return zmien({ budynek: dom?.id ?? null, zaznaczone: null });
    }
    zmien({ zaznaczone: null });
  }
  /** Kliknięcie w linię trasy dokłada punkt między sąsiednimi. */
  private wstawPunkt(s: Stan, m: Pkt, gdzie: LonLat): boolean {
    const t = s.trasa!;
    let [d, metr, suma] = [14 / this.skala, -1, 0];
    const { linia } = t;
    for (let i = 1; i < linia.length; i++) {
      const [a, b] = [linia[i - 1]!, linia[i]!];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const k = Math.min(1, Math.max(0, ((m[0] - a[0]) * (b[0] - a[0]) + (m[1] - a[1]) * (b[1] - a[1])) / l / l));
      const e = Math.hypot(a[0] + (b[0] - a[0]) * k - m[0], a[1] + (b[1] - a[1]) * k - m[1]);
      if (e < d) [d, metr] = [e, suma + k * l];
      suma += l;
    }
    if (metr < 0) return false;
    // miejsce w kolejności: za ostatnim punktem, który trasa mija wcześniej
    let [po, droga] = [0, 0];
    suma = 0;
    const metry = t.punkty.map(() => Infinity);
    metry[0] = 0;
    let k = 1;
    for (let i = 1; i < linia.length && k < metry.length; i++) {
      suma += Math.hypot(linia[i]![0] - linia[i - 1]![0], linia[i]![1] - linia[i - 1]![1]);
      while (k < metry.length && Math.hypot(linia[i]![0] - t.punkty[k]![0], linia[i]![1] - t.punkty[k]![1]) < 0.6)
        metry[k++] = suma;
    }
    metry.forEach((v, i) => {
      if (v <= metr && v >= droga) [po, droga] = [i, v];
    });
    zmienWariant((w) => {
      const p = [...w.trasa.punkty];
      const nastepny = p[(po + 1) % p.length]!;
      p.splice(po + 1, 0, { gdzie, droga: nastepny.droga === 'lacznik' ? 'lacznik' : nastepny.droga });
      return { ...w, trasa: { ...w.trasa, punkty: p } };
    });
    zmien({ zaznaczone: `trasa.punkty.${po + 1}` });
    return true;
  }

  private przygotuj(po: Podklad): Podloze {
    if (this.podloze?.po === po) return this.podloze;
    const { u, mapa } = po;
    const kolej = new Path2D();
    const domy = new Path2D();
    const obszary = mapa.obszary.map((o) => {
      const d = new Path2D();
      lamana(d, o.obrys.map(u.metry), true);
      return [TLO[o.klasa], d] as const;
    });
    const wgKlasy = new Map<string, Path2D>();
    for (const d of mapa.drogi) {
      const p = d.linia.map(u.metry);
      if (d.klasa === 'kolej') lamana(kolej, p);
      else {
        const k = `${d.klasa}|${Math.round((d.szerokosc ?? SZEROKOSC[d.klasa] ?? 5) * 2) / 2}`;
        let s = wgKlasy.get(k);
        if (!s) wgKlasy.set(k, (s = new Path2D()));
        lamana(s, p);
      }
    }
    const drogi = DROGI.flatMap(([klasa, kolor]) =>
      [...wgKlasy]
        .filter(([k]) => k.startsWith(`${klasa}|`))
        .map(([k, d]) => [kolor, Number(k.split('|')[1]), d] as const),
    );
    for (const d of po.domy) lamana(domy, d.obrys, true);
    return (this.podloze = { po, obszary, drogi, kolej, domy });
  }

  rysujPotem(): void {
    if (this.czeka) return;
    this.czeka = true;
    requestAnimationFrame(() => {
      this.czeka = false;
      this.rysuj();
    });
  }
  private rysuj(): void {
    const s = pobierzStan();
    const [w, h] = this.wymiary;
    const gestosc = window.devicePixelRatio || 1;
    if (this.plotno.width !== Math.round(w * gestosc) || this.plotno.height !== Math.round(h * gestosc))
      [this.plotno.width, this.plotno.height] = [Math.round(w * gestosc), Math.round(h * gestosc)];
    const c = this.c;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.fillStyle = '#e9e5dc';
    c.fillRect(0, 0, this.plotno.width, this.plotno.height);
    if (!s.po || !s.projekt) return;
    const k = this.skala * gestosc;
    const swiat = (): void =>
      c.setTransform(k, 0, 0, k, (w / 2) * gestosc - this.x * k, (h / 2) * gestosc - this.z * k);
    const px = 1 / this.skala;
    swiat();
    c.lineJoin = c.lineCap = 'round';
    const p = this.przygotuj(s.po);
    for (const [kolor, d] of p.obszary) {
      c.fillStyle = kolor;
      c.fill(d);
    }
    c.strokeStyle = '#9c968d';
    c.lineWidth = Math.max(1.4, px);
    c.stroke(p.kolej);
    if (this.skala > 0.5) {
      c.strokeStyle = '#c9c3b8';
      for (const [, szer, d] of p.drogi) {
        c.lineWidth = Math.max(szer, 1.2 * px) + 1.6 * px;
        c.stroke(d);
      }
    }
    for (const [kolor, szer, d] of p.drogi) {
      c.strokeStyle = kolor;
      c.lineWidth = Math.max(szer, 1.2 * px);
      c.stroke(d);
    }
    if (s.warstwy.budynki) {
      c.fillStyle = '#c9bfb0';
      c.fill(p.domy);
      if (this.skala > 0.8) {
        c.strokeStyle = '#a99e8d';
        c.lineWidth = 0.8 * px;
        c.stroke(p.domy);
      }
    }
    this.tor(s, px);
    this.znaki(s, px);
    swiat();
    this.uchwytyNaMapie(s);
    c.setTransform(gestosc, 0, 0, gestosc, 0, 0);
    this.podzialka(w, h);
  }

  private tor(s: Stan, px: number): void {
    const { c } = this;
    const { podglad: g, trasa: t, os } = s;
    const w = s.projekt!.warianty[s.klucz]!;
    const usuniete = new Set(g?.usuniete ?? []);
    if (s.wyscig && s.warstwy.zmiany && usuniete.size) {
      const d = new Path2D();
      for (const b of s.po!.domy) if (usuniete.has(b.id)) lamana(d, b.obrys, true);
      c.fillStyle = 'rgb(224 51 43 / 22%)';
      c.fill(d);
      c.strokeStyle = '#e0332b';
      c.lineWidth = 1.4 * px;
      c.setLineDash([5 * px, 4 * px]);
      c.stroke(d);
      c.setLineDash([]);
    }
    if (s.wyscig && w.boksy?.plac.length) {
      const d = new Path2D();
      lamana(d, w.boksy.plac.map(s.po!.u.metry), true);
      c.fillStyle = '#cfcabf';
      c.fill(d);
    }
    if (g && s.wyscig) {
      const [l, r] = g.krawedzie.map((q) => zTablicy(q));
      const asfalt = new Path2D();
      asfalt.addPath(l!);
      asfalt.addPath(r!);
      c.fillStyle = s.liczy ? '#85888d' : '#4c5057';
      c.fill(asfalt, 'evenodd');
      if (this.skala < 0.7) {
        const d = new Path2D();
        for (let i = 0; i <= g.n; i++) d[i ? 'lineTo' : 'moveTo'](g.x[i % g.n]!, g.z[i % g.n]!);
        c.strokeStyle = c.fillStyle;
        c.lineWidth = 7 * px;
        c.stroke(d);
      }
      if (g.aleja) {
        const d = new Path2D();
        lamana(d, g.aleja.osie);
        c.strokeStyle = '#787c83';
        c.lineWidth = Math.max(4, 2.5 * px);
        c.lineCap = 'butt';
        c.stroke(d);
        c.lineCap = 'round';
        for (const b of g.aleja.garaze) {
          c.save();
          c.translate(b.srodek[0], b.srodek[1]);
          c.rotate((b.kat * Math.PI) / 180);
          c.fillStyle = '#e7e2d6';
          c.strokeStyle = '#4c5057';
          c.lineWidth = 0.6;
          c.fillRect(-b.dlugosc / 2, -5, b.dlugosc, 10);
          c.strokeRect(-b.dlugosc / 2, -5, b.dlugosc, 10);
          c.restore();
        }
      }
      if (this.skala > 0.7) {
        c.strokeStyle = '#fff';
        c.lineWidth = Math.max(0.25, 1.2 * px);
        c.stroke(l!);
        c.stroke(r!);
        c.strokeStyle = '#d0342c';
        c.lineWidth = Math.max(0.5, 2 * px);
        for (const b of g.bandy) c.stroke(zTablicy(b));
      }
      if (s.warstwy.linie) {
        c.lineWidth = Math.max(0.35, 1.6 * px);
        c.strokeStyle = 'rgb(111 195 255 / 60%)';
        for (const q of g.inne) c.stroke(zTablicy(q));
        c.strokeStyle = '#ffd23f';
        c.stroke(zTablicy(g.linia));
      }
    }
    if (os && s.wyscig) {
      // szybka oś, zanim policzy się cały tor
      const d = new Path2D();
      os.x.forEach((x, i) => (i ? d.lineTo(x, os.z[i]!) : d.moveTo(x, os.z[i]!)));
      d.closePath();
      c.strokeStyle = '#3b7dd8';
      c.lineWidth = Math.max(1.2, 2.5 * px);
      c.stroke(d);
    }
    if (t && (s.krok === 2 || !s.wyscig || !g)) {
      // surowy ślad po ulicach, każdy rodzaj drogi innym kolorem
      const metry: number[] = [0];
      t.linia.forEach((q, i) => {
        if (i) metry.push(metry[i - 1]! + Math.hypot(q[0] - t.linia[i - 1]![0], q[1] - t.linia[i - 1]![1]));
      });
      const kolory = { jezdnia: '#e0332b', deptak: '#e39a1c', lacznik: '#b23fd0' } as const;
      const punkty = t.zamknieta && t.linia.length > 2 ? [...t.linia, t.linia[0]!] : t.linia;
      if (t.zamknieta) metry.push(t.dlugosc);
      c.lineWidth = Math.max(s.krok === 2 ? 4 : 1.5, (s.krok === 2 ? 5 : 2) * px);
      c.globalAlpha = s.krok === 2 ? 0.82 : 1;
      for (const rodzaj of ['jezdnia', 'deptak', 'lacznik'] as const) {
        const d = new Path2D();
        for (const o of t.odcinki) {
          if (o.rodzaj !== rodzaj) continue;
          let pisze = false;
          punkty.forEach((q, i) => {
            if (metry[i]! < o.od - 0.02 || metry[i]! > o.do + 0.02) return;
            d[pisze ? 'lineTo' : 'moveTo'](q[0], q[1]);
            pisze = true;
          });
        }
        c.strokeStyle = kolory[rodzaj];
        c.setLineDash(rodzaj === 'lacznik' ? [9 * px, 7 * px] : []);
        c.stroke(d);
      }
      c.setLineDash([]);
      c.globalAlpha = 1;
      for (const q of t.przerwy) {
        c.strokeStyle = '#111';
        c.lineWidth = 3 * px;
        c.setLineDash([2 * px, 7 * px]);
        c.beginPath();
        c.moveTo(...q.gdzie);
        c.lineTo(...q.dokad);
        c.stroke();
        c.setLineDash([]);
      }
    }
  }

  private napis(p: Pkt, tekst: string, tlo: string, kolor = '#fff'): void {
    const { c } = this;
    const [x, y] = this.naEkran(p);
    const g = window.devicePixelRatio || 1;
    c.setTransform(g, 0, 0, g, 0, 0);
    c.font = "700 11px 'Archivo Variable', system-ui, sans-serif";
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const w = c.measureText(tekst).width + 10;
    c.fillStyle = tlo;
    c.fillRect(x - w / 2, y - 9, w, 18);
    c.fillStyle = kolor;
    c.fillText(tekst, x, y + 0.5);
  }

  private znaki(s: Stan, px: number): void {
    const { c } = this;
    const g = s.podglad;
    if (!g || !s.wyscig) return;
    const i = (m: number): number => Math.round(mod(m, g.L) / g.ds) % g.n;
    const poprzeczka = (m: number, kolor: string, daleko: number): Pkt => {
      const k = i(m);
      const [ax, az, bx, bz] = [
        ...[g.krawedzie[0][k * 2]!, g.krawedzie[0][k * 2 + 1]!],
        ...[g.krawedzie[1][k * 2]!, g.krawedzie[1][k * 2 + 1]!],
      ] as [number, number, number, number];
      const l = Math.hypot(bx - ax, bz - az) || 1;
      const e = Math.max(1, 6 * px) / l;
      c.strokeStyle = kolor;
      c.lineWidth = Math.max(0.8, 3 * px);
      c.beginPath();
      c.moveTo(ax - (bx - ax) * e, az - (bz - az) * e);
      c.lineTo(bx + (bx - ax) * e, bz + (bz - az) * e);
      c.stroke();
      return [bx + ((bx - ax) / l) * daleko * px, bz + ((bz - az) / l) * daleko * px];
    };
    const napisy: Array<() => void> = [];
    if (s.krok === 4 || s.krok === 6) {
      const { weekend: q } = g;
      const start = poprzeczka(0, '#111', 34);
      napisy.push(() => this.napis(start, 'START', '#111'));
      q.sektory.forEach((m, nr) => {
        const p = poprzeczka(m, '#2f6fdb', 30);
        napisy.push(() => this.napis(p, `koniec S${nr + 1}`, '#2f6fdb'));
      });
      q.drs.forEach((d) => {
        const a = poprzeczka(d.detection[1], '#8a5cc2', 40);
        const b = poprzeczka(d.activation[1], '#17916b', 40);
        napisy.push(
          () => this.napis(a, 'pomiar', '#8a5cc2'),
          () => this.napis(b, 'DRS', '#17916b'),
        );
      });
      // siatka startowa: pola co 8 m, na przemian po obu stronach osi
      if (this.skala > 1)
        for (let k = 0; k < 10; k++) {
          const j = i(-(8 + k * 8));
          const bok = k % 2 ? 2.2 : -2.2;
          const [a, b] = [
            [g.x[j]!, g.z[j]!],
            [g.x[(j + 1) % g.n]!, g.z[(j + 1) % g.n]!],
          ] as const;
          const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
          c.save();
          c.translate(a[0] - ((b[1] - a[1]) / l) * bok, a[1] + ((b[0] - a[0]) / l) * bok);
          c.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
          c.strokeStyle = '#fff';
          c.lineWidth = 0.2;
          c.strokeRect(-2.8, -1.1, 5.6, 2.2);
          c.restore();
        }
      q.zakrety.forEach((z, nr) => {
        const k = i(z.s);
        const strona = z.strona === 'L' ? 1 : 0;
        const [e, f] = [g.krawedzie[strona][k * 2]!, g.krawedzie[strona][k * 2 + 1]!];
        const l = Math.hypot(e - g.x[k]!, f - g.z[k]!) || 1;
        const p: Pkt = [e + ((e - g.x[k]!) / l) * 18 * px, f + ((f - g.z[k]!) / l) * 18 * px];
        napisy.push(() => this.napis(p, this.skala > 0.9 ? `${nr + 1}. ${z.nazwa}` : `${nr + 1}`, '#fff', '#17181b'));
      });
    }
    if (this.wskazany !== null) {
      const k = this.wskazany % g.n;
      c.fillStyle = '#ffd23f';
      c.strokeStyle = '#111';
      c.lineWidth = 1.5 * px;
      c.beginPath();
      c.arc(g.x[k]!, g.z[k]!, 8 * px, 0, 7);
      c.fill();
      c.stroke();
    }
    napisy.forEach((f) => f());
  }

  private uchwytyNaMapie(s: Stan): void {
    const { c } = this;
    const g = window.devicePixelRatio || 1;
    const lista = uchwyty(s);
    // obrysy obszarów i zasięgi pod uchwytami
    const px = 1 / this.skala;
    for (const u of lista) {
      if (!u.zasieg) continue;
      const [x, z] = s.po!.u.metry(u.gdzie);
      c.strokeStyle = u.kolor;
      c.lineWidth = 1.5 * px;
      c.setLineDash([6 * px, 5 * px]);
      c.beginPath();
      c.arc(x, z, u.zasieg, 0, 7);
      c.stroke();
      c.setLineDash([]);
    }
    if (s.budynek) {
      const d = s.po!.domy.find((b) => b.id === s.budynek);
      if (d) {
        const q = new Path2D();
        lamana(q, d.obrys, true);
        c.strokeStyle = '#111';
        c.lineWidth = 3 * px;
        c.stroke(q);
      }
    }
    c.setTransform(g, 0, 0, g, 0, 0);
    for (const u of lista) {
      const lapany = this.lapie?.u.wybor === u.wybor && this.lapie.u.sciezka.join() === u.sciezka.join();
      const [x, y] = this.naEkran(lapany ? this.lapie!.gdzie : s.po!.u.metry(u.gdzie));
      const wybrany = s.zaznaczone === u.wybor;
      const r = wybrany ? 11 : 8.5;
      c.beginPath();
      if (u.kwadrat) c.rect(x - r, y - r, 2 * r, 2 * r);
      else c.arc(x, y, r, 0, 7);
      c.fillStyle = wybrany ? '#111' : u.kolor;
      c.fill();
      c.strokeStyle = '#fff';
      c.lineWidth = 2;
      c.stroke();
      c.fillStyle = '#fff';
      c.font = "700 10px 'Archivo Variable', system-ui, sans-serif";
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(u.znak, x, y + 0.5);
      if (u.opis && (wybrany || this.skala > 1.2)) {
        c.textAlign = 'left';
        c.lineWidth = 3;
        c.strokeStyle = 'rgb(255 255 255 / 85%)';
        c.strokeText(u.opis, x + r + 5, y);
        c.fillStyle = '#17181b';
        c.fillText(u.opis, x + r + 5, y);
      }
    }
  }

  private podzialka(w: number, h: number): void {
    const { c } = this;
    const m = [5, 10, 20, 50, 100, 200, 500, 1000, 2000].find((v) => v * this.skala > 70) ?? 5000;
    const y = h - 16;
    c.fillStyle = 'rgb(255 255 255 / 85%)';
    c.fillRect(w - m * this.skala - 24, y - 20, m * this.skala + 16, 28);
    c.strokeStyle = '#17181b';
    c.lineWidth = 2;
    c.beginPath();
    c.moveTo(w - 16 - m * this.skala, y);
    c.lineTo(w - 16, y);
    c.stroke();
    c.fillStyle = '#17181b';
    c.font = "600 11px 'Archivo Variable', system-ui, sans-serif";
    c.textAlign = 'right';
    c.textBaseline = 'alphabetic';
    c.fillText(`${m} m`, w - 16, y - 6);
    c.textAlign = 'left';
    const zrodlo = '© autorzy OpenStreetMap';
    c.fillText(zrodlo, 12, y);
  }
}

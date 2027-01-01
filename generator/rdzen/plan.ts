/**
 * Plan toru jako obraz SVG w metrach: miasto, jeden albo kilka wariantów na jednej mapie, boksy i zmiany wobec miasta.
 * Każda warstwa jest osobną grupą z klasą, więc interaktywna mapa i edytor włączają je i wyłączają bez rysowania od nowa.
 */
import { halfAt } from '../../src/sim/track.ts';
import type { KlasaDrogi, KlasaObszaru } from './mapa.ts';
import { mod, srodek, type Pkt } from './pomoc.ts';
import type { GotowyTor, Podklad } from './tor.ts';
import type { ObiektBoksow, Projekt, Wariant } from './format.ts';

export interface OpcjePlanu {
  /** Wycinek w metrach: zachód, północ, wschód, południe (z rośnie na południe). Bez niego mieści się cały tor. */
  readonly wycinek?: readonly [number, number, number, number];
  readonly szerokoscPx?: number;
  readonly tytul?: string;
  readonly podtytul?: string;
  /** Widok boksów: opisy obiektów, numery stanowisk i wymiary. */
  readonly boksy?: boolean;
}

export const KOLORY: Readonly<Record<string, string>> = { A: '#e0332b', B: '#2f6fdb', C: '#8a5cc2', D: '#17916b' };
const TLO: Readonly<Record<KlasaObszaru, string>> = {
  ...{
    zielen: '#dbe8cd',
    las: '#c9ddb9',
    plac: '#efe9dd',
    parking: '#e9e7e2',
    woda: '#b9d6e6',
    kolej: '#e3dfd9',
    zabudowa: '#efece6',
  },
};
const ULICA: Readonly<Record<KlasaDrogi, readonly [number, string]>> = {
  ...{ glowna: [13, '#ffffff'], zbiorcza: [11, '#ffffff'], lokalna: [9, '#ffffff'], osiedlowa: [7, '#ffffff'] },
  ...{
    wewnetrzna: [4, '#fbfaf7'],
    deptak: [6, '#f3e6d2'],
    chodnik: [1.6, '#f1ece2'],
    schody: [1.6, '#dccfbb'],
    kolej: [1.6, '#a59f96'],
    tramwaj: [0.5, '#b9b2a8'],
  },
};
const r1 = (v: number): string => String(Math.round(v * 10) / 10);
const sciezka = (p: Iterable<Pkt>, zamknij = false): string => {
  let d = '';
  for (const [x, z] of p) d += `${d ? 'L' : 'M'}${r1(x)} ${r1(z)}`;
  return d + (zamknij ? 'Z' : '');
};
export const xml = (t: string): string =>
  t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const wPrawo = (g: GotowyTor, i: number, d: number): Pkt => {
  const { track: t } = g;
  return [t.x[i]! - t.tz[i]! * d, t.z[i]! + t.tx[i]! * d];
};
/** Jezdnia jako jedno pole: lewa krawędź, a potem prawa z powrotem. */
export function pasJezdni(g: GotowyTor): string {
  const { n, ds } = g.track;
  const kraw = (s: 1 | -1): Pkt[] => Array.from({ length: n }, (_, i) => wPrawo(g, i, s * halfAt(g.track, i * ds)));
  return sciezka(kraw(-1), true) + sciezka(kraw(1).reverse(), true);
}
export function linieBand(g: GotowyTor): string {
  const { track: t, source } = g;
  let d = '';
  source.walls?.forEach((w, q) => {
    let start = '';
    for (let k = 0; k <= w.length; k++) {
      const v = w[k % w.length]!;
      if (v < 0) {
        start = '';
        continue;
      }
      const [x, z] = wPrawo(g, mod(k * 2, t.n), ((q ? 1 : -1) * v) / 10);
      d += `${start ? 'L' : 'M'}${r1(x)} ${r1(z)}`;
      start = 'x';
    }
  });
  return d;
}

const obiekt = (o: ObiektBoksow, [x, z]: Pkt, opis: boolean): string => {
  const BARWY: Readonly<Record<ObiektBoksow['rodzaj'], string>> = {
    ...{
      trybuna: '#c96a2b',
      kontrola: '#37475c',
      podium: '#e0b12f',
      vip: '#7a5ea8',
      ciezarowki: '#5f7f95',
      medyczny: '#c0392b',
      bariera: '#cf2f2a',
      ogrodzenie: '#8b9196',
      tablica: '#1b1d20',
      swiatla: '#d8322a',
      maszt: '#e0b12f',
    },
  };
  const [w, h] = [o.szerokosc, o.dlugosc];
  const napis = opis
    ? `<text x="${r1(x)}" y="${r1(z)}" class="n" font-size="5" text-anchor="middle" dominant-baseline="middle">${xml(o.nazwa)}</text>`
    : '';
  return `<rect x="${r1(x - w / 2)}" y="${r1(z - h / 2)}" width="${r1(w)}" height="${r1(h)}" rx="1" fill="${BARWY[o.rodzaj]}" transform="rotate(${o.obrot} ${r1(x)} ${r1(z)})"/>${napis}`;
};

/** Obrysy garaży: prostokąt na każde stanowisko po stronie garaży. */
export function garaze(g: GotowyTor): Array<{ srodek: Pkt; kat: number; dlugosc: number }> {
  const a = g.aleja;
  if (!a) return [];
  const L = a.dane.length;
  return a.dane.stalls.map((s) => {
    const i = Math.min(a.osie.length - 2, Math.max(0, Math.round((s / L) * (a.osie.length - 1))));
    const [p, q] = [a.osie[i]!, a.osie[i + 1]!];
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const [tx, tz] = [(q[0] - p[0]) / l, (q[1] - p[1]) / l];
    const d = (a.dane.garages ?? a.dane.side) * 15.6;
    return { srodek: [p[0] - tz * d, p[1] + tx * d], kat: (Math.atan2(tz, tx) * 180) / Math.PI, dlugosc: 13.4 };
  });
}

/** Plan samych boksów: kawałek mapy wokół całej alei z opisem stanowisk i obiektów. */
export function planBoksow(projekt: Projekt, p: Podklad, klucz: string, g: GotowyTor, o: OpcjePlanu = {}): string {
  if (!g.aleja) throw new Error('Ten wariant nie ma jeszcze boksów.');
  const [xs, zs] = [g.aleja.osie.map((q) => q[0]), g.aleja.osie.map((q) => q[1])];
  const wycinek = [Math.min(...xs) - 60, Math.min(...zs) - 40, Math.max(...xs) + 60, Math.max(...zs) + 40] as const;
  return planSvg(projekt, p, [[klucz, g]], { ...o, wycinek, boksy: true });
}

export function planSvg(
  projekt: Projekt,
  p: Podklad,
  tory: ReadonlyArray<readonly [klucz: string, tor: GotowyTor]>,
  o: OpcjePlanu = {},
): string {
  const xs = tory.flatMap(([, g]) => [...g.track.x, ...(g.aleja?.osie ?? []).map((q) => q[0])]);
  const zs = tory.flatMap(([, g]) => [...g.track.z]);
  const M = 110;
  const [x0, z0, x1, z1] = o.wycinek ?? [
    Math.min(...xs) - M,
    Math.min(...zs) - M,
    Math.max(...xs) + M,
    Math.max(...zs) + M,
  ];
  const [W, H] = [x1 - x0, z1 - z0];
  const skala = W / 1000;
  const widac = (q: readonly Pkt[]): boolean => {
    const [a, b] = [q.map((v) => v[0]), q.map((v) => v[1])];
    return Math.max(...a) > x0 && Math.min(...a) < x1 && Math.max(...b) > z0 && Math.min(...b) < z1;
  };
  const m = p.u.metry;
  const out: string[] = [];
  const grupa = (klasa: string, v: readonly string[], atr = ''): void =>
    void out.push(`<g class="${klasa}"${atr}>${v.join('')}</g>`);

  const KOLEJ: readonly KlasaObszaru[] = ['zabudowa', 'zielen', 'las', 'plac', 'parking', 'kolej', 'woda'];
  grupa(
    'obszary',
    KOLEJ.flatMap((k) =>
      p.mapa.obszary
        .filter((a) => a.klasa === k)
        .map((a) => a.obrys.map(m))
        .filter(widac)
        .map((r) => `<path d="${sciezka(r, true)}" fill="${TLO[k]}"/>`),
    ),
  );
  const drogi = p.mapa.drogi.map((d) => ({ d, l: d.linia.map(m) })).filter(({ l }) => widac(l));
  const RZAD: readonly KlasaDrogi[] = [
    'chodnik',
    'schody',
    'kolej',
    'deptak',
    'wewnetrzna',
    'osiedlowa',
    'lokalna',
    'zbiorcza',
    'glowna',
    'tramwaj',
  ];
  const po = RZAD.flatMap((k) => drogi.filter(({ d }) => d.klasa === k));
  grupa(
    'ulice',
    [
      ...po
        .filter(({ d }) => ULICA[d.klasa][0] > 3)
        .map(({ d, l }) => `<path d="${sciezka(l)}" stroke="#d3cdc2" stroke-width="${ULICA[d.klasa][0] + 1.4}"/>`),
      ...po.map(
        ({ d, l }) =>
          `<path d="${sciezka(l)}" stroke="${ULICA[d.klasa][1]}" stroke-width="${ULICA[d.klasa][0]}"${d.klasa === 'kolej' ? ' stroke-dasharray="6 4"' : ''}/>`,
      ),
    ],
    ' fill="none" stroke-linecap="round" stroke-linejoin="round"',
  );
  const usuniete = new Set(tory.flatMap(([, g]) => g.usuniete.map((d) => d.id)));
  const znane = p.domy.filter((d) => widac(d.obrys));
  grupa(
    'budynki',
    znane
      .filter((d) => !usuniete.has(d.id))
      .map(
        (d) =>
          `<path d="${sciezka(d.obrys, true)}"${d.b.rodzaj === 'church' ? ' fill="#a98f79"' : ''}><title>${xml(d.b.nazwa ?? 'Budynek')}${d.b.wysokosc ? `, ${d.b.wysokosc} m` : ''}</title></path>`,
      ),
    ' fill="#cfc5b8" stroke="#b9ad9e" stroke-width=".4"',
  );

  // zmiany wobec miasta: dorysowana jezdnia, deptak, usunięte domy i plac boksów
  const zmiany: string[] = [];
  const warianty = tory.map(([k, g]) => [k, g, projekt.warianty[k]!] as const);
  for (const d of znane.filter((v) => usuniete.has(v.id)))
    zmiany.push(
      `<path d="${sciezka(d.obrys, true)}" fill="#e0332b" fill-opacity=".16" stroke="#e0332b" stroke-width=".8" stroke-dasharray="3 2"><title>Budynek usunięty w grze</title></path>`,
    );
  for (const [k, g] of warianty)
    for (const od of g.trasa.odcinki.filter((v) => v.rodzaj !== 'jezdnia')) {
      const l: Pkt[] = [];
      g.surowe.forEach((s, i) => {
        if (s >= od.od && s <= od.do) l.push([g.track.x[i]!, g.track.z[i]!]);
      });
      if (l.length > 1)
        zmiany.push(
          `<path class="w-${k}" d="${sciezka(l)}" fill="none" stroke="${od.rodzaj === 'lacznik' ? '#f08a24' : '#f3c84b'}" stroke-width="22" stroke-opacity=".5" stroke-linecap="round"><title>${od.rodzaj === 'lacznik' ? 'Dorysowany łącznik' : 'Tor biegnie deptakiem'}</title></path>`,
        );
    }

  /* odcinki, którymi biegnie też inny wariant: rysowane jednym, neutralnym kolorem */
  const wspolny = (g: GotowyTor, i: number): boolean =>
    tory.length > 1 &&
    tory.every(([, h]) => {
      if (h === g) return true;
      for (let j = 0; j < h.track.n; j++)
        if (Math.hypot(h.track.x[j]! - g.track.x[i]!, h.track.z[j]! - g.track.z[i]!) < 5) return true;
      return false;
    });
  const place: string[] = [];
  const tor: string[] = [];
  const znaki: string[] = [];
  const zajete: Array<readonly [number, number]> = [];
  const osAlei = new Set<string>();
  warianty.forEach(([k, g, w], nr) => {
    const kolor = KOLORY[k] ?? '#444';
    const { track: t } = g;
    if (w.boksy && !osAlei.has('x')) {
      osAlei.add('x');
      place.push(`<path d="${sciezka(w.boksy.plac.map(m), true)}" fill="#d9d5cc" stroke="#8d877c" stroke-width=".8"/>`);
      place.push(...rysujBoksy(g, w, m, !!o.boksy));
    }
    const razem = Uint8Array.from({ length: t.n }, (_, i) => (wspolny(g, i) ? 1 : 0));
    const [grubo, cienko] = [r1(Math.max(11, 8.5 * skala)), r1(Math.max(12, 8.5 * skala) + 2.4 * skala)];
    let linie = '';
    if (!o.boksy)
      for (const w of [0, 1]) {
        let d = '';
        for (let i = 0; i <= t.n; i++) {
          const [j, q] = [i % t.n, mod(i - 1, t.n)];
          if (razem[j] !== w && razem[q] !== w) continue;
          d += `${i && razem[q] === w ? 'L' : 'M'}${r1(t.x[j]!)} ${r1(t.z[j]!)}`;
        }
        if (d && !(w && nr))
          linie += `<path d="${d}" stroke="#fff" stroke-width="${cienko}"/><path d="${d}" stroke="${w ? '#2c3440' : kolor}" stroke-width="${grubo}"/>`;
      }
    tor.push(
      o.boksy
        ? `<g class="tor w-${k}"><path d="${pasJezdni(g)}" fill="#5a5d63" fill-rule="evenodd" stroke="#f2efe8" stroke-width=".5"/><path class="bandy" d="${linieBand(g)}" fill="none" stroke="#1f2329" stroke-width=".6"/></g>`
        : `<g class="tor w-${k}" fill="none" stroke-linejoin="round" stroke-linecap="round"><title>Wariant ${k}</title>${linie}</g>`,
    );
    const napis = (s: number, tekst: string, d0: number, f: string): void => {
      const i = mod(Math.round(s / t.ds), t.n);
      for (const d of [d0, -d0, d0 * 1.8, -d0 * 1.8]) {
        const [x, z] = wPrawo(g, i, d);
        if (zajete.some(([a, b]) => Math.hypot(a - x, b - z) < 17 * skala)) continue;
        zajete.push([x, z]);
        znaki.push(
          `<g class="w-${k}"><circle cx="${r1(x)}" cy="${r1(z)}" r="${r1(8.5 * skala)}" fill="#fff" stroke="${kolor}" stroke-width="${r1(1.6 * skala)}"/><text x="${r1(x)}" y="${r1(z + 3.6 * skala)}" font-size="${r1(10 * skala)}" text-anchor="middle" fill="${f}" font-weight="700">${tekst}</text></g>`,
        );
        return;
      }
    };
    if (!o.boksy)
      g.weekend.zakrety.forEach((z, i) => {
        if (nr && razem[mod(Math.round(z.s / t.ds), t.n)]) return;
        napis(z.s, String(i + 1), 24 * skala, '#1f2329');
      });
    // meta i kierunek jazdy
    const [a, b] = [wPrawo(g, 0, -halfAt(t, 0) - 3 * skala), wPrawo(g, 0, halfAt(t, 0) + 3 * skala)];
    if (!nr)
      znaki.push(
        `<path d="${sciezka([a, b])}" stroke="#111" stroke-width="${r1(Math.max(1.4, 4 * skala))}"/><path d="${sciezka([a, b])}" stroke="#fff" stroke-width="${r1(Math.max(1.4, 4 * skala))}" stroke-dasharray="${r1(2.4 * skala)}"/>`,
      );
    if (!o.boksy)
      for (const s of [60, t.length * 0.3, t.length * 0.47, t.length * 0.62, t.length * 0.8]) {
        const i = mod(Math.round(s / t.ds), t.n);
        if (nr && razem[i]) continue;
        const [x, z] = [t.x[i]!, t.z[i]!];
        const kat = (Math.atan2(t.tz[i]!, t.tx[i]!) * 180) / Math.PI;
        const q = 5 * skala;
        znaki.push(
          `<path class="w-${k}" d="M${r1(-q)} ${r1(-q)}L${r1(q)} 0L${r1(-q)} ${r1(q)}Z" fill="#fff" transform="translate(${r1(x)} ${r1(z)}) rotate(${r1(kat)})"/>`,
        );
      }
  });
  grupa('zmiany', zmiany);
  grupa('boksy', place);
  grupa('tory', tor);
  grupa('znaki', znaki);

  // nazwy ulic na trasie głównego wariantu
  const g0 = tory[0]?.[1];
  const nazwy: string[] = [];
  if (g0 && !o.boksy) {
    const bylo = new Set<string>();
    for (const od of ulice(g0)) {
      if (od.do - od.od < 130 || bylo.has(od.nazwa) || /^(łącznik|droga bez)/.test(od.nazwa)) continue;
      bylo.add(od.nazwa);
      const i = mod(Math.round((od.od + od.do) / 2 / g0.track.ds), g0.track.n);
      let kat = (Math.atan2(g0.track.tz[i]!, g0.track.tx[i]!) * 180) / Math.PI;
      if (Math.abs(kat) > 90) kat += 180;
      const [x, z] = wPrawo(g0, i, 0);
      nazwy.push(
        `<text transform="translate(${r1(x)} ${r1(z)}) rotate(${r1(kat)})" y="${r1(-8 * skala)}" text-anchor="middle" font-size="${r1(9.5 * skala)}" class="obwodka">${xml(od.nazwa)}</text>`,
      );
    }
    for (const d of znane)
      if (d.b.nazwa && /Bazylika/.test(d.b.nazwa)) {
        const [x, z] = srodek(d.obrys);
        nazwy.push(
          `<text x="${r1(x)}" y="${r1(z)}" text-anchor="middle" font-size="${r1(9 * skala)}" class="obwodka">Bazylika</text>`,
        );
      }
  }
  grupa('nazwy', nazwy);

  // skala, północ, tytuł i źródła
  const F = skala * 11;
  const krok = [10, 20, 50, 100, 200, 500].find((v) => v > W / 9) ?? 500;
  const dol = z1 - 2.2 * F;
  out.push(
    `<g class="ramka"><rect x="${r1(x0)}" y="${r1(z1 - 3.6 * F)}" width="${r1(W)}" height="${r1(3.6 * F)}" fill="#fff" fill-opacity=".9"/>` +
      `<path d="M${r1(x0 + F)} ${r1(dol)}h${krok}" stroke="#1f2329" stroke-width="${r1(F * 0.3)}"/><text x="${r1(x0 + F)}" y="${r1(dol + 1.3 * F)}" font-size="${r1(F)}">${krok} m</text>` +
      `<text x="${r1(x1 - F)}" y="${r1(dol + 1.3 * F)}" text-anchor="end" font-size="${r1(F * 0.8)}" fill="#555">Mapa: © autorzy OpenStreetMap (ODbL). Wysokości: GUGiK. Północ u góry.</text></g>`,
  );
  if (o.tytul)
    out.push(
      `<g class="tytul"><rect x="${r1(x0)}" y="${r1(z0)}" width="${r1(W)}" height="${r1(4.6 * F)}" fill="#fff" fill-opacity=".9"/><text x="${r1(x0 + F)}" y="${r1(z0 + 2 * F)}" font-size="${r1(1.7 * F)}" font-weight="700">${xml(o.tytul)}</text><text x="${r1(x0 + F)}" y="${r1(z0 + 3.7 * F)}" font-size="${r1(1.1 * F)}">${xml(o.podtytul ?? '')}</text></g>`,
    );

  const px = o.szerokoscPx ?? 1600;
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r1(x0)} ${r1(z0)} ${r1(W)} ${r1(H)}" width="${px}" height="${Math.round((px * H) / W)}" font-family="system-ui,'Segoe UI',Arial,sans-serif" fill="#1f2329">` +
    `<style>.obwodka{paint-order:stroke;stroke:#fff;stroke-width:${r1(3 * skala)}px;stroke-linejoin:round;font-weight:600}.n{paint-order:stroke;stroke:#fff;stroke-width:1.4px;stroke-linejoin:round;font-weight:600}</style>` +
    `<rect x="${r1(x0)}" y="${r1(z0)}" width="${r1(W)}" height="${r1(H)}" fill="#f1eee8"/>${out.join('')}</svg>`
  );
}

function rysujBoksy(g: GotowyTor, w: Wariant, m: Podklad['u']['metry'], opis: boolean): string[] {
  const a = g.aleja;
  if (!a) return [];
  const out = [
    `<path d="${sciezka(a.osie)}" fill="none" stroke="#4a4d52" stroke-width="7.6" stroke-linejoin="round"/>`,
    `<path d="${sciezka(a.osie)}" fill="none" stroke="#f3c84b" stroke-width=".5" stroke-dasharray="4 3"/>`,
  ];
  garaze(g).forEach(({ srodek: [x, z], kat, dlugosc }, i) => {
    out.push(
      `<rect x="${r1(x - dlugosc / 2)}" y="${r1(z - 6)}" width="${dlugosc}" height="12" fill="#e8e5dd" stroke="#37475c" stroke-width=".6" transform="rotate(${r1(kat)} ${r1(x)} ${r1(z)})"/>`,
    );
    if (opis)
      out.push(
        `<text x="${r1(x)}" y="${r1(z + 2)}" font-size="6" text-anchor="middle" font-weight="700">${i + 1}</text>`,
      );
  });
  for (const o of w.boksy!.obiekty) out.push(obiekt(o, m(o.gdzie), opis));
  return out;
}

/** Ulice po metrach toru w grze. */
export function ulice(g: GotowyTor): Array<{ nazwa: string; od: number; do: number }> {
  const { n, ds } = g.track;
  const out: Array<{ nazwa: string; od: number; do: number }> = [];
  for (let i = 0; i < n; i += 2) {
    const nazwa = g.ulica(i * ds);
    const o = out.at(-1);
    if (o?.nazwa === nazwa) o.do = i * ds;
    else out.push({ nazwa, od: i * ds, do: i * ds });
  }
  return out;
}

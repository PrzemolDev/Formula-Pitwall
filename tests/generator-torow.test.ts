import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as dysk from '../generator/dysk.ts';
import {
  kopiaWariantu,
  nowyProjekt,
  wczytajProjekt,
  zapiszProjekt,
  type Asfalt,
  type Projekt,
  type PunktTrasy,
} from '../generator/rdzen/format.ts';
import { PUSTA_MAPA, type DrogaMapy, type Mapa } from '../generator/rdzen/mapa.ts';
import { wysokoscGlb, zrobPaczke } from '../generator/rdzen/paczka.ts';
import { zbudujISprawdz } from '../generator/rdzen/sprawdz.ts';
import { podklad, zbudujTor, type GotowyTor } from '../generator/rdzen/tor.ts';
import { doPL1992, uklad, zPL1992, type LonLat } from '../generator/rdzen/uklad.ts';
import { sladGpx, zGeoJson } from '../generator/rdzen/wczytaj.ts';

/** Zmyślone miasteczko: trzy ulice na trzy, a w jednym kwartale dom. */
const SRODEK: LonLat = [19, 52];
const u = uklad(SRODEK);
const q = (x: number, z: number): LonLat => u.mapa([x, z]) as LonLat;
const ulica = (id: string, ...p: Array<[number, number]>): DrogaMapy => ({
  ...{ id, nazwa: `Ulica ${id}`, klasa: 'zbiorcza', kierunek: 0, szerokosc: 10 },
  linia: p.map(([x, z]) => q(x, z)),
});
const [XS, ZS] = [
  [-400, 0, 400],
  [-250, 0, 250],
];
const miasto: Mapa = {
  ...PUSTA_MAPA,
  drogi: [
    ...XS.map((x, i) => ulica(`p${i}`, ...ZS.map((z): [number, number] => [x, z]))),
    ...ZS.map((z, i) => ulica(`r${i}`, ...XS.map((x): [number, number] => [x, z]))),
  ],
  budynki: [{ id: 'dom', obrys: [q(-60, -262), q(60, -262), q(60, -290), q(-60, -290)], wysokosc: 9 }],
};
const po = podklad({ odniesienie: SRODEK }, { mapa: miasto, teren: null });
const punkty = (...p: Array<[number, number]>): PunktTrasy[] =>
  p.map(([x, z]) => ({ gdzie: q(x, z), droga: 'jezdnia' }));
const projekt = (p: PunktTrasy[], zamknieta = true, asfalt: Partial<Asfalt> = {}): Projekt => {
  const czysty = nowyProjekt('miasteczko', 'GP Miasteczka', '', 'uliczny', SRODEK);
  const a = czysty.warianty['A']!;
  return {
    ...czysty,
    warianty: { A: { ...a, trasa: { ...a.trasa, punkty: p, zamknieta }, asfalt: { ...a.asfalt, ...asfalt } } },
  };
};
const PETLA = punkty([-400, -250], [400, -250], [400, 250], [-400, 250]);
const bledy = (p: Projekt): string[] =>
  zbudujISprawdz(p, 'A', po)
    .uwagi.filter((v) => v.poziom === 'blad')
    .map((v) => v.kod);
const paczka = (g: GotowyTor, p: Projekt): string => JSON.stringify(zrobPaczke(g, p.warianty['A']!, po, {}));

describe('generator torów', () => {
  it('przelicza mapę na metry i z powrotem', () => {
    const [x, z] = u.metry(q(1234.5, -987.25));
    expect(x).toBeCloseTo(1234.5, 1);
    expect(z).toBeCloseTo(-987.25, 1);
    const dalej = zPL1992(...doPL1992([18.5435, 50.0935]));
    expect(dalej[0]).toBeCloseTo(18.5435, 7);
    expect(dalej[1]).toBeCloseTo(50.0935, 7);
  });

  it('z czterech skrzyżowań robi tor bez błędów, za każdym razem taki sam', () => {
    const p = projekt(PETLA);
    const { tor } = zbudujISprawdz(p, 'A', po);
    expect(bledy(p)).toEqual([]);
    // ścięte zakręty skracają prostokąt 800 na 500 m
    expect(tor!.track.length).toBeGreaterThan(2480);
    expect(tor!.track.length).toBeLessThan(2600);
    const drugi = wczytajProjekt(JSON.parse(zapiszProjekt(p)));
    expect(paczka(zbudujTor(drugi, 'A', po), drugi)).toBe(paczka(tor!, p));
  });

  it('zmiana jednego zakrętu nie rusza przeciwnego', () => {
    const zwykly = zbudujTor(projekt(PETLA), 'A', po);
    const luk = { gdzie: q(400, 250), dlugosc: 40, przejscie: 30, promien: 40 };
    const szerzej = { gdzie: q(400, 250), dlugosc: 60, przejscie: 30, szerokosc: 14 };
    const nowy = zbudujTor(projekt(PETLA, true, { luki: [luk], szerokosci: [szerzej] }), 'A', po);
    /** Największe odejście nowej osi od dawnej w kwadracie wokół narożnika. */
    const roznica = (x: number, z: number): number => {
      let naj = 0;
      for (let i = 0; i < nowy.track.n; i++) {
        const [a, b] = [nowy.track.x[i]!, nowy.track.z[i]!];
        if (Math.hypot(a - x, b - z) > 90) continue;
        let d = Infinity;
        for (let k = 0; k < zwykly.track.n; k++)
          d = Math.min(d, Math.hypot(zwykly.track.x[k]! - a, zwykly.track.z[k]! - b));
        naj = Math.max(naj, d);
      }
      return naj;
    };
    expect(roznica(400, 250)).toBeGreaterThan(2);
    // próbki osi leżą co około metr, więc tyle wynosi zwykłe przesunięcie próbek
    expect(roznica(-400, -250)).toBeLessThan(0.8);
    expect(roznica(-400, 250)).toBeLessThan(0.8);
  });

  it('wykrywa otwartą pętlę, przecięcie i dwa przejazdy tą samą ulicą', () => {
    expect(bledy(projekt(PETLA, false))).toContain('petla');
    const osemka = punkty([-400, -250], [0, -250], [0, 250], [400, 250], [400, 0], [-400, 0]);
    expect(bledy(projekt(osemka)).filter((k) => k === 'przeciecie')).toHaveLength(1);
    const wraca = punkty([-400, -250], [400, -250], [400, 250], [0, 250], [0, -250]);
    expect(bledy(projekt(wraca))).toContain('powtorka');
  });

  it('widzi barierę na torze i dom na drodze łącznika', () => {
    const p = projekt([...PETLA.slice(0, 1), ...punkty([-150, -250]), ...PETLA.slice(1)]);
    const w = p.warianty['A']!;
    const lacznik: PunktTrasy[] = [
      ...PETLA.slice(0, 1),
      ...punkty([-150, -250]),
      { gdzie: q(0, -276), droga: 'lacznik' },
      { gdzie: q(150, -250), droga: 'lacznik' },
      ...PETLA.slice(1),
    ];
    const przezDom = { ...p, warianty: { A: { ...w, trasa: { ...w.trasa, punkty: lacznik } } } };
    const { uwagi } = zbudujISprawdz(przezDom, 'A', po);
    expect(uwagi.some((v) => /Budynki usunięte w grze: 1|wchodzi w budynek/.test(v.tekst))).toBe(true);
  });

  it('kopia wariantu jest niezależna i dostaje wolną literę', () => {
    const { projekt: dwa, klucz } = kopiaWariantu(projekt(PETLA), 'A', 'Próba');
    expect(klucz).toBe('B');
    expect(dwa.warianty['B']).toEqual({ ...dwa.warianty['A'], nazwa: 'Próba' });
    expect(dwa.warianty['B']!.trasa).not.toBe(dwa.warianty['A']!.trasa);
  });

  it('odrzuca obcy plik i zapis z nowszego generatora', () => {
    expect(() => wczytajProjekt({ format: 'inny' })).toThrow('To nie jest projekt');
    expect(() => wczytajProjekt({ ...projekt(PETLA), wersja: 99 })).toThrow('nowszy generator');
    expect(() => wczytajProjekt({ ...projekt(PETLA), id: '../gra' })).toThrow('małe litery');
  });

  it('czyta ulice z GeoJSON i ślad z GPX', () => {
    const linia = { type: 'LineString', coordinates: [q(0, 0), q(100, 0)] };
    const g = zGeoJson({ type: 'Feature', properties: {}, geometry: linia }, 'proba.geojson', '2027-01-01');
    expect(g.drogi).toHaveLength(1);
    expect(g.drogi[0]!.linia).toHaveLength(2);
    const gpx = '<gpx><trk><trkseg><trkpt lat="52" lon="19"/><trkpt lat="52.001" lon="19.002"/></trkseg></trk></gpx>';
    expect(sladGpx(gpx)).toEqual([
      [19, 52],
      [19.002, 52.001],
    ]);
  });
});

describe('projekt GP Rybnika', () => {
  it('mierzy modele w metrach, także te ze ściśniętymi liczbami', () => {
    const model = (n: string): string => readFileSync(`${dysk.folder('rybnik')}/modele/${n}.glb`).toString('base64');
    // bazylika ma wieże 95 m, a ścieśniony zapis GLB trzyma wysokość jako liczby całkowite
    expect(wysokoscGlb(model('bazylika'))).toBeGreaterThan(80);
    expect(wysokoscGlb(model('bazylika'))).toBeLessThan(110);
  });

  it('główny wariant buduje się z samych plików projektu i nie ma błędów', async () => {
    const p = dysk.projekt('rybnik');
    const { tor, uwagi } = zbudujISprawdz(p, p.glowny, podklad(p, await dysk.dane('rybnik')));
    expect(uwagi.filter((v) => v.poziom === 'blad')).toEqual([]);
    expect(tor!.zTerenu).toBe(true);
    expect(tor!.aleja).not.toBeNull();
    expect(tor!.track.length).toBeGreaterThan(5000);
  }, 60_000);
});

describe('projekt GP Poznania', () => {
  it('stadion daleko od toru jest miejscem do zwiedzania i nie odsuwa kamery wyścigu', async () => {
    const p = dysk.projekt('poznan-centrum');
    const po = podklad(p, await dysk.dane('poznan-centrum'));
    const modele = dysk.modele('poznan-centrum');
    const g = zbudujTor(p, p.glowny, po);
    const paczka = zrobPaczke(g, p.warianty[p.glowny]!, po, modele);
    const stadion = paczka.swiat.miejsca!.find((m) => m.daleko)!;
    const odToru = Math.min(...Array.from(g.track.x, (x, i) => Math.hypot(x - stadion.x, g.track.z[i]! - stadion.z)));
    expect(odToru).toBeGreaterThan(3500);
    expect(paczka.scena.sights!.some((q) => Math.hypot(q.x - stadion.x, q.z - stadion.z) < 500)).toBe(false);
    // stadion ma 56 m wysokości, a model i jego okolica leżą dokładnie w tym miejscu
    expect(wysokoscGlb(modele['stadion-bulgarska.glb']!)).toBeGreaterThan(50);
    const tu = paczka.swiat.modele.filter((m) => m.plik.startsWith('stadion'));
    expect(tu.map((m) => Math.round(Math.hypot(m.x - stadion.x, m.z - stadion.z)))).toEqual([0, 0]);
  }, 60_000);
});

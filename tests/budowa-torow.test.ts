/**
 * Wspólna droga dodawania torów (docs/NOWY-TOR.md): zbudowane tory przechodzą kontrolę, a kontrola naprawdę łapie błędy,
 * które łatwo popełnić, między innymi stary tor wiszący nad zakrętem. Zmyślony tor z folderu tory/przyklad nie jest w grze.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { houseWalls } from '../src/render/scene/city/houses.js';
import { mastGap } from '../src/render/scene/mood.ts';
import { getTrack, TRACKS } from '../src/sim/track.ts';
import {
  checkScene,
  checkSources,
  checkTrack,
  readTrack,
  trackFolders,
  type TrackFiles,
} from '../tools/tory/sprawdz.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const example = await readTrack(root, 'przyklad');
/** Kopia przykładu ze zmienionymi danymi. */
const broken = (change: (t: TrackFiles) => void): TrackFiles => {
  const copy = structuredClone(example) as TrackFiles;
  change(copy);
  return copy;
};
const heights = (data: TrackFiles['data']): Int16Array => {
  const raw = Buffer.from(data.y[1], 'base64');
  return new Int16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length));
};

describe('Budowanie torów z danych', () => {
  it.each(trackFolders(root))('tor %s przechodzi kontrolę', async (id) => {
    expect(await checkTrack(root, id)).toEqual([]);
  });

  it('przykład ma wzniesienie, wiadukt, zjazd pod tor i zamkniętą pętlę, a w grze go nie ma', () => {
    const { data, report } = example;
    expect(report!.wysokosci.roznica_wysokosci_m).toBeGreaterThan(8);
    expect(data.oval[0].up).toBeGreaterThan(5);
    expect(data.dip.length).toBe(2);
    expect(data.walk.length).toBe(1);
    expect(report!.wysokosci.na_mecie.skok_wysokosci_m).toBeLessThan(0.02);
    expect(TRACKS.map((t) => t.id)).not.toContain('przyklad');
  });

  it('ręczne poprawki przeżywają ponowne budowanie, bo leżą poza zbudowanym plikiem', () => {
    const { fixes, report } = example;
    for (const { id } of [...fixes.usun!, ...fixes.zmien!, ...fixes.dodaj!])
      expect(report!.zmiany_wobec_mapy.map((z: { obiekt: string }) => z.obiekt)).toContain(id);
  });
});

describe('Kontrola łapie', () => {
  const found = (change: (t: TrackFiles) => void): string => checkScene(broken(change)).join('\n');

  it('stary tor urwany nad jezdnią', () => {
    // zostaje kawałek od początku do środka jezdni
    const cut = found(({ data }) => {
      const { p } = data.oval[0];
      const middle = p.findIndex((_: number, i: number) => i % 2 === 1 && p[i] > -1520);
      data.oval[0].p = p.slice(0, middle + 1);
    });
    expect(cut).toMatch(/\[wisi\].*(nad ziemią|nad torem|na poboczu)/);
  });

  it('wiadukt za nisko nad jezdnią', () => {
    expect(found(({ data }) => (data.oval[0].up = 3))).toMatch(/\[prześwit\]/);
  });

  it('stary tor położony w poprzek jezdni zamiast wiaduktu', () => {
    expect(found(({ data }) => (data.oval[0].up = 0))).toMatch(/\[kolizja\].*nie jest wiaduktem/);
  });

  it('trybunę przysuniętą na pobocze i kładkę bez podpór', () => {
    // pierwszy punkt obrysu jest położeniem, dalsze to przyrosty, więc wystarczy przesunąć jeden
    expect(found(({ data }) => (data.st[0][1][1] += 200))).toMatch(/\[kolizja\].*trybuna-glowna stoi/);
    expect(found(({ data }) => (data.walk[0][1] = 80))).toMatch(/\[wisi\].*kładka/);
  });

  it('uskok wysokości, także na linii startu', () => {
    const jump = found(({ data }) => {
      const steps = heights(data);
      steps[steps.length - 1]! += 60;
      data.y[1] = Buffer.from(steps.buffer).toString('base64');
    });
    expect(jump).toMatch(/\[wysokość\]/);
  });

  it('źródło bez licencji, poprawkę bez powodu i plik zmieniony ręcznie', () => {
    const list = checkSources(
      broken((t) => {
        delete t.sources['woda.geojson']!.licencja;
        t.fixes.usun!.push({ id: 'nie-ma-takiego' });
        t.report!.plik.sha256 = 'inna';
      }),
    ).join('\n');
    expect(list).toMatch(/woda\.geojson.*licencja/);
    expect(list).toMatch(/bez podanego powodu/);
    expect(list).toMatch(/nie ma na mapie: nie-ma-takiego/);
    expect(list).toMatch(/zmienił go ręcznie/);
  });
});

describe('Dane torów w grze', () => {
  it('wczytują się dopiero z torem: na starcie jest tylko mały plik ze ścianami domów', () => {
    const world = readFileSync(`${root}src/render/scene/city/world.js`, 'utf8');
    expect(world).not.toMatch(/^import .*(monza|monaco|spielberg)\.data\.js/m);
    expect(houseWalls('monaco').length).toBeGreaterThan(300);
    expect(houseWalls('monza')).toEqual([]);
  });

  it('nocą na okrążeniu mieści się pełna liczba masztów, więc światło nie urywa się na linii mety', () => {
    for (const { id } of TRACKS) {
      const { length } = getTrack(id);
      const gap = mastGap(length);
      expect(length / gap, id).toBeCloseTo(Math.round(length / gap), 9);
      expect(Math.abs(gap - 52), id).toBeLessThan(1);
    }
    // jezdnia i maszty biorą odstęp z tego samego miejsca
    const world = readFileSync(`${root}src/render/scene/city/world.js`, 'utf8');
    expect(world).toContain('fract(s/uMast)');
    expect(world).toContain('stepM = U.uMast.value');
  });
});

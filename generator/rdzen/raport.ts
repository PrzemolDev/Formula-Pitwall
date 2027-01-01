/** Raport z toru po polsku: pomiary, zakręty, pochodzenie danych, zmiany wobec miasta i uwagi. */
import { halfAt } from '../../src/sim/track.ts';
import { WERSJA_FORMATU, WERSJA_GENERATORA, type Projekt } from './format.ts';
import type { Uwaga } from './sprawdz.ts';
import type { GotowyTor, Podklad } from './tor.ts';
import { ulice } from './trasa.ts';

const l = (v: number, po = 0): string => v.toFixed(po).replace('.', ',');
export const czasOkrazenia = (s: number): string =>
  `${Math.floor(s / 60)}:${l(Math.round((s % 60) * 10) / 10, 1).padStart(4, '0')}`;

export interface Pomiary {
  readonly dlugosc: number;
  readonly najwezej: readonly [metry: number, gdzie: number];
  readonly najszerzej: number;
  readonly roznica: number;
  readonly nachylenie: number;
  readonly odchylenie: number;
  readonly srednioOdchylenie: number;
  readonly najszybciej: number;
  readonly najciasniej: number;
  readonly surowa: number;
}
export function pomiary(g: GotowyTor): Pomiary {
  const { track: t } = g;
  let [waskie, gdzie, szerokie] = [Infinity, 0, 0];
  for (let i = 0; i < t.n; i++) {
    const w = 2 * halfAt(t, i * t.ds);
    if (w < waskie) [waskie, gdzie] = [w, i * t.ds];
    szerokie = Math.max(szerokie, w);
  }
  const H = g.wysokosci;
  const spad = H.map((h, i) => Math.abs(H[(i + 8) % H.length]! - h) / 100 / (8 * t.ds));
  return {
    ...{ dlugosc: t.length, najwezej: [waskie, gdzie] as const, najszerzej: szerokie, surowa: g.trasa.dlugosc },
    roznica: (Math.max(...H) - Math.min(...H)) / 100,
    nachylenie: Math.max(...spad) * 100,
    odchylenie: Math.max(...g.odchylenie),
    srednioOdchylenie: g.odchylenie.reduce((a, b) => a + b, 0) / g.odchylenie.length,
    najszybciej: Math.max(...g.jazda.predkosc) * 3.6,
    najciasniej: Math.min(...g.weekend.zakrety.map((z) => z.promien)),
  };
}

export function raport(
  pr: Projekt,
  po: Podklad,
  tory: ReadonlyArray<{ readonly klucz: string; readonly tor: GotowyTor; readonly uwagi: readonly Uwaga[] }>,
): string {
  const out: string[] = [
    `# ${pr.nazwa}: raport z generatora`,
    '',
    `Miejsce: ${pr.miejsce || 'nie podano'}. Format projektu ${WERSJA_FORMATU}, generator ${WERSJA_GENERATORA}. Raport powstaje z zapisanego projektu, więc ten sam zapis daje zawsze ten sam wynik.`,
    '',
    '## Porównanie wariantów',
    '',
    `| | ${tory.map((t) => `${t.klucz}${t.klucz === pr.glowny ? ' (główny)' : ''}`).join(' | ')} |`,
    `|---|${tory.map(() => '---').join('|')}|`,
  ];
  const P = tory.map(({ tor }) => pomiary(tor));
  const wiersz = (co: string, f: (i: number) => string): void =>
    void out.push(`| ${co} | ${tory.map((_, i) => f(i)).join(' | ')} |`);
  wiersz('Długość po osi', (i) => `${l(P[i]!.dlugosc)} m`);
  wiersz('Surowy ślad po ulicach', (i) => `${l(P[i]!.surowa)} m`);
  wiersz('Okrążenie jednego auta', (i) => czasOkrazenia(tory[i]!.tor.weekend.okrazenie));
  wiersz('Najwyższa prędkość', (i) => `${l(P[i]!.najszybciej)} km/h`);
  wiersz('Zakręty', (i) => String(tory[i]!.tor.weekend.zakrety.length));
  wiersz('Najciaśniejszy łuk osi', (i) => `${l(P[i]!.najciasniej, 1)} m`);
  wiersz('Najwężej', (i) => `${l(P[i]!.najwezej[0], 1)} m (${l(P[i]!.najwezej[1])} m toru)`);
  wiersz('Różnica wysokości', (i) =>
    tory[i]!.tor.zTerenu ? `${l(P[i]!.roznica, 1)} m` : 'brak danych, profil płaski',
  );
  wiersz('Największe nachylenie', (i) => (tory[i]!.tor.zTerenu ? `${l(P[i]!.nachylenie, 1)}%` : '-'));
  wiersz(
    'Odejście od osi ulic: średnio i najwięcej',
    (i) => `${l(P[i]!.srednioOdchylenie, 1)} m, ${l(P[i]!.odchylenie, 1)} m`,
  );
  wiersz('Strefy DRS', (i) => String(tory[i]!.tor.weekend.drs.length));
  wiersz('Okrążenia Grand Prix', (i) => String(tory[i]!.tor.weekend.okrazenia));
  wiersz('Postój w boksach', (i) => (tory[i]!.tor.pit ? `około ${l(tory[i]!.tor.info.stop)} s` : 'brak boksów'));
  wiersz('Budynki usunięte w grze', (i) => String(tory[i]!.tor.usuniete.length));
  wiersz('Błędy i ostrzeżenia', (i) =>
    ['blad', 'ostrzezenie'].map((p) => tory[i]!.uwagi.filter((u) => u.poziom === p).length).join(' i '),
  );

  for (const { klucz, tor, uwagi } of tory) {
    const w = pr.warianty[klucz]!;
    out.push('', `## Wariant ${klucz}: ${w.nazwa}`, '', w.opis || 'Bez opisu.', '');
    out.push(
      `Przebieg: ${ulice(tor.trasa)
        .filter((u) => u.do - u.od > 15)
        .map((u) => u.nazwa)
        .join(' → ')}.`,
      '',
    );
    out.push('| Zakręt | Strona | Metr toru | Promień | Kąt |', '|---|---|---|---|---|');
    for (const [i, z] of tor.weekend.zakrety.entries())
      out.push(
        `| ${i + 1}. ${z.nazwa} | ${z.strona === 'L' ? 'lewo' : 'prawo'} | ${l(z.s)} | ${l(z.promien, 1)} m | ${l((z.kat * 180) / Math.PI)}° |`,
      );
    out.push('', `Sektory kończą się na ${tor.weekend.sektory.map((s) => `${l(s)} m`).join(' i ')}.`);
    for (const d of tor.weekend.drs)
      out.push(`Strefa DRS „${d.name}”: pomiar odstępu na ${d.detection[1]} m, otwarcie na ${d.activation[1]} m.`);
    const grupa = (poziom: Uwaga['poziom'], tytul: string): void => {
      const u = uwagi.filter((v) => v.poziom === poziom);
      if (u.length)
        out.push('', `### ${tytul}`, '', ...u.map((v) => `- ${v.tekst}${v.s === null ? '' : ` (${l(v.s)} m toru)`}`));
    };
    grupa('blad', 'Błędy');
    grupa('ostrzezenie', 'Ostrzeżenia');
    grupa('info', 'Zmiany wobec miasta');
    if (w.uwagi.length) out.push('', '### Uwagi autora', '', ...w.uwagi.map((u) => `- ${u}`));
  }

  out.push(
    '',
    '## Skąd są dane',
    '',
    '| Warstwa | Źródło | Stan | Pobrano | Licencja | Dokładność | Pewność |',
    '|---|---|---|---|---|---|---|',
  );
  for (const w of po.mapa.warstwy)
    out.push(
      `| ${w.nazwa} | ${w.zrodlo} | ${w.stan || '-'} | ${w.pobrano || '-'} | ${w.licencja} | ${w.dokladnosc} | ${w.pewnosc} |`,
    );
  if (po.teren)
    out.push(
      `| wysokość terenu | ${po.teren.zrodlo} | ${po.teren.stan || '-'} | ${po.teren.pobrano || '-'} | ${po.teren.licencja} | siatka co ${l(po.teren.krok, 1)} m | potwierdzone |`,
    );
  else out.push('', 'Projekt nie ma danych o wysokości terenu. **Profil jest płaski i tymczasowy.**');
  out.push(
    '',
    `Punkt odniesienia układu metrowego: ${pr.odniesienie[1]}, ${pr.odniesienie[0]} (szerokość, długość geograficzna). Metry liczy poprzeczny Mercator z południkiem osiowym w tym punkcie, na elipsoidzie GRS80. Do 5 km od niego błąd skali jest mniejszy niż 1 mm na kilometr.`,
    '',
    'Autorskie, a nie zmierzone, są: szerokość toru wyścigowego, bandy, boksy, trybuny, sektory, strefy DRS oraz okna i elewacje zwykłych domów.',
    '',
  );
  return out.join('\n');
}

/**
 * Zgłoszenie błędu z gry (F8): odtwarza wyścig do chwili zgłoszenia, sprawdza, czy każda zapamiętana chwila wyszła tak
 * samo jak u gracza, i zbiera decyzje kierowców z ostatnich sekund.
 */
import type { Moment } from '../../src/app/bug-report.ts';
import { MODEL_VERSION } from '../../src/sim/params.ts';
import { NOTEBOOK, type Decision } from '../../src/sim/battle/skills.ts';
import { Race } from '../../src/sim/race.ts';
import { configMark, stateHash, type Recording } from '../../src/sim/replay.ts';
import { PLAYER_ID } from '../../src/sim/setup.ts';
import { GameWindow } from './picture.ts';
import type { Problem } from './race.ts';
import type { Report } from './report.ts';
import { unzip } from './zip.ts';

/** Zdjęcia: tyle sekund przed zgłoszeniem. */
const BEFORE = [10, 5, 2, 0];
const DECISIONS = 20;

interface Facts {
  readonly gra?: string;
  readonly bledy?: readonly string[];
  readonly mojBolid?: string;
  readonly kamera?: { readonly na: string };
}
export interface Replayed {
  readonly race: Race;
  readonly problems: readonly Problem[];
  readonly decisions: readonly Decision[];
}
/** Odtwarza wyścig i podaje pierwszą chwilę, w której coś poszło inaczej niż u gracza. */
export function rerun(rec: Recording, history: readonly Moment[]): Replayed {
  const race = new Race(rec.config);
  for (const c of rec.commands) race.submit(c);
  const decisions: Decision[] = [];
  const problems: Problem[] = [];
  const wrong = (rule: string, expected: string, actual: string): void =>
    void problems.push({ rule, step: race.step, time: race.time, driverId: null, expected, actual });
  const marks = new Map(history.map((m) => [m.krok, m.skrot]));
  const before = NOTEBOOK.write;
  NOTEBOOK.write = (d) => void decisions.push(d);
  try {
    while (race.step < rec.step && !race.over) {
      race.advance();
      const mark = marks.get(race.step);
      if (mark && mark !== stateHash(race, false) && !problems.length)
        wrong('ten sam przebieg co u gracza, pierwsza różnica', mark, stateHash(race, false));
    }
  } finally {
    NOTEBOOK.write = before;
  }
  if (stateHash(race) !== rec.hash) wrong('ten sam stan w chwili zgłoszenia', rec.hash, stateHash(race));
  return { race, problems, decisions: decisions.filter((d) => d.time > race.time - DECISIONS) };
}

export async function bugReport(
  report: Report,
  file: Buffer,
  { again, photos }: { readonly again: string; readonly photos: boolean },
): Promise<void> {
  const from = performance.now();
  const files = unzip(file);
  const text = (name: string): string | null => files.get(name)?.toString('utf8') ?? null;
  const facts = JSON.parse(text('raport.json') ?? '{}') as Facts;
  report.notes.push(`Opis gracza: ${text('opis.txt')?.trim() ?? 'brak'}`, `Gra: ${facts.gra ?? 'nieznana wersja'}`);
  for (const e of facts.bledy ?? []) report.notes.push(`Komunikat w grze: ${e.split('\n')[0]}`);
  const names = ['opis.txt', 'raport.json', 'obraz.png']
    .filter((n) => files.has(n))
    .map((n) => report.write(`zgloszenie-${n}`, files.get(n)!));
  const base = { id: 'odtworzenie zgłoszenia', kind: 'zgodność', required: true, again } as const;
  const seconds = (): number => (performance.now() - from) / 1000;
  const saved = text('wyscig.json');
  if (!saved) {
    const note = 'zgłoszenie spoza wyścigu: jest obraz i raport, a nie ma czego odtwarzać';
    return void report.add({
      ...base,
      required: false,
      status: 'SKIP',
      seconds: seconds(),
      note,
      problems: [],
      files: names,
    });
  }
  const { recording: rec } = JSON.parse(saved) as { recording: Recording };
  if (rec.model !== MODEL_VERSION || rec.configMark !== configMark(rec.config)) {
    const note =
      rec.model !== MODEL_VERSION
        ? `Zgłoszenie jest z wersji ${rec.model} modelu jazdy, a te źródła mają ${MODEL_VERSION}. Użyj źródeł tej wersji gry: ${facts.gra}`
        : 'Zapis wyścigu w zgłoszeniu jest uszkodzony.';
    return void report.add({ ...base, status: 'ERROR', seconds: seconds(), note, problems: [], files: names });
  }
  const history = JSON.parse(text('historia.json') ?? '[]') as Moment[];
  const { race, problems, decisions } = rerun(rec, history);
  names.push(report.write('decyzje.json', JSON.stringify(decisions, null, 1)));
  report.add({
    ...{ ...base, status: problems.length ? 'FAIL' : 'PASS', seconds: seconds(), problems, files: names },
    data: { auta: race.cars },
    note: `krok ${race.step}, ${race.time.toFixed(1)} s wyścigu, ${history.length} zapamiętanych chwil ${problems.length ? 'nie zgadza się w całości' : 'zgodnych'}`,
  });
  if (photos) await pictures(report, rec, facts, again);
}

async function pictures(report: Report, rec: Recording, facts: Facts, again: string): Promise<void> {
  const from = performance.now();
  const files: string[] = [];
  const game = await GameWindow.open();
  try {
    const me = facts.mojBolid ?? PLAYER_ID;
    await game.replay(rec, me, facts.kamera?.na ?? me);
    for (const before of BEFORE) {
      const step = rec.step - before * 60;
      if (step < 1) continue;
      await game.advance({ step }, 0.6, 15);
      files.push(report.write(`przed-${before}-s.png`, await game.view()));
    }
    const { step, hash } = await game.recording();
    const same = step === rec.step && hash === rec.hash;
    report.add({
      ...{ id: 'zdjęcia sprzed zgłoszenia', kind: 'obraz', required: true, again, files },
      ...{ status: same ? 'PASS' : 'FAIL', seconds: (performance.now() - from) / 1000 },
      note: `${files.length} zdjęć, renderer ${game.graphics.kind}`,
      problems: same
        ? []
        : [
            {
              ...{ rule: 'ten sam stan w grze z obrazem', step, time: step / 60, driverId: null },
              ...{ expected: `${rec.hash} w kroku ${rec.step}`, actual: `${hash} w kroku ${step}` },
            },
          ],
    });
  } finally {
    await game.close();
  }
}

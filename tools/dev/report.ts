/**
 * Raport uruchomienia: jeden folder z raport.md dla człowieka i raport.json dla programu. Zapisuje się po każdym
 * przypadku, więc po awarii zostaje wszystko, co zdążyło się policzyć.
 */
import { appendFileSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import { codeId, machine, ROOT, type CodeId, type Machine } from './env.ts';
import type { Problem, RaceResult, Status } from './race.ts';

export interface Case {
  readonly id: string;
  readonly kind: 'wyścig' | 'seria' | 'testy kodu' | 'przeglądarka' | 'sieć' | 'obraz' | 'menu' | 'zgodność' | 'typy';
  readonly status: Status;
  /** Bez wymaganego przypadku zestaw jest niepełny. */
  readonly required: boolean;
  readonly seconds: number;
  readonly note: string;
  readonly problems: readonly Problem[];
  /** Gotowa komenda, która powtarza dokładnie ten przypadek. */
  readonly again: string;
  readonly data?: unknown;
  readonly files?: readonly string[];
}

export type Verdict = 'PASS' | 'FAIL' | 'ERROR' | 'NIEPEŁNY' | 'W TOKU';
export const EXIT: Readonly<Record<Verdict, number>> = { PASS: 0, FAIL: 1, ERROR: 2, NIEPEŁNY: 3, 'W TOKU': 2 };

export interface ReportData {
  readonly format: 1;
  readonly id: string;
  readonly set: string;
  readonly command: string;
  readonly started: string;
  readonly seconds: number;
  readonly verdict: Verdict;
  readonly code: CodeId;
  readonly machine: Machine;
  readonly graphics: unknown;
  readonly notes: readonly string[];
  readonly cases: readonly Case[];
}

/** Ścieżki z nazwą użytkownika nie trafiają do raportu. */
const clean = (text: string): string =>
  text
    .split(JSON.stringify(ROOT).slice(1, -1))
    .join('.')
    .split(ROOT)
    .join('.')
    .replace(/([A-Za-z]:[\\/]+Users[\\/]+|\/home\/|\/Users\/)[^\\/"\s]+/g, '$1…');

const cell = (text: string): string => text.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
const secs = (s: number): string => `${s.toFixed(1).replace('.', ',')} s`;

export class Report {
  readonly id: string;
  readonly dir: string;
  readonly cases: Case[] = [];
  readonly notes: string[] = [];
  graphics: unknown = null;
  private readonly set: string;
  private readonly from = Date.now();
  private readonly code = codeId();
  private readonly machine = machine();
  private readonly command: string;
  private savedAt = 0;

  constructor(set: string, base: string, command: string) {
    const now = new Date();
    // nazwa folderu według zegara tego komputera, żeby człowiek trafił na swój przebieg
    const stamp = new Date(now.getTime() - now.getTimezoneOffset() * 60_000)
      .toISOString()
      .slice(0, 19)
      .replace(/[-:]/g, '')
      .replace('T', '-');
    this.set = set;
    this.command = command;
    this.id = `${stamp}-${set}-${randomBytes(2).toString('hex')}`;
    this.dir = join(base, this.id);
    mkdirSync(this.dir, { recursive: true });
    this.save('W TOKU');
  }

  log(text: string): void {
    console.log(text);
    appendFileSync(
      join(this.dir, 'przebieg.txt'),
      `${((Date.now() - this.from) / 1000).toFixed(1)} s  ${clean(text)}\n`,
    );
  }

  /** Po Ctrl+C urwana próba jest niedokończona, a nie zepsuta. */
  interrupted = false;

  add(added: Case): Case {
    const c =
      this.interrupted && added.status === 'ERROR'
        ? { ...added, status: 'SKIP' as const, required: true, note: 'Próba urwana przerwaniem.' }
        : added;
    this.cases.push(c);
    const mark = { PASS: 'OK   ', FAIL: 'BŁĄD ', ERROR: 'AWARIA', SKIP: 'POMINIĘTE' }[c.status];
    this.log(`${mark} ${c.id} (${secs(c.seconds)})${c.note ? ` | ${c.note}` : ''}`);
    for (const p of c.problems.slice(0, 3))
      this.log(
        `      ${p.rule}${p.driverId ? ` [${p.driverId}]` : ''}, krok ${p.step}: jest ${p.actual}, ma być ${p.expected}`,
      );
    // pełny zapis najwyżej co sekundę, bo seria potrafi mieć setki przypadków
    if (Date.now() - this.savedAt > 1000) this.save('W TOKU');
    return c;
  }

  /** Przypadek z wyścigu. Zapis przebiegu zostaje, gdy coś się nie zgadza albo gdy ktoś o niego prosi. */
  addRace(r: RaceResult, again: string, { required = true, keep = false, prefix = '' } = {}): Case {
    const id = `${prefix}${r.scenario} #${r.seed}`;
    const files: string[] = [];
    if (r.recording && (keep || r.status !== 'PASS')) {
      const name = `${r.scenario}-${r.seed}.zapis.json`;
      this.write(name, JSON.stringify({ recording: r.recording, problems: r.problems, history: r.history }, null, 1));
      files.push(name);
    }
    const { recording: _, history: _h, marks, ...data } = r;
    const speed = r.wallMs ? `${Math.round((r.raceTime * 1000) / r.wallMs)}× szybciej niż na żywo` : '';
    return this.add({
      ...{ id, kind: 'wyścig', status: r.status, required, seconds: r.wallMs / 1000, note: r.note || speed },
      ...{ problems: r.problems, again, data: { ...data, marks: marks.slice(-3) }, files },
    });
  }

  write(name: string, data: string | Buffer): string {
    writeFileSync(join(this.dir, name), typeof data === 'string' ? clean(data) : data);
    return name;
  }

  verdict(): Verdict {
    const has = (s: Status): boolean => this.cases.some((c) => c.status === s);
    if (!this.cases.length || has('ERROR')) return 'ERROR';
    if (has('FAIL')) return 'FAIL';
    return this.cases.some((c) => c.required && c.status === 'SKIP') ? 'NIEPEŁNY' : 'PASS';
  }

  data(verdict: Verdict): ReportData {
    return {
      ...{ format: 1, id: this.id, set: this.set, command: this.command, started: new Date(this.from).toISOString() },
      ...{ seconds: +((Date.now() - this.from) / 1000).toFixed(1), verdict, code: this.code, machine: this.machine },
      ...{ graphics: this.graphics, notes: this.notes, cases: this.cases },
    };
  }

  private save(verdict: Verdict): void {
    this.savedAt = Date.now();
    const data = this.data(verdict);
    this.write('raport.json', JSON.stringify(data, null, 1));
    this.write('raport.md', markdown(data));
  }

  finish(): number {
    const verdict = this.verdict();
    this.save(verdict);
    const count = (s: Status): number => this.cases.filter((c) => c.status === s).length;
    this.log(
      `\nWYNIK: ${verdict} | dobrze ${count('PASS')}, błędy ${count('FAIL')}, awarie ${count('ERROR')}, pominięte ${count('SKIP')} | ${secs((Date.now() - this.from) / 1000)}`,
    );
    this.log(`Raport: ${join(this.dir, 'raport.md')}`);
    return EXIT[verdict];
  }
}

export function markdown(d: ReportData): string {
  const { code, machine: m } = d;
  const count = (s: Status): number => d.cases.filter((c) => c.status === s).length;
  const bad = d.cases.filter((c) => c.status === 'FAIL' || c.status === 'ERROR');
  const skipped = d.cases.filter((c) => c.status === 'SKIP');
  // długa seria: w tabeli same nieudane, a dobre jako suma
  const shown = d.cases.length > 60 ? d.cases.filter((c) => c.status !== 'PASS' || c.kind !== 'wyścig') : d.cases;
  return [
    `# ${d.verdict}: ${d.set}`,
    '',
    `Dobrze ${count('PASS')}, błędy ${count('FAIL')}, awarie ${count('ERROR')}, pominięte ${count('SKIP')}. Czas ${secs(d.seconds)}.`,
    ...(d.verdict === 'NIEPEŁNY'
      ? ['', 'Wymagana próba nie została wykonana, więc ten wynik nie potwierdza całości.']
      : []),
    ...(d.verdict === 'W TOKU'
      ? ['', 'Uruchomienie nie doszło do końca albo jeszcze trwa. Poniżej jest to, co już policzono.']
      : []),
    ...d.notes.flatMap((n) => ['', n]),
    ...(bad.length ? ['', '## Co się nie zgadza', ''] : []),
    ...bad.flatMap((c) => [
      `### ${c.id}: ${c.status}`,
      '',
      ...(c.note ? [c.note, ''] : []),
      ...c.problems
        .slice(0, 10)
        .map(
          (p) =>
            `- **${p.rule}**${p.driverId ? `, auto ${p.driverId}` : ''}: krok ${p.step}, ${secs(p.time)} wyścigu. Jest ${p.actual}, ma być ${p.expected}.`,
        ),
      '',
      'Powtórzenie:',
      '',
      '```',
      c.again,
      '```',
      '',
      ...(c.files?.length ? [`Pliki: ${c.files.join(', ')}`, ''] : []),
    ]),
    ...(skipped.length ? ['', '## Niesprawdzone', ''] : []),
    ...skipped.map((c) => `- ${c.id}: ${c.note}${c.required ? '' : ' (nieobowiązkowe w tym zestawie)'}`),
    '',
    '## Wszystkie próby',
    '',
    '| Próba | Rodzaj | Wynik | Czas | Uwagi |',
    '| --- | --- | --- | --- | --- |',
    ...shown.map((c) => `| ${cell(c.id)} | ${c.kind} | ${c.status} | ${secs(c.seconds)} | ${cell(c.note)} |`),
    ...(shown.length < d.cases.length ? ['', `Pozostałe ${d.cases.length - shown.length} wyścigów: PASS.`] : []),
    '',
    '## Wersja i komputer',
    '',
    `- Gra ${code.version}, model jazdy ${code.model}, protokół ${code.protocol}, odcisk kodu \`${code.build}\``,
    `- Git: ${code.git ? `\`${code.git.commit.slice(0, 12)}\`, zmienione pliki: ${code.git.changed.length}` : 'brak repozytorium'}`,
    `- ${m.place}: ${m.system}, ${m.cpu}, wątki ${m.threads}, pamięć ${m.memoryGB} GB (wolne ${m.freeGB} GB), Node ${m.node}`,
    `- Grafika: ${d.graphics ? cell(JSON.stringify(d.graphics)) : 'nieużywana w tym zestawie'}`,
    `- Uruchomienie: \`${d.id}\`, ${d.started}`,
    '',
    '```',
    d.command,
    '```',
    '',
  ].join('\n');
}

/** Zostawia najnowsze raporty. Nieudane trzyma dłużej niż udane. Rusza tylko foldery o nazwach z tego narzędzia. */
export function prune(base: string, verdictOf: (dir: string) => string, good = 20, bad = 60): string[] {
  const mine = readdirSync(base)
    .filter((f) => /^\d{8}-\d{6}-[a-z0-9-]+-[0-9a-f]{4}$/.test(f) && statSync(join(base, f)).isDirectory())
    .sort()
    .reverse();
  const kept = { good: 0, bad: 0 };
  return mine.filter((f) => {
    const kind = verdictOf(join(base, f)) === 'PASS' ? 'good' : 'bad';
    if (++kept[kind] <= (kind === 'good' ? good : bad)) return false;
    rmSync(join(base, f), { recursive: true });
    return true;
  });
}

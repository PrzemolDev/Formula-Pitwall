/** Zapis i odtworzenie wyścigu: ta sama konfiguracja i te same polecenia dają bit w bit ten sam stan. */
import { rulesetName } from '../rules/fia2025.ts';
import { textMark } from './mark.ts';
import { knownModel, MODEL_VERSION } from './params.ts';
import { Race } from './race.ts';
import type { Command, RaceConfig } from './types.ts';

export interface Recording {
  /** Wersja modelu jazdy, na której powstał zapis. */
  readonly model: number;
  /** Pakiet przepisów i jego wersja. */
  readonly rules: string;
  readonly config: RaceConfig;
  /** Skrót konfiguracji: wykrywa zmieniony zapis, zanim różnica wyjdzie na torze. */
  readonly configMark: string;
  /** Polecenia wykonane, a po nich te, które czekają na swój krok. */
  readonly commands: readonly Command[];
  readonly step: number;
  readonly hash: string;
}

/**
 * Skrót stanu wyścigu (FNV-1a po bitach liczb): stan aut i dane, od których zależy dalszy przebieg.
 * Inny skrót oznacza na pewno inny stan. Taki sam ma 32 bity, więc jest bardzo mocną wskazówką, a nie dowodem.
 *
 * withPending: czy liczyć polecenia, które dopiero zadziałają. W sieci nie wolno: przeglądarka jest chwilę za serwerem,
 * więc w tym samym kroku zna już polecenia, których serwer wtedy jeszcze nie miał.
 */
export function stateHash(race: Race, withPending = true): string {
  let h = 0x811c9dc5;
  const view = new DataView(new ArrayBuffer(8));
  const add = (v: number): void => {
    view.setFloat64(0, v);
    for (let i = 0; i < 8; i++) h = Math.imul(h ^ view.getUint8(i), 0x01000193) >>> 0;
  };
  add(race.step);
  for (const c of race.cars) {
    add(c.distance);
    add(c.lateral);
    add(c.speed);
    add(c.acceleration);
    add(['save', 'normal', 'attack'].indexOf(c.tempo));
    add(c.lap);
    c.lapTimes.forEach(add);
    c.sectors.forEach(add);
    add(c.finishTime ?? -1);
    add(c.finishPlace);
    add(c.lapStart);
    add(c.held ? 1 : 0);
    add(c.guarding ? 1 : 0);
    add(c.heldAt);
    add(c.pit ? c.pit.u : -1);
    add(c.pits.length);
  }
  for (const v of race.internals(withPending)) add(v);
  return h.toString(16).padStart(8, '0');
}

export const record = (race: Race): Recording => ({
  configMark: configMark(race.config),
  model: MODEL_VERSION,
  rules: rulesetName,
  config: race.config,
  commands: [...race.log, ...race.waiting],
  step: race.step,
  hash: stateHash(race),
});

/** Skrót konfiguracji niezależny od kolejności pól w obiektach. */
export function configMark(config: RaceConfig): string {
  const ordered = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(ordered)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v)
              .sort(([a], [b]) => (a < b ? -1 : 1))
              .map(([k, x]) => [k, ordered(x)]),
          )
        : v;
  return textMark(JSON.stringify(ordered(config)))
    .toString(16)
    .padStart(8, '0');
}

/** Najdłuższy zapis, jaki odtwarzamy: 12 godzin wyścigu. Większa liczba oznacza uszkodzony plik. */
const LONGEST = 60 * 60 * 60 * 12;

/** Dlaczego tego zapisu nie da się wiernie odtworzyć w tej wersji gry, albo null, gdy się da. */
export function refusal(rec: Recording): string | null {
  if (!knownModel(rec.model))
    return `Zapis pochodzi z wersji ${rec.model} modelu jazdy, a gra ma wersję ${MODEL_VERSION}.`;
  if (rec.rules !== rulesetName) return `Zapis powstał na przepisach ${rec.rules}, a gra ma przepisy ${rulesetName}.`;
  if (rec.configMark !== configMark(rec.config)) return 'Zapis jest uszkodzony: zmieniono obsadę wyścigu.';
  if (!Number.isInteger(rec.step) || rec.step < 0 || rec.step > LONGEST)
    return 'Zapis jest uszkodzony: niepoprawna liczba kroków.';
  return null;
}

export function replay(rec: Recording): Race {
  const reason = refusal(rec);
  if (reason) throw new Error(reason);
  const race = new Race(rec.config);
  for (const c of rec.commands) race.submit(c);
  while (race.step < rec.step) {
    const before = race.step;
    race.advance();
    if (race.step === before)
      throw new Error(`Zapis jest niespójny: ma ${rec.step} kroków, a wyścig skończył się po ${before}.`);
  }
  return race;
}

/** Odtwarza zapis i sprawdza, czy na tym samym kroku stan jest taki, jaki był przy zapisie. */
export function verify(rec: Recording): { readonly race: Race; readonly matches: boolean } {
  const race = replay(rec);
  return { race, matches: stateHash(race) === rec.hash };
}

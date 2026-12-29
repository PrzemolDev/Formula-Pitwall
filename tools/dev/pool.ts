/** Wyścigi liczone naraz w osobnych wątkach. Wątek, który się zawiesi albo padnie, nie zatrzymuje pozostałych. */
import { Worker, parentPort, workerData } from 'node:worker_threads';
import { runRace, type RaceResult } from './race.ts';
import type { Expectations, Scenario } from './scenario.ts';

export interface Task {
  readonly scenario: Scenario;
  readonly seed: number;
  readonly expect?: Expectations | undefined;
}

/** Część wątku: dostaje zadania po kolei. */
export function serveRaces(): void {
  if (!(workerData as { races?: boolean } | null)?.races) return;
  parentPort!.on('message', ({ scenario, seed, expect }: Task) => {
    try {
      parentPort!.postMessage(runRace(scenario, seed, expect ? { expect } : {}));
    } catch (e) {
      parentPort!.postMessage(broken({ scenario, seed }, e instanceof Error ? (e.stack ?? e.message) : String(e)));
    }
  });
}

const broken = ({ scenario, seed }: Task, note: string): RaceResult => ({
  ...{ scenario: scenario.id, version: scenario.version, seed, status: 'ERROR', note, problems: [], steps: 0 },
  ...{ raceTime: 0, wallMs: 0, hash: '', marks: [], facts: {}, table: [], recording: null, history: [] },
});

/** entry: plik, który w wątku wywołuje serveRaces. limit: sekundy na jeden wyścig. stop: przerwanie po bieżących. */
export async function runAll(
  tasks: readonly Task[],
  { entry, size, limit, done, stop }: PoolOptions,
): Promise<RaceResult[]> {
  const results: RaceResult[] = new Array(tasks.length);
  let next = 0;
  const lane = async (): Promise<void> => {
    let worker: Worker | null = null;
    // jeden komplet nasłuchów na wątek; answer to zadanie, na które wątek właśnie odpowiada
    let answer: (r: RaceResult, alive: boolean) => void = () => undefined;
    const start = (): Worker => {
      const w = new Worker(entry, { workerData: { races: true }, resourceLimits: { maxOldGenerationSizeMb: 1024 } });
      let task: Task | null = null;
      const lost = (note: string): void => {
        if (worker === w && task) answer(broken(task, note), false);
      };
      w.on('message', (r: RaceResult) => worker === w && answer(r, true));
      w.on('error', (e) => lost(`Wątek padł: ${String(e)}`));
      w.on('exit', (code) => lost(`Wątek zakończył się z kodem ${code}.`));
      give = (t) => {
        task = t;
        w.postMessage({ scenario: t.scenario, seed: t.seed, expect: t.expect });
      };
      return w;
    };
    let give: (t: Task) => void = () => undefined;
    while (next < tasks.length && !stop?.()) {
      const index = next++;
      const task = tasks[index]!;
      worker ??= start();
      const { result, alive } = await new Promise<{ result: RaceResult; alive: boolean }>((resolve) => {
        const timer = setTimeout(
          () => answer(broken(task, `Przekroczony limit ${limit} s na jeden wyścig, wątek został zatrzymany.`), false),
          limit * 1000,
        );
        answer = (result, alive) => {
          clearTimeout(timer);
          answer = () => undefined;
          resolve({ result, alive });
        };
        give(task);
      });
      if (!alive) {
        const old: Worker = worker;
        worker = null;
        await old.terminate();
      }
      results[index] = result;
      done?.(result);
    }
    await worker?.terminate();
  };
  await Promise.all(Array.from({ length: Math.min(size, tasks.length) }, lane));
  return results.filter(Boolean);
}
interface PoolOptions {
  readonly entry: URL;
  readonly size: number;
  readonly limit: number;
  readonly done?: (r: RaceResult) => void;
  readonly stop?: () => boolean;
}

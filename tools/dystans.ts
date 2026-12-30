/**
 * Opony a długość wyścigu. Dwie części:
 * zasieg: ile okrążeń wytrzymuje każda mieszanka w samotnej jeździe do kondycji zero, osobno dla każdego tempa
 *   i dystansu; zapis podaje też początek dużej straty tempa, gorsze okrążenia i błąd prognozy z ekranu gracza
 * plany: czas całego wyścigu jednego auta bez ruchu dla różnych planów postojów, z prawdziwą aleją
 * Uruchomienie: npm run dystans -- <zasieg|plany> [--tor a,b] [--okr 10,20] [--pogoda dry,rain] [--tempo normal]
 *   [--trwalosc 1.2,1.4] [--zapis plik]
 * Wyniki idą do pliku linia po linii, a powtórzone polecenie dolicza tylko brakujące próby.
 */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { availableParallelism } from 'node:os';
import { lapsAt } from '../src/sim/forecast.ts';
import { TEMPOS, TYRES, type Compound, type Tempo } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { getTrack, trackInfo, TRACKS, type Track } from '../src/sim/track.ts';

type Weather = 'dry' | 'rain';
interface RangeJob {
  readonly kind: 'zasieg';
  readonly id: string;
  readonly track: string;
  readonly weather: Weather;
  readonly compound: Compound;
  readonly tempo: Tempo;
  readonly laps: number;
  /** Trwałość opon podana ręcznie zamiast wyliczonej z dystansu: do szukania dobrej krzywej. */
  readonly wear?: number;
}
interface PlanJob {
  readonly kind: 'plany';
  readonly id: string;
  readonly track: string;
  readonly weather: Weather;
  readonly tempo: Tempo;
  readonly laps: number;
  readonly tyres: Compound;
  readonly stops: ReadonlyArray<{ readonly lap: number; readonly compound: Compound }>;
  /** Trwałość opon podana ręcznie zamiast wyliczonej z dystansu: do szukania dobrej krzywej. */
  readonly wear?: number;
}
type Job = RangeJob | PlanJob;

/** Samotna jazda na jednym komplecie do kondycji zero. Alei nie ma, więc opona nie pęka, tylko przestaje trzymać. */
function range(job: RangeJob) {
  const { track, weather, compound, tempo, laps } = job;
  const race = new Race({
    ...{ trackId: track, weather, laps: Math.max(laps, (job.wear ?? 0) * 10) * 4 + 40, seed: 1 },
    grid: [{ driverId: 'a', slot: 0, pace: 1, tempo, tyres: compound }],
  });
  // meta nie może przerwać pomiaru, więc wyścig jest dłuższy, ale opony zużywają się jak na podanym dystansie
  (race as { track: unknown }).track = job.wear
    ? worn(track, weather === 'rain', job.wear)
    : getTrack(track, weather === 'rain', laps);
  (race as { pits: unknown }).pits = null;
  const car = race.cars[0]!;
  const forecast = lapsAt(race.track, car, tempo);
  const at = (): number => car.distance / race.track.length;
  const marks: number[] = [];
  const levels = [TYRES.cliffFrom, TYRES.endFrom, 0];
  while (car.tyres.wear > 0 && !race.over) {
    race.advance();
    while (marks.length < 3 && car.tyres.wear <= levels[marks.length]!) marks.push(at());
  }
  const best = Math.min(...car.lapTimes.slice(1));
  const slow = car.lapTimes.findIndex((t, k) => k > 1 && t > best + 1);
  return {
    ...{ cliff: marks[0] ?? null, end: marks[1] ?? null, zero: marks[2] ?? null, forecast },
    /** Pierwsze okrążenie wolniejsze o ponad sekundę od najlepszego. */
    slow: slow < 0 ? null : slow + 1,
    times: car.lapTimes.map((t) => +t.toFixed(3)),
  };
}

const worn = (id: string, wet: boolean, stretch: number): Track => {
  const base = getTrack(id, wet);
  return { ...base, stretch, asphalt: { ...base.asphalt, wear: (base.asphalt.wear * base.stretch) / stretch } };
};

function planned(job: PlanJob) {
  const race = new Race({
    ...{ trackId: job.track, weather: job.weather, laps: job.laps, seed: 1, crew: 'sure' },
    grid: [
      {
        ...{ driverId: 'a', slot: 0, pace: 1, tempo: job.tempo, tyres: job.tyres, box: 3 },
        // rywal prowadzony przez grę umie zmienić zdanie, dlatego zjazdy zamawia tu polecenie, tak jak u gracza
      },
    ],
  });
  if (job.wear) (race as { track: unknown }).track = worn(job.track, job.weather === 'rain', job.wear);
  const car = race.cars[0]!;
  let least = 1;
  while (!race.over && race.phase !== 'finished') {
    const stop = job.stops[car.pits.length];
    if (stop && !car.box && !car.pit && race.phase === 'racing' && Math.max(car.lap, 1) === stop.lap)
      race.submit({ type: 'pit', step: race.step, driverId: 'a', compound: stop.compound, lap: stop.lap });
    race.advance();
    least = Math.min(least, car.tyres.wear);
  }
  return {
    time: car.finishTime,
    made: car.pits.map((p) => `${p.lap}${p.compound}`).join(' '),
    burst: race.events.some((e) => e.kind === 'burst'),
    least,
    left: car.tyres.wear,
  };
}

const run = (job: Job): object => ({ ...job, ...(job.kind === 'zasieg' ? range(job) : planned(job)) });

/** Plany bez postoju, z jednym i z dwoma: zjazdy w równych częściach i w kilku przesuniętych miejscach. */
function plans(track: string, weather: Weather, tempo: Tempo, laps: number, wear: number): PlanJob[] {
  const sets: Compound[] = weather === 'rain' ? ['W'] : ['S', 'M', 'H'];
  const jobs: PlanJob[] = [];
  // pełny dystans liczy się długo, więc ma mniej wariantów
  const long = laps > 20;
  const add = (tyres: Compound, stops: PlanJob['stops']): void => {
    if (stops.some((s, k) => s.lap < 1 || s.lap >= laps || (k > 0 && s.lap <= stops[k - 1]!.lap))) return;
    const id = [
      track,
      weather,
      tempo,
      wear ? `${laps}x${wear}` : laps,
      [tyres, ...stops.map((s) => `${s.lap}${s.compound}`)].join('-'),
    ].join('/');
    if (!jobs.some((j) => j.id === id))
      jobs.push({ kind: 'plany', id, track, weather, tempo, laps, tyres, stops, ...(wear && { wear }) });
  };
  const part = (share: number): number => Math.round(laps * share);
  for (const a of sets) {
    add(a, []);
    for (const b of sets) {
      if (weather === 'dry' && ((a === b && a !== 'M') || (long && a + b === 'HS'))) continue;
      for (const share of long ? [0.35, 0.5, 0.62] : [0.3, 0.4, 0.5, 0.6]) add(a, [{ lap: part(share), compound: b }]);
      for (const c of sets) {
        if (weather === 'dry' && !['SMH', 'MHM', 'MHH', 'SHM', 'SMM', 'SHS', 'MMS'].includes(a + b + c)) continue;
        for (const [x, y] of (
          [
            [0.33, 0.67],
            [0.22, 0.6],
            [0.28, 0.7],
          ] as const
        ).slice(0, long ? 2 : 3))
          add(a, [
            { lap: part(x), compound: b },
            { lap: part(y), compound: c },
          ]);
      }
    }
  }
  return jobs;
}

if (!isMainThread) parentPort!.on('message', (job: Job) => parentPort!.postMessage(run(job)));
else {
  void workerData;
  const [kind = 'zasieg', ...rest] = process.argv.slice(2);
  const option = (name: string, fallback: string): string[] =>
    (rest.includes(`--${name}`) ? rest[rest.indexOf(`--${name}`) + 1]! : fallback).split(',');
  const tracks = option('tor', TRACKS.map((t) => t.id).join());
  const file = option('zapis', '')[0]!;
  const jobs: Job[] = tracks.flatMap((track) =>
    option('pogoda', 'dry,rain').flatMap((weather) =>
      option('tempo', kind === 'plany' ? 'normal' : TEMPOS.join()).flatMap((tempo) =>
        option('okr', '10').flatMap((text): Job[] => {
          const laps = Math.min(text === 'gp' ? trackInfo(track).laps : Number(text), trackInfo(track).laps);
          if (kind === 'plany')
            return option('trwalosc', '0').flatMap((v) => plans(track, weather as Weather, tempo as Tempo, laps, +v));
          return option('trwalosc', '0').flatMap((v) =>
            (weather === 'rain' ? (['W'] as const) : (['S', 'M', 'H'] as const)).map((compound) => ({
              ...{
                kind: 'zasieg' as const,
                id: [track, weather, compound, tempo, +v ? `${laps}x${v}` : laps].join('/'),
              },
              ...{ track, weather: weather as Weather, compound, tempo: tempo as Tempo, laps, ...(+v && { wear: +v }) },
            })),
          );
        }),
      ),
    ),
  );
  const done = new Set(
    file && existsSync(file)
      ? readFileSync(file, 'utf8')
          .split('\n')
          .filter(Boolean)
          .map((l) => (JSON.parse(l) as Job).id)
      : [],
  );
  const queue = [...new Map(jobs.map((j) => [j.id, j])).values()].filter((j) => !done.has(j.id));
  const results: object[] = [];
  const started = Date.now();
  await Promise.all(
    Array.from(
      { length: Math.min(availableParallelism(), queue.length) },
      () =>
        new Promise<void>((resolve, reject) => {
          const worker = new Worker(new URL(import.meta.url));
          const next = (): void => {
            const job = queue.shift();
            if (job) worker.postMessage(job);
            else void worker.terminate().then(() => resolve());
          };
          worker.on('message', (result: object) => {
            results.push(result);
            if (file) appendFileSync(file, `${JSON.stringify(result)}\n`);
            next();
          });
          worker.on('error', reject);
          next();
        }),
    ),
  );
  if (!file) for (const r of results) console.log(JSON.stringify(r));
  console.log(
    `${results.length} prób w ${Math.round((Date.now() - started) / 1000)} s, pominięte gotowe: ${done.size}`,
  );
}

/**
 * Oś czasu każdego rozbitego auta: uderzenie, zatrzymanie, decyzja dyrekcji, początek pracy służb i zabranie z toru.
 * Szuka też sprawnych aut, które stoją na torze tak długo, że na ekranie wyglądają jak porzucony wrak.
 *
 *   npm run wraki -- [--tor monza,monaco] [--okr 5,10] [--auta 5,10] [--pogoda dry,rain,dynamic]
 *                    [--wypadek crash,none] [--ziarna 0-9] [--wszystko]
 */
import { WreckLog, type WreckTimes } from '../src/app/bug-report.ts';
import { TRACKS } from '../src/sim/track.ts';
import { DEFAULT_SETUP, setupConfig, type RaceSetup } from '../src/sim/setup.ts';
import { Race } from '../src/sim/race.ts';
import type { GridEntry } from '../src/sim/types.ts';

/** Sprawne auto, które stało na torze dłużej niż LONG. */
export interface Standing {
  readonly auto: string;
  readonly od: number;
  readonly sekundy: number;
}
const LONG = 20;
/** Dłuższe stanie wraku niż tyle sekund narzędzie wypisuje także bez --wszystko. */
const SLOW = 60;

/** Liczy wyścig do samego końca, także po mecie, i zapisuje, co działo się z autami, które stanęły. */
export function follow(race: Race): { wraki: readonly WreckTimes[]; stoja: Standing[]; meta: number } {
  const log = new WreckLog();
  const still = new Map<string, number>();
  const stoja: Standing[] = [];
  let meta = Infinity;
  while (!race.over && race.step < 60 * 60 * 40) {
    race.advance();
    log.look(race);
    const { time } = race;
    for (const c of race.cars) {
      if (c.finishTime !== null) meta = Math.min(meta, c.finishTime);
      const healthy = race.phase === 'racing' && time > 6 && !c.out && !c.pit && c.finishTime === null;
      const from = still.get(c.driverId);
      if (healthy && c.speed < 1) {
        if (from === undefined) still.set(c.driverId, time);
        continue;
      }
      if (from !== undefined && time - from > LONG) stoja.push({ auto: c.driverId, od: from, sekundy: time - from });
      still.delete(c.driverId);
    }
  }
  return { wraki: log.of(race), stoja, meta };
}

const f = (t: number | null): string => (t === null ? '–' : t.toFixed(1)).padStart(6);

function main(args: readonly string[]): void {
  const opt = (name: string, usual: string): string[] => {
    const at = args.indexOf(`--${name}`);
    return ((at < 0 ? undefined : args[at + 1]) ?? usual).split(',');
  };
  const [low = 0, high = low] = opt('ziarna', '0-9')[0]!.split('-').map(Number);
  const setups = opt('tor', TRACKS.map((t) => t.id).join()).flatMap((track) =>
    opt('okr', '5').flatMap((laps) =>
      opt('auta', '5').flatMap((cars) =>
        opt('pogoda', 'dry').flatMap((weather) =>
          opt('wypadek', 'crash').map((scenario) => ({ track, laps: +laps, cars: +cars, weather, scenario })),
        ),
      ),
    ),
  );
  let races = 0;
  let left = 0;
  for (const part of setups)
    for (let seed = low; seed <= high; seed++) {
      const base = setupConfig({ ...DEFAULT_SETUP, ...part } as RaceSetup, seed);
      // auto gracza prowadzi komputer, więc wyścig nie czeka na niczyje polecenia
      const spare = base.grid.find((g) => g.rival)!;
      const grid = base.grid.map((g): GridEntry =>
        g.rival || part.scenario === 'crash' ? g : { ...g, rival: spare.rival! },
      );
      const { wraki, stoja, meta } = follow(new Race({ ...base, grid }));
      races++;
      const name = `${Object.values(part).join(' ')} ziarno ${seed}`;
      for (const w of wraki) {
        if (w.zabrany === null) left++;
        else if (!args.includes('--wszystko') && w.zabrany - (w.stoi ?? w.uderzenie) < SLOW) continue;
        const times = `uderzenie ${f(w.uderzenie)} stoi ${f(w.stoi)} decyzja ${f(w.decyzjaO)} ${w.decyzja}`;
        console.log(
          `${w.zabrany === null ? 'ZOSTAŁ ' : 'zabrany'} ${name}: ${w.auto} ${times} praca ${f(w.praca)} zabrany ${f(w.zabrany)} meta ${f(meta)}`,
        );
      }
      for (const s of stoja) console.log(`STOI    ${name}: ${s.auto} od ${f(s.od)} przez ${f(s.sekundy)} s`);
    }
  console.log(`Wyścigi: ${races}, wraki, których nikt nie zabrał: ${left}`);
  if (left) process.exitCode = 1;
}

if (process.argv[1]?.endsWith('wraki.ts')) main(process.argv.slice(2));

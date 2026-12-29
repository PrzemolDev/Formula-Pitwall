/**
 * Dwa wypadki naraz: ta sama chwila, granica odcinków z flagą i restart. W każdym kroku sprawdza flagę przy rozbitym aucie od
 * uderzenia do uprzątnięcia, kolejność podczas neutralizacji, kontakty i miejsce Safety Cara.
 * Uruchomienie: npm run dwa-wypadki -- [tor] [od] [do] [aut]
 */
import { weather } from './pogoda.ts';
import { CAR } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { around } from '../src/sim/seen.ts';
import type { CarState } from '../src/sim/types.ts';
import { wreck } from '../tests/helpers.ts';

const [trackId = 'monza', from = '0', to = '9', carsText = '6'] = process.argv.slice(2);
const CARS = Number(carsText);
const LAPS = 6;
type Burster = { finishTyres(car: CarState, time: number, reason: string): void };
const totals: Record<string, number> = {};
const count = (key: string, by = 1): void => void (totals[key] = (totals[key] ?? 0) + by);

for (const kind of ['razem', 'granica', 'restart'] as const)
  for (let seed = Number(from); seed <= Number(to); seed++) {
    let luck = Math.imul(seed + 1, 2654435761) >>> 0;
    const random = (): number => {
      luck = Math.imul(luck ^ (luck >>> 15), 2246822519) >>> 0;
      luck = (luck + 0x9e3779b9) >>> 0;
      return luck / 4294967296;
    };
    const grid = Array.from({ length: CARS }, (_, slot) => ({
      ...{ driverId: `d${slot}`, slot, pace: 1.002 - slot * 0.0006, tempo: 'normal' as const, box: slot },
      rival: { defends: slot % 2 === 0, tempos: [], stops: [] },
    }));
    const race = new Race({ ...weather, trackId, laps: LAPS, seed, grid });
    const { length } = race.track;
    // odcinki z flagą są równe
    const { sectors } = race.officials;
    const a = Math.floor(random() * CARS);
    const b = (a + 1 + Math.floor(random() * (CARS - 1))) % CARS;
    const [one, two] = [race.cars[a]!, race.cars[b]!];
    // pierwszy wypadek na drugim albo trzecim okrążeniu, przy próbie granicy tuż przy granicy odcinków z flagą
    const edge = (Math.ceil(random() * (sectors - 1)) / sectors) * length + (random() - 0.5) * 60;
    const at = length * (1 + Math.floor(random() * 2)) + (kind === 'granica' ? edge : random() * length);
    const burst = (car: CarState): void => {
      if (car.pit || car.burst || car.out || car.trouble || car.finishTime !== null) return count('bez drugiego');
      (race as unknown as Burster).finishTyres(car, race.time, 'próba');
    };
    let [stage, calm, seen, bad] = [0, 0, 0, ''];
    let order = '';
    const note = (what: string): void => {
      count(what);
      if (!bad.includes(what)) bad += ` ${what}@${race.time.toFixed(1)}`;
    };
    while (!race.over && race.time < 2000) {
      race.advance();
      const { control, cars, time } = race;
      const { phase, safetyCar: sc } = control!.state;
      for (const c of cars)
        if (c.out && !c.out.cleared && !race.officials.yellowAt(c.distance, time)) note('krok bez flagi');
      calm = control!.neutral ? calm + 1 : 0;
      const free = cars.filter((c) => !c.out && !c.burst && !c.trouble && !c.pit);
      const now = [...free].sort((x, y) => y.distance - x.distance).map((c) => c.driverId);
      const same =
        now.length * 3 === order.length &&
        [...now].sort().join() ===
          (order.match(/d\d,?/g) ?? [])
            .map((x) => x.slice(0, 2))
            .sort()
            .join();
      if (calm > 360 && same && now.map((x) => `${x},`).join('') !== order) note('zmiana kolejności');
      order = now.map((x) => `${x},`).join('');
      if (sc && !sc.pit)
        for (const c of cars)
          if (!c.pit && !c.out?.cleared && Math.abs(sc.lateral - c.lateral) < CAR.width - 0.05)
            if (Math.abs(around(sc.distance, c.distance, length)) < CAR.length - 0.4)
              note('Safety Car na aucie ' + c.driverId + (c.out ? 'X' : c.burst ? 'B' : c.trouble ? 'T' : ''));
      for (; seen < race.events.length; seen++) {
        const e = race.events[seen]!;
        if (e.kind === 'contact' && calm > 0) note(`kontakt ${e.driverId}/${e.rivalId}`);
        if (['vsc', 'sc', 'sc-stays'].includes(e.kind)) count(e.kind);
      }
      // wypadek na końcu kroku, więc flaga musi świecić już w następnym
      if (stage === 0 && one.distance >= at) {
        stage = 1;
        if (kind === 'granica') {
          wreck(race, one.driverId, 'line');
          wreck(race, two.driverId, random() < 0.5 ? 'line' : 'edge');
        } else if (kind === 'razem') {
          burst(one);
          burst(two);
        } else wreck(race, one.driverId, 'line');
      }
      if (kind === 'restart' && stage === 1 && ((phase === 'sc-in' && !control!.onTrack) || phase === 'restart')) {
        stage = 2;
        burst(two);
      }
    }
    count('wyścigi');
    count('rozbite', race.cars.filter((c) => c.out).length);
    if (!race.over) note('nie skończył się');
    if (bad) console.log(trackId, kind, seed, bad);
  }
console.log(trackId, JSON.stringify(totals));

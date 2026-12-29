/**
 * Pomiary opon: na ile okrążeń wystarczają, ile kosztuje zużycie, jak rośnie droga hamowania i ile dają plany tempa
 * w samotnej jeździe. Porównanie strategii w pełnym wyścigu z prawdziwą aleją jest w tools/strategie.ts. Zjazd jest tu uproszczony: nowy komplet na linii i umowny czas. Alei nie ma,
 * więc opona przy zerze nie pęka, tylko auto jest bardzo wolne (pęknięcia mierzy tools/opona.ts).
 * Uruchomienie: npm run opony -- [tor] [część] [czas postoju w s]
 * części: zycie, zuzycie, plany, mieszanki; domyślnie monza, wszystkie, 22 s
 */
import { tyreForecast } from '../src/sim/forecast.ts';
import { limits, press } from '../src/sim/motion.ts';
import { DRY_COMPOUNDS, TEMPO, TEMPOS, TYRES, type Compound, type Tempo } from '../src/sim/params.ts';
import { withGrip } from '../src/sim/profile.ts';
import { Race } from '../src/sim/race.ts';
import type { CarState } from '../src/sim/types.ts';
import { fitTyres, wearGrip } from '../src/sim/tyres.ts';

const [trackId = 'monza', part = 'wszystkie', stopText = '22'] = process.argv.slice(2);
const STOP = Number(stopText);
const does = (name: string): boolean => part === name || part === 'wszystkie';
const n = (v: number, digits = 1): string => v.toFixed(digits).replace('.', ',');
const percent = (wear: number): string => `${Math.round(wear * 100)}%`;
const NAME: Readonly<Record<Tempo, string>> = { save: 'Oszczędzaj', normal: 'Normalnie', attack: 'Atakuj' };

/** Tempo na najbliższą chwilę. Kierowca zna swoje opony i numer okrążenia, tak jak gracz przed ekranem. */
type Plan = (car: CarState, laps: number) => Tempo;
/** Atak, dopóki opony nie zaczną się przegrzewać, i odpoczynek, aż trochę ostygną. */
const watchHeat: Plan = ({ tyres, tempo }) => {
  const { hot } = TYRES.compounds[tyres.compound];
  if (tyres.temperature > hot - 1) return tempo === 'attack' ? 'normal' : tempo;
  return tyres.temperature < hot - 6 ? 'attack' : tempo;
};
const PLANS: Readonly<Record<string, Plan>> = {
  'stale Normalnie': () => 'normal',
  'stale Atakuj': () => 'attack',
  'stale Oszczędzaj': () => 'save',
  'atak co drugie okrążenie': ({ lap }) => (lap % 2 ? 'attack' : 'normal'),
  'atak, aż opony się zagrzeją': watchHeat,
  'atak na dwóch ostatnich': ({ lap }, laps) => (lap > laps - 2 ? 'attack' : 'normal'),
};

const noLane = (race: Race): Race => {
  (race as { pits: unknown }).pits = null;
  return race;
};

const alone = (laps: number, compound: Compound, tempo: Tempo = 'normal'): Race =>
  noLane(new Race({ trackId, laps, grid: [{ driverId: 'prz', slot: 0, pace: 1, tempo, tyres: compound }] }));

/** Samotny przejazd według planu. stop: po którym okrążeniu nowy komplet. */
function run(
  plan: Plan,
  laps: number,
  stop: number | null = null,
  [first, second]: readonly [Compound, Compound] = ['M', 'M'],
) {
  const race = alone(laps, first);
  const car = race.cars[0]!;
  let least = 1;
  while (race.phase !== 'finished') {
    const done = car.lapTimes.length;
    car.tempo = plan(car, laps);
    race.advance();
    least = Math.min(least, car.tyres.wear);
    if (car.lapTimes.length > done && done + 1 === stop) fitTyres(car, second);
  }
  return { time: car.finishTime! + (stop === null ? 0 : STOP), least, stop };
}
const bestStop = (plan: Plan, sets: readonly [Compound, Compound] = ['M', 'M']) =>
  [3, 4, 5, 6, 7].map((s) => run(plan, 10, s, sets)).reduce((a, b) => (b.time < a.time ? b : a));

if (does('zycie')) {
  console.log(
    `Na ile okrążeń wystarcza komplet do kondycji 0% (${trackId}): zmierzone w jednym samotnym przejeździe od startu, bez uśredniania; osobno prognoza, którą gracz widzi na początku 2. okrążenia`,
  );
  for (const compound of DRY_COMPOUNDS) {
    const row = TEMPOS.map((tempo) => {
      const race = alone(20, compound, tempo);
      const car = race.cars[0]!;
      let said = 0;
      while (car.tyres.wear > 0) {
        race.advance();
        if (!said && car.lap === 2) said = car.distance / race.track.length + tyreForecast(race.track, car)[tempo];
      }
      return `${NAME[tempo]} zmierzone ${n(car.distance / race.track.length, 2)}, prognoza ${n(said, 2)}`;
    });
    console.log(`   ${compound}: ${row.join('; ')}`);
  }
}

if (does('zuzycie')) {
  console.log(`Ile kosztuje zużycie (${trackId}, pośrednie, Normalnie, temperatura w normie)`);
  const kmh300 = 300 / 3.6;
  /** Droga hamowania z 300 do 100 km/h na prostej z siłą, jakiej używa dane tempo. */
  const stopping = (tempo: Tempo, grip: number): number => {
    const params = withGrip(TEMPO[tempo], 1, grip);
    let [speed, acceleration, way] = [kmh300, 0, 0];
    while (speed > 100 / 3.6) {
      const full = limits(speed, 0, params, 0, grip);
      const next = press(-full.brake * TEMPO[tempo].brake, speed, acceleration, full);
      way += (speed + next.speed) / 120;
      ({ speed, acceleration } = next);
    }
    return way;
  };
  for (const wear of [1, 0.75, 0.5, 0.35, 0.25, 0.15, 0.1, 0.05, 0]) {
    const race = alone(2, 'M');
    const car = race.cars[0]!;
    while (race.phase !== 'finished') {
      car.tyres = { ...car.tyres, wear, temperature: 90 };
      race.advance();
    }
    const grip = wearGrip(wear);
    const distances = TEMPOS.map((t) => `${NAME[t]} ${n(stopping(t, grip), 0)} m`).join(', ');
    console.log(
      `   ${percent(wear)}: przyczepność ${n(grip, 3)}, okrążenie ${n(car.lapTimes[1]!, 2)} s, hamowanie 300-100 km/h: ${distances}`,
    );
  }
}

if (does('plany')) {
  console.log(
    `Plany tempa w samotnej jeździe (${trackId}, pośrednie): różnica do stałego Normalnie, ujemna oznacza szybciej`,
  );
  for (const laps of [3, 5]) {
    const base = run(PLANS['stale Normalnie']!, laps).time;
    console.log(`   ${laps} okr. bez zjazdu`);
    for (const [name, plan] of Object.entries(PLANS)) {
      const { time, least } = run(plan, laps);
      console.log(`      ${name}: ${n(time - base)} s, na mecie zostało ${percent(least)}`);
    }
  }
  const base = bestStop(PLANS['stale Normalnie']!).time;
  console.log(`   10 okr. z jednym zjazdem za ${STOP} s w najlepszej chwili`);
  for (const [name, plan] of Object.entries(PLANS)) {
    const { time, least, stop } = bestStop(plan);
    const without = run(plan, 10).time - time;
    console.log(
      `      ${name}: ${n(time - base)} s, zjazd po ${stop}. okr., najmniej ${percent(least)}, bez zjazdu o ${n(without)} s gorzej`,
    );
  }
}

if (does('mieszanki')) {
  console.log(`Mieszanki na 10 okr. z jednym zjazdem za ${STOP} s (${trackId}): różnica do M i M w stałym Normalnie`);
  const base = bestStop(PLANS['stale Normalnie']!).time;
  for (const name of ['stale Normalnie', 'atak, aż opony się zagrzeją']) {
    const row = DRY_COMPOUNDS.flatMap((a) =>
      DRY_COMPOUNDS.map((b) => {
        const { time, stop } = bestStop(PLANS[name]!, [a, b]);
        return `${a}+${b} ${n(time - base)} (po ${stop}.)`;
      }),
    );
    console.log(`   ${name}: ${row.join(', ')}`);
  }
}

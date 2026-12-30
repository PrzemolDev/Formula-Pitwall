/**
 * Wcześniejszy i późniejszy zjazd (undercut i overcut). Dwa równe auta jadą blisko siebie na tak samo zużytych oponach.
 * Lider zjeżdża zawsze na końcu tego samego okrążenia, a auto z tyłu do trzech okrążeń wcześniej albo później. Różnicę
 * czasu liczy się na linii mety dopiero wtedy, gdy oba są po postoju i przejechały jeszcze jedno okrążenie.
 * W drugiej części za nimi jedzie wolniejsze auto, za które można wpaść przy wyjeździe z alei.
 * Uruchomienie: npm run podciecie -- [tor] [sucho|ulewa]      ZAPIS=plik zapisuje surowe wyniki jako linie JSON
 */
import { appendFileSync } from 'node:fs';
import { DT } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { trackInfo } from '../src/sim/track.ts';
import type { CarState } from '../src/sim/types.ts';
import { inMotion } from './poscig.ts';

const [only = '', sky = 'sucho'] = process.argv.slice(2);
const weather = sky === 'ulewa' ? 'rain' : 'dry';
const COMPOUND = weather === 'rain' ? 'W' : 'M';
const LAPS = 20;
/** Zwykły odstęp za rywalem, którego nie da się wyprzedzić na torze (s). */
const GAP = 1.2;
const SHIFTS = [-3, -2, -1, 0, 1, 2, 3];
const n = (v: number, digits = 2): string => `${v > 0 ? '+' : ''}${v.toFixed(digits).replace('.', ',')}`;

type State = Pick<CarState, 'distance' | 'lateral' | 'lateralSpeed' | 'speed' | 'acceleration' | 'tyres'>;
/** Samotna jazda od startu na jednym komplecie: z niej pochodzą położenia i prawdziwe zużycie opon. */
function history(trackId: string, to: number): State[] {
  const race = new Race({
    ...{ trackId, laps: LAPS, weather, seed: 1 },
    grid: [{ driverId: 'sam', slot: 0, pace: 1, tempo: 'normal', tyres: COMPOUND }],
  });
  const car = race.cars[0]!;
  const out: State[] = [];
  while (car.distance < race.track.length * to) {
    race.advance();
    const { distance, lateral, lateralSpeed, speed, acceleration, tyres } = car;
    if (distance > race.track.length * (to - 2))
      out.push({ distance, lateral, lateralSpeed, speed, acceleration, tyres: { ...tyres } });
  }
  return out;
}

interface Try {
  readonly trackId: string;
  /** Okrążenie zjazdu lidera i o ile okrążeń później zjeżdża auto z tyłu. */
  readonly stop: number;
  readonly shift: number;
  /** Ile sekund za liderem jedzie wolniejsze auto, które jeszcze nie zjeżdża. */
  readonly traffic?: number;
}

function attempt({ trackId, stop, shift, traffic }: Try, states: readonly State[]) {
  const ids = ['lider', 'goni', ...(traffic === undefined ? [] : ['wolny'])];
  const race = new Race({
    ...{ trackId, laps: LAPS, weather, seed: 1, crew: 'sure' },
    grid: ids.map((driverId, slot) => ({
      ...{ driverId, slot, box: slot, tyres: COMPOUND, tempo: 'normal' },
      pace: driverId === 'wolny' ? 0.985 : 1,
    })),
  });
  const at = states.length - 1;
  const behind = (seconds: number): State => states[at - Math.round(seconds / DT)]!;
  inMotion(
    race,
    new Map([
      ['lider', behind(0)],
      ['goni', behind(GAP)],
      ...(traffic === undefined ? [] : [['wolny', behind(traffic)] as const]),
    ]),
  );
  const [lead, me] = race.cars as [CarState, CarState];
  race.submit({ type: 'pit', step: race.step, driverId: 'lider', compound: COMPOUND, lap: stop });
  race.submit({ type: 'pit', step: race.step, driverId: 'goni', compound: COMPOUND, lap: stop + shift });
  const line = (stop + 4) * race.track.length;
  const times = new Map<CarState, number>();
  while (times.size < 2 && race.time < 1500) {
    race.advance();
    for (const car of [lead, me]) if (!times.has(car) && car.distance >= line) times.set(car, race.time);
  }
  return {
    /** Ile sekund auto goniące jest przed liderem po obu postojach. */
    lead: (times.get(lead) ?? NaN) - (times.get(me) ?? NaN),
    stops: [lead, me].map((c) => c.pits.map((p) => p.lap).join(' ')),
    contacts: race.events.filter((e) => e.kind === 'contact').length,
  };
}

for (const { id: trackId, stop: lost } of only ? [trackInfo(only)] : ['monza', 'spielberg', 'monaco'].map(trackInfo)) {
  console.log(
    `\n${trackId}, ${sky}, ${LAPS} okrążeń, ${GAP} s za liderem. Plus: goniący jest z przodu po obu postojach.`,
  );
  console.log(
    `| zjazd lidera | ruch | ${SHIFTS.map((s) => (s ? `${Math.abs(s)} okr. ${s < 0 ? 'wcześniej' : 'później'}` : 'razem')).join(' | ')} |\n|---|---|${SHIFTS.map(() => '---|').join('')}`,
  );
  for (const stop of [6, 9, 12]) {
    const states = history(trackId, stop - 3.6);
    for (const traffic of [undefined, lost - 3, lost, lost + 3]) {
      const cells = SHIFTS.map((shift) => {
        const got = attempt({ trackId, stop, shift, traffic }, states);
        if (process.env.ZAPIS)
          appendFileSync(
            process.env.ZAPIS,
            `${JSON.stringify({ trackId, weather, laps: LAPS, stop, shift, traffic: traffic ?? null, ...got })}\n`,
          );
        if (got.stops.some((own) => !own)) return 'postój się nie udał';
        return `${n(got.lead)} s${got.contacts ? ' (kontakt)' : ''}`;
      });
      console.log(
        `| koniec ${stop}. | ${traffic === undefined ? 'pusto' : `wolne auto ${n(traffic, 0)} s`} | ${cells.join(' | ')} |`,
      );
    }
  }
}

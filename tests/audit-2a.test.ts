/** Sprawdzone usterki z audytu etapu 2A. Każda ma tu stałe miejsce, żeby nie wróciła. */
import { describe, expect, it } from 'vitest';
import { DT, TEMPOS } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { RaceSession } from '../src/sim/session.ts';
import { raceConfig } from '../src/sim/setup.ts';
import { nearest, randomRace } from '../tools/losowy-wyscig.ts';

/**
 * Dwa takie same wyścigi: w drugim gracz naciska Q w podanym kroku. Prośba złożona w zakręcie czeka na jego koniec,
 * dlatego po komunikacie o obronie obserwacja trwa od nowa przez tyle samo kroków.
 */
function pressQ(step: number, watch: number) {
  const [plain, asked] = [new Race(raceConfig(3)), new Race(raceConfig(3))];
  while (plain.step < step) (plain.advance(), asked.advance());
  asked.submit({ type: 'defend', step, driverId: 'prz' });
  let sideways = 0;
  let along = 0;
  let end = step + watch;
  while (plain.step < end) {
    plain.advance();
    asked.advance();
    const [a, b] = [plain.car('prz'), asked.car('prz')];
    sideways = Math.max(sideways, Math.abs(a.lateral - b.lateral));
    along = Math.max(along, Math.abs(a.distance - b.distance));
    const move = asked.events.find((e) => e.driverId === 'prz' && e.kind === 'defend' && e.step >= step);
    if (move) end = move.step + watch;
  }
  const events = asked.events.filter((e) => e.driverId === 'prz' && e.step >= step && e.step <= end);
  return { sideways, along, kinds: events.map((e) => e.kind), reasons: events.map((e) => e.reason) };
}

describe('audyt 2A: prośba o obronę i jej wykonanie', () => {
  it('Q w kroku 1012 jest odmową z powodem i niczego nie zmienia w jeździe', () => {
    const q = pressQ(1012, 300);
    expect(q.kinds[0]).toBe('refused');
    expect(q.reasons[0]).toBe('za późno, już hamujesz');
    expect(q.kinds).not.toContain('defend');
    expect(q.sideways).toBe(0);
    expect(q.along).toBe(0);
  });

  it('komunikat o obronie pojawia się tylko razem z prawdziwym ruchem, a odmowa nigdy nie kosztuje czasu', () => {
    const seen = { defend: 0, refused: 0 };
    for (let step = 200; step < 4200; step += 160) {
      const { kinds, sideways, along } = pressQ(step, 200);
      if (kinds.includes('defend')) {
        seen.defend++;
        // czasem zwykła droga i tak prowadzi w tę stronę, dlatego wystarczy wyraźna różnica
        expect(sideways, `Q w kroku ${step}`).toBeGreaterThan(0.2);
      } else if (kinds[0] === 'refused') {
        seen.refused++;
        expect(sideways + along, `Q w kroku ${step}`).toBe(0);
      }
    }
    expect(seen.defend).toBeGreaterThan(0);
    expect(seen.refused).toBeGreaterThan(0);
  });
});

describe('audyt 2A: hamowanie narasta płynnie', () => {
  it.each(TEMPOS)('tempo %s: żadne auto nie hamuje skokiem, także w kroku 1210', (tempo) => {
    const race = new Race(raceConfig(3));
    race.submit({ type: 'tempo', step: 0, driverId: 'prz', tempo });
    // pełny nacisk hamulca narasta najszybciej 220 m/s² na sekundę
    const limit = 220 * DT + 1e-9;
    const before = race.cars.map((c) => c.acceleration);
    const jumps: string[] = [];
    while (race.phase !== 'finished') {
      const speeds = race.cars.map((c) => c.speed);
      race.advance();
      race.cars.forEach((c, i) => {
        if (speeds[i]! > 5 && before[i]! - c.acceleration > limit) jumps.push(`${c.driverId} w kroku ${race.step}`);
        before[i] = c.acceleration;
      });
    }
    expect(jumps).toEqual([]);
  });
});

describe('audyt 2A: jedno auto prowadzi jedna osoba', () => {
  it('tempo wybrane przez drugiego gracza zostaje, bo jego auto nie ma już planu komputera', () => {
    const players = new Map([
      ['a', 'prz'],
      ['b', 'lem'],
    ]);
    const session = new RaceSession(raceConfig(3), players);
    const { race } = session;
    for (let i = 0; i < 900; i++) race.advance();
    expect(session.setTempo('b', 'lem', 'attack').ok).toBe(true);
    expect(session.setTempo('b', 'prz', 'attack').ok).toBe(false);
    for (let i = 0; i < 6000; i++) {
      race.advance();
      expect(race.car('lem').tempo).toBe('attack');
    }
    expect(race.car('prz').tempo).toBe('normal');
  });
});

describe('audyt 2A: stałe trudne wyścigi', () => {
  it('wyścig 328 z czterema autami i wyścig 8 z dziesięcioma: nadwozia nie zachodzą na siebie', () => {
    expect(nearest(randomRace(4, 328)).gap).toBeGreaterThan(0);
    expect(nearest(randomRace(10, 8)).gap).toBeGreaterThan(0);
  });
  it('znane nałożenia czekają na kontakt z etapu 2B i nie rosną', () => {
    expect(nearest(randomRace(4, 145)).gap).toBeGreaterThan(-1e-3);
    expect(nearest(randomRace(10, 11)).gap).toBeGreaterThan(-1e-3);
  });
});

import { describe, expect, it } from 'vitest';
import { LAST_CALL } from '../src/app/tip.ts';
import LINES from '../src/audio/glosy/kwestie.json' with { type: 'json' };
import type { LineId } from '../src/audio/radio.ts';
import { canWait, cheapStop, stopsAfter } from '../src/sim/battle/rivals.ts';
import type { Compound, Tempo } from '../src/sim/params.ts';
import { pitForecast } from '../src/sim/pit/forecast.ts';
import { timeOf } from '../src/sim/pit/plan.ts';
import { Race } from '../src/sim/race.ts';
import { DEFAULT_SETUP, setupConfig } from '../src/sim/setup.ts';
import { getTrack, trackInfo } from '../src/sim/track.ts';
import { freshTyres } from '../src/sim/tyres.ts';
import { Player } from '../tools/gracz.ts';

interface Trial {
  readonly player: Player;
  readonly race: Race;
  /** Ile sekund zostało do ostatniej chwili na decyzję, gdy inżynier zaczął mówić „zjedź”. */
  readonly spare: number | null;
  readonly burst: boolean;
}

/** Samotny wyścig na 10 okrążeń, w którym gracz słucha prawdziwego radia i klika z opóźnieniem. */
function trial(trackId: string, compound: Compound, tempo: Tempo, x: { busy?: boolean; deaf?: boolean } = {}): Trial {
  const race = new Race({
    ...{ trackId, laps: 10, seed: 1 },
    grid: [{ driverId: 'ja', slot: 0, pace: 1, tempo, tyres: compound, box: 0 }],
  });
  const car = race.car('ja');
  const pits = race.pits!;
  const player = new Player(race, 'ja', tempo, 3, (id) => !x.deaf || !id.startsWith('zjedz'));
  const { radio } = player as unknown as { radio: { add(id: LineId, extra: object): void } };
  let spare: number | null = null;
  while (!race.over) {
    // radio zajęte co kilka sekund innym zdaniem
    if (x.busy && race.step % 240 === 0) radio.add('zolta-1', { rank: 3, wait: 9, valid: () => true });
    player.look();
    const gate = pits.entryOn(car.lap) - pits.lane.decide;
    const before = car.distance;
    race.advance();
    const call = player.heard.find((h) => h.id.startsWith('zjedz'));
    if (call && spare === null && before < gate && car.distance >= gate) spare = race.time - call.time;
    // kto przeoczył wezwanie, zjeżdża przy następnej okazji
    if (x.deaf && spare !== null && !car.pits.length) player.box();
  }
  return { player, race, spare, burst: race.events.some((e) => e.kind === 'burst') };
}

describe('ostatni bezpieczny zjazd', () => {
  it.each([
    ['monza', 'M', 'attack', false],
    ['monaco', 'M', 'attack', false],
    ['monza', 'M', 'attack', true],
    ['monaco', 'M', 'attack', true],
    ['monza', 'S', 'attack', true],
    ['monaco', 'S', 'attack', true],
  ] as const)(
    '%s, %s, %s, radio zajęte: %s: wezwanie pada na czas, a kto zjedzie, nie przebija opony',
    (track, compound, tempo, busy) => {
      const { player, race, spare, burst } = trial(track, compound, tempo, { busy });
      const call = player.heard.find((h) => h.id.startsWith('zjedz'))!;
      // co najmniej 8 s na reakcję już po wypowiedzeniu całego zdania
      expect(spare! - LINES[call.id].seconds).toBeGreaterThan(8);
      expect(spare!).toBeLessThan(LAST_CALL + 5);
      expect(burst).toBe(false);
      expect(race.car('ja').pits.length).toBeGreaterThan(0);
      expect(player.boxAt[0]!).toBeGreaterThan(call.time);
    },
  );

  it.each(['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'])(
    '%s: nikt nie zmusza do zjazdu, a kto zostanie, słyszy, czym ryzykuje',
    (track) => {
      const { player, race } = trial(track, 'M', 'attack', { deaf: true });
      expect(player.heard.some((h) => h.id === 'zwolnij-dotrwaja' || h.id === 'nie-dotrwaja')).toBe(true);
      const call = player.heard.find((h) => h.id.startsWith('zjedz'))!;
      const entry = race.events.find((e) => e.kind === 'pit-entry')!;
      expect(entry.time).toBeGreaterThan(call.time + 45);
    },
  );

  it('plan bez postoju: inżynier każe oszczędzać opony, zamiast wzywać na zbędny zjazd', () => {
    // twarde w Monako nie dojadą do mety w tempie Normalnie, ale z częścią okrążeń na Oszczędzaj już tak
    const { player, race } = trial('monaco', 'H', 'normal');
    expect(player.heard.some((h) => h.id === 'koncowka-oszczedzaj')).toBe(true);
    expect(player.boxAt).toEqual([]);
    expect(race.car('ja').finishTime).not.toBeNull();
    expect(race.events.some((e) => e.kind === 'burst')).toBe(false);
  });

  it('jedna sytuacja to jedna rada: w całym wyścigu żadna nie powtarza się na tym samym okrążeniu', () => {
    const { player, race } = trial('monza', 'M', 'normal');
    const lapOf = (time: number): number =>
      race
        .car('ja')
        .lapTimes.reduce((n, _, k, all) => (all.slice(0, k + 1).reduce((a, b) => a + b, 0) < time ? k + 2 : n), 1);
    const said = player.heard
      .filter((h) => /zjedz|dotrwaja|koncowka|korek|pusty|odpusc/.test(h.id))
      .map((h) => `${h.id} ${lapOf(h.time)}`);
    expect(said.length).toBeGreaterThan(0);
    expect(new Set(said).size).toBe(said.length);
  });
});

describe('prognoza i plany rywali', () => {
  it('wezwanie rywala do boksu nie zdradza się w prognozie gracza', () => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, track: 'monza', laps: 10 }, 7));
    while (race.time < 120) race.advance();
    const [me, rival] = race.cars.map((c) => c.driverId);
    const before = pitForecast(race, me!);
    race.submit({
      type: 'pit',
      step: race.step,
      driverId: rival!,
      compound: 'H',
      lap: race.pits!.nextLap(race.car(rival!)),
    });
    const copy = Race.load(race.config, race.save());
    race.advance();
    expect(race.car(rival!).box).not.toBeNull();
    copy.car(rival!).box = null;
    while (copy.step < race.step) copy.advance();
    copy.car(rival!).box = null;
    expect(before).not.toBeNull();
    expect(pitForecast(race, me!)).toEqual(pitForecast(copy, me!));
  });

  it('równie dobre plany rywale dzielą między siebie losem ziarna, tak samo po powrocie do gry', () => {
    const plan = (seed: number): string =>
      setupConfig({ ...DEFAULT_SETUP, laps: 10 }, seed)
        .grid.map((g) => g.rival?.stops?.[0]?.lap ?? '-')
        .join();
    const plans = new Set(Array.from({ length: 40 }, (_, seed) => plan(seed)));
    expect(plans.size).toBeGreaterThan(3);
    // po miękkich zjazd wypada przed połową, po pośrednich i twardych za nią
    for (const p of plans)
      for (const lap of p.split(',').filter((x) => x !== '-')) expect([4, 5, 6, 7]).toContain(Number(lap));
    expect(plan(17)).toBe(plan(17));
  });

  it('rywal odkłada zjazd z powodu korka tylko wtedy, gdy opony wytrzymają dwa okrążenia dłużej', () => {
    const race = new Race(setupConfig({ ...DEFAULT_SETUP, track: 'monza', laps: 10 }, 7));
    const { track } = race;
    const { tyres } = race.cars[0]!;
    const plan = { defends: false, tempos: [], stops: [{ lap: 5, compound: 'M' as const }] };
    const car = (wear: number) => ({
      ...race.cars[0]!,
      distance: track.length * 4.5,
      lap: 5,
      pits: [],
      tyres: { ...tyres, wear },
    });
    expect(canWait(track, 10, plan, car(0.9), 'normal')).toBe(true);
    expect(canWait(track, 10, plan, car(0.15), 'normal')).toBe(false);
    expect(canWait(track, 6, plan, car(0.9), 'normal')).toBe(false);
  });
});

describe('plan opon na cały dystans', () => {
  const setup = (track: string, laps: number, seed: number) =>
    setupConfig({ ...DEFAULT_SETUP, track, laps }, seed).grid.filter((g) => g.rival);

  it.each(['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'])(
    '%s: na każdym dystansie każdy komplet rywala dotrwa do swojego zjazdu, a kolejność zjazdów ma sens',
    (id) => {
      const full = trackInfo(id).laps;
      for (const laps of [1, 3, 5, 9, 10, 11, 15, 20, 30, 40, full])
        for (const seed of [1, 2, 3])
          for (const g of setup(id, laps, seed)) {
            const stops = g.rival!.stops!;
            if (laps <= 5) expect(stops).toEqual([]);
            if (laps === full) expect(stops.length).toBeGreaterThan(0);
            const time = timeOf(getTrack(id, false, laps), laps, { first: g.tyres!, stops });
            expect(time, `${laps} okr., ${g.driverId}`).not.toBeNull();
          }
    },
  );

  it('w równych planach nikt nie ma stale najszybszego: każdy rywal zaczyna na różnych oponach', () => {
    for (const { driverId } of setup('monza', 53, 1)) {
      const first = Array.from({ length: 30 }, (_, seed) =>
        setup('monza', 53, seed).find((g) => g.driverId === driverId),
      );
      expect(new Set(first.map((g) => g!.tyres)).size, driverId).toBeGreaterThan(1);
    }
  });

  it('po postoju zgodnym z planem rywal jedzie dalej swoje, a po innym liczy resztę wyścigu od nowa', () => {
    const laps = 71;
    const track = getTrack('spielberg', false, laps);
    const plan = {
      ...{ defends: false, tempos: [] },
      stops: [
        { lap: 24, compound: 'M' as const },
        { lap: 48, compound: 'S' as const },
      ],
    };
    const after = (lap: number, compound: 'M' | 'H') =>
      stopsAfter(track, laps, plan, {
        ...{ lap: lap + 1, stops: null, distance: lap * track.length },
        tyres: freshTyres(compound, 1, lap * track.length),
      });
    expect(after(24, 'M')).toEqual([plan.stops[1]]);
    expect(after(25, 'M')).toEqual([plan.stops[1]]);
    // wczesny zjazd, na przykład podczas Safety Cara
    const [next, ...none] = after(12, 'M');
    expect(none).toEqual([]);
    expect(next!.lap).toBeGreaterThan(35);
    expect(next!.lap).toBeLessThan(52);
    expect(after(40, 'H')).toEqual([]);
  });

  it('podczas neutralizacji rywal zjeżdża tylko wtedy, gdy to naprawdę szybsze od jego planu', () => {
    const laps = 53;
    const track = getTrack('monza', false, laps);
    const car = (lap: number, wear: number) => ({
      ...{ lap, stops: null, distance: (lap - 0.5) * track.length },
      tyres: { ...freshTyres('M', 0, 0), wear, temperature: 90 },
    });
    expect(cheapStop(track, laps, car(24, 0.4), 9)).not.toBeNull();
    expect(cheapStop(track, laps, car(4, 0.92), 9)).toBeNull();
    expect(cheapStop(track, laps, car(51, 0.4), 9)).toBeNull();
  });
});

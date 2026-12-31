import { afterEach, describe, expect, it } from 'vitest';
import { weatherView, type WeatherView } from '../src/app/weather-view.ts';
import { peopleFrom } from '../src/app/people.ts';
import { radioFacts } from '../src/app/radio-facts.ts';
import { Radio } from '../src/audio/radio.ts';
import { steadyOn } from '../src/sim/forecast.ts';
import { isSlick } from '../src/sim/params.ts';
import { Race } from '../src/sim/race.ts';
import { record, stateHash, verify } from '../src/sim/replay.ts';
import { DEFAULT_SETUP, setupConfig, skyFor, skyRoad, skyStarts, type RaceSetup } from '../src/sim/setup.ts';
import { sample } from '../src/sim/track.ts';
import { pack, unpack } from '../src/net/protocol.ts';
import { roofOf } from '../src/sim/water.ts';
import { SkySource } from '../src/sim/weather.ts';
import { finish } from './helpers.ts';
import { Wire, world } from './net-helpers.ts';

const dynamic = (change: Partial<RaceSetup> = {}, seed = 7): Race =>
  new Race(setupConfig({ ...DEFAULT_SETUP, weather: 'dynamic', sky: 'cycle', laps: 5, cars: 5, ...change }, seed));
const until = (race: Race, seconds: number, each?: () => void): Race => {
  while (race.time < seconds) {
    race.advance();
    each?.();
  }
  return race;
};
const TRACKS = ['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan'];

describe('przebieg pogody i prognoza', () => {
  it('to samo ziarno daje tę samą pogodę, a różne ziarna dają i suche, i mokre wyścigi', () => {
    const most = (seed: number): number => {
      const sky = new SkySource('monza', 10, 'natural', seed);
      return Math.max(...Array.from({ length: 80 }, (_, k) => sky.rainAt(k * 10)));
    };
    const all = Array.from({ length: 60 }, (_, k) => most(k + 1));
    expect(all).toEqual(Array.from({ length: 60 }, (_, k) => most(k + 1)));
    const dry = all.filter((r) => r === 0).length;
    expect(dry).toBeGreaterThan(8);
    expect(dry).toBeLessThan(40);
    expect(all.some((r) => r > 0 && r < 0.3)).toBe(true);
    expect(all.some((r) => r > 0.7)).toBe(true);
  });

  it('opad zmienia się płynnie, a prognoza z bliska jest dokładniejsza niż z daleka', () => {
    const sky = new SkySource('spielberg', 30, 'cycle', 5);
    for (let t = 1; t < 1800; t++) expect(Math.abs(sky.rainAt(t) - sky.rainAt(t - 1))).toBeLessThan(0.05);
    const first = (t: number) => sky.changeAt(t * 60, 0).outlook[0]!;
    const start = Array.from({ length: 1800 }, (_, t) => t).find((t) => sky.rainAt(t) > 0)!;
    const [far, near] = [first(start - 150), first(start - 20)];
    expect(near.to - near.from).toBeLessThan(far.to - far.from);
    expect(near.chance).toBeGreaterThan(far.chance);
    expect(near.from).toBeLessThanOrEqual(start + 5);
    expect(near.to).toBeGreaterThanOrEqual(start - 5);
  });
});

describe('woda na torze', () => {
  it('deszcz dochodzi do odcinków po kolei, a po ulewie linia schnie szybciej niż tor obok niej', () => {
    const race = dynamic({ laps: 10, sky: 'cycle' });
    const water = race.water!;
    let uneven = 0;
    let line = 1;
    let side = 0;
    until(race, 760, () => {
      uneven = Math.max(uneven, Math.max(...water.rain) - Math.min(...water.rain));
      if (race.conditions!.rain === 0 && race.time > 400 && water.level < 0.05 && line === 1)
        [line, side] = [water.level, water.side.reduce((a, b) => a + b, 0) / water.zones];
    });
    expect(uneven).toBeGreaterThan(0.2);
    expect(line).toBeLessThan(0.05);
    expect(side).toBeGreaterThan(line * 2);
  });

  it('w tunelu w Monako jest sucho także w ulewie', () => {
    const race = until(dynamic({ track: 'monaco', sky: 'drying' }), 20);
    const { track } = race;
    const water = race.water!;
    const [from, to] = roofOf(track)!;
    const inside = (from + to) / 2;
    expect(water.at(inside, sample(track, track.lineLat, inside))).toBeLessThan(0.15);
    expect(water.level).toBeGreaterThan(0.4);
  });

  it('na każdym torze slicki wygrywają na suchym, przejściówki na mokrym, a deszczówki w głębokiej wodzie', () => {
    for (const track of TRACKS) {
      const { road } = skyRoad(track, 10, skyFor(track, 10, 'clear', 1).sky);
      const best = (water: number) =>
        (['M', 'I', 'W'] as const)
          .map((c) => ({ c, lap: steadyOn(road, c, water).lap }))
          .sort((a, b) => a.lap - b.lap)[0]!.c;
      expect([track, best(0), best(0.1), best(0.45), best(0.95)]).toEqual([track, 'M', 'M', 'I', 'W']);
      // slicki w głębokiej wodzie tracą kilkanaście sekund, ale auto nadal dojeżdża do boksu
      const gap = steadyOn(road, 'M', 0.8).lap / steadyOn(road, 'W', 0.8).lap;
      expect(gap).toBeGreaterThan(1.15);
      expect(gap).toBeLessThan(1.6);
    }
  });
});

describe('wyścig przy zmiennej pogodzie', () => {
  it('rywale przechodzą na opony na mokre i wracają na slicki bez ciągłego zjeżdżania, a DRS nie miga', () => {
    const race = finish(dynamic({ laps: 14, cars: 10 }, 3));
    const rivals = race.cars.filter((c) => c.driverId !== 'prz');
    expect(rivals.filter((c) => c.finishTime !== null).length).toBeGreaterThanOrEqual(8);
    const wet = rivals.filter((c) => c.pits.some((p) => p.compound && !isSlick(p.compound)));
    expect(wet.length).toBeGreaterThanOrEqual(5);
    expect(rivals.filter((c) => isSlick(c.tyres.compound)).length).toBeGreaterThanOrEqual(5);
    for (const c of rivals) expect(c.pits.length).toBeLessThanOrEqual(4);
    const drs = race.events.filter((e) => e.kind === 'drs-wet' || e.kind === 'drs-dry').map((e) => e.kind);
    expect(drs).toEqual(['drs-wet', 'drs-dry']);
  });

  it('zapis w trakcie deszczu i powtórka odtwarzają tę samą pogodę, wodę i wynik', () => {
    const race = until(dynamic({ laps: 5, sky: 'lively' }, 11), 150);
    const copy = Race.load(race.config, unpack(pack(race.save())));
    expect(stateHash(copy)).toBe(stateHash(race));
    finish(race);
    finish(copy);
    expect(stateHash(copy)).toBe(stateHash(race));
    expect(race.log.some((c) => c.type === 'sky')).toBe(true);
    expect(verify(JSON.parse(JSON.stringify(record(race))))).toMatchObject({ matches: true });
  });

  it('stała pogoda nie ma ani prognozy, ani wody zmiennej w czasie', () => {
    for (const weather of ['dry', 'rain'] as const) {
      const race = until(dynamic({ weather }), 30);
      expect([race.water, race.conditions, race.skyView, race.weatherPlan(race.car('prz'))]).toEqual([
        null,
        null,
        null,
        null,
      ]);
      expect(race.config.sky).toBeUndefined();
      expect(weatherView(race, race.car('prz'))).toBeNull();
    }
  });

  it('plany przed startem pasują do prognozy: w ulewie opony na mokre, bez deszczu slicki', () => {
    for (const track of TRACKS) {
      const first = (sky: 'drying' | 'clear') => skyStarts(track, 20, skyFor(track, 20, sky, 4).sky)[0]!.first;
      expect(isSlick(first('drying'))).toBe(false);
      expect(isSlick(first('clear'))).toBe(true);
    }
  });
});

describe('rady i radio', () => {
  it('rada o zjeździe pada dopiero, gdy woda naprawdę leży na torze, i zgadza się z rachunkiem', () => {
    const race = dynamic({ laps: 14 }, 3);
    const me = race.car('prz');
    const heard: string[] = [];
    const radio = new Radio({ say: (id) => heard.push(id), hush: () => {} });
    radio.mode = 'full';
    const people = peopleFrom({ prz: 'Marta' });
    let view: WeatherView | null = null;
    let read = 0;
    let since = 0;
    const calls = new Set<string>();
    until(race, 900, () => {
      if (race.step % 30 === 0) {
        view = weatherView(race, me, view);
        const { advice } = view!;
        if (!advice?.compound) since = race.time;
        else {
          calls.add(advice.id);
          expect(advice.compound).not.toBe(me.tyres.compound);
          if (!isSlick(advice.compound)) expect(race.conditions!.water).toBeGreaterThan(0.1);
          else expect(race.conditions!.water).toBeLessThan(0.3);
          // gracz zamawia zjazd, gdy wysłucha rady
          if (race.time - since > 12 && !me.box && !me.pit)
            race.submit({
              ...{ type: 'pit', step: race.step, driverId: 'prz' },
              ...{ compound: advice.compound, lap: Math.max(me.lap, 1) },
            });
        }
      }
      const facts = radioFacts(race, 'prz', people, null, null, view);
      for (; read < race.events.length; read++) radio.event(race.events[read]!, facts);
      radio.update(facts, 1 / 60);
    });
    expect([...calls].some((id) => id === 'to-i' || id.startsWith('sector'))).toBe(true);
    expect(calls.has('to-slick')).toBe(true);
    const weather = heard.filter((id) => id.startsWith('pogoda'));
    // o wyłączonym DRS radio mówi jednym z dwóch zdań, na zmianę
    expect(heard.filter((id) => id === 'pogoda-drs-nie' || id === 'drs-mokro')).toHaveLength(1);
    expect(weather).toContain('pogoda-sucha');
    // ta sama uwaga nie wraca, a wszystkich razem jest tyle, ile da się wysłuchać
    expect(new Set(weather).size).toBe(weather.length);
    expect(weather.length).toBeLessThanOrEqual(12);
  });
});

describe('zmienna pogoda w pokoju', () => {
  let w: ReturnType<typeof world>;
  afterEach(() => w?.stop());

  it('goście znają tylko prognozę, a po odświeżeniu w deszczu mają tę samą wodę i pogodę co serwer', () => {
    w = world();
    const host = w.join(new Wire(1), true);
    const seen: string[] = [];
    const guest = w.join(new Wire(40, 20));
    w.run(1);
    host.client.setup({ weather: 'dynamic', sky: 'drying', laps: 5, cars: 5 });
    w.run(1);
    expect(guest.client.room!.forecast!.rain).toBeGreaterThan(0.5);
    // przestawienie ustawień w tę i z powrotem nie losuje innej pogody
    const before = JSON.stringify(guest.client.room!.forecast);
    host.client.setup({ sky: 'clear' });
    w.run(1);
    host.client.setup({ sky: 'drying' });
    w.run(1);
    expect(JSON.stringify(guest.client.room!.forecast)).toBe(before);
    guest.client.setReady(true);
    w.run(1);
    host.client.start();
    w.run(60);
    seen.push(JSON.stringify(guest.session.race.config), JSON.stringify(guest.client.room));
    expect(w.room.race!.config.skySeed).toBeTypeOf('number');
    for (const text of seen) expect(text).not.toContain('skySeed');
    guest.refresh();
    w.run(4);
    expect(w.same([host, guest])).toBe(true);
    expect(guest.session.race.water!.level).toBeGreaterThan(0);
    w.run(30);
    expect(w.same([host, guest])).toBe(true);
    expect(w.room.agreement.differences).toBe(0);
  });
});

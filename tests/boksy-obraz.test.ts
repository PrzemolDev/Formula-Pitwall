import { describe, expect, it } from 'vitest';
import { peopleFrom } from '../src/app/people.ts';
import { radioFacts } from '../src/app/radio-facts.ts';
import { tyreView } from '../src/app/tyres.ts';
import { pitLive, pitView } from '../src/app/pit-view.ts';
import { pitLane } from '../src/sim/pit/lane.ts';
import { INTACT, type Damage } from '../src/sim/damage.ts';
import { planStop, type Stop, type StopOrder } from '../src/sim/pit/crew.ts';
import { PIT } from '../src/sim/pit/params.ts';
import { skipToTrial, trial, TRIAL_LAP } from '../src/sim/pit/trials.ts';
import { Race } from '../src/sim/race.ts';
import { getTrack } from '../src/sim/track.ts';
import { boardText } from '../src/render/pit/board.ts';
import { crewInput, served, type PitCar } from '../src/render/pit/plan.ts';
import { filmShot } from '../src/render/pit/film.ts';
import { noseLoose, noseOn, noseSet } from '../src/render/pit/nose.ts';
import { crewScene, fitted, lifts, NOSE, type CrewInput } from '../src/render/pit/moves.ts';

const stop = planStop({ at: 1000, penalty: 0, key: 'obraz', crew: 'sure', forceRetry: 2 });
const input = (step: number, more: Partial<CrewInput> = {}): CrewInput => ({
  toStall: 0,
  runFrom: 60,
  runTo: 25,
  side: 1,
  garage: 6,
  stop,
  step,
  old: 'M',
  fresh: 'H',
  ...more,
});

describe('ekipa na stanowisku', () => {
  it('gdy auto dojeżdża, ma na miejscach 17 osób: 12 przy kołach, dwa podnośniki, dwóch przy aucie i kontrolera', () => {
    for (const toStall of [25, 5, 0]) {
      const roles = crewScene(input(900, { toStall, stop: null })).figures.map((f) => f.role);
      const count = (r: string): number => roles.filter((x) => x === r).length;
      expect(roles).toHaveLength(17);
      expect([count('gun'), count('off'), count('on')]).toEqual([4, 4, 4]);
      expect([count('front'), count('rear'), count('steady'), count('control')]).toEqual([1, 1, 2, 1]);
    }
  });

  it('nikt nie skacze między klatkami, a zapytany dwa razy o ten sam krok daje ten sam obraz', () => {
    const end = { ...stop, release: stop.ready };
    let last = crewScene(input(stop.at));
    expect(crewScene(input(900, { toStall: 200, stop: null })).figures).toEqual([]);
    for (let step = stop.at + 0.5; step < stop.ready + 120; step += 0.5) {
      const now = crewScene(input(step, { stop: end }));
      now.figures.forEach((f, i) => {
        const p = last.figures[i]!;
        expect(Math.hypot(f.x - p.x, f.z - p.z)).toBeLessThan(0.05);
      });
      last = now;
    }
    expect(crewScene(input(1100.25))).toEqual(crewScene(input(1100.25)));
  });

  it('przy piaście nigdy nie ma dwóch opon naraz, a zdjęte i nowe koło nie wchodzą w siebie', () => {
    for (let step = stop.at; step < stop.ready; step += 0.5) {
      const { wheels } = crewScene(input(step));
      wheels.forEach((a, i) => {
        for (const b of wheels.slice(i + 1))
          expect(Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1], a.at[2] - b.at[2])).toBeGreaterThan(0.3);
      });
    }
    for (const w of stop.wheels) {
      expect(fitted(w, w.off[0] - 1)).toBe('old');
      expect(fitted(w, w.off[1])).toBe('none');
      expect(fitted(w, w.on[1])).toBe('new');
    }
  });

  it('koła schodzą dopiero z podniesionego auta, a auto rusza opuszczone', () => {
    for (const w of stop.wheels) expect(lifts(stop, w.off[0])).toEqual({ front: 1, rear: 1 });
    expect(lifts(stop, stop.ready)).toEqual({ front: 0, rear: 0 });
  });
});

describe('wymiana przodu', () => {
  const swap = planStop({ at: 1000, penalty: 0, key: 'nos', crew: 'sure', wing: true });
  const end = { ...swap, release: swap.ready };
  const at = (step: number, more: Partial<CrewInput> = {}): ReturnType<typeof crewScene> =>
    crewScene(input(step, { stop: end, wing: true, ...more }));
  const nose = swap.nose!;

  it('stary nos odchodzi od auta, a nowy ląduje na jego miejscu, bez podwójnego nosa i bez skoku', () => {
    const order: string[] = [];
    for (let step = swap.at; step < swap.ready; step++) {
      const on = noseOn(nose, step);
      if (order.at(-1) !== on) order.push(on);
      const held = at(step).noses.map((n) => n.fresh);
      expect(held.includes(true)).toBe(on !== 'new');
      if (on === 'old') expect(held.includes(false)).toBe(false);
    }
    expect(order).toEqual(['old', 'none', 'new']);
    // nos w rękach zaczyna i kończy dokładnie tam, gdzie jest na podniesionym aucie
    const seat = { at: [0, 0.1, 0], turn: 0 };
    const off = at(noseLoose(nose)).noses.find((n) => !n.fresh)!;
    const on = at(noseSet(nose) - 0.01).noses.find((n) => n.fresh)!;
    for (const n of [off, on]) {
      n.at.forEach((v, i) => expect(v).toBeCloseTo(seat.at[i]!, 2));
      expect(n.turn).toBeCloseTo(0, 2);
    }
  });

  it.each([1, -1] as const)(
    'ludzie i nosy nie skaczą, nie wchodzą w siebie ani w ścianę garażu (strona %s)',
    (side) => {
      for (const garage of [3.2, 4.2]) {
        let last = at(swap.at, { side, garage });
        for (let step = swap.at + 0.5; step < swap.ready + 60; step += 0.5) {
          const now = at(step, { side, garage });
          for (const f of now.figures) {
            const p = last.figures.find((x, i) => x.role === f.role && i === now.figures.indexOf(f));
            if (p) expect(Math.hypot(f.x - p.x, f.z - p.z), `${f.role} ${step}`).toBeLessThan(0.05);
            for (const o of now.figures)
              if (o !== f && step < swap.ready)
                expect(Math.hypot(o.x - f.x, o.z - f.z), `${f.role} i ${o.role}, krok ${step}`).toBeGreaterThan(0.4);
          }
          for (const n of now.noses) {
            const p = last.noses.find((x) => x.fresh === n.fresh);
            if (p) expect(Math.hypot(...n.at.map((v, i) => v - p.at[i]!))).toBeLessThan(0.07);
            const [x, z] = [NOSE[0] + n.at[0], n.at[2]];
            for (const f of now.figures)
              expect(Math.hypot(f.x - x, f.z - z), `nos i ${f.role}, krok ${step}`).toBeGreaterThan(0.75);
          }
          last = now;
        }
      }
    },
  );

  it('po odwołanej wymianie ekipa z nosem czeka obok, a bez uszkodzonego skrzydła w ogóle jej nie ma', () => {
    const plain = crewScene(input(stop.at + 90, { wing: true }));
    expect(plain.noses.map((n) => n.fresh)).toEqual([true]);
    expect(plain.figures).toHaveLength(19);
    expect(crewScene(input(stop.at + 90)).noses).toEqual([]);
  });
});

describe('tablica nad stanowiskiem', () => {
  const facts = { code: 'PRZ', place: 3, lap: 4, laps: 10, holdFor: null };
  const text = (plan: Stop | null, step: number, holdFor: string | null = null) =>
    boardText(
      { step, pit: { u: 0, phase: 'stop', box: 0, stop: plan, wing: null, old: 'M', fresh: 'H' } },
      { ...facts, holdFor },
    );

  it('pokazuje miejsce, opony i zegar, a powód dłuższego postoju dopiero wtedy, gdy go widać', () => {
    const [a, b] = [stop.wheels[2].gunOn[1], stop.wheels[2].done];
    expect(text(null, 900)).toEqual({
      head: 'PRZ   P3   OKR. 4/10',
      old: 'M',
      fresh: 'H',
      status: 'EKIPA GOTOWA',
      clock: '',
    });
    expect(text(stop, a - 1).status).toBe('ZMIANA KÓŁ');
    expect(text(stop, a).status).toBe('POPRAWKA: LEWE TYLNE');
    expect(text(stop, b).status).toBe('ZMIANA KÓŁ');
    expect(text(stop, stop.ready, 'lem').status).toBe('RUCH W ALEI, CZEKAJ');
    const gone = { ...stop, release: stop.ready };
    expect(text(gone, stop.ready + 400)).toMatchObject({
      status: 'JEDŹ',
      clock: ((stop.ready - stop.at) / 60).toFixed(1).replace('.', ','),
    });
  });
});

describe('kogo obsługuje ekipa', () => {
  const car = (id: string, more: Partial<NonNullable<PitCar['pit']>> | null, damage: Damage = INTACT): PitCar => ({
    ...{ id, step: 1000, damage },
    pit: more && { ...{ u: 100, phase: 'in', box: 0, stop: null, wing: null, old: 'M', fresh: 'H' }, ...more },
  });

  it('czeka tylko na auto, które już jest w alei, a przy wspólnym stanowisku najpierw na to, które stoi', () => {
    // rozkaz zjazdu auta jeszcze na torze niczego nie pokazuje
    expect(served([car('prz', null)]).size).toBe(0);
    // przejazd karny bez opon też nie
    expect(served([car('prz', { fresh: null })]).size).toBe(0);
    const queue = car('lem', { phase: 'queue' });
    const standing = car('prz', { phase: 'stop', stop });
    expect(served([queue, standing]).get(0)!.id).toBe('prz');
    const left = car('prz', { phase: 'out', stop: { ...stop, release: 1000 - 5 * 60 } });
    expect(served([left, queue]).get(0)!.id).toBe('lem');
  });

  it('nowy przód czeka tylko przy uszkodzonym skrzydle i gdy nikt nie odwołał wymiany', () => {
    const lane = pitLane(getTrack('monza'))!;
    const broken: Damage = { ...INTACT, wing: [0.8, 0] };
    const wing = (c: PitCar): boolean | undefined => crewInput(c, lane, 4.2).wing;
    expect(wing(car('prz', {}))).toBe(false);
    expect(wing(car('prz', {}, broken))).toBe(true);
    expect(wing(car('prz', { wing: false }, broken))).toBe(false);
    // po wymianie skrzydło w spisie jest już całe, a ekipa nadal kończy tę samą pracę
    const done = planStop({ at: 100, penalty: 0, key: 'nos', crew: 'sure', wing: true });
    expect(wing(car('prz', { stop: done }))).toBe(true);
  });
});

describe('koło przy piaście', () => {
  it('zdejmowane i zakładane obraca się razem z piastą, a w rękach już nie', () => {
    const w = stop.wheels[0];
    const at = (step: number, side: number) => crewScene(input(step)).wheels.find((x) => x.wheel === side)!;
    expect(at(w.off[0], 0).aligned).toBeCloseTo(1, 1);
    expect(at(w.off[1], 0).aligned).toBe(0);
    const last = crewScene(input(w.on[1] - 0.01)).wheels.filter((x) => x.wheel === 0 && x.compound === 'H')[0]!;
    expect(last.aligned).toBeCloseTo(1, 2);
  });
});

describe('ujęcia kamery', () => {
  it('idą po kolei: dojazd, zmiana kół, powrót', () => {
    const lane = pitLane(getTrack('monza'))!;
    const stall = lane.stalls[0]!;
    const shot = (u: number, phase: 'in' | 'stop' | 'out', sinceRelease: number | null = null) =>
      filmShot(lane, { u, phase, sinceRelease, rival: null }, stall)?.name;
    expect(shot(lane.enter, 'in')).toBeUndefined();
    expect(shot(stall - 80, 'in')).toBe('approach');
    expect(shot(stall - PIT.turnIn + 6, 'in')).toBe('change');
    expect(shot(stall, 'stop')).toBe('change');
    expect(shot(stall + 1, 'out', 0.3)).toBe('change');
    expect(shot(stall + 30, 'out', 3)).toBe('exit');
  });

  it('przy dłuższym postoju pokazują jego powód, a zwykły zostawiają w jednym ujęciu', () => {
    const lane = pitLane(getTrack('monza'))!;
    const stall = lane.stalls[0]!;
    const seen = (plan: Stop, waiting = false): string[] => {
      const names: string[] = [];
      for (let step = plan.at; step < plan.ready + 90; step++) {
        const facts = { u: stall, phase: 'stop', sinceRelease: null, rival: null, stop: plan, step, waiting } as const;
        const { name } = filmShot(lane, facts, stall)!;
        if (names.at(-1) !== name) names.push(name);
      }
      return names;
    };
    const plan = (more: Partial<StopOrder> = {}): Stop =>
      planStop({ at: 1000, penalty: 0, key: 'film', crew: 'sure', ...more });
    expect(seen(plan())).toEqual(['change']);
    expect(seen(plan({ forceRetry: 1 }))).toEqual(['change', 'wheel', 'change']);
    expect(seen(plan({ wing: true }))).toEqual(['change', 'nose', 'change']);
    expect(seen(plan(), true)).toEqual(['change', 'hold']);
  });

  it('kamera stoi przed bramą garażu i nad głowami na każdym torze', () => {
    for (const id of ['monza', 'monaco', 'spielberg', 'spa', 'interlagos', 'poznan']) {
      const lane = pitLane(getTrack(id))!;
      const stall = lane.stalls[0]!;
      for (const wheel of [0, 1, 2, 3]) {
        const plan = planStop({ at: 1000, penalty: 0, key: 'film', crew: 'sure', forceRetry: wheel });
        const step = plan.wheels[wheel]!.done - 1;
        const facts = { u: stall, phase: 'stop', sinceRelease: null, rival: null, stop: plan, step } as const;
        const { name, eye } = filmShot(lane, facts, stall)!;
        expect(name).toBe('wheel');
        expect(eye[2]).toBeLessThan(2.6);
        expect(eye[1]).toBeGreaterThan(2);
      }
    }
  });
});

describe('stan dla przycisków', () => {
  const start = (id: string): Race => {
    const race = new Race(trial(id)!.config);
    skipToTrial(race);
    return race;
  };

  it('każde koło przechodzi swoje stany, a zegar postoju po zielonym świetle stoi', () => {
    const race = start('kolo');
    race.submit({ type: 'pit', step: race.step, driverId: 'prz', compound: 'H', lap: TRIAL_LAP });
    while (race.car('prz').pit?.phase !== 'stop') race.advance();
    const seen = [0, 1, 2, 3].map(() => new Set<string>());
    while (!race.car('prz').pit!.stop!.release) {
      pitLive(race, 'prz')!.wheels.forEach((s, i) => seen[i]!.add(s));
      race.advance();
    }
    seen.forEach((s, i) =>
      expect([...s]).toEqual(['waiting', 'off', 'bare', 'on', ...(i === 3 ? ['retry'] : []), 'done']),
    );
    const { standing } = pitLive(race, 'prz')!;
    for (let k = 0; k < 60; k++) race.advance();
    expect(pitLive(race, 'prz')!.standing).toBe(standing);
    while (race.car('prz').pit) race.advance();
    expect(pitView(race, 'prz', null, tyreView(race, 'prz', null))!.summary).toBe(race.car('prz').pits[0]);
  });

  it('przed punktem decyzji uprzedza o ostatnim bezpiecznym zjeździe, a plan mówi, jak dojechać do mety', () => {
    const seen = (tempo: 'normal' | 'attack', laps: number, wear: number, lap: number) => {
      const grid = [{ driverId: 'prz', slot: 0, pace: 1, tempo, box: 0 }];
      const race = new Race({ trackId: 'monza', laps, grid });
      const car = race.car('prz');
      while (car.distance < race.track.length * (lap - 0.4)) race.advance();
      car.tyres = { ...car.tyres, wear };
      return pitView(race, 'prz', null, tyreView(race, 'prz', null))!;
    };
    // zapas na więcej niż jedno okrążenie: jeszcze nie ma pośpiechu
    expect(seen('normal', 10, 0.45, 5)).toMatchObject({ lastSafe: false, short: false });
    // zapas bliski zeru: to okrążenie jest ostatnie, a w ataku ten sam stan opon kończy się wcześniej
    expect(seen('normal', 10, 0.15, 5)).toMatchObject({ lastSafe: true, short: false });
    const wear = 0.26;
    expect([seen('normal', 10, wear, 5).lastSafe, seen('attack', 10, wear, 5).lastSafe]).toEqual([false, true]);
    // zjazd już na drugim okrążeniu: twarde z planu dojadą w tempie Normalnie do mety
    const early = seen('attack', 10, 0.15, 2);
    expect(early).toMatchObject({ lastSafe: true, short: false });
    expect(early.plan!.stops).toMatchObject([{ lap: 2, compound: 'H' }]);
  });

  it('na ostatnim okrążeniu mówi, że zjazdu już nie ma', () => {
    const race = start('czysty');
    while (race.car('prz').lap < race.config.laps) race.advance();
    expect(pitView(race, 'prz', null, tyreView(race, 'prz', null))!.blocked).toMatch(/przed metą/);
  });

  it('radio nie straszy rywalem, który stoi w alei', () => {
    const race = start('kolejka');
    const order = (): string[] => race.order().map((c) => c.driverId);
    while (race.car('lem').pit?.phase !== 'stop') race.advance();
    while (order().indexOf('lem') < order().indexOf('prz')) race.advance();
    while (order()[order().indexOf('prz') + 1] !== 'lem' && race.car('lem').pit) race.advance();
    expect(race.car('lem').pit).not.toBeNull();
    expect(radioFacts(race, 'prz', peopleFrom()).behind).toBeNull();
  });
});

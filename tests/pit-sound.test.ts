import { describe, expect, it } from 'vitest';
import type { Knock } from '../src/audio/mixer.ts';
import { pitRevs, PitSounds, stopMarks, type HeardPit } from '../src/audio/pit.ts';
import type { Scene } from '../src/audio/sound.ts';
import { clank, gunLoop, RATE, thud } from '../src/audio/synth.ts';
import { Race } from '../src/sim/race.ts';
import { skipToTrial, trial, type TrialId } from '../src/sim/pit/trials.ts';
import type { Stop } from '../src/sim/pit/crew.ts';

/** Gotowy postój gracza z próby. */
function stopOf(id: TrialId): Stop {
  const race = new Race(trial(id)!.config);
  skipToTrial(race);
  race.submit({ type: 'pit', step: race.step, driverId: 'prz', compound: 'M', lap: 2 });
  for (let i = 0; i < 60 * 90; i++) {
    race.advance();
    const stop = race.car('prz').pit?.stop;
    if (stop?.release) return stop;
  }
  throw new Error('nie było postoju');
}
const pit = (stop: Stop | null, toStall: number | null = null): HeardPit => ({
  ...{ stop, toStall, limiter: true, ahead: 0, side: 1 },
});
const scene = (step: number, heard: HeardPit | null, away = 0): Scene => ({
  cars: [{ id: 'prz', speed: 0, acceleration: 0, away, right: 0, pit: heard }],
  ...{ followed: 'prz', height: 12, cornering: 0, locked: false, lockedSide: 0, stands: 0, revs: 0, garage: false },
  step,
});
const listen = () => {
  const heard: Knock[] = [];
  return { heard, sounds: new PitSounds({ knock: (k) => heard.push(k) }) };
};

describe('dźwięk pracy mechaników', () => {
  const clean = stopOf('czysty');
  const wheel = stopOf('kolo');

  it('klucz brzmi dokładnie wtedy, gdy mechanik trzyma go przy kole', () => {
    const guns = stopMarks(clean).filter((m) => m.sound === 'gun');
    expect(guns).toHaveLength(8);
    for (const { gunOff, gunOn } of clean.wheels)
      for (const [from, to] of [gunOff, gunOn])
        expect(guns.some((g) => g.at === from && Math.abs(g.length! - (to - from) / 60) < 1e-9)).toBe(true);
    // cztery koła, cztery różne wysokości
    expect(new Set(guns.map((g) => g.rate)).size).toBe(8);
  });

  it('poprawkę słychać dziewiątym kluczem i tylko przy tym kole', () => {
    const guns = stopMarks(wheel).filter((m) => m.sound === 'gun');
    expect(guns).toHaveLength(9);
    const again = guns.find((g) => g.at === wheel.wheels[3].retry![0])!;
    expect(again.place[0]).toBeLessThan(0);
    expect(again.place[1]).toBeGreaterThan(0);
  });

  it('30 i 60 klatek dają te same odgłosy w tych samych chwilach', () => {
    const at = (every: number): string[] => {
      const { heard, sounds } = listen();
      const out: string[] = [];
      for (let step = clean.at - 20; step < clean.release! + 60; step += every) {
        const from = heard.length;
        sounds.frame(scene(step, pit(clean)));
        for (const k of heard.slice(from))
          out.push(`${k.sound} ${Math.round(step - every + k.after * 60)} ${k.rate.toFixed(3)} ${k.pan.toFixed(2)}`);
      }
      return out;
    };
    expect(at(2)).toEqual(at(1));
    expect(at(1)).toHaveLength(stopMarks(clean).length);
  });

  it('powrót do gry, rewanż i zmiana kamery niczego nie odtwarzają drugi raz', () => {
    const { heard, sounds } = listen();
    const end = clean.release! + 30;
    sounds.frame(scene(clean.at - 400, pit(null, 200)));
    // skok nad całym postojem
    sounds.frame(scene(end, pit(clean)));
    expect(heard).toHaveLength(0);
    sounds.frame(scene(10, null));
    for (let step = clean.at - 5; step < end; step++) sounds.frame(scene(step, pit(clean), step % 2 ? 0 : 9));
    expect(heard).toHaveLength(stopMarks(clean).length);
  });

  it('sąsiedni zespół jest cichszy, a daleki milczy', () => {
    const loudest = (away: number, id: string): number => {
      const { heard, sounds } = listen();
      for (let step = clean.at - 2; step < clean.release!; step++) {
        const s = scene(step, pit(clean), away);
        sounds.frame({ ...s, cars: s.cars.map((c) => ({ ...c, id })) });
      }
      return Math.max(0, ...heard.map((k) => k.level));
    };
    const [own, next, far] = [loudest(0, 'prz'), loudest(12, 'fer'), loudest(800, 'fer')];
    expect(next).toBeLessThan(own * 0.6);
    expect(next).toBeGreaterThan(0.05);
    expect(far).toBe(0);
  });

  it('ekipa wychodzi dopiero, gdy auto jedzie po opony', () => {
    const { heard, sounds } = listen();
    for (let u = 160, step = 0; u > 0; u -= 0.4, step++) sounds.frame(scene(step, pit(null, null)));
    expect(heard).toHaveLength(0);
    for (let u = 160, step = 1000; u > 0; u -= 0.4, step++) sounds.frame(scene(step, pit(null, u)));
    expect(heard.length).toBeGreaterThan(8);
  });

  it('silnik cichnie na stanowisku i wchodzi na obroty po opuszczeniu auta', () => {
    expect(pitRevs(pit(clean), clean.wheels[0].on[0])).toBe(0);
    expect(pitRevs(pit({ ...clean, release: null }), clean.down[1])).toBeGreaterThan(0.5);
  });

  it('próbki są krótkie, bez przesterowania i bez ciszy', () => {
    for (const data of [gunLoop(), thud(), clank()]) {
      expect(data.length).toBeLessThan(RATE);
      const peak = data.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
      expect(peak).toBeGreaterThan(0.85);
      expect(peak).toBeLessThanOrEqual(0.901);
    }
  });
});

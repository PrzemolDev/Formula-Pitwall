import { describe, expect, it } from 'vitest';
import { IDLE_RPM } from '../src/audio/drive.ts';
import { engineBankLoop, PROFILES } from '../src/audio/engines.ts';
import type { CarSound, Mixer } from '../src/audio/mixer.ts';
import { SAFETY_ENGINE, SAFETY_IDLE, SAFETY_MAX, SafetyDrive, SafetySound } from '../src/audio/safety-car.ts';
import { advance, type Scene } from '../src/audio/sound.ts';
import { skipToTrial, trial } from '../src/sim/pit/trials.ts';
import { Race } from '../src/sim/race.ts';
import { SAFETY_CAR_ID } from '../src/sim/seen.ts';

/** Cały wyjazd Safety Cara w próbie w Monako, od ruszenia do powrotu na miejsce. */
const outing = (() => {
  const { config, from } = trial('safety-car')!;
  const race = new Race(config);
  skipToTrial(race, from);
  const out: Array<{ speed: number; acceleration: number }> = [];
  for (let i = 0; i < 60 * 300; i++) {
    race.advance();
    const { speed, acceleration, pit } = race.control!.state.safetyCar!;
    if (pit?.phase !== 'stop') out.push({ speed, acceleration });
    else if (out.length) break;
  }
  return out;
})();

/** Siła tonu o podanym rzędzie (wielokrotności obrotów wału). */
function order(data: Float32Array, rpm: number, n: number): number {
  const w = (2 * Math.PI * n * rpm) / 60 / 44100;
  let [a, b] = [0, 0];
  data.forEach((v, i) => ([a, b] = [a + v * Math.cos(w * i), b + v * Math.sin(w * i)]));
  return Math.hypot(a, b) / data.length;
}

describe('dźwięk Safety Cara', () => {
  it('zmienia biegi po kolei, mieści się w obrotach V8 i nie skacze między biegami', () => {
    expect(outing.length).toBeGreaterThan(60 * 60);
    const drive = new SafetyDrive();
    let shifts = 0;
    let highest = 0;
    for (const { speed, acceleration } of outing) {
      const before = drive.gear;
      const shift = drive.update(speed, acceleration, 1 / 60);
      if (shift) shifts++;
      if (shift === 'up') expect(drive.braking).toBe(false);
      expect(Math.abs(drive.gear - before)).toBe(shift ? 1 : 0);
      expect(drive.rpm).toBeGreaterThanOrEqual(SAFETY_IDLE - 1);
      expect(drive.rpm).toBeLessThanOrEqual(SAFETY_MAX + 150);
      highest = Math.max(highest, drive.gear);
    }
    expect(highest).toBeGreaterThanOrEqual(5);
    // zmiana częściej niż co dwie sekundy brzmiałaby jak zepsuta skrzynia
    expect(shifts).toBeGreaterThan(8);
    expect(shifts).toBeLessThan(outing.length / 60 / 2);
  });

  it('przy 30, 60 i 144 klatkach na sekundę słychać te same zmiany biegów', () => {
    const shifts = (fps: number): string => {
      const d = { drive: new SafetyDrive(), waiting: 0, ...outing[0]! };
      let out = '';
      for (let i = 1; i / fps < outing.length / 60 - 0.1; i++) {
        const shift = advance(d, outing[Math.floor((i / fps) * 60 + 1e-6)]!, 1 / fps, 0);
        if (shift) out += shift === 'up' ? '+' : '-';
      }
      return out;
    };
    const normal = shifts(60);
    expect(shifts(30)).toBe(normal);
    expect(shifts(144)).toBe(normal);
  });

  it('bulgocze jak V8 z wałem krzyżowym i brzmi dużo niżej niż bolidy', () => {
    const rpm = 2700;
    const v8 = engineBankLoop(SAFETY_ENGINE, true, rpm);
    // zapłony to rząd 4, a bulgot daje rząd 1,5 i 2,5, których równy silnik nie ma
    expect(order(v8, rpm, 1.5)).toBeGreaterThan(order(v8, rpm, 2) * 3);
    expect(order(v8, rpm, 2.5)).toBeGreaterThan(order(v8, rpm, 3) * 3);
    expect(order(v8, rpm, 4)).toBeGreaterThan(order(v8, rpm, 3) * 5);
    const brightness = (d: Float32Array): number => {
      let [change, power] = [0, 0];
      for (let i = 1; i < d.length; i++) [change, power] = [change + (d[i]! - d[i - 1]!) ** 2, power + d[i]! ** 2];
      return Math.sqrt(change / power);
    };
    for (const p of Object.values(PROFILES))
      expect(brightness(engineBankLoop(SAFETY_ENGINE, true, SAFETY_ENGINE.anchors.at(-1)!))).toBeLessThan(
        brightness(engineBankLoop(p, true, p.anchors.at(-1)!)) * 0.8,
      );
    for (const load of [true, false])
      for (const at of SAFETY_ENGINE.anchors) {
        const d = engineBankLoop(SAFETY_ENGINE, load, at, 0.5);
        const step = d.reduce((most, v, i) => Math.max(most, Math.abs(v - d[Math.max(0, i - 1)]!)), 0);
        expect(Math.max(...d.map(Math.abs))).toBeLessThan(1);
        expect(Math.abs(d[0]! - d.at(-1)!)).toBeLessThanOrEqual(step);
      }
  });

  it('milczy przed wyścigiem i z daleka, z bliska ma jeden głos, a w ujęciu wyjazdu słychać go wyraźnie', () => {
    const heard: CarSound[] = [];
    let [voices, ready] = [new Set<string>(), 0];
    const mixer = {
      prepareSafety: () => ++ready > 3,
      car: (id: string, s: CarSound) => (voices.add(id), heard.push(s)),
      drop: (id: string) => voices.delete(id),
      ...{ roadShift: () => undefined, release: () => undefined, crackle: () => undefined },
    };
    const sound = new SafetySound(mixer as unknown as Mixer);
    const frame = (away: number, change: Partial<Scene> = {}, filmed = false): void => {
      const safety = { id: SAFETY_CAR_ID, speed: 30, acceleration: 1, away, right: 0, parked: false, filmed };
      const rest = { cornering: 0, locked: false, stands: 0, revs: 0, garage: false };
      sound.frame({ cars: [], safety, followed: 'prz', height: 30, ...rest, ...change }, 1 / 60);
    };
    for (let i = 0; i < 9; i++) frame(5, { garage: true });
    expect(heard).toHaveLength(0);
    frame(3000);
    expect(voices.size).toBe(0);
    frame(15);
    const near = heard.at(-1)!;
    expect(voices).toEqual(new Set([SAFETY_CAR_ID]));
    expect(near).toMatchObject({ mine: false, road: true, electric: 0 });
    expect(near.rpm).toBeLessThan(IDLE_RPM * 2);
    frame(0, { followed: SAFETY_CAR_ID });
    expect(heard.at(-1)).toMatchObject({ mine: true, pan: 0 });
    expect(heard.at(-1)!.level).toBeGreaterThan(near.level * 1.4);
    frame(3000);
    expect(voices.size).toBe(0);
    frame(3000, {}, true);
    expect(heard.at(-1)!.level).toBeGreaterThan(near.level);
    frame(15, { safety: null });
    expect(voices.size).toBe(0);
    // pauza albo menu: silnik nie może grać dalej w tle
    frame(5);
    expect(voices.size).toBe(1);
    sound.rest();
    expect(voices.size).toBe(0);
  });
});

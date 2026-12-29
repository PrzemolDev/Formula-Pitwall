import { describe, expect, it } from 'vitest';
import { Drive, IDLE_RPM, MAX_RPM } from '../src/audio/drive.ts';
import { anchorMix, engineBankLoop, heardRpm, PROFILES } from '../src/audio/engines.ts';
import { advance, distanceMix, stereo } from '../src/audio/sound.ts';
import { Surroundings } from '../src/audio/surroundings.ts';
import { click, engineLoop, kerbLoop, noiseLoop, pop, seamless, squealLoop } from '../src/audio/synth.ts';
import { Race } from '../src/sim/race.ts';
import { raceConfig } from '../src/sim/setup.ts';

describe('dźwięk', () => {
  it('silnik zmienia biegi po kolei, a obroty mieszczą się w zakresie przez cały wyścig', () => {
    const race = new Race(raceConfig(1));
    const drive = new Drive();
    const { driverId } = race.cars[0]!;
    let shifts = 0;
    let highest = 0;
    let last = 1;
    for (let i = 0; i < 60 * 100; i++) {
      race.advance();
      const { speed, acceleration } = race.car(driverId);
      if (drive.update(speed, acceleration, 1 / 60)) shifts++;
      expect(Math.abs(drive.gear - last)).toBeLessThanOrEqual(1);
      expect(drive.rpm).toBeGreaterThanOrEqual(IDLE_RPM - 1);
      expect(drive.rpm).toBeLessThanOrEqual(MAX_RPM + 300);
      last = drive.gear;
      highest = Math.max(highest, last);
    }
    expect(highest).toBe(8);
    // okrążenie Monzy to około 45 zmian biegu. Setki oznaczałyby skakanie między dwoma biegami
    expect(shifts).toBeGreaterThan(25);
    expect(shifts).toBeLessThan(90);
  });

  it('na postoju obroty rosną od gazu dodawanego przed startem', () => {
    const drive = new Drive();
    for (let i = 0; i < 60; i++) drive.update(0, 0, 1 / 60, 0);
    expect(drive.rpm).toBeCloseTo(IDLE_RPM, 0);
    for (let i = 0; i < 60; i++) drive.update(0, 0, 1 / 60, 1);
    expect(drive.rpm).toBeGreaterThan(9500);
  });

  it('dźwięki liczone w kodzie nie są przesterowane, a pętle nie mają trzasku na złączu', () => {
    for (const data of [
      engineLoop(true),
      engineLoop(false),
      noiseLoop(1, 5),
      pop(),
      click(),
      squealLoop(),
      kerbLoop(),
    ]) {
      expect(data.every((v) => Number.isFinite(v) && Math.abs(v) <= 1)).toBe(true);
      expect(Math.max(...data)).toBeGreaterThan(0.1);
    }
    // wolna fala, której koniec nie pasuje do początku: po złożeniu skok na złączu znika
    const wave = Float32Array.from({ length: 4000 }, (_, i) => Math.sin(i / 260));
    const loop = seamless(wave, 800);
    expect(loop.length).toBe(3200);
    expect(Math.abs(wave.at(-1)! - wave[0]!)).toBeGreaterThan(0.3);
    expect(Math.abs(loop.at(-1)! - loop[0]!)).toBeLessThan(0.01);
  });

  it('dalekie auto jest cichsze i bardziej przytłumione', () => {
    const near = distanceMix(0, 60);
    const far = distanceMix(400, 60);
    expect(far.level).toBeLessThan(near.level / 5);
    expect(far.clarity).toBeLessThan(near.clarity / 2);
  });

  it('trybuny rosną przy trybunach, wiwatują raz na przejazd, a klucze słychać tylko przed startem', () => {
    const levels = new Map<string, number>();
    const played: string[] = [];
    const named = (name: string) => name as unknown as AudioBuffer;
    const around = new Surroundings(
      { loop: (name, _, level) => void levels.set(name, level), play: (b) => void played.push(String(b)) },
      {
        ...{ crowd: named('crowd'), cheer: named('cheer'), meadow: named('meadow') },
        ...{ gunLong: named('gun'), gunShort: named('gun') },
      },
    );
    const run = (seconds: number, stands: number, garage: boolean): void => {
      for (let t = 0; t < seconds; t += 0.05) around.frame({ stands, near: 1, speed: 70, garage }, 0.05);
    };
    run(20, 0, true);
    expect(played.length).toBeGreaterThanOrEqual(3);
    expect(new Set(played)).toEqual(new Set(['gun']));
    const away = levels.get('crowd')!;
    played.length = 0;
    run(10, 1, false);
    expect(levels.get('crowd')).toBeGreaterThan(away * 5);
    run(10, 0, false);
    expect(played).toEqual(['cheer']);
  });

  it('przy 30, 60 i 144 klatkach na sekundę słychać te same zmiany biegów', () => {
    const race = new Race(raceConfig(1));
    const { driverId } = race.cars[0]!;
    const states = Array.from({ length: 60 * 95 }, () => {
      race.advance();
      const { speed, acceleration } = race.car(driverId);
      return { speed, acceleration };
    });
    const shifts = (fps: number): string => {
      const d = { drive: new Drive(), waiting: 0, ...states[0]! };
      let out = '';
      for (let i = 1; i / fps < states.length / 60 - 0.1; i++) {
        // tak jak w grze: obraz bierze stan z ostatniego policzonego kroku
        const shift = advance(d, states[Math.floor((i / fps) * 60 + 1e-6)]!, 1 / fps, 0);
        if (shift) out += shift === 'up' ? '+' : '-';
      }
      return out;
    };
    const normal = shifts(60);
    expect(normal.length).toBeGreaterThan(25);
    expect(shifts(30)).toBe(normal);
    expect(shifts(144)).toBe(normal);
  });

  it('oba profile mają równo głośne pętle bez trzasku na złączu, a V10 brzmi wyżej', () => {
    const brightness = (d: Float32Array): number => {
      let [change, power] = [0, 0];
      for (let i = 1; i < d.length; i++) [change, power] = [change + (d[i]! - d[i - 1]!) ** 2, power + d[i]! ** 2];
      return Math.sqrt(change / power);
    };
    const top: Record<string, number> = {};
    for (const p of Object.values(PROFILES)) {
      expect(heardRpm(p, IDLE_RPM)).toBeCloseTo(p.idle, 5);
      expect(heardRpm(p, MAX_RPM)).toBeCloseTo(p.top, 5);
      for (const load of [true, false])
        for (const rpm of p.anchors) {
          const d = engineBankLoop(p, load, rpm, 0.5);
          let [power, step] = [0, 0];
          for (let i = 0; i < d.length; i++) {
            power += d[i]! ** 2 / d.length;
            step = Math.max(step, Math.abs(d[i]! - d[Math.max(0, i - 1)]!));
          }
          expect(Math.sqrt(power)).toBeCloseTo(0.2, 3);
          expect(Math.abs(d[0]! - d.at(-1)!)).toBeLessThanOrEqual(step);
          if (load) top[p.id] = brightness(d);
        }
      for (let rpm = 3000; rpm < 20000; rpm += 250)
        expect(anchorMix(p.anchors, rpm).reduce((a, b) => a + b)).toBeCloseTo(1, 9);
    }
    expect(top['v10']!).toBeGreaterThan(top['v6']! * 1.5);
  });

  it('rywal obok jest słyszalnie z boku, a daleki nie ucieka do jednego ucha', () => {
    expect(stereo(-3, 3.5)).toBeLessThan(-0.35);
    expect(stereo(300, 3.5)).toBeLessThan(0.86);
    expect(stereo(0, 3.5)).toBeCloseTo(0, 9);
  });
});

/**
 * Próbki silnika Safety Cara: próba w Monako przechodzi przez ten sam mikser, co w grze.
 * node tools/probki/nagraj.mjs [katalog] safety
 */
import { Mixer } from '../../src/audio/mixer.ts';
import { DEFAULTS, Listener, type Scene } from '../../src/audio/sound.ts';
import { skipToTrial, trial } from '../../src/sim/pit/trials.ts';
import { Race } from '../../src/sim/race.ts';
import { SAFETY_CAR_ID } from '../../src/sim/seen.ts';

const RATE = 44100;
const STEP = 1 / 60;
/** Wysokość kamery w zwykłym widoku z góry (m). */
const HEIGHT = 30;

/** Jedna próba, zapisana z miejsca Safety Cara i z miejsca lidera. */
function scenes(): { own: Scene[]; leader: Scene[]; out: number; queue: number } {
  const { config, from } = trial('safety-car')!;
  const race = new Race(config);
  skipToTrial(race, from);
  const [own, leader]: [Scene[], Scene[]] = [[], []];
  let out = 0;
  let queue = 0;
  while (!race.over && own.length < 60 * 240) {
    race.advance();
    const sc = race.control!.state.safetyCar!;
    const parked = sc.pit?.phase === 'stop';
    if (!parked && !out) out = own.length;
    if (parked && out) break;
    const running = race.order().filter((c) => !c.out);
    const { length } = race.track;
    const scene = (at: { distance: number; lateral: number }, followed: string): Scene => {
      const place = (c: { distance: number; lateral: number }): { away: number; right: number } => {
        const along = ((((c.distance - at.distance + length / 2) % length) + length) % length) - length / 2;
        return { away: Math.hypot(along, c.lateral - at.lateral), right: c.lateral - at.lateral };
      };
      return {
        cars: running.map((c) => ({ id: c.driverId, speed: c.speed, acceleration: c.acceleration, ...place(c) })),
        safety: {
          id: SAFETY_CAR_ID,
          speed: sc.speed,
          acceleration: sc.acceleration,
          ...place(sc),
          parked,
          filmed: false,
        },
        ...{ followed, height: HEIGHT, cornering: 5, locked: false, stands: 0, revs: 0, garage: false },
      };
    };
    own.push(scene(sc, SAFETY_CAR_ID));
    leader.push(scene(running[0]!, running[0]!.driverId));
    if (!queue && out && leader.at(-1)!.safety!.away < 30) queue = leader.length;
  }
  return { own, leader, out, queue };
}

async function render(frames: readonly Scene[], only: 'safety' | 'others' | null): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.round(frames.length * STEP * RATE), RATE);
  const mixer = new Mixer(ctx);
  mixer.volume(DEFAULTS.volume ** 2 * 1.4, DEFAULTS);
  // pętle są gotowe przed początkiem nagrania, tak jak w grze na długo przed wyjazdem
  while (!mixer.prepareSafety());
  const listener = new Listener(mixer);
  const step = (i: number): void => {
    const scene = frames[i]!;
    listener.frame(
      only === 'safety' ? { ...scene, cars: [] } : only === 'others' ? { ...scene, safety: null } : scene,
      STEP,
    );
  };
  step(0);
  for (let i = 1; i < frames.length; i++)
    void ctx.suspend((Math.round((i * STEP * RATE) / 128) * 128) / RATE).then(() => {
      step(i);
      void ctx.resume();
    });
  return ctx.startRendering();
}

export async function safetyTakes(): Promise<Array<{ name: string; buffer: AudioBuffer }>> {
  const { own, leader, out, queue } = scenes();
  const drive = own.slice(out - 120, out + 60 * 46);
  const behind = leader.slice(queue, queue + 60 * 24);
  return [
    { name: 'safety-wyjazd', buffer: await render(drive, null) },
    { name: 'safety-kolejka', buffer: await render(behind, null) },
    { name: 'safety-sam-wyjazd', buffer: await render(drive, 'safety') },
    { name: 'safety-sam-kolejka', buffer: await render(behind, 'safety') },
    { name: 'safety-bez-kolejka', buffer: await render(behind, 'others') },
  ];
}

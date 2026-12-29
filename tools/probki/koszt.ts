/** Koszt dźwięku: ile czasu procesora zajmuje sekunda grania dla 1, 4 i 22 aut. node tools/probki/nagraj.mjs [katalog] koszt */
import type { ProfileId } from '../../src/audio/engines.ts';
import { Mixer } from '../../src/audio/mixer.ts';
import { FULL_VOICES, Listener, type Scene } from '../../src/audio/sound.ts';
import { Race } from '../../src/sim/race.ts';

const RATE = 48000;
const STEP = 1 / 60;
const SECONDS = 6;

/** Stawka rozciągnięta za jednym autem: każde następne jedzie 0,35 s później. */
function pack(cars: number): Scene[] {
  const race = new Race({ trackId: 'monza', laps: 1, grid: [{ driverId: 'a', slot: 0, pace: 1, tempo: 'normal' }] });
  const car = race.car('a');
  const path: Array<{ d: number; v: number; a: number }> = [];
  while (path.length < 60 * 45) {
    race.advance();
    path.push({ d: car.distance, v: car.speed, a: car.acceleration });
  }
  return Array.from({ length: SECONDS * 60 }, (_, i) => {
    const at = (k: number) => path[60 * 36 + i - k * 21]!;
    return {
      cars: Array.from({ length: cars }, (_, k) => {
        const { d, v, a } = at(k);
        return { id: `a${k}`, speed: v, acceleration: a, away: at(0).d - d, right: k % 2 ? 4 : -4 };
      }),
      ...{ followed: 'a0', height: 30, cornering: 5, locked: false, stands: 0.5, revs: 0, garage: false },
    };
  });
}

async function cost(profile: ProfileId, cars: number, limit: number): Promise<string> {
  const scenes = pack(cars);
  const ctx = new OfflineAudioContext(2, SECONDS * RATE, RATE);
  const built = performance.now();
  const mixer = new Mixer(ctx, profile);
  const making = performance.now() - built;
  mixer.volume(0.7, { engines: 0.8, rivals: 0.8, effects: 0.8, crew: 0.8, ambient: 0.8, radio: 0.9 });
  const listener = new Listener(mixer, limit);
  let main = 0;
  const step = (i: number): void => {
    const from = performance.now();
    listener.frame(scenes[i]!, STEP);
    main += performance.now() - from;
  };
  step(0);
  for (let i = 1; i < scenes.length; i++)
    void ctx.suspend((Math.round((i * STEP * RATE) / 128) * 128) / RATE).then(() => {
      step(i);
      void ctx.resume();
    });
  const from = performance.now();
  await ctx.startRendering();
  const all = performance.now() - from;
  const share = ((all - main) / 10 / SECONDS).toFixed(1);
  return `${profile} ${cars} aut, pełnych ${Math.min(cars, limit)}: dźwięk ${share}% rdzenia, sterowanie ${(main / scenes.length).toFixed(2)} ms na klatkę, start ${making.toFixed(0)} ms`;
}

export async function costs(): Promise<string[]> {
  const out: string[] = [];
  for (const profile of ['v10', 'v6'] as const)
    for (const [cars, limit] of [
      [1, FULL_VOICES],
      [4, FULL_VOICES],
      [22, FULL_VOICES],
      [22, 22],
    ] as const)
      out.push(await cost(profile, cars, limit));
  return out;
}

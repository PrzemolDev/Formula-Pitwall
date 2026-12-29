/** Dźwięk do filmów z gry: sceny zapisane przez film.mjs przechodzą przez ten sam mikser, co w grze. */
import type { ProfileId } from '../../src/audio/engines.ts';
import { Mixer, type Bus, type Cue } from '../../src/audio/mixer.ts';
import type { LineId } from '../../src/audio/radio.ts';
import { DEFAULTS, distanceMix, Listener, type Scene } from '../../src/audio/sound.ts';
import { loadRecordings, Surroundings } from '../../src/audio/surroundings.ts';
import { voiceClip } from '../../src/audio/voices.ts';

type Extra = ['cue', Cue] | ['say', LineId] | ['hush'] | ['hit', number, boolean];
export interface Recording {
  readonly frames: ReadonlyArray<{ scene: Scene; extra: readonly Extra[] }>;
  readonly parts: ReadonlyArray<{ from: number; to: number }>;
}
const RATE = 44100;
const STEP = 1 / 60;

/** Tylko jedna szyna, do pomiarów, albo wszystko. */
export async function filmSound(
  { frames }: Recording,
  profile: ProfileId,
  only: Bus | null = null,
): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.round(frames.length * STEP * RATE), RATE);
  const mixer = new Mixer(ctx, profile);
  const quiet = { engines: 0, rivals: 0, effects: 0, crew: 0, ambient: 0, radio: 0 };
  // tak samo liczy głośność gra
  mixer.volume(DEFAULTS.volume ** 2 * 1.4, only ? { ...quiet, [only]: DEFAULTS[only] } : DEFAULTS);
  const listener = new Listener(mixer);
  const around = new Surroundings(mixer, await loadRecordings(ctx));
  const clips = new Map<LineId, AudioBuffer>();
  for (const { extra } of frames)
    for (const e of extra) if (e[0] === 'say') clips.set(e[1], (await voiceClip(ctx, e[1]))!);
  const step = (i: number): void => {
    const { scene, extra } = frames[i]!;
    for (const e of extra) {
      if (e[0] === 'cue') mixer.cue(e[1]);
      else if (e[0] === 'say') mixer.say(clips.get(e[1])!);
      else if (e[0] === 'hush') mixer.hush();
      else mixer.hit(e[2] ? e[1] : e[1] * 0.25);
    }
    listener.frame(scene, STEP);
    const speed = scene.cars.find((c) => c.id === scene.followed)?.speed ?? 0;
    const near = distanceMix(0, scene.height).level;
    around.frame({ stands: scene.stands, near, speed, garage: scene.garage }, STEP);
  };
  step(0);
  for (let i = 1; i < frames.length; i++)
    void ctx.suspend((Math.round((i * STEP * RATE) / 128) * 128) / RATE).then(() => {
      step(i);
      void ctx.resume();
    });
  return ctx.startRendering();
}

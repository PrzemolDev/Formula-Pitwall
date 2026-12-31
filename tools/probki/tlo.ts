/**
 * Kwestie radia na najgłośniejszym tle: pełny gaz na prostej i ulewa. Każda jest nagrana trzy razy tym samym mikserem, co
 * w grze: sama, na pełnym gazie i w ulewie, a osobno samo tło, więc da się zmierzyć, o ile głos jest nad nim.
 */
import { Mixer } from '../../src/audio/mixer.ts';
import { DEFAULTS, Listener, type Scene } from '../../src/audio/sound.ts';
import type { Frame } from './przejazd.ts';

const RATE = 44100;
const STEP = 1 / 60;
/** Cisza przed pierwszą kwestią i między następnymi (s). */
const LEAD = 1.5;
const GAP = 0.9;

export interface Take {
  readonly name: string;
  readonly buffer: AudioBuffer;
}

const RAIN: Scene['rain'] = { falling: 1, pitRoof: 0, tunnel: 0, water: 1, puddle: 0.6, ahead: 12 };

/** Wszystkie kwestie z listy w jednym nagraniu na każde tło i plan, kiedy która się zaczyna. */
export async function backgrounds(frames: readonly Frame[]): Promise<{ takes: Take[]; plan: string }> {
  const ids = (await (await fetch('/glosy/lista.json')).json()) as string[];
  const probe = new OfflineAudioContext(1, 1, RATE);
  const clips = await Promise.all(
    ids.map(async (id) => probe.decodeAudioData(await (await fetch(`/glosy/${id}.wav`)).arrayBuffer())),
  );
  let at = LEAD;
  const starts = clips.map((c) => {
    const from = at;
    at += c.duration + GAP;
    return from;
  });
  // chwila z najszybszą jazdą na gazie, powtarzana bez końca: na prostej silnik jest najgłośniejszy
  const flat = [...frames].sort((a, b) => b.chase.cars[0]!.speed - a.chase.cars[0]!.speed)[0]!.chase;
  const makes = [
    ['cisza', null, true],
    ['gaz', flat, true],
    ['gaz-bez', flat, false],
    ['ulewa', { ...flat, rain: RAIN }, true],
    ['ulewa-bez', { ...flat, rain: RAIN }, false],
  ] as const;
  const takes: Take[] = [];
  for (const [name, scene, voices] of makes) {
    const ctx = new OfflineAudioContext(2, Math.round(at * RATE), RATE);
    const mixer = new Mixer(ctx, 'v10');
    mixer.volume(DEFAULTS.volume ** 2 * 1.4, DEFAULTS);
    const listener = new Listener(mixer);
    const plan = new Map<number, Array<() => void>>();
    const when = (t: number, f: () => void): void => {
      const q = (Math.round((t * RATE) / 128) * 128) / RATE;
      plan.set(q, [...(plan.get(q) ?? []), f]);
    };
    // tło trwa bez zmian, więc wystarczy je odświeżać kilka razy na sekundę po rozbiegu
    if (scene) for (let t = 0; t < at; t += t < 1 ? STEP : 0.25) when(t, () => listener.frame(scene, STEP));
    if (voices) clips.forEach((c, i) => when(starts[i]!, () => void mixer.say(c)));
    for (const [t, list] of plan) {
      const go = (): void => list.forEach((f) => f());
      if (t === 0) go();
      else if (t < at)
        void ctx.suspend(t).then(() => {
          go();
          void ctx.resume();
        });
    }
    takes.push({ name: `tlo-${name}`, buffer: await ctx.startRendering() });
  }
  return { takes, plan: JSON.stringify(ids.map((id, i) => [id, starts[i], clips[i]!.duration])) };
}

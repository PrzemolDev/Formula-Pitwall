/**
 * Nagrywa próbki dźwięku tym samym mikserem, którego używa gra, tylko do pliku zamiast do głośników.
 * Uruchomienie: node tools/probki/nagraj.mjs [katalog]
 */
import type { ProfileId } from '../../src/audio/engines.ts';
import { filmSound, type Recording } from './film.ts';
import { costs } from './koszt.ts';
import { BUSES, Mixer } from '../../src/audio/mixer.ts';
import { distanceMix, Listener, passing, type Scene } from '../../src/audio/sound.ts';
import { loadRecordings, Surroundings } from '../../src/audio/surroundings.ts';
import { Drive } from '../../src/audio/drive.ts';
import { safetyTakes } from './safety.ts';
import { backgrounds } from './tlo.ts';
import { drive, FROM, STEP, TO, WARM, type Frame } from './przejazd.ts';

const RATE = 44100;
/** Zdarzenia zastępcze: symulacja 0.3.1 nie zna tarek, a bolidy omijają je o niecały metr. */
export const KERBS = [
  { from: 25.55, to: 25.8, side: 1, pitch: 0.42, level: 1, bump: 0.5 },
  { from: 29.05, to: 29.95, side: 1, pitch: 0.95, level: 0.6, bump: 0.28 },
] as const;

function seeded(seed: number): void {
  Math.random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

interface Take {
  readonly name: string;
  readonly profile: ProfileId;
  readonly pick: (f: Frame) => Scene;
  readonly from: number;
  readonly to: number;
  /** Tylko jedna grupa dźwięków, do pomiarów. */
  readonly only?: 'engines' | 'effects' | 'mine';
  /** Bez jednego składnika: różnica dwóch nagrań pokazuje, co on wnosi. */
  readonly without?: 'electric' | 'squeal';
}

async function record(frames: readonly Frame[], take: Take): Promise<AudioBuffer> {
  seeded(4242);
  const start = take.from - WARM;
  const used = frames.filter((f) => f.time >= start && f.time < take.to);
  const ctx = new OfflineAudioContext(2, Math.round((take.to - start) * RATE), RATE);
  const mixer = new Mixer(ctx, take.profile);
  const level = (bus: string): number => (!take.only || take.only === bus ? 0.8 : 0);
  mixer.volume(0.7, {
    engines: take.only === 'mine' ? 0.8 : level('engines'),
    rivals: level('engines'),
    effects: level('effects'),
    crew: 0,
    ...{ ambient: take.only ? 0 : take.name.includes('torze') ? 0.4 : 0.8, radio: 0.9 },
  });
  if (take.without === 'electric') {
    const car = mixer.car.bind(mixer);
    mixer.car = (id, s) => car(id, { ...s, electric: 0 });
  }
  const listener = new Listener(mixer);
  const around = new Surroundings(mixer, await loadRecordings(ctx));
  const done = new Set<string>();
  const step = (i: number): void => {
    const f = used[i];
    if (!f) return;
    let scene = take.pick(f);
    if (take.without === 'squeal') scene = { ...scene, locked: false };
    listener.frame(scene, STEP);
    const me = scene.cars[0]!;
    const near = scene.trackside ? passing(me.away) : distanceMix(0, scene.height).level;
    around.frame({ stands: scene.stands, near, speed: scene.trackside ? 0 : me.speed, garage: false }, STEP);
    for (const [k, kerb] of KERBS.entries()) {
      if (f.time >= kerb.from && f.time < kerb.to) {
        mixer.kerb(kerb.side, near * kerb.level, me.speed, kerb.pitch);
        if (!done.has(`${k}`)) mixer.bump(kerb.side, near * kerb.bump);
        done.add(`${k}`);
      } else if (done.has(`${k}`) && !done.has(`${k}!`)) {
        done.add(`${k}!`);
        mixer.kerb(kerb.side, 0, 0, 1);
      }
    }
  };
  step(0);
  for (let i = 1; i < used.length; i++) {
    const at = (Math.round((i * STEP * RATE) / 128) * 128) / RATE;
    void ctx.suspend(at).then(() => {
      step(i);
      void ctx.resume();
    });
  }
  return ctx.startRendering();
}

const send = (name: string, body: BodyInit): Promise<Response> => fetch(`/zapis/${name}`, { method: 'POST', body });
async function save(name: string, buffer: AudioBuffer, warm = WARM): Promise<void> {
  const skip = Math.round(warm * RATE);
  const n = buffer.length - skip;
  const out = new Float32Array(n * 2);
  const [l, r] = [buffer.getChannelData(0), buffer.getChannelData(1)];
  for (let i = 0; i < n; i++) [out[2 * i], out[2 * i + 1]] = [l[skip + i]!, r[skip + i]!];
  await send(`${name}.f32`, out.buffer);
}

/** Kwestie po kolei przez radio z gry; with: sam głos albo głos na tle jazdy. */
async function radio(name: string, lines: readonly string[], frames: readonly Frame[] | null): Promise<void> {
  if (wanted && !name.includes(wanted)) return;
  seeded(99);
  const probe = new OfflineAudioContext(1, 1, RATE);
  const clips = await Promise.all(
    lines.map(async (l) => probe.decodeAudioData(await (await fetch(`/glosy/${l}.wav`)).arrayBuffer())),
  );
  const first = WARM + (frames ? 0.9 : 0.1);
  const starts: number[] = [];
  let at = first;
  for (const c of clips) {
    starts.push(at);
    at += c.duration + 0.75;
  }
  const ctx = new OfflineAudioContext(2, Math.round((at + (frames ? 1.6 : 0)) * RATE), RATE);
  const mixer = new Mixer(ctx, 'v10');
  mixer.volume(0.7, { engines: 0.8, rivals: 0.8, effects: 0.8, crew: 0.8, ambient: 0.8, radio: 0.9 });
  const listener = new Listener(mixer);
  // spokojniejszy kawałek prostej, zanim zacznie się hamowanie
  const used = frames?.filter((f) => f.time >= FROM + 3 - WARM) ?? [];
  const quantum = (t: number): number => (Math.round((t * RATE) / 128) * 128) / RATE;
  const plan = new Map<number, Array<() => void>>();
  const when = (t: number, f: () => void): void => {
    const q = quantum(t);
    plan.set(q, [...(plan.get(q) ?? []), f]);
  };
  used.forEach((f, i) => when(i * STEP, () => listener.frame(f.chase, STEP)));
  clips.forEach((c, i) => when(starts[i]!, () => void mixer.say(c)));
  for (const [t, list] of plan) {
    if (t === 0) list.forEach((f) => f());
    else if (t < ctx.length / RATE)
      void ctx.suspend(t).then(() => {
        list.forEach((f) => f());
        void ctx.resume();
      });
  }
  await save(name, await ctx.startRendering());
}

async function voices(frames: readonly Frame[]): Promise<void> {
  if (!(await fetch('/glosy/iA-box.wav')).ok) return;
  for (const v of ['A', 'B', 'C']) {
    await radio(
      `radio-inzynier-${v}`,
      ['box', 'broni', 'przed-nim', 'wygrana'].map((l) => `i${v}-${l}`),
      null,
    );
    await radio(
      `radio-kierowca-${v}`,
      ['ok-zjezdzam', 'widze', 'wibracje', 'dzieki'].map((l) => `k${v}-${l}`),
      null,
    );
  }
  await radio('radio-na-prostej', ['iA-box', 'kA-ok-zjezdzam'], frames);
}

/** Osobne pliki każdej grupy dźwięków, do pomiarów. */
const SPLIT = location.search.includes('grupy');
const wanted = new URLSearchParams(location.search).get('tylko');
async function samples(): Promise<void> {
  const { frames, events, outline } = drive();
  const chase = { pick: (f: Frame) => f.chase, from: FROM, to: TO };
  const side = { pick: (f: Frame) => f.side, from: 15.6, to: 27.8 };
  const takes: Take[] = (['v10', 'v6'] as const).flatMap((profile) => [
    { name: `${profile}-przejazd`, profile, ...chase },
    { name: `${profile}-przy-torze`, profile, ...side },
    { name: `${profile}-przejazd-silniki`, profile, ...chase, only: 'engines' as const },
    { name: `${profile}-moj-silnik`, profile, ...chase, only: 'mine' as const },
    { name: `${profile}-bez-pradu`, profile, ...chase, without: 'electric' as const },
    { name: `${profile}-bez-pisku`, profile, ...chase, without: 'squeal' as const },
  ]);
  const drives = new Map<string, Drive>();
  const log = frames
    .filter((f) => f.time >= FROM - WARM)
    .map((f) => ({
      t: +(f.time - FROM).toFixed(3),
      lock: f.locked,
      cars: f.cars.map((c) => {
        const d = drives.get(c.id) ?? new Drive();
        drives.set(c.id, d);
        const shift = d.update(c.speed, c.acceleration, STEP);
        const r = (v: number, k = 10): number => Math.round(v * k) / k;
        return {
          ...{
            id: c.id,
            x: r(c.x),
            z: r(c.z),
            s: r(c.s),
            lat: r(c.lateral, 100),
            kmh: r(c.speed * 3.6),
            a: r(c.acceleration),
          },
          ...{ gear: d.gear, rpm: r(d.rpm, 1), gas: r(d.throttle, 100), el: r(d.electric, 100), shift },
        };
      }),
    }));
  await send('przebieg.json', JSON.stringify({ log, events, outline, from: FROM, kerbs: KERBS }));
  for (const take of takes) {
    if (wanted && !take.name.includes(wanted)) continue;
    const t = performance.now();
    await save(take.name, await record(frames, take));
    await send('log', `${take.name}: ${((performance.now() - t) / 1000).toFixed(1)} s liczenia`);
  }
  await voices(frames);
}

try {
  if (wanted === 'tlo') {
    const { takes, plan } = await backgrounds(drive().frames);
    for (const { name, buffer } of takes) await save(name, buffer, 0);
    await send('plan.json', plan);
  } else if (wanted === 'koszt') for (const line of await costs()) await send('log', line);
  else if (wanted?.startsWith('safety')) {
    for (const { name, buffer } of await safetyTakes()) if (name.startsWith(wanted)) await save(name, buffer, 0);
  } else if (wanted?.startsWith('film-')) {
    const film = wanted.slice(5);
    const all = (await (await fetch(`/sceny/${film}.json`)).json()) as Recording;
    // cięcie w filmie to nowe nagranie, inaczej silnik ślizgałby się między obrotami
    for (const [i, { from, to }] of all.parts.entries())
      for (const only of SPLIT ? ([null, ...BUSES] as const) : [null]) {
        const part = { ...all, frames: all.frames.slice(from, to) };
        await save(`${film}-${i}${only ? `-${only}` : ''}`, await filmSound(part, 'v10', only), 0);
      }
  } else await samples();
  await send('koniec', 'ok');
} catch (e) {
  await send('koniec', `BŁĄD ${e instanceof Error ? e.stack : String(e)}`);
}

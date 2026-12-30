/**
 * Praca mechaników na słuch. Każdy odgłos wynika z planu postoju policzonego przez symulację, więc klucz odzywa się
 * dokładnie wtedy, gdy mechanik trzyma go przy kole, a poprawkę słychać tylko po tej stronie, po której się dzieje.
 */
import type { Stop } from '../sim/pit/crew.ts';
import { noseLoose, noseSet } from '../render/pit/nose.ts';
import type { Knock, Mixer } from './mixer.ts';
import type { Scene } from './sound.ts';

export interface HeardPit {
  readonly stop: Stop | null;
  readonly limiter: boolean;
  /** Metry do stanowiska podczas dojazdu po opony, inaczej null. */
  readonly toStall: number | null;
  /** O ile metrów w prawo na ekranie przesuwa metr do przodu i metr w prawą stronę auta. */
  readonly ahead: number;
  readonly side: number;
}

const STEPS = 60;
/** Miejsca przy aucie: metry do przodu i w prawo. Koła w kolejności z symulacji. */
const WHEELS = [
  [1.46, -0.8],
  [1.46, 0.8],
  [-1.94, -0.8],
  [-1.94, 0.8],
] as const;
type Place = readonly [ahead: number, side: number];
const NOSE: Place = [2.9, 0];
const TAIL: Place = [-2.8, 0];
const MIDDLE: Place = [0, 0];

export interface Mark extends Omit<Knock, 'pan' | 'after'> {
  /** Krok wyścigu, a przed zatrzymaniem metry do stanowiska. */
  readonly at: number;
  readonly place: Place;
}

/** Każde stanowisko ma trochę inny klucz, więc cztery naraz nie brzmią jak jedno nagranie. */
const TUNE = [1, 1.09, 0.93, 1.03];

/** Wszystkie odgłosy jednego postoju, w krokach symulacji. */
export function stopMarks(stop: Stop): Mark[] {
  const { frontUp, rearUp, wheels, down } = stop;
  const seconds = ([from, to]: readonly [number, number]): number => (to - from) / STEPS;
  const out: Mark[] = [
    { at: stop.at, place: MIDDLE, sound: 'rub', level: 0.16, rate: 2.4, length: 0.13 },
    { at: frontUp[0] + 3, place: NOSE, sound: 'clank', level: 0.34, rate: 0.92 },
    { at: frontUp[0] + 5, place: NOSE, sound: 'air', level: 0.07, rate: 0.9, length: 0.2 },
    { at: rearUp[0] + 4, place: TAIL, sound: 'clank', level: 0.36, rate: 0.78 },
    { at: rearUp[0] + 6, place: TAIL, sound: 'air', level: 0.07, rate: 0.8, length: 0.24 },
    { at: down[0] + 6, place: NOSE, sound: 'thud', level: 0.5, rate: 0.72 },
    { at: down[0] + 8, place: TAIL, sound: 'thud', level: 0.55, rate: 0.64 },
    { at: down[0] + 7, place: TAIL, sound: 'clank', level: 0.12, rate: 0.7 },
  ];
  wheels.forEach((w, i) => {
    const place = WHEELS[i]!;
    const tune = TUNE[i]!;
    const gun = (span: readonly [number, number], rate: number, level: number): void => {
      out.push({ at: span[0], place, sound: 'gun', level, rate: tune * rate, length: seconds(span) });
      // chwila po puszczeniu spustu: z klucza schodzi powietrze
      out.push({ at: span[1], place, sound: 'air', level: 0.07, rate: tune, length: 0.12 });
    };
    const latch = (at: number): void => {
      out.push({ at, place, sound: 'clank', level: 0.16, rate: 1.7 * tune });
    };
    gun(w.gunOff, 1.06, 0.3);
    out.push({ at: w.off[0], place, sound: 'rub', level: 0.13, rate: 1, length: 0.16 });
    // zdjęte koło staje na betonie, zanim mechanik odejdzie
    out.push({ at: w.off[1] + 3, place, sound: 'thud', level: 0.32, rate: 1.05 * tune });
    out.push({ at: w.on[1] - 3, place, sound: 'thud', level: 0.22, rate: 1.5 * tune });
    out.push({ at: w.on[1] - 2, place, sound: 'click', level: 0.2, rate: 0.6 * tune });
    gun(w.gunOn, 0.96, 0.3);
    if (w.retry) gun(w.retry, 0.84, 0.34);
    latch(w.done);
  });
  if (stop.nose) {
    // zatrzaski starego nosa, odstawienie, a potem nowy nos na prowadnicach i jego mocowania
    const [loose, set] = [noseLoose(stop.nose), noseSet(stop.nose)];
    for (const k of [0.3, 0.6, 0.85])
      out.push({
        ...{ at: Math.round(stop.nose.off[0] + k * (loose - stop.nose.off[0])), place: NOSE },
        ...{ sound: 'click', level: 0.2, rate: 0.7 + 0.2 * k },
      });
    out.push({ at: loose, place: NOSE, sound: 'rub', level: 0.16, rate: 0.9, length: 0.3 });
    out.push({ at: set, place: NOSE, sound: 'thud', level: 0.36, rate: 1.2 });
    out.push({ at: set + 2, place: NOSE, sound: 'clank', level: 0.2, rate: 1.4 });
    for (const k of [0.25, 0.5, 0.75, 1])
      out.push({
        ...{ at: Math.round(set + k * (stop.nose.on[1] - set)), place: NOSE },
        ...{ sound: 'click', level: 0.2, rate: 0.62 + 0.12 * k },
      });
  }
  return out.sort((a, b) => a.at - b.at);
}

/** Przygotowanie ekipy podczas dojazdu: at to metry do stanowiska, malejąco. */
export const PREPARING: readonly Mark[] = [
  ...[146, 139, 133, 126, 118, 112, 104, 97, 90, 84, 77].map((at, i): Mark => ({
    ...{ at, sound: 'thud', level: 0.13 + 0.05 * (i % 3), rate: 2.1 + 0.25 * (i % 4) },
    place: [i % 2 ? 2.5 : -2, i % 3 ? 3 : 4.5],
  })),
  { at: 122, place: [-1.9, 3], sound: 'rub', level: 0.15, rate: 0.8, length: 0.9 },
  { at: 100, place: [3.5, 2], sound: 'clank', level: 0.18, rate: 0.9 },
  { at: 72, place: [1.5, 2.5], sound: 'air', level: 0.1, rate: 1.1, length: 0.25 },
  { at: 60, place: [1.5, 1.5], sound: 'gun', level: 0.12, rate: 1.15, length: 0.12 },
].sort((a, b) => b.at - a.at) as Mark[];

/** Gaz na stanowisku: wolne obroty podczas zmiany kół, a po opuszczeniu auta kierowca szykuje się do ruszenia. */
export function pitRevs({ stop }: HeardPit, step: number): number {
  if (!stop || step < stop.down[0]) return 0;
  if (stop.release !== null && step >= stop.release) return 1;
  // zbyt długo czekające auto znowu schodzi z obrotów
  return step < stop.ready + 20 ? 0.75 : 0.3;
}

/** Większy skok kroku to powrót do gry albo nowy wyścig: zaległe klucze milczą. */
const JUMP = 30;
/** Klucze mają być na stanowisku najgłośniejsze. Inny zespół słychać ciszej, nawet z tej samej odległości. */
const MINE = 3;
const OTHERS = 1.6;

export class PitSounds {
  private readonly mixer: Pick<Mixer, 'knock'>;
  private readonly plans = new Map<string, { at: number; marks: Mark[] }>();
  private readonly metres = new Map<string, number>();
  private last: number | null = null;

  constructor(mixer: Pick<Mixer, 'knock'>) {
    this.mixer = mixer;
  }

  frame(scene: Scene): void {
    const { step } = scene;
    if (step === undefined) return;
    const { last } = this;
    this.last = step;
    if (last === null || step < last || step - last > JUMP) {
      this.plans.clear();
      this.metres.clear();
      return;
    }
    for (const car of scene.cars) {
      const { id, pit, away, right } = car;
      if (!pit) {
        this.plans.delete(id);
        this.metres.delete(id);
        continue;
      }
      const mine = id === scene.followed;
      const far = Math.hypot(away, scene.height * 0.35);
      const near = (mine ? MINE : OTHERS) / (1 + (far / 32) ** 1.6);
      if (near < 0.05) continue;
      const play = ({ place, at: _, ...sound }: Mark, after: number): void => {
        const x = right + place[0] * pit.ahead + place[1] * pit.side;
        this.mixer.knock({ ...sound, level: sound.level * near, pan: (0.8 * x) / (Math.abs(x) + 2.4), after });
      };
      if (pit.toStall !== null) {
        const from = this.metres.get(id) ?? pit.toStall;
        for (const m of PREPARING) if (m.at < from && m.at >= pit.toStall) play(m, 0);
        this.metres.set(id, pit.toStall);
      }
      const { stop } = pit;
      if (!stop) continue;
      let plan = this.plans.get(id);
      if (plan?.at !== stop.at) {
        plan = { at: stop.at, marks: stopMarks(stop) };
        this.plans.set(id, plan);
      }
      // odstępy wewnątrz klatki zostają dokładne, więc przy 30 i 60 klatkach rytm jest taki sam
      for (const m of plan.marks) if (m.at > last && m.at <= step) play(m, (m.at - last) / STEPS);
    }
  }
}

/**
 * Pogoda zmienna: przebieg opadu wylosowany przed wyścigiem i prognoza, którą widać na ekranie.
 *
 * Cały przebieg zna tylko strona prowadząca wyścig: serwer, a w grze solo ta przeglądarka. Co dziesięć sekund wydaje
 * decyzję: ile będzie padać za następne dziesięć i co mówi teraz prognoza. Decyzja trafia do wyścigu jak polecenie,
 * więc zapis, powtórka i dołączenie w trakcie odtwarzają tę samą pogodę, a znajomi, kierowcy komputera i inżynier znają
 * tylko prognozę. Same działania + - * /, bo każdy komputer musi dostać te same liczby.
 */
import { nextLuck } from './locks.ts';
import { DT, DYNAMIC, STEPS_PER_SECOND } from './params.ts';
import { trackInfo } from './track.ts';
import { WINDS } from './water-state.ts';

/**
 * Jaki przebieg ma pogoda. natural i lively losują go z ziarna, a pozostałe to powtarzalne próby: cycle od suchego przez
 * mżawkę i ulewę z powrotem, drying start w ulewie, shower krótki deszcz, finale deszcz na ostatnim okrążeniu, clear sucho.
 */
export type SkyPlan = 'natural' | 'lively' | 'cycle' | 'drying' | 'shower' | 'finale' | 'clear';
export const SKY_CHOICES: readonly SkyPlan[] = ['natural', 'lively', 'cycle', 'drying', 'shower', 'finale', 'clear'];

/** Zapowiadana zmiana. Czas liczy się od zgaśnięcia świateł (s). */
export interface Ahead {
  /** Najwcześniej i najpóźniej. */
  readonly from: number;
  readonly to: number;
  /** Jak mocno ma wtedy padać (0..1) i na ile to pewne (0..1). */
  readonly rain: number;
  readonly chance: number;
}
export type Outlook = readonly Ahead[];

/** Co o pogodzie wiadomo przed startem. Jest w konfiguracji wyścigu, więc widzą to wszyscy. */
export interface SkyStart {
  readonly rain: number;
  readonly cloud: number;
  /** Skąd nadchodzi front: numer kierunku. */
  readonly wind: number;
  /** Ile sekund trwa umowna jednostka zjawisk: w długim wyścigu więcej. */
  readonly unit: number;
  readonly outlook: Outlook;
}
/** Decyzja o pogodzie na następne SKY_EVERY kroków. */
export interface SkyChange {
  readonly rain: number;
  readonly cloud: number;
  readonly outlook: Outlook;
}
/** Opad w wyścigu: przechodzi płynnie od from do to. */
export interface SkyState {
  readonly rainFrom: number;
  readonly rainTo: number;
  readonly cloudFrom: number;
  readonly cloudTo: number;
  /** Krok, od którego trwa to przejście. */
  readonly since: number;
  readonly outlook: Outlook;
}
export const SKY_EVERY = 10 * STEPS_PER_SECOND;

export const skyAt = (start: SkyStart): SkyState => ({
  ...{ rainFrom: start.rain, rainTo: start.rain, cloudFrom: start.cloud, cloudTo: start.cloud },
  ...{ since: 0, outlook: start.outlook },
});
const passed = ({ since }: SkyState, step: number): number => {
  const part = (step - since) / SKY_EVERY;
  return part < 0 ? 0 : part > 1 ? 1 : part;
};
export const rainNow = (sky: SkyState, step: number): number =>
  sky.rainFrom + (sky.rainTo - sky.rainFrom) * passed(sky, step);
export const cloudNow = (sky: SkyState, step: number): number =>
  sky.cloudFrom + (sky.cloudTo - sky.cloudFrom) * passed(sky, step);
export const nextSky = (sky: SkyState, step: number, { rain, cloud, outlook }: SkyChange): SkyState => ({
  ...{ rainFrom: rainNow(sky, step), rainTo: rain, cloudFrom: cloudNow(sky, step), cloudTo: cloud },
  ...{ since: step, outlook },
});

/** Opad słowami: te same progi mają ekran, radio i komentarz. */
export type Falling = 'none' | 'drizzle' | 'rain' | 'storm';
export const fallingOf = (rain: number): Falling =>
  rain < DYNAMIC.words[0] ? 'none' : rain < DYNAMIC.words[1] ? 'drizzle' : rain < DYNAMIC.words[2] ? 'rain' : 'storm';

// ---- przebieg ----

/** Od chwili at przez ramp sekund opad przechodzi do rain. real: false to zapowiedź, z której nic nie będzie. */
interface Turn {
  readonly at: number;
  readonly ramp: number;
  readonly rain: number;
  readonly real: boolean;
  /** Stały błąd prognozy tej zmiany (-1..1): maleje razem z czasem, który do niej został. */
  readonly wrong: number;
  readonly mild: number;
}
interface Course {
  readonly start: number;
  readonly cloud: number;
  readonly turns: readonly Turn[];
}

/** Umowna jednostka zjawisk (s): na 5 okrążeniach deszcz narasta przez ponad pół okrążenia, a w pełnym wyścigu przez kilka. */
export function skyUnit(trackId: string, laps: number): number {
  const { lap } = trackInfo(trackId);
  const share = laps / DYNAMIC.unitLaps;
  return lap * (share < DYNAMIC.unit[0] ? DYNAMIC.unit[0] : share > DYNAMIC.unit[1] ? DYNAMIC.unit[1] : share);
}

function courseOf(trackId: string, laps: number, plan: SkyPlan, seed: number): Course {
  const { lap } = trackInfo(trackId);
  const whole = lap * laps;
  const unit = skyUnit(trackId, laps);
  let luck = seed >>> 0;
  const draw = (): number => (luck = nextLuck(luck)) / 4294967296;
  const between = (a: number, b: number): number => a + (b - a) * draw();
  const turn = (at: number, ramp: number, rain: number, real = true): Turn => ({
    ...{ at, ramp, rain, real },
    ...{ wrong: between(-1, 1), mild: between(-1, 1) },
  });
  const course = (start: number, cloud: number, turns: Turn[]): Course => ({ start, cloud, turns });

  switch (plan) {
    case 'clear':
      return course(0, 0.15, []);
    case 'cycle':
      return course(0, 0.5, [
        turn(whole * 0.1, unit * 0.5, 0.22),
        turn(whole * 0.27, unit * 0.7, 0.95),
        turn(whole * 0.5, unit * 0.7, 0),
      ]);
    case 'drying':
      return course(0.9, 1, [turn(whole * 0.12, unit * 0.8, 0)]);
    case 'shower':
      return course(0, 0.6, [turn(whole * 0.35, unit * 0.4, 0.24), turn(whole * 0.35 + unit * 0.9, unit * 0.4, 0)]);
    case 'finale':
      return course(0, 0.6, [turn(whole - lap * 1.2, unit * 0.5, 0.8)]);
  }

  const lively = plan === 'lively';
  const strength = (): number => {
    const kind = draw();
    // mżawka, deszcz albo ulewa
    return kind < 0.34 ? between(0.14, 0.26) : kind < 0.72 ? between(0.38, 0.62) : between(0.75, 1);
  };
  const turns: Turn[] = [];
  const wetStart = draw() < (lively ? DYNAMIC.wetStart[1] : DYNAMIC.wetStart[0]);
  const start = wetStart ? strength() : 0;
  let at = 0;
  let falling = start;
  if (!wetStart && draw() < (lively ? DYNAMIC.stayDry[1] : DYNAMIC.stayDry[0])) {
    // sucho do końca: bywa tylko chmura, która nic nie przyniesie
    const cloud = between(0.1, 0.7);
    if (cloud > 0.45) turns.push(turn(whole * between(0.25, 0.8), unit * 0.6, between(0.2, 0.5), false));
    return course(0, cloud, turns);
  }
  at = wetStart ? unit * between(0.8, 2.6) : whole * between(0.12, 0.72);
  while (at < whole * 0.97) {
    const ramp = unit * between(0.5, 1.2);
    if (falling > 0) {
      // zelżeje, wzmoże się albo ustanie
      const kind = draw();
      falling = kind < (lively ? 0.4 : 0.25) ? strength() : 0;
    } else falling = strength();
    turns.push(turn(at, ramp, falling));
    at += ramp + unit * (falling > 0 ? between(0.7, 3.2) : between(lively ? 1.5 : 3, lively ? 5 : 9));
  }
  return course(start, wetStart ? 1 : between(0.3, 0.7), turns);
}

const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

/** Zna cały przebieg. Ma go tylko strona prowadząca wyścig, a kierowcy i ekran dostają z niego same decyzje. */
export class SkySource {
  private readonly course: Course;
  private readonly unit: number;
  readonly wind: number;

  constructor(trackId: string, laps: number, plan: SkyPlan, seed: number) {
    this.course = courseOf(trackId, laps, plan, seed);
    this.unit = skyUnit(trackId, laps);
    this.wind = nextLuck(seed ^ 0x5bd1e995) % WINDS.length;
  }

  /** Prawdziwy opad w tej chwili wyścigu (s od zgaśnięcia świateł). */
  rainAt(time: number): number {
    let rain = this.course.start;
    for (const t of this.course.turns) {
      if (!t.real) continue;
      if (time <= t.at) break;
      rain += (t.rain - rain) * smooth((time - t.at) / t.ramp);
    }
    return rain;
  }

  /** Chmury gęstnieją przed deszczem, więc widać je wcześniej niż pierwsze krople. */
  private cloudAt(time: number): number {
    let cloud = Math.max(this.course.cloud, this.rainAt(time) > 0 ? 0.75 + this.rainAt(time) * 0.25 : 0);
    for (const t of this.course.turns) {
      if (t.rain === 0) continue;
      const left = (t.at - time) / this.unit;
      if (left < -0.5 && !t.real) continue;
      const dark = (t.real ? 0.7 + t.rain * 0.3 : 0.75) * smooth(1 - left / DYNAMIC.cloudAhead);
      if (left > 0 && dark > cloud) cloud = dark;
    }
    return cloud > 1 ? 1 : cloud;
  }

  /** Prognoza: im dalej do zmiany, tym szerszy przedział i mniejsza pewność. Bliżej poprawia się bez skoków. */
  private outlookAt(time: number): Outlook {
    const { unit } = this;
    const seen: Ahead[] = [];
    const five = (x: number): number => Math.round(x / 5) * 5;
    for (const t of this.course.turns) {
      const left = t.at - time;
      const far = left / unit;
      if (left <= 0 && t.real && left > -t.ramp) {
        // zmiana już trwa: do jej końca widać, dokąd zmierza
        seen.push({ from: five(time), to: five(t.at + t.ramp), rain: Math.round(t.rain * 20) / 20, chance: 0.95 });
        continue;
      }
      if (far <= 0 || far > DYNAMIC.horizon) continue;
      if (!t.real && far < DYNAMIC.falseUntil) continue;
      const part = far / DYNAMIC.horizon;
      const wide = unit * (0.1 + DYNAMIC.vague * far);
      const middle = t.at + t.wrong * wide * 0.7;
      const strength = t.rain === 0 ? 0 : t.rain + t.mild * 0.22 * part;
      const near = t.real ? DYNAMIC.sure[1] : 0.2;
      const chance = near + (DYNAMIC.sure[0] - near) * part;
      seen.push({
        from: five(Math.max(time, middle - wide)),
        to: five(Math.max(time + 5, middle + wide)),
        rain: strength <= 0 ? 0 : Math.round(Math.min(1, Math.max(0.1, strength)) * 20) / 20,
        chance: Math.round(chance * 20) / 20,
      });
      if (seen.length === 2) break;
    }
    return seen;
  }

  /** Decyzja wydana w tym kroku: opad i chmury za SKY_EVERY kroków i bieżąca prognoza. */
  changeAt(step: number, lightsOut: number): SkyChange {
    const now = (step - lightsOut) * DT;
    const then = now + SKY_EVERY * DT;
    const fine = (x: number): number => Math.round(x * 1000) / 1000;
    return { rain: fine(this.rainAt(then)), cloud: fine(this.cloudAt(then)), outlook: this.outlookAt(now) };
  }

  /** Co wiadomo przed startem. */
  get start(): SkyStart {
    const { rain, cloud, outlook } = this.changeAt(-SKY_EVERY, 0);
    return { rain, cloud, wind: this.wind, unit: this.unit, outlook };
  }
}

export const sameSky = (a: SkyState, b: SkyChange): boolean =>
  a.rainTo === b.rain && a.cloudTo === b.cloud && JSON.stringify(a.outlook) === JSON.stringify(b.outlook);

/** Spodziewany opad po tylu sekundach od teraz według samej prognozy: do planowania postojów i rad inżyniera. */
export function expectedRain(rain: number, outlook: Outlook, time: number, shift = 0): number {
  let now = rain;
  for (const a of outlook) {
    const at = a.from + (a.to - a.from) * (0.5 + shift / 2);
    if (time < at) break;
    // mało pewna zapowiedź liczy się tylko w części
    now += (a.rain - now) * (a.chance >= 0.7 ? 1 : a.chance);
  }
  return now;
}

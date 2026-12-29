/**
 * Silnik Safety Cara: podwójnie doładowane V8 z auta drogowego. Własny profil brzmienia, własna skrzynia i własne
 * zasady słyszalności. Tylko słucha wyścigu, tak jak reszta dźwięku.
 */
import type { Drive, Shift } from './drive.ts';
import type { EngineSound } from './engines.ts';
import type { Mixer } from './mixer.ts';
import { advance, distanceMix, passing, stereo, type HeardCar, type Scene } from './sound.ts';
import { CAR, SAFETY_CAR } from '../sim/params.ts';
import { SAFETY_CAR_ID } from '../sim/seen.ts';

export const SAFETY_IDLE = 750;
export const SAFETY_MAX = 7000;

/**
 * V8 z wałem krzyżowym: zapłony całego silnika są równe co 90 stopni, ale w jednym rzędzie cylindrów odstępy to
 * 180, 90, 180 i 270 stopni. Rzędy różnią się siłą i drogą spalin, więc nierówny rytm słychać jako bulgot.
 */
export const SAFETY_ENGINE: EngineSound = {
  ...{ name: 'V8 Biturbo', idle: SAFETY_IDLE, top: SAFETY_MAX },
  firing: [0, 90, 180, 270, 360, 450, 540, 630],
  bank: [0, 1, 0, 0, 1, 0, 1, 1],
  cylinder: [1, 0.95, 1.05, 0.92, 1.04, 0.97, 1.06, 0.93],
  second: [0.0006, 0.74],
  echo: [0.0046, 0.3],
  anchors: [900, 1600, 2700, 4200, 6200],
  load: {
    pipes: [
      [105, 80, 0.5],
      [200, 120, 0.72],
      [390, 210, 0.95],
      [780, 400, 1.05],
      [1500, 800, 1],
      [2700, 1300, 0.7],
    ],
    ...{ rise: 0.00012, fall: 0.0006, uneven: 0.14, jitter: 0.03, rough: 0.42, drive: 2, soft: 4600 },
  },
  coast: {
    pipes: [
      [90, 70, 0.65],
      [180, 110, 0.9],
      [350, 200, 0.9],
      [700, 380, 0.65],
      [1350, 700, 0.35],
    ],
    ...{ rise: 0.0002, fall: 0.001, uneven: 0.4, jitter: 0.06, rough: 0.35, drive: 1.1, soft: 2600 },
  },
  ...{ level: 1.15, overrun: 1.5, turbo: 0.35, electric: 0 },
};

/** Prędkość (km/h) przy najwyższych obrotach na kolejnych biegach. */
const TOP = [53, 87, 126, 172, 234, 283, 325];
/** Zmiana w górę: spokojna jazda i pełny gaz. W dół: podczas hamowania, przy spokojnej jeździe i po wciśnięciu gazu. */
const UP = [2900, 6700] as const;
const DOWN_BRAKING = 3300;
const DOWN = 1500;
const KICK = 3600;
/** Obroty, które trzyma sprzęgło podczas ruszania. */
const LAUNCH = 2600;
/** Najkrótszy czas między zmianami biegu i przed zmianą w przeciwną stronę (s). */
const HOLD = 0.22;
const TURN_BACK = 1.1;

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

/** Skrzynia i obroty odtworzone z prędkości i przyspieszenia Safety Cara. */
export class SafetyDrive implements Pick<Drive, 'update'> {
  gear = 1;
  rpm = SAFETY_IDLE;
  /** 0..1 */
  throttle = 0;
  braking = false;
  /** Doładowanie 0..1. */
  spool = 0;
  private since = 1;
  private lastShift: Shift = null;
  private blip = 0;
  /** Wolniej zmienny gaz: od niego zależy, jak długo skrzynia trzyma bieg. */
  private mood = 0;

  update(speed: number, acceleration: number, dt: number): Shift {
    this.since += dt;
    this.blip *= Math.exp(-dt / 0.11);
    if (speed < 0.5) {
      this.gear = 1;
      this.braking = false;
      this.follow('throttle', 0, dt, 0.12);
      this.follow('spool', 0, dt, 0.5);
      this.follow('mood', 0, dt, 0.5);
      this.follow('rpm', SAFETY_IDLE, dt, 0.3);
      return null;
    }
    const { power, traction } = SAFETY_CAR.params;
    const needed = acceleration + CAR.drag * speed * speed + CAR.rolling;
    const available = Math.min((power * CAR.power) / Math.max(speed, 5), traction * CAR.traction);
    this.braking = acceleration < -2.5;
    const pedal = this.braking ? 0 : clamp(needed / available, 0, 1);
    this.follow('throttle', Math.max(pedal, 0.75 * this.blip), dt, this.blip > 0.4 ? 0.02 : 0.09);
    this.follow('spool', pedal, dt, pedal > this.spool ? 0.45 : 0.35);
    this.follow('mood', pedal, dt, pedal > this.mood ? 0.15 : 4);

    const at = (gear: number): number => ((speed * 3.6) / TOP[gear - 1]!) * SAFETY_MAX;
    const up = UP[0] + (UP[1] - UP[0]) * this.mood;
    const down = this.braking ? DOWN_BRAKING : DOWN + (KICK - DOWN) * this.mood ** 2;
    let shift: Shift = null;
    if (this.since > HOLD) {
      if (!this.braking && this.gear < TOP.length && at(this.gear) > up) shift = 'up';
      // niższy bieg musi mieć zapas obrotów, inaczej skrzynia zaraz wróciłaby na wyższy
      else if (this.gear > 1 && at(this.gear) < down && at(this.gear - 1) < (this.braking ? 6300 : up * 0.94))
        shift = 'down';
    }
    if (shift && shift !== this.lastShift && this.since < TURN_BACK && at(this.gear) < SAFETY_MAX) shift = null;
    if (shift) {
      this.lastShift = shift;
      this.gear += shift === 'up' ? 1 : -1;
      this.since = 0;
      if (shift === 'down') this.blip = 1;
    }
    const slipping = this.gear === 1 ? SAFETY_IDLE + (LAUNCH - SAFETY_IDLE) * this.throttle : SAFETY_IDLE;
    this.follow('rpm', clamp(at(this.gear) * (1 + 0.06 * this.blip), slipping, SAFETY_MAX + 150), dt, 0.05);
    return shift;
  }

  private follow(key: 'rpm' | 'throttle' | 'spool' | 'mood', target: number, dt: number, time: number): void {
    this[key] += (target - this[key]) * (1 - Math.exp(-dt / time));
  }
}

/** Safety Car w scenie: na torze, w alei albo na swoim miejscu. */
export interface HeardSafety extends HeardCar {
  /** Stoi na swoim miejscu w alei z włączonym silnikiem. */
  readonly parked: boolean;
  /** Kamera pokazuje go z bliska, choć śledzi inne auto. */
  readonly filmed: boolean;
}

/** Auto drogowe jest cichsze od bolidu, więc z kokpitu lidera słychać je tylko z niewielkiej odległości. */
const LOUDNESS = 0.52;
/** Gdy kamera patrzy na Safety Car, gra głośniej, bo wtedy to on jest najważniejszy. */
const WATCHED = 1.15;
/** Od takiej głośności silnik dostaje głos i przy takiej go oddaje. */
const HEAR = 0.03;
const LOSE = 0.018;
/** Z tylu metrów słychać go w ujęciu wyjazdu z alei. */
const FILM = 12;
const SPEED_OF_SOUND = 343;

export class SafetySound {
  readonly drive = new SafetyDrive();
  private readonly mixer: Mixer;
  private readonly motion = { drive: this.drive, waiting: 0, speed: 0, acceleration: 0 };
  private here = false;
  private voiced = false;
  private away = 0;
  private doppler = 1;
  private quiet = 0;
  private pressed = false;

  constructor(mixer: Mixer) {
    this.mixer = mixer;
  }

  frame(scene: Scene, dt: number): void {
    const car = scene.safety;
    // pętle liczą się po jednej na klatkę, na długo przed wyjazdem
    const ready = car ? this.mixer.prepareSafety() : false;
    // na ekranach przed wyścigiem silnik jeszcze nie pracuje
    if (!car || scene.garage) {
      this.here = false;
      return this.silence();
    }
    const { motion, drive, mixer } = this;
    const { speed, acceleration } = car;
    const id = SAFETY_CAR_ID;
    if (!this.here) Object.assign(motion, { speed, acceleration });
    const shift = advance(motion, car, dt, 0);

    const watched = scene.followed === id;
    const away = car.filmed ? FILM : car.away;
    // cięcie kamery to nie jest ruch auta
    const closing = this.here && Math.abs(away - this.away) < 12 ? (this.away - away) / dt : 0;
    this.away = away;
    this.here = true;
    const doppler = SPEED_OF_SOUND / (SPEED_OF_SOUND - clamp(closing, -60, 60));
    this.doppler += (doppler - this.doppler) * (1 - Math.exp(-dt / 0.05));

    const mix = distanceMix(away, car.filmed ? 0 : scene.height);
    const near = scene.trackside ? passing(away) : mix.level;
    const level = watched ? WATCHED * Math.max(0.2, near) : LOUDNESS * (car.filmed ? 1.5 : 1) * near;
    if (!ready || level < (this.voiced ? LOSE : HEAR)) return this.silence();
    this.voiced = true;
    const { rpm, throttle, spool, braking } = drive;
    mixer.car(id, {
      ...{ rpm, throttle, spool, electric: 0, braking, doppler: this.doppler, level, speed, road: true },
      clarity: mix.clarity,
      pan: watched || car.filmed ? 0 : stereo(car.right, scene.trackside ? 14 : 3.5),
      mine: watched,
      facing: scene.trackside ? (car.facing ?? 0) : 0,
    });
    if (shift) mixer.roadShift(id, shift, throttle);
    const pressed = throttle > 0.55;
    if (this.pressed && !pressed) mixer.release(id, 0.02 + 0.05 * spool);
    this.pressed = pressed;
    // bulgot i pojedyncze strzały po odjęciu gazu, dopóki obroty nie spadną
    this.quiet -= dt;
    if (throttle < 0.12 && speed > 5 && rpm > 2400 && this.quiet <= 0) {
      this.quiet = 0.07 + Math.random() * 0.26;
      mixer.crackle(id, 0.05 + Math.random() * 0.13, 0.42 + Math.random() * 0.2);
    }
  }

  /** Pauza, menu albo wyniki: silnik milknie i oddaje swój głos. */
  rest(): void {
    this.here = false;
    this.silence();
  }

  private silence(): void {
    if (this.voiced) this.mixer.drop(SAFETY_CAR_ID);
    this.voiced = false;
  }
}

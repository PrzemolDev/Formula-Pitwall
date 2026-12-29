/**
 * Skrzynia biegów i obroty silnika na potrzeby dźwięku. Symulacja liczy tylko prędkość i przyspieszenie, a z nich da się
 * odtworzyć bieg, obroty i gaz. Niczego nie zmienia w wyścigu.
 */
import { CAR } from '../sim/params.ts';

/** Prędkość (km/h), przy której dany bieg osiąga najwyższe obroty. */
const TOP = [95, 130, 165, 200, 238, 278, 318, 362];
export const MAX_RPM = 12000;
export const IDLE_RPM = 4300;
const UP = 11700;
/** Podczas hamowania kierowca redukuje wcześniej, żeby silnik był gotowy na wyjście z zakrętu. */
const DOWN_BRAKING = 8900;
const DOWN = 7600;
/** Najkrótszy czas między zmianami biegu (s). */
const HOLD = 0.09;
/** ...a przy zmianie w przeciwną stronę: na granicy dwóch biegów skrzynia nie skacze tam i z powrotem. */
const TURN_BACK = 0.6;
/** Obroty, które sprzęgło trzyma podczas ruszania. */
const LAUNCH = 9800;
/** Ile sekund pełnego gazu trwa wspomaganie elektryczne, zanim wygaśnie. */
const BOOST_TIME = 5.5;

export type Shift = 'up' | 'down' | null;

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

export class Drive {
  gear = 1;
  rpm = IDLE_RPM;
  /** 0..1 */
  throttle = 0;
  braking = false;
  /** Doładowanie turbiny 0..1: goni gaz z opóźnieniem, a po jego odjęciu wolno opada. */
  spool = 0;
  /**
   * Napęd elektryczny: od 1 (pełne wspomaganie) do -1 (pełny odzysk). Symulacja nie liczy jeszcze energii, więc to
   * przybliżenie: wspomaganie pomaga przez pierwsze sekundy pełnego gazu, a odzysk działa podczas hamowania.
   */
  electric = 0;
  private since = 1;
  private lastShift: Shift = null;
  /** Skok obrotów przy redukcji: 1 zaraz po zmianie biegu, potem szybko gaśnie. */
  private blip = 0;
  /** Od ilu sekund kierowca trzyma pełny gaz. */
  private flat = 0;

  /** revs: ile gazu (0..1) kierowca dodaje na postoju, czekając na start. */
  update(speed: number, acceleration: number, dt: number, revs = 0): Shift {
    this.since += dt;
    this.blip *= Math.exp(-dt / 0.06);
    const kmh = speed * 3.6;
    if (speed < 0.5) {
      this.gear = 1;
      this.braking = false;
      this.follow('throttle', revs * 0.6, dt, 0.08);
      this.follow('rpm', IDLE_RPM + revs * 5600, dt, 0.12);
      this.follow('spool', revs * 0.5, dt, 0.5);
      this.follow('electric', 0, dt, 0.1);
      return null;
    }
    const needed = acceleration + CAR.drag * speed * speed + CAR.rolling;
    const available = Math.min(CAR.power / speed, CAR.traction + CAR.tractionAero * speed * speed);
    this.braking = acceleration < -4;
    const pedal = this.braking ? 0 : clamp(needed / available, 0, 1);
    this.follow('throttle', Math.max(pedal, 0.9 * this.blip), dt, this.blip > 0.4 ? 0.012 : 0.04);
    this.follow('spool', pedal, dt, pedal > this.spool ? 0.35 : 0.6);
    this.flat = pedal > 0.9 ? this.flat + dt : pedal < 0.5 ? 0 : this.flat;
    const boost = pedal * clamp((BOOST_TIME - this.flat) / 1.5, 0, 1);
    this.follow('electric', this.braking ? -clamp(-acceleration / 30, 0, 1) : boost, dt, 0.12);
    let shift: Shift = null;
    const at = (gear: number): number => (kmh / TOP[gear - 1]!) * MAX_RPM;
    if (this.since > HOLD) {
      if (this.gear < TOP.length && at(this.gear) > UP) shift = 'up';
      else if (this.gear > 1 && at(this.gear) < (this.braking ? DOWN_BRAKING : DOWN) && at(this.gear - 1) < UP)
        shift = 'down';
    }
    if (shift && shift !== this.lastShift && this.since < TURN_BACK) shift = null;
    if (shift) {
      this.lastShift = shift;
      this.gear += shift === 'up' ? 1 : -1;
      this.since = 0;
      if (shift === 'down') this.blip = 1;
    }
    const slipping = this.gear === 1 && this.throttle > 0.3 ? LAUNCH : IDLE_RPM;
    this.follow('rpm', clamp(at(this.gear) * (1 + 0.05 * this.blip), slipping, MAX_RPM + 300), dt, 0.022);
    return shift;
  }

  private follow(key: 'rpm' | 'throttle' | 'spool' | 'electric', target: number, dt: number, time: number): void {
    this[key] += (target - this[key]) * (1 - Math.exp(-dt / time));
  }
}

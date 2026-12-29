/**
 * Praca zawieszenia: czyste obliczenia, bez grafiki i bez wpływu na wyścig.
 *
 * Koło idzie dokładnie za podłożem, a nadwozie nadąża za nim na sprężynach, więc przechyla się chwilę później i zaraz się
 * uspokaja. Do tego dochodzą przyspieszenia: przy hamowaniu nos siada, a w zakręcie auto przechyla się na zewnątrz.
 * Bolid jest twardy, dlatego są to pojedyncze centymetry i około jednego stopnia, a przy podłożu pilnują tego zderzaki.
 *
 * Ruch sprężyny jest rozwiązany dokładnie, a nie krok po kroku, więc przy 30, 60 i 144 klatkach wygląda tak samo.
 */
import { WHEELS } from './wheels.ts';

/** Częstość drgań nadwozia (rad/s) i tłumienie, 1 to brak zakołysania. */
const FREQUENCY = 21;
const DAMPING = 0.5;
/** Ile nadwozia podnosi podłoże pod kołami. */
const FOLLOW = 0.75;
/** Przechył i pochylenie na 1 m/s² oraz ich granice (rad). */
const ROLL = 0.0005;
const PITCH = 0.00033;
const MAX_ROLL = 0.021;
const MAX_DIVE = 0.016;
const MAX_SQUAT = 0.007;
/** Najwięcej, o ile koło może schować się w nadwoziu (m): dalej pracują zderzaki. */
const TRAVEL = 0.04;
/** Najszybciej koło opada za krawężnikiem (m/s). */
const DROP = 1.4;
/** Po tak długiej przerwie to już inne miejsce, a nie jazda (s). */
const GAP = 0.25;

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

/** Odchylenie ciągnięte do celu przez sprężynę z tłumikiem. */
class Spring {
  value = 0;
  speed = 0;

  step(target: number, dt: number): void {
    const x = this.value - target;
    const slow = DAMPING * FREQUENCY;
    const wave = FREQUENCY * Math.sqrt(1 - DAMPING * DAMPING);
    const fade = Math.exp(-slow * dt);
    const [s, c] = [Math.sin(wave * dt), Math.cos(wave * dt)];
    const b = (this.speed + slow * x) / wave;
    this.value = target + fade * (x * c + b * s);
    this.speed = fade * (this.speed * c - ((slow * this.speed + FREQUENCY * FREQUENCY * x) / wave) * s);
  }

  rest(at: number): void {
    this.value = at;
    this.speed = 0;
  }
}

export interface Load {
  /** Podłoże pod każdym kołem ponad asfaltem (m), w kolejności WHEELS. */
  readonly ground: readonly number[];
  /** Przyspieszenie wzdłuż auta i w bok, w prawo dodatnie (m/s²). */
  readonly forward: number;
  readonly sideways: number;
}

const FRONT = WHEELS[0].x;
const BASE = WHEELS[0].x - WHEELS[2].x;
const TRACK = WHEELS[0].z + WHEELS[2].z;
/** Średnia, różnica przód-tył i prawo-lewo z czterech kół. */
const mean = (w: readonly number[]): number => (w[0]! + w[1]! + w[2]! + w[3]!) / 4;
const tilt = (w: readonly number[]): number => (w[0]! + w[1]! - w[2]! - w[3]!) / 2 / BASE;
const lean = (w: readonly number[]): number => (w[1]! + w[3]! - w[0]! - w[2]!) / 2 / TRACK;

export class Suspension {
  /** Uniesienie każdego koła (m). */
  readonly wheels = [0, 0, 0, 0];
  private readonly heave = new Spring();
  private readonly nose = new Spring();
  private readonly side = new Spring();

  /** Uniesienie nadwozia (m), pochylenie, dodatnie nosem w górę, i przechył, dodatni prawą stroną w górę (rad). */
  get body(): { readonly y: number; readonly pitch: number; readonly roll: number } {
    return { y: this.heave.value, pitch: this.nose.value, roll: this.side.value };
  }

  /** snap: nowe miejsce, nowy wyścig albo przewinięcie, więc nic nie ma się skąd rozkołysać. */
  update({ ground, forward, sideways }: Load, dt: number, snap: boolean): void {
    const pitch = clamp(forward * PITCH, -MAX_DIVE, MAX_SQUAT);
    const roll = clamp(sideways * ROLL, -MAX_ROLL, MAX_ROLL);
    const at = [mean(ground) * FOLLOW, tilt(ground) * FOLLOW + pitch, lean(ground) * FOLLOW + roll] as const;
    const parts = [this.heave, this.nose, this.side] as const;
    if (snap || dt > GAP) {
      ground.forEach((h, i) => (this.wheels[i] = h));
      parts.forEach((p, i) => p.rest(at[i]!));
    } else {
      // w górę od razu, żeby koło nie wchodziło w krawężnik, a w dół tak szybko, jak pozwala sprężyna
      ground.forEach((h, i) => (this.wheels[i] = Math.max(h, this.wheels[i]! - DROP * dt)));
      parts.forEach((p, i) => p.step(at[i]!, dt));
    }
    const { y, pitch: p, roll: r } = this.body;
    const over = WHEELS.map((w, i) => {
      const corner = y + p * (w.front ? FRONT : FRONT - BASE) + r * w.side * w.z;
      return Math.max(0, this.wheels[i]! - corner - TRAVEL);
    });
    if (over.some((v) => v > 0)) {
      this.heave.value += mean(over);
      this.nose.value += tilt(over);
      this.side.value += lean(over);
    }
  }
}

/**
 * Zegar odtwarzania: jak daleko policzyć wyścig w tej klatce. Serwer potwierdza kolejne kroki, a przeglądarka jedzie
 * odrobinę za nim, żeby nierówne docieranie wiadomości nie szarpało obrazem. Nigdy nie wyprzedza potwierdzenia,
 * więc nie musi zgadywać ani cofać aut.
 */
import { STEPS_PER_SECOND } from '../sim/params.ts';

/** Z ilu ostatnich potwierdzeń oceniamy nierówność łącza (około 2 s). */
const WINDOW = 40;
/** Najmniejsze i największe opóźnienie obrazu, w krokach. */
const LEAST = 4;
const MOST = 45;
/** Po większej różnicy (w krokach) obraz przeskakuje, zamiast powoli doganiać. */
const JUMP = 60;
/** Dłuższa przerwa między klatkami (ms) to zacięcie, na przykład po wczytaniu strony. Obraz i tak stał w miejscu. */
const STALL = 250;
/** Przez tyle ms po zacięciu obraz wraca do bieżącej chwili od razu, bo zaległe wiadomości dochodzą po kolei. */
const SETTLE = 600;

export class PlayClock {
  /** Krok, do którego wolno liczyć. */
  confirmed: number;
  /** Miejsce odtwarzania w krokach, z ułamkiem. */
  position: number;
  private samples: number[] = [];
  private frame = -Infinity;
  private stalled = -Infinity;

  constructor(step: number) {
    this.confirmed = this.position = step;
  }

  /** Serwer potwierdził kolejny krok; now w ms. */
  confirm(step: number, now: number): void {
    if (step <= this.confirmed) return;
    this.confirmed = step;
    this.samples.push(step - (now / 1000) * STEPS_PER_SECOND);
    if (this.samples.length > WINDOW) this.samples.shift();
  }

  /** O ile kroków obraz jest za serwerem, licząc od najszybszej wiadomości. */
  get delay(): number {
    if (!this.samples.length) return LEAST;
    const sorted = [...this.samples].sort((a, b) => b - a);
    // pojedyncza spóźniona wiadomość nie wydłuża opóźnienia na dwie sekundy
    const slow = sorted[Math.max(0, sorted.length - 2)]!;
    return Math.min(MOST, Math.max(LEAST, sorted[0]! - slow + LEAST));
  }

  /** Przesuwa odtwarzanie o czas klatki i zwraca, do którego kroku liczyć. */
  advance(seconds: number, now: number): number {
    if (now - this.frame > STALL) this.stalled = now;
    this.frame = now;
    const settling = now - this.stalled < SETTLE;
    // wiadomości, które czekały na koniec zacięcia, nie mówią nic o łączu
    if (settling && this.samples.length > 1) this.samples = [Math.max(...this.samples)];
    if (this.samples.length) {
      const wanted = Math.max(...this.samples) + (now / 1000) * STEPS_PER_SECOND - this.delay;
      const error = wanted - this.position;
      if (Math.abs(error) > (settling ? LEAST : JUMP))
        this.position = Math.max(this.position, Math.min(wanted, this.confirmed));
      // lekkie przyspieszenie albo zwolnienie, niewidoczne na torze
      else this.position += seconds * STEPS_PER_SECOND * (1 + Math.min(0.12, Math.max(-0.12, error * 0.02)));
    }
    this.position = Math.min(this.position, this.confirmed);
    return Math.floor(this.position);
  }
}

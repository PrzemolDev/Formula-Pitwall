/**
 * Kiedy podłoga auta trąca asfalt: czyste obliczenia dla obrazu, bez wpływu na wyścig.
 *
 * Iskry pojawiają się tylko przy prawdziwym zdarzeniu: zagłębieniu drogi pokonywanym z dużą prędkością, uderzeniu kołem
 * w wysoką tarkę albo jeździe bez opony. Każde zdarzenie daje jeden krótki snop, a potem chwilę przerwy.
 */

/** Poniżej tej prędkości (m/s) docisk jest za mały, żeby podłoga sięgnęła asfaltu. */
const FAST = 52;
/** Dodatkowe dociążenie w zagłębieniu drogi (m/s²) i wysokość tarki (m), od których podłoga trąca asfalt. */
const DIP = 3.6;
const KERB = 0.045;
/** Najkrótsza przerwa między snopami (s). */
const REST = 0.7;
/** Auto bez opony trze o asfalt najwyżej tak długo (s), a snopy są rzadsze niż klatki. */
const DRAG_FOR = 3;
const DRAG_REST = 0.16;

export interface Underside {
  readonly speed: number;
  /** Dociążenie z zagłębienia drogi (m/s²), dodatnie wciska auto w asfalt. */
  readonly dip: number;
  /** Najwyższe podłoże pod kołem ponad jezdnią (m). */
  readonly kerb: number;
  /** Koło bez opony albo urwane. */
  readonly bare: boolean;
}

export class FloorContact {
  private wait = 0;
  private down = false;
  private dragged = 0;

  /** Siła zetknięcia 0..1 w tej klatce; zwykle 0. */
  update({ speed, dip, kerb, bare }: Underside, dt: number, snap: boolean): number {
    if (snap) this.rest();
    if (dt <= 0) return 0;
    this.wait -= dt;
    if (bare && speed > 9) {
      this.dragged += dt;
      if (this.dragged > DRAG_FOR || this.wait > 0) return 0;
      this.wait = DRAG_REST;
      return Math.min(1, 0.2 + speed / 90);
    }
    if (!bare) this.dragged = 0;
    const push = Math.max(dip / DIP, kerb / KERB);
    const down = speed > FAST && push >= 1;
    // liczy się chwila zetknięcia, a nie cały czas jazdy po nierówności
    const hit = down && !this.down && this.wait <= 0;
    this.down = down;
    if (!hit) return 0;
    this.wait = REST;
    return Math.min(1, 0.35 + (push - 1) * 0.6);
  }

  rest(): void {
    this.wait = this.dragged = 0;
    this.down = false;
  }
}

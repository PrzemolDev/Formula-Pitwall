/**
 * Obraz 3D dopasowany do możliwości komputera. Gdy brakuje płynności, najpierw ubywa ozdób (kibice daleko od kamery,
 * odbicia lamp, drganie powietrza), potem znika rozmycie, a dopiero na końcu maleje rozdzielczość. Gdy płynność wraca,
 * wszystko wraca w odwrotnej kolejności, po jednym stopniu. Czysta matematyka, bez three.js, więc da się ją testować.
 *
 * Zapasu mocy nie da się odczytać z czasu klatki, bo ekran i tak rysuje najwyżej tyle razy na sekundę, ile potrafi.
 * Dlatego powrót jest próbą. Nieudana próba kończy się szybko, a następna przychodzi po dwa razy dłuższej przerwie, więc
 * za słaby komputer nie przeskakuje bez końca między dwiema rozdzielczościami.
 */

/** Części pełnej rozdzielczości wybranej przez gracza. */
const STEPS = [1, 0.82, 0.82 ** 2, 0.6] as const;
/** Typowa klatka dłuższa niż tyle (ms) to brak płynności, a krótsza niż ta druga: płynny obraz przy 60 Hz. */
const SLOW = 22;
const SMOOTH = 18;
/** Tyle wolnych klatek z rzędu obniża jakość; w trakcie próby powrotu wystarczy mniej. */
const FALL_AFTER = 120;
const FAIL_AFTER = 45;
/** Tyle płynnego obrazu (ms) poprzedza próbę: na początku i najwyżej. */
const FIRST_WAIT = 6000;
const LONGEST_WAIT = 240_000;
/** Spadek w takim czasie (ms) po powrocie oznacza, że próba się nie udała. */
const TRIAL = 15_000;

export class Fluency {
  private at = 0;
  private blurs = true;
  private rich = true;
  private slow = 0;
  private smooth = 0;
  private wait = FIRST_WAIT;
  private sinceRise = Infinity;

  /** Mnożnik rozdzielczości, najwyżej 1, czyli to, co wybrał gracz. */
  get scale(): number {
    return STEPS[this.at]!;
  }
  get blur(): boolean {
    return this.blurs;
  }
  /** Czy starcza mocy na komplet ozdób. */
  get decor(): boolean {
    return this.rich;
  }

  /** Nowy wybór gracza to nowy początek. */
  reset(): void {
    this.at = 0;
    this.blurs = this.rich = true;
    this.slow = this.smooth = 0;
    this.wait = FIRST_WAIT;
    this.sinceRise = Infinity;
  }
  allowBlur(): void {
    this.blurs = true;
  }

  /**
   * ms: typowy czas klatki z ostatnich; blurring: czy rozmycie teraz działa; decorated: czy profil gracza ma ozdoby, które
   * można odjąć. Zwraca true, gdy zmieniła się rozdzielczość.
   */
  frame(ms: number, blurring: boolean, decorated = true): boolean {
    this.sinceRise += ms;
    this.slow = ms > SLOW ? this.slow + 1 : Math.max(0, this.slow - 2);
    this.smooth = ms > SLOW ? 0 : this.smooth + (ms <= SMOOTH ? ms : 0);
    const trial = this.sinceRise < TRIAL;
    if (this.slow >= (trial ? FAIL_AFTER : FALL_AFTER)) return this.fall(blurring, decorated, trial);
    if (this.smooth < this.wait || (this.at === 0 && this.blurs && this.rich)) return false;
    this.smooth = this.sinceRise = 0;
    if (this.at === 0) {
      if (this.blurs) this.rich = true;
      this.blurs = true;
      return false;
    }
    this.at--;
    return true;
  }

  private fall(blurring: boolean, decorated: boolean, trial: boolean): boolean {
    this.slow = this.smooth = 0;
    this.sinceRise = Infinity;
    this.wait = trial ? Math.min(LONGEST_WAIT, this.wait * 2) : FIRST_WAIT;
    // ozdoby i rozmycie znikają, zanim ucierpi ostrość
    if (this.rich && decorated) {
      this.rich = false;
      return false;
    }
    if (this.blurs && blurring) {
      this.blurs = false;
      return false;
    }
    if (this.at === STEPS.length - 1) return false;
    this.at++;
    return true;
  }
}

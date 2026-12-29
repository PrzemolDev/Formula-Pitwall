/**
 * Ujęcia w scenariuszu z wypadkiem: najpierw bolid, który wypada z trasy, a potem Safety Car ruszający z alei. Czysta
 * matematyka, bez grafiki. Null oznacza zwykły widok. Wyłącza je ten sam wybór co ujęcia z boksu.
 */
/** Ujęcie wypadku trwa tyle sekund od utraty panowania, a Safety Cara tyle od ruszenia. */
export const CRASH_FILM = 7.5;
export const SAFETY_FILM = 5;

export interface AccidentShot {
  /** Oko: metry wzdłuż toru od auta, położenie w poprzek toru i wysokość nad jezdnią. */
  readonly back: number;
  readonly lateral: number;
  readonly up: number;
  /** Cel: metry przed autem i wysokość. */
  readonly ahead: number;
  readonly at: number;
  readonly fov: number;
}

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

/** Kamera jedzie przed bolidem nad jezdnią i patrzy wstecz, więc nie zasłania go dym ani kurz, a widać też urwane koło. */
export function crashShot(since: number, lateral: number, halfWidth: number): AccidentShot | null {
  if (since < 0 || since > CRASH_FILM) return null;
  const side = lateral < 0 ? -1 : 1;
  const close = clamp(since / 3, 0, 1);
  const eye = clamp(lateral - side * 5, -halfWidth * 0.7, halfWidth * 0.7);
  return { back: 4 * close - 19, lateral: eye, up: 4.4 - close, ahead: 2, at: 0.6, fov: 44 };
}

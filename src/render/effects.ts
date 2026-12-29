/**
 * Siła dodatków graficznych: 0 to obraz sprzed ich dodania i pominięty koszt, 1 to pełny efekt.
 *
 * Gracz nie widzi tych suwaków. Otwiera je tylko tryb deweloperski (adres gry z dopiskiem ?obraz, patrz
 * src/ui/effects-panel.ts), żeby dało się porównać obraz z efektem i bez niego w tym samym miejscu wyścigu.
 * Te same obiekty { value } trafiają do shaderów, więc zmiana działa od następnej klatki.
 */
export const EFFECTS = {
  contact: 'Cień kontaktowy pod autem',
  walls: 'Przyciemnienie pod bandami i garażami',
  soft: 'Miękkość cieni zależna od światła',
  tone: 'Światło na ekranie: jasne i ciemne szczegóły, barwy',
  ride: 'Praca zawieszenia i kół',
  wear: 'Guma, brud i ślady opon na jezdni',
  bits: 'Dym, iskry i krople',
  close: 'Dokładny bolid z bliska',
} as const;

export type Effect = keyof typeof EFFECTS;
export const EFFECT_NAMES = Object.keys(EFFECTS) as Effect[];
export const FX = Object.fromEntries(EFFECT_NAMES.map((e) => [e, { value: 1 }])) as Record<Effect, { value: number }>;

/** Ustawia wybrane siły; reszta zostaje. */
export function setLevels(levels: Partial<Record<Effect, number>>): void {
  for (const e of EFFECT_NAMES) {
    const v = levels[e];
    if (v !== undefined && Number.isFinite(v)) FX[e].value = Math.min(1, Math.max(0, v));
  }
}
export const levels = (): Record<Effect, number> =>
  Object.fromEntries(EFFECT_NAMES.map((e) => [e, FX[e].value])) as Record<Effect, number>;

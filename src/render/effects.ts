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
  light: 'Mocniejsze słońce i chłodniejszy cień',
  surface: 'Faktura asfaltu, trawy, żwiru i betonu',
  billow: 'Kłębiasta woda za autami: dwa pióropusze spod kół',
  bits: 'Dym, iskry i krople',
  paint: 'Połysk lakieru i splot karbonu na bolidach',
  close: 'Dokładny bolid z bliska',
  clouds: 'Cienie chmur',
  air: 'Przymglenie w oddali i niebo',
  eye: 'Jaśniej w tunelu i krótkie olśnienie po wyjeździe',
  shafts: 'Smugi światła pod reflektorami',
  heat: 'Drganie gorącego powietrza nad jezdnią (niskie ujęcia)',
  mirror: 'Odbicia bolidów i tablic w kałużach (próba, tylko niskie ujęcia)',
  crowd: 'Ruchomi kibice na trybunach',
  wind: 'Wiatr: flagi, drzewa i trawa',
  staff: 'Ruch ludzi zza band: sędziowie, fotografowie, kamery, ekipy',
  around: 'Okolica toru: samochody na drodze i lotnisko',
  helicopter: 'Śmigłowiec transmisji (próba, widać go tylko z szerokich ujęć)',
  live: 'Obraz z toru na telebimach (próba)',
  labels: 'Nazwy i metry obiektów przy torze (podgląd)',
} as const;

/**
 * Pokazowe światło do prób w narzędziach graficznych: 'wschod' albo 'zachod' (adres gry z dopiskiem ?obraz&swiatlo=zachod).
 * W wyścigu jest puste, bo pora dnia należy do symulacji, a ta zna tylko dzień i noc.
 */
export const DEMO: { light: '' | 'wschod' | 'zachod' } = { light: '' };

export type Effect = keyof typeof EFFECTS;
export const EFFECT_NAMES = Object.keys(EFFECTS) as Effect[];
/** Domyślnie wyłączone: próby i podgląd dla autora toru. */
const OFF: ReadonlySet<Effect> = new Set(['live', 'labels', 'helicopter', 'mirror']);
/** Siła, z którą efekt działa u gracza. */
export const usual = (e: Effect): 0 | 1 => (OFF.has(e) ? 0 : 1);
export const FX = Object.fromEntries(EFFECT_NAMES.map((e) => [e, { value: usual(e) as number }])) as Record<
  Effect,
  { value: number }
>;

/** Ustawia wybrane siły; reszta zostaje. */
export function setLevels(levels: Partial<Record<Effect, number>>): void {
  for (const e of EFFECT_NAMES) {
    const v = levels[e];
    if (v !== undefined && Number.isFinite(v)) FX[e].value = Math.min(1, Math.max(0, v));
  }
}
export const levels = (): Record<Effect, number> =>
  Object.fromEntries(EFFECT_NAMES.map((e) => [e, FX[e].value])) as Record<Effect, number>;

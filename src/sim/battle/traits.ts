/**
 * Osobowości kierowców. Wszyscy mają te same auta, opony i przepisy; różnią się tym, jak ważą swoje decyzje. Każda cecha
 * ma wartość od -1 do 1, a 0 to kierowca zrównoważony. Wartości zmienia się tylko tutaj: w grze nie ma do nich suwaków.
 */
export interface Traits {
  /** Gotowość do rozpoczęcia manewru. */
  readonly aggression: number;
  /** Czas reakcji taktycznej na zauważoną zmianę. Nie dotyczy hamowania, gdy grozi kontakt. */
  readonly reflex: number;
  /** Trafność wyboru między atakiem teraz i przygotowaniem następnego. */
  readonly racecraft: number;
  /** Stabilność wyboru pod presją. */
  readonly composure: number;
  /** Margines przed punktem hamowania. */
  readonly precision: number;
  /** Ocena strony zagrożenia i kosztu zamknięcia linii. */
  readonly defence: number;
  /** Jak szybko nowe obserwacje zmieniają zdanie o rywalu. */
  readonly adaptation: number;
  /** Ocena mokrej linii i dozowanie gazu w kałużach. */
  readonly rain: number;
}

export type Persona = 'balanced' | 'aggressive' | 'patient' | 'defender';
export const PERSONAS: Readonly<Record<Persona, Traits>> = {
  balanced: {
    ...{ aggression: 0, reflex: 0, racecraft: 0, composure: 0 },
    ...{ precision: 0, defence: 0, adaptation: 0, rain: 0 },
  },
  aggressive: {
    ...{ aggression: 1, reflex: 0.6, racecraft: -0.4, composure: -0.3 },
    ...{ precision: -0.5, defence: 0, adaptation: 0, rain: -0.4 },
  },
  patient: {
    ...{ aggression: -0.5, reflex: -0.3, racecraft: 1, composure: 0.5 },
    ...{ precision: 0.4, defence: -0.4, adaptation: 0.7, rain: 0.5 },
  },
  defender: {
    ...{ aggression: -0.4, reflex: 0.3, racecraft: 0, composure: 0.8 },
    ...{ precision: 0.3, defence: 1, adaptation: -0.2, rain: 0 },
  },
};
/** Nazwa charakteru i to, czego się po nim spodziewać: tyle widzi gracz przed startem. */
export const PERSONA_NAMES: Readonly<Record<Persona, readonly [string, string]>> = {
  balanced: ['zrównoważony', 'nie ma mocnej ani słabej strony'],
  aggressive: ['agresywny', 'atakuje wcześniej i z mniejszym zapasem'],
  patient: ['cierpliwy strateg', 'czeka na lepszą okazję i szybciej poznaje rywala'],
  defender: ['specjalista od obrony', 'lepiej wybiera linię obrony, rzadziej atakuje'],
};
export const PERSONA_IDS = Object.keys(PERSONAS) as readonly Persona[];
export const traitsOf = (persona: Persona | undefined): Traits => PERSONAS[persona ?? 'balanced'];

/** Co ile kroków kierowca ocenia walkę od nowa: od 4 (szybki refleks) do 8 (wolny). */
export const tacticalSteps = ({ reflex }: Traits, usual: number): number => usual - Math.round(2 * reflex);

/**
 * Taśma z wyścigiem: z konfiguracji i poleceń liczy cały przebieg jeszcze raz i co jakiś czas odkłada pełny stan. Dzięki
 * temu przewinięcie do dowolnej chwili daje dokładnie ten sam wyścig co oglądanie od startu.
 *
 * Taśma ma własne egzemplarze wyścigu. Nie zna sesji gry, nie wysyła poleceń i nie zapisuje wyników.
 */
import { pack, unpack } from '../../net/protocol.ts';
import { STEPS_PER_SECOND } from '../../sim/params.ts';
import { Race, type SavedRace } from '../../sim/race.ts';
import { refusal, stateHash, type Recording } from '../../sim/replay.ts';
import type { Command } from '../../sim/types.ts';
import { MomentLog, type Highlight } from './moments.ts';
import { Trail } from './trail.ts';

/** Najwięcej odłożonych stanów. Przy dłuższym wyścigu co drugi znika, a odstęp rośnie dwa razy. */
export const MOST_STATES = 120;
const FIRST_GAP = 10 * STEPS_PER_SECOND;
/** Tyle sekund po ostatnim kroku zapisu auta jeszcze jadą: ostatnia meta nie urywa się w pół klatki. */
const AFTER_END = 4;
/** Zegar sprawdza się co tyle kroków, bo samo pytanie o czas też kosztuje. */
const BATCH = 20;

/** Stan bez rejestrów: zdarzenia i polecenia są wspólne dla wszystkich stanów, więc wystarczy ich liczba. */
interface State {
  readonly step: number;
  readonly text: string;
  readonly events: number;
  readonly commands: number;
  readonly pending: readonly Command[];
}

export class Tape {
  readonly recording: Recording;
  /** Dlaczego nie da się pokazać tej powtórki. */
  problem: string | null;
  /** Ostatni krok powtórki; wyścig może się skończyć wcześniej, gdy wszystkie auta już stoją. */
  private readonly end: number;
  readonly trail = new Trail();
  /** Ważne chwile, od najwcześniejszej. Pełne dopiero wtedy, gdy taśma jest gotowa. */
  moments: readonly Highlight[] = [];
  private readonly log: MomentLog;
  private states: State[] = [];
  private gap = FIRST_GAP;
  /** Wyścig, który liczy taśmę od startu. Po przygotowaniu trzyma pełne rejestry zdarzeń i poleceń. */
  private source: Race | null = null;
  private checked = false;

  constructor(recording: Recording, me: string) {
    this.recording = recording;
    this.end = recording.step + AFTER_END * STEPS_PER_SECOND;
    this.log = new MomentLog(me);
    this.problem = refusal(recording);
    if (this.problem) return;
    try {
      this.source = new Race(recording.config);
      for (const c of recording.commands) this.source.submit(c);
      this.keep(this.source);
    } catch {
      this.fail();
    }
  }

  /** Ostatni krok, który można pokazać. */
  get last(): number {
    return this.source?.step ?? 0;
  }
  /** Ile zapisu jest już policzone, 0..1. */
  get progress(): number {
    return this.source ? Math.min(1, this.source.step / Math.max(1, this.end)) : 0;
  }
  get ready(): boolean {
    return !this.problem && !!this.source && this.done(this.source);
  }
  /** Pamięć odłożonych stanów w znakach, do pomiaru. */
  get size(): { readonly states: number; readonly characters: number } {
    return { states: this.states.length, characters: this.states.reduce((n, s) => n + s.text.length, 0) };
  }

  /** Liczy dalej najwyżej przez tyle milisekund. Zwraca true, gdy taśma jest gotowa albo nic z niej nie będzie. */
  prepare(ms: number): boolean {
    const race = this.source;
    if (!race || this.problem) return true;
    const until = performance.now() + ms;
    try {
      while (!this.done(race)) {
        for (let i = 0; i < BATCH && !this.done(race); i++) this.next(race);
        if (performance.now() >= until) break;
      }
    } catch {
      this.fail();
      return true;
    }
    if (!this.done(race)) return false;
    if (!this.checked) this.fail();
    else if (!this.moments.length) this.moments = this.log.finish(race);
    return true;
  }

  private done(race: Race): boolean {
    return race.step >= this.end || race.over;
  }
  private next(race: Race): void {
    race.advance();
    // zapis ma swój skrót stanu: gdy w tym samym kroku wychodzi inny, powtórka pokazałaby inny wyścig
    if (race.step === this.recording.step) this.checked = stateHash(race) === this.recording.hash;
    this.trail.note(race);
    this.log.note(race);
    if (race.step % this.gap === 0) this.keep(race);
  }
  private fail(): void {
    this.problem = 'Zapis nie zgadza się z tą wersją gry, więc powtórka pokazałaby inny wyścig.';
    this.source = null;
    this.states = [];
  }

  private keep(race: Race): void {
    const { events, log, pending, ...rest } = race.save();
    const text = pack({ ...rest, events: [], log: [], pending: [] });
    this.states.push({ step: race.step, text, events: events.length, commands: log.length, pending });
    if (this.states.length <= MOST_STATES) return;
    this.gap *= 2;
    this.states = this.states.filter((s) => s.step % this.gap === 0);
  }

  /** Krok ostatniego odłożonego stanu, od którego można dojść do podanej chwili. */
  nearest(step: number): number {
    return this.before(step).step;
  }
  private before(step: number): State {
    let best = this.states[0]!;
    for (const s of this.states) if (s.step <= step && s.step > best.step) best = s;
    return best;
  }

  /** Osobny egzemplarz wyścigu w najbliższej odłożonej chwili nie później niż w podanym kroku. */
  load(step: number): Race {
    const { text, events, commands, pending } = this.before(step);
    const { source, recording } = this;
    const saved = unpack<SavedRace>(text);
    return Race.load(recording.config, {
      ...saved,
      events: source!.events.slice(0, events),
      log: source!.log.slice(0, commands),
      pending,
    });
  }
}

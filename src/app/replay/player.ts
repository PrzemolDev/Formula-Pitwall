/**
 * Odtwarzacz powtórki. Ma własny wyścig wczytany z taśmy, własny zegar i własne wygładzanie ruchu. Z sesją gry łączy go
 * tylko zapis na wejściu, więc nie może niczego wysłać, naliczyć ani zmienić w wyniku.
 */
import type { CarPose, SafetyCarPose } from '../../render/view.ts';
import { STEPS_PER_SECOND } from '../../sim/params.ts';
import { FixedLoop } from '../../sim/loop.ts';
import type { Race } from '../../sim/race.ts';
import type { Recording } from '../../sim/replay.ts';
import type { RaceEvent } from '../../sim/types.ts';
import type { People } from '../people.ts';
import { Motion } from '../poses.ts';
import type { Highlight } from './moments.ts';
import { Tape } from './tape.ts';

export const RATES = [0.25, 0.5, 1, 2] as const;
export type Rate = (typeof RATES)[number];

/** Czym jest oglądany wyścig i dokąd wrócić po zamknięciu. */
export interface ReplaySource {
  readonly recording: Recording;
  readonly people: People;
  readonly me: string;
}

export class ReplayPlayer {
  readonly source: ReplaySource;
  readonly tape: Tape;
  playing = true;
  rate: Rate = 1;
  /** Odtwarza same ważne chwile, jedna po drugiej. */
  only = false;
  /** Następny obraz trzeba ustawić od razu, bez płynnego dojazdu. */
  cut = true;
  private shown: Race | null = null;
  private motion = new Motion();
  private loop = new FixedLoop(() => this.tick());
  private eventsRead = 0;

  constructor(source: ReplaySource) {
    this.source = source;
    this.tape = new Tape(source.recording, source.me);
  }

  /** Wyścig w oglądanej chwili albo null, zanim taśma będzie gotowa. */
  get race(): Race | null {
    return this.shown;
  }
  get step(): number {
    return this.shown?.step ?? 0;
  }

  /** Przygotowuje taśmę po kawałku. Gdy jest gotowa, ustawia początek. */
  prepare(ms: number): void {
    if (this.shown || !this.tape.prepare(ms) || this.tape.problem) return;
    this.seek(this.tape.moments[0]?.from ?? 0);
  }

  /** Jedna klatka. Zwraca zdarzenia, które właśnie zaszły na ekranie. */
  advance(seconds: number): readonly RaceEvent[] {
    const { shown } = this;
    if (!shown || !this.playing) return [];
    this.loop.rate = this.rate;
    // ukryta karta nie może przeskoczyć pół wyścigu
    this.loop.advance(Math.min(seconds, 0.25));
    const fresh = shown.events.slice(this.eventsRead);
    this.eventsRead = shown.events.length;
    if (this.only) this.toNextMoment();
    return fresh;
  }
  private tick(): void {
    const race = this.shown!;
    if (race.step >= this.tape.last) {
      this.playing = false;
      return;
    }
    this.motion.remember(race);
    race.advance();
  }
  /** Po końcu fragmentu przechodzi do następnego, a po ostatnim się zatrzymuje. */
  private toNextMoment(): void {
    const { moments } = this.tape;
    if (moments.some((m) => this.step >= m.from && this.step < m.to)) return;
    const next = moments.find((m) => m.from >= this.step);
    if (next) this.seek(next.from);
    else this.playing = false;
  }

  /**
   * Przewija do podanego kroku: bierze najbliższy odłożony stan i dolicza brakujące kroki. Zdarzenia sprzed tej chwili są
   * już przeczytane, więc iskry i dźwięki nie powtórzą się przy każdym przewinięciu.
   */
  seek(step: number): void {
    const { tape } = this;
    const to = Math.max(1, Math.min(tape.last, Math.round(step)));
    // w przód od obecnej chwili bywa bliżej niż od odłożonego stanu
    const here = this.shown;
    const race = here && here.step < to && here.step >= tape.nearest(to - 1) ? here : tape.load(to - 1);
    while (race.step < to - 1) race.advance();
    this.motion = new Motion();
    this.motion.remember(race);
    if (race.step < to) race.advance();
    this.shown = race;
    this.eventsRead = race.events.length;
    this.loop = new FixedLoop(() => this.tick());
    // stoi dokładnie w tym kroku, a nie pół klatki przed nim
    this.loop.alpha = 1;
    this.cut = true;
  }
  /** Przewinięcie o tyle sekund. */
  skip(seconds: number): void {
    this.only = false;
    this.seek(this.step + seconds * STEPS_PER_SECOND);
  }
  /** Zaczyna fragment: kilka sekund przed zdarzeniem. */
  open(moment: Highlight): void {
    this.seek(moment.from);
    this.playing = true;
  }
  /** Fragment, w którym jest oglądana chwila. */
  get moment(): Highlight | null {
    const inside = this.tape.moments.filter((m) => this.step >= m.from && this.step < m.to);
    return inside.reduce<Highlight | null>(
      (a, b) => (a && Math.abs(a.step - this.step) <= Math.abs(b.step - this.step) ? a : b),
      null,
    );
  }
  toggle(): void {
    if (!this.playing && this.step >= this.tape.last) this.seek(0);
    this.playing = !this.playing;
  }

  poses(): CarPose[] {
    return this.motion.poses(this.shown!, this.loop.alpha);
  }
  safety(): SafetyCarPose | null {
    return this.motion.safety(this.shown!, this.loop.alpha);
  }
}

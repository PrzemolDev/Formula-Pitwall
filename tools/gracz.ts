/**
 * Gracz, który słucha inżyniera: prawdziwe radio, prawdziwe rady i polecenia wysłane po chwili namysłu. Do pomiarów.
 */
import { Radio, type LineId } from '../src/audio/radio.ts';
import type { People } from '../src/app/people.ts';
import { pitView } from '../src/app/pit-view.ts';
import { radioFacts } from '../src/app/radio-facts.ts';
import { strategyTip, type Tip } from '../src/app/tip.ts';
import { tyreView, type TyreView } from '../src/app/tyres.ts';
import type { Compound, Tempo } from '../src/sim/params.ts';
import { suggested } from '../src/sim/pit/advice.ts';
import type { Race } from '../src/sim/race.ts';
import LINES from '../src/audio/glosy/kwestie.json' with { type: 'json' };

export interface Heard {
  readonly time: number;
  readonly id: LineId;
}
/** Co gracz robi po zdaniu inżyniera. */
type Action = { readonly box: true } | { readonly tempo: Tempo; readonly for?: number };
const ACTIONS: Partial<Record<LineId, Action>> = {
  'zjedz-teraz': { box: true },
  'zjedz-albo-zwolnij': { box: true },
  'pusty-tor': { box: true },
  'tani-postoj': { box: true },
  'zwolnij-dotrwaja': { tempo: 'save' },
  'nie-dotrwaja': { tempo: 'save' },
  'koncowka-normalnie': { tempo: 'normal' },
  'koncowka-oszczedzaj': { tempo: 'save' },
  'lider-zjechal': { tempo: 'attack', for: 60 },
  'rywal-zjechal': { tempo: 'attack', for: 60 },
  odpusc: { tempo: 'normal', for: 30 },
};

export class Player {
  readonly heard: Heard[] = [];
  /** Tempo, do którego gracz wraca po chwilowej radzie. */
  tempo: Tempo;
  tip: Tip | null = null;
  readonly boxAt: number[] = [];
  private readonly race: Race;
  private readonly me: string;
  private readonly delay: number;
  private readonly obey: (id: LineId) => boolean;
  private readonly radio: Radio;
  private readonly people: People = {};
  private view: TyreView | null = null;
  private seen = 0;
  private plans: Array<{ at: number; act: Action }> = [];
  private back: { at: number; tempo: Tempo } | null = null;

  /** delay: sekundy od końca zdania do kliknięcia. obey: których rad słucha. */
  constructor(race: Race, me: string, tempo: Tempo, delay = 1.5, obey: (id: LineId) => boolean = () => true) {
    this.race = race;
    this.me = me;
    this.tempo = tempo;
    this.delay = delay;
    this.obey = obey;
    this.radio = new Radio({ say: (id) => this.hear(id), hush: () => {} });
  }

  private hear(id: LineId): void {
    const { time } = this.race;
    this.heard.push({ time, id });
    const act = ACTIONS[id];
    if (act && this.obey(id)) this.plans.push({ at: time + LINES[id].seconds + this.delay, act });
  }

  /** Raz na dwa kroki, czyli 30 razy na sekundę, jak klatka gry. Wywoływane przed race.advance(). */
  look(): void {
    const { race, me, radio } = this;
    if (race.step % 2) return;
    const car = race.car(me);
    if (race.step % 30 === 0) {
      this.view = tyreView(race, me, this.view);
      this.tip = strategyTip(race, me, this.view, pitView(race, me, null, this.view));
    }
    const facts = radioFacts(race, me, this.people, this.tip);
    for (; this.seen < race.events.length; this.seen++) {
      const e = race.events[this.seen]!;
      if (e.driverId === me || e.rivalId === me || /^v?sc/.test(e.kind)) radio.event(e, facts);
    }
    radio.update(facts, 1 / 30);
    const due = this.plans.filter((p) => p.at <= race.time);
    this.plans = this.plans.filter((p) => p.at > race.time);
    for (const { act } of due) {
      if ('box' in act) this.box();
      else {
        this.set(act.tempo);
        if (act.for) this.back = { at: race.time + act.for, tempo: this.tempo };
        else this.tempo = act.tempo;
      }
    }
    if (this.back && race.time >= this.back.at) {
      this.set(this.back.tempo);
      this.back = null;
    }
    if (car.pit) this.back = null;
  }

  set(tempo: Tempo): void {
    const { race, me } = this;
    if (race.car(me).tempo !== tempo) race.submit({ type: 'tempo', step: race.step, driverId: me, tempo });
  }

  box(compound?: Compound): void {
    const { race, me } = this;
    const car = race.car(me);
    if (!race.pits || car.box || car.pit || car.burst || car.out) return;
    const lap = race.pits.nextLap(car);
    if (lap >= race.config.laps) return;
    const tyres = compound ?? suggested(race.track, race.config.laps - lap, car.tempo);
    this.boxAt.push(race.time);
    race.submit({ type: 'pit', step: race.step, driverId: me, compound: tyres, lap });
  }
}

/** Neutralizacja dla interfejsu: jeden pasek z tym, co obowiązuje gracza, i miejsce Safety Cara. Tylko odczyt. */
import type { Race } from '../sim/race.ts';

/** Tyle sekund po wznowieniu widać zieloną flagę. */
export const GREEN_TIME = 5;

export interface ControlView {
  readonly kind: 'vsc' | 'sc' | 'green';
  readonly title: string;
  readonly note: string;
  /** Najkrótsza wersja na telefon w pionie: zakaz wyprzedzania ma być widoczny także bez dźwięku. */
  readonly brief: string;
  /** Neutralizacja już się kończy, ale wyprzedzać wolno dopiero za linią mety. */
  readonly atLine?: true;
}

/** Safety Car poza swoim miejscem postoju. */
export interface SafetyCarSpot {
  readonly distance: number;
  /** Miejsce w alei (m) albo null na torze. */
  readonly u: number | null;
  readonly speed: number;
}

const BAN = 'nie wyprzedzaj';

export function controlView(race: Race, me: string): ControlView | null {
  const { control, phase } = race;
  if (!control || phase !== 'racing') return null;
  const { state } = control;
  const car = race.car(me);
  const held = state.held[race.cars.indexOf(car)]!;
  const vsc = (title: string, note: string): ControlView => ({ kind: 'vsc', title, note, brief: BAN });
  const sc = (title: string, note: string, brief = BAN): ControlView => ({ kind: 'sc', title, note, brief });
  switch (state.phase) {
    case 'vsc':
      return vsc('VSC', 'wszyscy jadą wolniej, nie wyprzedzaj');
    case 'vsc-ending':
      return vsc('Koniec VSC za chwilę', 'przygotuj się, jeszcze nie wyprzedzaj');
    case 'sc':
      if (!control.onTrack) return sc('Safety Car wyjeżdża', 'zwolnij i nie wyprzedzaj');
      if (state.formed === null) return sc('Safety Car na torze', 'stawka się zbiera, nie wyprzedzaj');
      return sc('Safety Car na torze', state.hazards.length ? 'służby pracują, nie wyprzedzaj' : 'nie wyprzedzaj');
    case 'sc-in':
      if (control.onTrack) return sc('Safety Car zjeżdża', 'na końcu tego okrążenia, nadal nie wyprzedzaj');
      return control.leader(race.cars) === car
        ? sc('Ty wznawiasz wyścig', 'na Atakuj ruszysz najwcześniej', 'ruszaj na Atakuj')
        : { ...sc('Zaraz restart', 'wyprzedzaj dopiero za linią mety', 'wyprzedzaj za metą'), atLine: true };
    default:
      if (held && !car.out && !car.burst && car.finishTime === null)
        return {
          ...{ kind: 'green', title: 'Zielona flaga', note: 'wyprzedzaj za linią mety', brief: 'wyprzedzaj za metą' },
          atLine: true,
        };
      return resumed(race)
        ? { kind: 'green', title: 'Zielona flaga', note: 'znów wolno wyprzedzać', brief: 'wolno wyprzedzać' }
        : null;
  }
}

/** Czy neutralizacja skończyła się przed chwilą. */
export function resumed({ events, time }: Race): boolean {
  for (let i = events.length - 1; i >= 0 && events[i]!.time > time - GREEN_TIME; i--)
    if (events[i]!.kind === 'vsc-end' || events[i]!.kind === 'sc-end') return true;
  return false;
}

export function safetyCarSpot({ control }: Race): SafetyCarSpot | null {
  const sc = control?.state.safetyCar;
  if (!sc || sc.pit?.phase === 'stop') return null;
  return { distance: sc.distance, u: sc.pit?.u ?? null, speed: sc.speed };
}

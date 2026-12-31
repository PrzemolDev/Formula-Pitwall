/**
 * Sesja wyścigu: jedyne miejsce, przez które polecenia graczy trafiają do symulacji.
 *
 * Ta sama klasa działa w przeglądarce, gdy gra się samemu, i na serwerze w Node.js, gdy gra się przez sieć:
 * klient wysyła tylko swoje polecenie, a serwer nadaje mu numer kroku i sprawdza, czy gracz prowadzi to auto.
 */
import type { Tempo } from './params.ts';
import { Race, type SavedRace } from './race.ts';
import { withPlayers } from './setup.ts';
import type { Command, Order, RaceConfig } from './types.ts';

export type CommandResult =
  { readonly ok: true; readonly command: Command } | { readonly ok: false; readonly reason: string };

export class RaceSession {
  readonly race: Race;
  private readonly seats: ReadonlyMap<string, string>;

  /** seats: identyfikator gracza → identyfikator jego jedynego kierowcy. saved: stan, od którego sesja się wznawia. */
  constructor(config: RaceConfig, seats: ReadonlyMap<string, string>, saved?: SavedRace) {
    const own = withPlayers(config, new Set(seats.values()));
    this.race = saved ? Race.load(own, saved) : new Race(own);
    if (new Set(seats.values()).size !== seats.size) throw new Error('Jedno auto może mieć tylko jednego gracza.');
    for (const driverId of seats.values()) this.race.car(driverId);
    this.seats = seats;
  }

  driverOf(clientId: string): string | undefined {
    return this.seats.get(clientId);
  }

  setTempo(clientId: string, driverId: string, tempo: Tempo): CommandResult {
    return this.order(clientId, driverId, { type: 'tempo', tempo });
  }

  /** Obrona. O tym, czy ma sens w tej chwili, rozstrzyga przepis w kroku wykonania, tak samo u każdego gracza. */
  defend(clientId: string, driverId: string): CommandResult {
    return this.order(clientId, driverId, { type: 'defend' });
  }

  /** Decyzja dyrekcji: włącza albo wyłącza cały system DRS. Nie jest poleceniem gracza, więc nie sprawdza miejsca. */
  direct(drsEnabled: boolean): void {
    const { step, cars } = this.race;
    this.race.submit({ type: 'direction', step, driverId: cars[0]!.driverId, drsEnabled });
  }

  order(clientId: string, driverId: string, order: Order): CommandResult {
    const command: Command = { ...order, step: this.race.step, driverId };
    if (this.seats.get(clientId) !== driverId) return { ok: false, reason: 'To nie jest Twoje auto.' };
    if (this.race.car(driverId).finishTime !== null) return { ok: false, reason: 'Ten kierowca już minął metę.' };
    if (this.race.car(driverId).out) return { ok: false, reason: 'To auto jest rozbite i wycofane z wyścigu.' };
    if (order.type === 'pit' && order.compound !== null && !this.race.allows(order.compound))
      return {
        ok: false,
        reason: this.race.track.wet
          ? 'W czasie ulewy zakłada się tylko opony deszczowe W.'
          : 'Opony deszczowe są tylko na ulewę.',
      };
    this.race.submit(command);
    return { ok: true, command };
  }
}

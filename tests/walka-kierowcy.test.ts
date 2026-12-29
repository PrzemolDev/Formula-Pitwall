import { describe, expect, it } from 'vitest';
import { CAR } from '../src/sim/params.ts';
import type { Race } from '../src/sim/race.ts';
import type { RaceEvent } from '../src/sim/types.ts';
import type { Duel, Outcome } from '../tools/walka.ts';

// narzędzie pomiaru sprawdza ten argument, żeby po wczytaniu nie zaczynać własnych prób
process.argv[2] = 'biblioteka';
const { duel } = await import('../tools/walka.ts');

/** Próba, w której rywal na starcie jest o `behind` kroków z przodu, a gracz jest odrobinę szybszy i atakuje. */
function attempt(t: Pick<Duel, 'place' | 'behind'> & Partial<Duel>): { o: Outcome; mine: RaceEvent[] } {
  let events: readonly RaceEvent[] = [];
  const o = duel({ pace: 1.004, rival: 'normal', me: 'attack', ...t }, (race) => (events = race.events));
  expect(o.contacts).toBe(0);
  expect(o.closest).toBeGreaterThan(0.1);
  return { o, mine: events.filter((e) => e.driverId === 'gracz') };
}

describe('kierowca atakujący broniącego się rywala (audyt 0.2.1, punkty 5–7)', () => {
  it('w szykanie atakuje po zewnętrznej i kończy manewr w drugim łuku', () => {
    for (const place of ['Rettifilo', 'Roggia'] as const) {
      const { o } = attempt({ place, behind: 24, q: 150, ...(place === 'Roggia' && { rival: 'save' }) });
      expect(o.q).toBe('wykonana');
      expect(o.apexSide).toBe('z');
      expect(o.turnIn).toBeLessThan(5.4);
      expect(o.kept).toBe(true);
    }
  });

  // do 0.4.6 ten atak się udawał, bo kierowca z góry znał tor, na który dopiero zjedzie broniący się; od 0.4.7 widzi
  // zjazd wtedy, gdy się zacznie, i na przejście na zewnątrz zostaje mu mniej miejsca
  it('zjazd rywala na Roggii widzi dopiero, gdy się zacznie: próbuje jeszcze po zewnętrznej i odpuszcza bez kontaktu', () => {
    const { o, mine } = attempt({ place: 'Roggia', behind: 17, q: 150 });
    expect(o.q).toBe('wykonana');
    expect(mine.map((e) => e.kind).slice(0, 3)).toEqual(['attack', 'switch', 'yield']);
    expect(o.kept).toBe(false);
  });

  it('gdy rywal zamknie wewnętrzną, raz przed hamowaniem przechodzi na drugą stronę', () => {
    for (const place of ['Roggia', 'Ascari'] as const) {
      const { o, mine } = attempt({ place, behind: 18, q: 150, ...(place === 'Roggia' && { rival: 'save' }) });
      expect(mine.filter((e) => e.kind === 'switch')).toHaveLength(1);
      expect(o.kept).toBe(true);
    }
  });

  // `behind` dobrane tak, żeby odstęp przy hamowaniu wynosił około 43 m, jak przed zmianą modelu jazdy
  it('bez szans na atak hamuje wcześniej i wychodzi z zakrętu szybciej niż rywal', () => {
    const { o, mine } = attempt({ place: 'Ascari', behind: 48, rival: 'save' });
    expect(o.exitMe).toBeGreaterThan(o.exitRival + 5);
    // rozpęd z lepszego wyjścia od razu daje następną próbę, a zwykła linia wystarcza bez osobnego planu wyjścia
    expect(mine.map((e) => e.kind)).toEqual(['attack']);
  });

  it('wykorzystuje chwilę, w której rywal utknął za trzecim autem', () => {
    const { o, mine } = attempt({ place: 'Rettifilo', behind: 24, leader: 30 });
    expect(mine.some((e) => e.kind === 'attack' && e.reason.endsWith('|trzeci'))).toBe(true);
    expect(o.kept).toBe(true);
  });

  it('dobra obrona rywala, który też jedzie na granicy, nadal wystarcza', () => {
    for (const place of ['Roggia', 'Ascari', 'Parabolica'] as const)
      expect(attempt({ place, behind: 24, rival: 'attack', q: 150 }).o.kept).toBe(false);
    // w pierwszej szykanie ta sama obrona zatrzymuje atak, gdy atakujący dojeżdża z nieco większej odległości
    for (const behind of [28, 30, 34, 38])
      expect(attempt({ place: 'Rettifilo', behind, rival: 'attack', q: 150 }).o.kept, `odstęp ${behind}`).toBe(false);
  });

  it('w pierwszej szykanie broniącego się rywala wolno minąć, ale tylko czysto', () => {
    let race!: Race;
    let beside = 0;
    let claim: { allowed: boolean } | null = null;
    const o = duel(
      { place: 'Rettifilo', behind: 24, rival: 'attack', me: 'attack', pace: 1.004, q: 150 },
      (now: Race) => {
        race = now;
        const [me, rival] = [now.car('gracz'), now.car('rywal')];
        if (Math.abs(me.distance - rival.distance) < CAR.length) {
          beside++;
          // obok siebie: między nadwoziami zostaje miejsce, a oba auta są całe na torze
          expect(Math.abs(me.lateral - rival.lateral) - CAR.width).toBeGreaterThan(0.3);
          for (const c of [me, rival])
            expect(Math.abs(c.lateral), c.driverId).toBeLessThanOrEqual(now.track.halfWidth - CAR.width / 2);
        }
        const { driver } = (now as unknown as { runtime: Array<{ driver: { claim: typeof claim } }> }).runtime[
          now.cars.indexOf(me)
        ]!;
        claim = driver.claim ?? claim;
      },
    );
    expect(o.q).toBe('wykonana');
    expect(beside).toBeGreaterThan(60);
    // przepis przyznał atakującemu miejsce po wewnętrznej, zanim auta skręciły
    expect(claim).toMatchObject({ allowed: true, inside: true });
    expect(o.contacts).toBe(0);
    expect(o.closest).toBeGreaterThan(0.3);
    const kinds = race.events.map((e) => e.kind);
    for (const kind of ['wide', 'spin', 'wall', 'limits', 'giveback'] as const) expect(kinds).not.toContain(kind);
    expect(race.officials.state.incidents).toHaveLength(0);
    expect(race.cars.map((c) => c.penalty)).toEqual([0, 0]);
    // pozycja jest utrzymana także 700 m za zakrętem
    expect(o.kept).toBe(true);
    expect(o.end).toBeGreaterThan(CAR.length);
  });
});

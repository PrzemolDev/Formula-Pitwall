import { describe, expect, it } from 'vitest';
import { cardFor, messageFor, nextMessage } from '../src/app/messages.ts';
import type { EventKind, RaceEvent } from '../src/sim/types.ts';

const event = (kind: EventKind, more: Partial<RaceEvent> = {}): RaceEvent => ({
  step: 1,
  time: 10,
  kind,
  driverId: 'prz',
  rivalId: 'lem',
  corner: 'Variante Ascari',
  lap: 2,
  inside: true,
  lead: 0,
  reason: '',
  rule: null,
  ...more,
});
const code = (id: string): string => id.toUpperCase();
const text = (e: RaceEvent, me = 'prz'): string | undefined => messageFor(e, me, code, 3)?.text;

describe('komunikaty dla gracza', () => {
  it('kontakt widzą obaj, z siłą uderzenia', () => {
    const hit = event('contact', { lead: 2 });
    expect(text(hit)).toBe('Kontakt z LEM: uderzenie');
    expect(text(hit, 'lem')).toBe('Kontakt z PRZ: uderzenie');
    expect(text(hit, 'fer')).toBeUndefined();
  });
  it('wiadomości o kontakcie nie zasłania od razu decyzja kierowcy, ale obrót już tak', () => {
    const hit = event('contact', { lead: 2 });
    const shown = messageFor(hit, 'prz', code, 3);
    const next = (kind: EventKind, time: number): string | undefined => {
      const e = event(kind, { time, reason: 'żółta flaga' });
      return nextMessage(shown, e, messageFor(e, 'prz', code, 3))?.text;
    };
    expect(next('yield', hit.time)).toBe('Kontakt z LEM: uderzenie');
    expect(next('spin', hit.time)).toMatch(/^Obrót!/);
    expect(next('yield', hit.time + 2)).toBe('Odpuszczasz: żółta flaga');
  });

  it('błąd własny i skutek uderzenia brzmią inaczej', () => {
    expect(text(event('wide', { rivalId: null, reason: 'za późne hamowanie' }))).toBe('Za późne hamowanie');
    expect(text(event('wide', { rivalId: null, reason: 'kontakt' }))).toBe('Uderzenie wypycha Cię z linii');
  });
  it('oddanie pozycji widzą obie strony, a decyzje sędziów mają kartę zamiast komunikatu', () => {
    expect(text(event('giveback'), 'lem')).toBe('PRZ musi oddać Ci pozycję');
    expect(text(event('gaveback'))).toBe('Pozycja oddana: P3');
    expect(text(event('ruling', { reason: 'penalty|x' }))).toBeUndefined();
  });
});

describe('karta sędziów', () => {
  const ruling = (outcome: string, lead = 0) =>
    event('ruling', { lead, reason: `${outcome}|za późne hamowanie`, rule: 'KARA-10' });
  it('podaje sekundy, powód, miejsce i przepis, inaczej dla ukaranego i dla poszkodowanego', () => {
    expect(cardFor(ruling('penalty', 10), 'prz', code)).toMatchObject({
      title: 'Kara dla Ciebie: +10 s',
      reason: 'za późne hamowanie, Variante Ascari',
      rule: 'KARA-10',
      tone: 'bad',
    });
    expect(cardFor(ruling('penalty', 10), 'lem', code)).toMatchObject({ title: 'Kara dla PRZ: +10 s', tone: 'good' });
  });
  it('ostrzeżenie, incydent wyścigowy i sprawa w toku; cudze sprawy nie zasłaniają ekranu', () => {
    expect(cardFor(ruling('warning'), 'prz', code)?.title).toBe('Ostrzeżenie dla Ciebie');
    expect(cardFor(ruling('racing'), 'prz', code)?.title).toBe('Incydent wyścigowy, bez kary');
    expect(cardFor(event('noted'), 'lem', code)?.title).toBe('Sędziowie sprawdzają kontakt z PRZ');
    expect(cardFor(ruling('penalty', 5), 'fer', code)).toBeNull();
  });
});

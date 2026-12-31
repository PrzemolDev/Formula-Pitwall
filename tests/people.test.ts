import { describe, expect, it } from 'vitest';
import { peopleFrom } from '../src/app/people.ts';

const codes = (names?: Record<string, string>): string =>
  Object.entries(peopleFrom(names))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, { name, code }]) => `${id} ${name} ${code}`)
    .join(', ');

describe('nazwy na panelach i podpisach aut', () => {
  it('auta komputera zachowują swoje nazwy, a zajęte mają nazwę gracza', () => {
    expect(codes()).toBe(
      'ber Bergen BER, fer Ferrand FER, kal Kalnis KAL, lem Lemar LEM, mir Miral MIR, nov Novari NOV, prz Gracz GRA, sor Sorel SOR, tor Torvik TOR, var Varga VAR',
    );
    expect(codes({ prz: 'Marta', lem: 'Olek' })).toBe(
      'ber Bergen BER, fer Ferrand FER, kal Kalnis KAL, lem Olek OLE, mir Miral MIR, nov Novari NOV, prz Marta MAR, sor Sorel SOR, tor Torvik TOR, var Varga VAR',
    );
  });
  it('żadne dwa auta nie mają tego samego skrótu', () => {
    expect(codes({ prz: 'Ania', lem: 'Aniela', var: 'Ż' })).toBe(
      'ber Bergen BER, fer Ferrand FER, kal Kalnis KAL, lem Aniela ANI, mir Miral MIR, nov Novari NOV, prz Ania #17, sor Sorel SOR, tor Torvik TOR, var Ż #36',
    );
    expect(codes({ fer: 'Lemar' })).toBe(
      'ber Bergen BER, fer Lemar LEM, kal Kalnis KAL, lem Komputer 24 #24, mir Miral MIR, nov Novari NOV, prz Gracz GRA, sor Sorel SOR, tor Torvik TOR, var Varga VAR',
    );
  });
});

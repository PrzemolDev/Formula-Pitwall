import { describe, expect, it } from 'vitest';
import { peopleFrom } from '../src/app/people.ts';

const codes = (names?: Record<string, string>): string =>
  Object.entries(peopleFrom(names))
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([id, { name, code }]) => `${id} ${name} ${code}`)
    .join(', ');

describe('nazwy na panelach i podpisach aut', () => {
  it('auta komputera zachowują swoje nazwy, a zajęte mają nazwę gracza', () => {
    expect(codes()).toBe('fer Ferrand FER, lem Lemar LEM, prz Gracz GRA, sor Sorel SOR, var Varga VAR');
    expect(codes({ prz: 'Marta', lem: 'Olek' })).toBe(
      'fer Ferrand FER, lem Olek OLE, prz Marta MAR, sor Sorel SOR, var Varga VAR',
    );
  });
  it('żadne dwa auta nie mają tego samego skrótu', () => {
    expect(codes({ prz: 'Ania', lem: 'Aniela', var: 'Ż' })).toBe(
      'fer Ferrand FER, lem Aniela ANI, prz Ania #17, sor Sorel SOR, var Ż #36',
    );
    expect(codes({ fer: 'Lemar' })).toBe(
      'fer Lemar LEM, lem Komputer 24 #24, prz Gracz GRA, sor Sorel SOR, var Varga VAR',
    );
  });
});

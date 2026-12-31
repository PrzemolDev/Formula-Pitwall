import type { Around } from '../../life/surroundings.ts';

/** Tylko to, co czytają testy; całość składa tools/tory/buduj.py. */
export const POZNAN: {
  readonly around: Around;
  readonly oval: ReadonlyArray<{ readonly up: number }>;
};

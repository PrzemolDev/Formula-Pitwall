/**
 * Prywatne ustawienia z folderu `prywatne/`, którego nie ma w repozytorium: nazwy kierowców na własnym komputerze
 * i kwestie radiowe z imionami. Vite wkłada je do gry przy budowaniu (vite.prywatne.ts).
 * Bez tego folderu gra działa tak samo, tylko z nazwami z repozytorium.
 */
declare const __PRYWATNE__: unknown;

export interface LocalLine {
  readonly who: 'engineer' | 'driver';
  readonly text: string;
  readonly seconds: number;
}
export interface Local {
  /** Nazwa i skrót kierowcy według identyfikatora bolidu. */
  readonly drivers: Readonly<Record<string, { readonly name: string; readonly code: string }>>;
  /** Kwestie z imieniem: `<kwestia>-<imię małymi literami>`. */
  readonly lines: Record<string, LocalLine>;
}

export const readLocal = (from: unknown): Local => {
  const x = (from ?? {}) as { kierowcy?: Local['drivers']; kwestie?: Local['lines'] };
  return { drivers: x.kierowcy ?? {}, lines: { ...x.kwestie } };
};

// narzędzia uruchamiane wprost w Node.js nie przechodzą przez Vite, więc tej stałej tam nie ma
export const LOCAL: Local = readLocal(typeof __PRYWATNE__ === 'undefined' ? null : __PRYWATNE__);

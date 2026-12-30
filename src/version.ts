/** Wersja tej gry. Vite wkłada ją przy budowaniu (vite.wersja.ts), więc strona i serwer z jednej paczki mają tę samą. */
import { PROTOCOL } from './net/protocol.ts';
import { MODEL_VERSION } from './sim/params.ts';

declare const __WERSJA__: { readonly number: string; readonly name: string; readonly commit: string };

// narzędzia uruchamiane wprost w Node.js nie przechodzą przez Vite, więc tej stałej tam nie ma
const built = typeof __WERSJA__ === 'undefined' ? { number: 'ze źródeł', name: '', commit: '' } : __WERSJA__;

export const GAME = { ...built, model: MODEL_VERSION, protocol: PROTOCOL } as const;
/** Dla gracza: „Playtest 1, wersja 0.5.0”. */
export const versionText = `${GAME.name ? `${GAME.name}, ` : ''}wersja ${GAME.number}`;
/** Dla zgłoszeń i diagnostyki: pozwala znaleźć dokładnie te źródła. */
export const buildText = `${versionText}, budowa ${GAME.commit.slice(0, 7) || 'bez numeru'}, model jazdy ${GAME.model}, protokół ${GAME.protocol}`;

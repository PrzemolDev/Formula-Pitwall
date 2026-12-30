/**
 * Migawka gry powstaje od nowa 10 razy na sekundę, ale większość paneli w tym czasie się nie zmienia. Panel dostaje więc
 * mały, zwykły obiekt z tym, co pokazuje, i rysuje się tylko wtedy, gdy zmieni się jego treść.
 */
import { memo, type FunctionComponent } from 'react';

export function same(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (typeof a !== 'object' || typeof b !== 'object' || !a || !b) return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  return keys.every((k) => k in b && same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
}

/**
 * Porównuje m (treść panelu) po zawartości, a resztę po tożsamości. Funkcje się nie liczą: powstają od nowa przy każdym
 * rysowaniu, więc mogą zależeć tylko od wartości, które panel też dostaje.
 */
export const quiet = <P extends { readonly m: unknown }>(panel: FunctionComponent<P>) =>
  memo(panel, (a, b) =>
    (Object.keys({ ...a, ...b }) as Array<keyof P>).every(
      (k) =>
        (typeof a[k] === 'function' && typeof b[k] === 'function') ||
        (k === 'm' ? same(a.m, b.m) : Object.is(a[k], b[k])),
    ),
  );

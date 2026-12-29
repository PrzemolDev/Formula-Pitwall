import type { MouseEvent, PointerEvent } from 'react';

/**
 * Polecenie działa w chwili dotknięcia, a nie puszczenia. Bez tego przytrzymany palec telefon uznałby za długie
 * naciśnięcie i nie wysłał nic. Klawiatura nadal używa zwykłego kliknięcia.
 */
export const press = (act: () => void) => ({
  onPointerDown: (e: PointerEvent) => {
    if (e.button === 0) act();
  },
  onClick: (e: MouseEvent) => {
    if (e.detail === 0) act();
  },
  onContextMenu: (e: MouseEvent) => e.preventDefault(),
});

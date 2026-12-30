import { useSyncExternalStore } from 'react';
import type { Game, Snapshot } from '../app/game.ts';
import { Hud as Full } from './hud/Hud.tsx';
import { fitsFull } from './hud/layout.ts';
import { SmallHud } from './HudMaly.tsx';
import './broadcast/broadcast.css';

const listen = (fn: () => void): (() => void) => {
  window.addEventListener('resize', fn);
  return () => window.removeEventListener('resize', fn);
};
const size = (): string => `${window.innerWidth} ${window.innerHeight}`;

/** HUD wyścigu: pełny na komputerze, a na telefonie i w małym oknie prosty, z dużymi przyciskami pod palec. */
export function Hud({ game, s }: { game: Game; s: Snapshot }) {
  const [width, height] = useSyncExternalStore(listen, size).split(' ').map(Number) as [number, number];
  return fitsFull(width, height) ? <Full {...{ game, s, width, height }} /> : <SmallHud game={game} s={s} />;
}

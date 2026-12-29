import '@fontsource-variable/archivo/wdth.css';
import { createRoot } from 'react-dom/client';
import { watchErrors } from './app/bug-report.ts';
import { Game } from './app/game.ts';
import { activeRoom, invitationHere, isKnown } from './app/invitation.ts';
import { App } from './ui/App.tsx';
import { effectsPanel } from './ui/effects-panel.ts';
import './ui/style.css';
import './ui/menu/menu.css';

watchErrors();
const game = new Game();
// zaproszenie w adresie albo pokój, z którego gracz nie wyszedł przed odświeżeniem strony; bez nich zaczyna się od menu
const link = invitationHere();
const room = link ?? activeRoom();
if (room) game.connect(room, !isKnown(room));
// dostęp dla testów w przeglądarce i dla diagnostyki; gra sama z niego nie korzysta
declare global {
  interface Window {
    pitwall?: Game;
  }
}
window.pitwall = game;
effectsPanel();

createRoot(document.getElementById('root')!).render(<App game={game} />);

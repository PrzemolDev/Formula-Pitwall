import type { Game, Snapshot } from '../../app/game.ts';
import { SavedResult } from './Finish.tsx';
import { Garage } from './Garage.tsx';
import { GrandPrix } from './GrandPrix.tsx';
import { StartGrid } from './Grid.tsx';
import { Menu } from './Menu.tsx';
import { Options } from './Options.tsx';
import { Invited, Lobby, RoomSetup } from './Rooms.tsx';
import { SeasonScreen } from './Season.tsx';
import { WeekendScreen } from './Weekend.tsx';

const SCREENS = {
  menu: Menu,
  link: Invited,
  pokoj: RoomSetup,
  lobby: Lobby,
  gp: GrandPrix,
  start: StartGrid,
  garaz: Garage,
  sezon: SeasonScreen,
  weekend: WeekendScreen,
  ustawienia: Options,
  wyniki: SavedResult,
} as const;

/** Ekran menu wybrany adresem strony. */
export function MenuScreen({ game, s }: { game: Game; s: Snapshot }) {
  const Found = SCREENS[s.route];
  return <Found key={s.route} game={game} s={s} />;
}

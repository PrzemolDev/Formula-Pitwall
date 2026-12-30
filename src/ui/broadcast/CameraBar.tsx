/** Wybór kamery i reżyser. Ten sam pasek służy w wyścigu i w powtórce. */
import type { Game, Snapshot } from '../../app/game.ts';
import { keyName } from '../../app/keys.ts';
import { ANGLES, type Angle } from '../../render/broadcast/angles.ts';
import { Icon } from '../Icon.tsx';

export const ANGLE_NAME: Readonly<Record<Angle, string>> = {
  heli: 'Śmigłowiec',
  side: 'Pobocze',
  board: 'Bolid',
  air: 'Z góry',
};
const ABOUT: Readonly<Record<Angle, string>> = {
  heli: 'Zwykły widok gry',
  side: 'Kamery przy torze śledzą auta. Tam, gdzie coś zasłania widok, wraca śmigłowiec.',
  board: 'Kamera nad głową kierowcy',
  air: 'Szerokie ujęcie z powietrza',
};

export function CameraBar({ game, s }: { game: Game; s: Snapshot }) {
  const next = keyName(s.keys.camera);
  return (
    <div className="kamery" role="group" aria-label="Kamera">
      {ANGLES.map((a) => (
        <button
          key={a}
          aria-pressed={!s.director && s.shot === 'own' && s.angle === a}
          className={s.director && s.angle === a ? 'teraz' : ''}
          onClick={() => game.setAngle(a)}
          title={`${ABOUT[a]}. Następna kamera: ${next}`}
        >
          {ANGLE_NAME[a]}
        </button>
      ))}
      <button
        className="rezyser"
        aria-pressed={s.director}
        onClick={() => game.setDirector(!s.director)}
        title={`Gra sama wybiera auto i kamerę (${keyName(s.keys.director)}). Twój wybór auta albo kamery wyłącza reżysera.`}
      >
        <Icon name="film" /> Reżyser
      </button>
    </div>
  );
}

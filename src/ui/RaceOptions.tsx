import type { Game, Snapshot } from '../app/game.ts';
import { keyName } from '../app/keys.ts';
import type { DrsMode } from '../sim/types.ts';

/** Kto otwiera skrzydło: ustawienie gracza, a nie wyścigu. */
export function DrsPicker({ game, s }: { game: Game; s: Snapshot }) {
  return (
    <label className="quality">
      DRS otwiera
      <select id="pick-drs-mode" value={s.drsMode} onChange={(e) => game.setDrsMode(e.target.value as DrsMode)}>
        <option value="auto">Kierowca sam</option>
        <option value="manual">Ja, klawiszem {keyName(s.keys.drs)}</option>
      </select>
    </label>
  );
}

/** Kamera w czasie postoju i wypadku ze scenariusza: ustawienie gracza. Widok z góry wraca od razu po wyłączeniu. */
export function FilmPicker({ game, s }: { game: Game; s: Snapshot }) {
  return (
    <label className="quality">
      Ujęcia filmowe ({keyName(s.keys.film)})
      <select
        id="pick-film"
        value={s.pitFilm ? 'film' : 'gora'}
        onChange={(e) => game.setPitFilm(e.target.value === 'film')}
      >
        <option value="film">Boks i wypadek</option>
        <option value="gora">Zostaje z góry</option>
      </select>
    </label>
  );
}

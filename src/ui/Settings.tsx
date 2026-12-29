import type { Game, Snapshot } from '../app/game.ts';
import type { Quality } from '../render/view.ts';

const QUALITIES: ReadonlyArray<[Quality, string]> = [
  ['high', 'Wysoka'],
  ['medium', 'Średnia'],
  ['low', 'Niska, bez cieni'],
];

export function QualityPicker({ game, s }: { game: Game; s: Snapshot }) {
  return (
    <label className="quality">
      Jakość obrazu
      <select value={s.quality} onChange={(e) => game.setQuality(e.target.value as Quality)}>
        {QUALITIES.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

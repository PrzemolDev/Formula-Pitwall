import type { Game, Snapshot } from '../app/game.ts';
import type { Quality } from '../render/graphics.ts';
import { QUALITY_LIST } from './menu/Graphics.tsx';

export function QualityPicker({ game, s }: { game: Game; s: Snapshot }) {
  return (
    <label className="quality">
      Jakość obrazu
      <select value={s.quality} onChange={(e) => game.setQuality(e.target.value as Quality)}>
        {QUALITY_LIST.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

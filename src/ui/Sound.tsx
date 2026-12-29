import type { Game, Snapshot } from '../app/game.ts';
import type { ProfileId } from '../audio/engines.ts';
import type { RadioMode } from '../audio/radio.ts';
import { keyName } from '../app/keys.ts';
import type { Slider } from '../audio/sound.ts';
import { Icon } from './Icon.tsx';

const GROUPS: ReadonlyArray<[Slider, string]> = [
  ['volume', 'Dźwięk'],
  ['engines', 'Mój silnik'],
  ['rivals', 'Rywale'],
  ['effects', 'Efekty'],
  ['crew', 'Mechanicy'],
  ['ambient', 'Otoczenie'],
  ['radio', 'Radio'],
];
const ENGINES: ReadonlyArray<[ProfileId, string]> = [
  ['v10', 'V10 Hybrid'],
  ['v6', 'V6 Turbo'],
];
const TALK: ReadonlyArray<[RadioMode, string]> = [
  ['important', 'Tylko ważne'],
  ['standard', 'Standard'],
  ['full', 'Pełne'],
  ['captions', 'Same napisy'],
];

export function Mute({ game, s }: { game: Game; s: Snapshot }) {
  const label = `${s.sound.on ? 'Wycisz' : 'Włącz dźwięk'} (${keyName(s.keys.sound)})`;
  return (
    <button onClick={() => game.setSound({ on: !s.sound.on })} title={label} aria-label={label}>
      <Icon name={s.sound.on ? 'sound' : 'muted'} />
    </button>
  );
}

function Pick<T extends string>(p: { name: string; value: T; list: ReadonlyArray<[T, string]>; set: (v: T) => void }) {
  return (
    <label>
      {p.name}
      <select value={p.value} onChange={(e) => p.set(e.target.value as T)}>
        {p.list.map(([id, name]) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Głośność i wybór brzmienia w szybkim menu wyścigu. */
export function Volume({ game, s }: { game: Game; s: Snapshot }) {
  return (
    <div className="volume">
      {GROUPS.map(([key, name]) => (
        <label key={key}>
          {name}
          <input
            type="range"
            min="0"
            max="100"
            step="5"
            value={Math.round(s.sound[key] * 100)}
            disabled={!s.sound.on}
            onChange={(e) => game.setSound({ [key]: Number(e.target.value) / 100 })}
          />
        </label>
      ))}
      <Pick name="Silniki" value={s.sound.profile} list={ENGINES} set={(profile) => game.setSound({ profile })} />
      <Pick name="Rozmowy" value={s.sound.talk} list={TALK} set={(talk) => game.setSound({ talk })} />
    </div>
  );
}

const WHO = { engineer: 'Inżynier', driver: 'Kierowca' } as const;

/** Napis tego, co mówi radio. Widać go także przy wyciszonym dźwięku. */
export function Radio({ s }: { s: Snapshot }) {
  if (!s.radio || !s.prefs.captions) return null;
  return (
    <p id="radio" className={s.phase === 'countdown' ? 'early' : undefined} role="status">
      <b>{WHO[s.radio.who]}</b>
      {s.radio.text}
    </p>
  );
}

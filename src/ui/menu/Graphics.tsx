/** Grafika w ustawieniach: gotowe profile, własne szczegóły i krótki test komputera. */
import type { Game, Snapshot } from '../../app/game.ts';
import { IMAGE_SCALE, PRESET_NAMES, type Graphics, type Preset, type Quality } from '../../render/graphics.ts';
import { Choose, Range } from './fields.tsx';

type Level = Exclude<keyof Graphics, 'scale' | 'cap' | 'blur'>;
const LEVELS: ReadonlyArray<readonly [Level, string, readonly string[]]> = [
  ['shadows', 'Cienie', ['Wyłączone', 'Zwykłe', 'Dokładne', 'Najdokładniejsze']],
  ['world', 'Otoczenie', ['Mniej drzew i domów', 'Większość', 'Wszystko']],
  ['crowd', 'Kibice', ['Tylko malowani', 'Ruchomi blisko', 'Ruchomi wszędzie']],
  ['shine', 'Odbicia lamp', ['Wyłączone', 'Na mokrym torze']],
  ['weather', 'Krople i mgła', ['Mniej', 'Średnio', 'Dużo', 'Najwięcej']],
  ['surface', 'Faktury i połysk', ['Proste', 'Dokładne']],
  ['models', 'Bolid z bliska', ['Prostszy', 'Dokładny']],
];
export const QUALITY_LIST: ReadonlyArray<readonly [Quality, string]> = [...PRESET_NAMES, ['own', 'Własna']];
const nameOf = (preset: Preset): string => PRESET_NAMES.find(([id]) => id === preset)![1];

export function GraphicsFields({ game, s }: { game: Game; s: Snapshot }) {
  const { graphics } = s;
  return (
    <>
      <Choose<Quality>
        {...{ id: 'gq', name: 'Grafika', value: s.quality, list: QUALITY_LIST, set: (q) => game.setQuality(q) }}
      />
      <Checkup game={game} s={s} />
      <details className="grafika">
        <summary>Szczegóły grafiki</summary>
        {LEVELS.map(([key, name, names]) => (
          <Choose<string>
            key={key}
            {...{ id: `g-${key}`, name, value: String(graphics[key]) }}
            list={names.map((text, i) => [String(i), text] as const)}
            set={(v) => game.setGraphics({ [key]: Number(v) })}
          />
        ))}
        <Range
          {...{ id: 'g-scale', name: 'Skala obrazu', value: graphics.scale, ...IMAGE_SCALE }}
          set={(scale) => game.setGraphics({ scale })}
        />
        <small>Każda zmiana tworzy profil Własna. Flagi, tablice, światła i pogoda są widoczne zawsze.</small>
      </details>
    </>
  );
}

function Checkup({ game, s }: { game: Game; s: Snapshot }) {
  const { check } = s;
  if (!check)
    return (
      <div className="proba">
        {s.testable && (
          <button type="button" className="lnk" id="g-test" onClick={() => void game.testComputer()}>
            Sprawdź mój komputer
          </button>
        )}
        {s.restorable && (
          <button type="button" className="lnk" id="g-back" onClick={() => game.restoreGraphics()}>
            Przywróć poprzednią grafikę
          </button>
        )}
        {s.testable && <small>Około pół minuty. Gra zaproponuje profil, a Ty zdecydujesz.</small>}
      </div>
    );
  const { advice, now, rows } = check;
  return (
    <div className="proba" role="status">
      {now && <p>Sprawdzam: {now}…</p>}
      {rows.length > 0 && (
        <ul>
          {rows.map((r) => (
            <li key={`${r.scene} ${r.preset}`}>
              <b>{nameOf(r.preset)}</b> {r.scene}: typowo {ms(r.median)}, najwolniejsze klatki {ms(r.p95)}
            </li>
          ))}
        </ul>
      )}
      {advice && (
        <p>
          Proponowany profil: <b>{nameOf(advice)}</b>. Płynny obraz mieści się w 16,7 ms na klatkę.
        </p>
      )}
      {advice && (
        <button type="button" className="lnk" id="g-yes" onClick={() => game.acceptAdvice()}>
          Ustaw ten profil
        </button>
      )}
      <button type="button" className="lnk" id="g-no" onClick={() => game.closeTest()}>
        {advice ? 'Zostaw, jak jest' : 'Przerwij'}
      </button>
    </div>
  );
}
const ms = (v: number): string => `${v.toFixed(1).replace('.', ',')} ms`;

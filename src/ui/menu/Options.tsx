/** Ustawienia. Ten sam zestaw jest w menu i w pauzie, a każda zmiana działa od razu. */
import { useEffect, useState } from 'react';
import type { Game, Snapshot } from '../../app/game.ts';
import { ACTION_NAMES, ACTIONS, assign, DEFAULT_KEYS, keyName, type Action } from '../../app/keys.ts';
import { SCALE, type Prefs } from '../../app/prefs.ts';
import type { ProfileId } from '../../audio/engines.ts';
import type { RadioMode } from '../../audio/radio.ts';
import type { Slider } from '../../audio/sound.ts';
import type { DrsMode } from '../../sim/types.ts';
import { Check, Choose, Range } from './fields.tsx';
import { GraphicsFields } from './Graphics.tsx';
import { Foot, Screen } from './parts.tsx';
import picture from './img/spa.jpg';

const SLIDERS: ReadonlyArray<readonly [Slider, string]> = [
  ['volume', 'Całość'],
  ['engines', 'Mój silnik'],
  ['rivals', 'Rywale'],
  ['effects', 'Efekty'],
  ['crew', 'Mechanicy'],
  ['ambient', 'Otoczenie'],
  ['radio', 'Radio'],
];

export function OptionsBody({ game, s }: { game: Game; s: Snapshot }) {
  const { prefs, sound } = s;
  const set = (part: Partial<Prefs>): void => game.setPrefs(part);
  return (
    <div className="scr">
      <h1>Ustawienia</h1>
      <div className="cols c3">
        <section className="card">
          <h2>Obraz</h2>
          <GraphicsFields game={game} s={s} />
          <Range
            {...{ id: 'sk', name: 'Skala interfejsu', value: prefs.scale, min: SCALE.min, max: SCALE.max }}
            set={(scale) => set({ scale })}
          />
          <Check
            {...{
              id: 'hd',
              name: 'Zaawansowany HUD',
              note: `Telemetria, odstępy i tempo zbliżania. W wyścigu przełącza go klawisz ${keyName(s.keys.detail)}`,
            }}
            on={prefs.advanced}
            set={(advanced) => set({ advanced })}
          />
          <Check
            {...{ id: 'rm', name: 'Mniej ruchu kamery', note: 'Bez ujęć filmowych, najazdów i ruchomych flag' }}
            on={prefs.calm}
            set={(calm) => set({ calm })}
          />
          <Check
            {...{ id: 'fx', name: 'Mniej efektów', note: 'Słabszy deszcz, mgła wodna, dym i iskry' }}
            on={prefs.light}
            set={(light) => set({ light })}
          />
          <Check
            {...{
              id: 'mb',
              name: 'Rozmycie ruchu',
              note: 'Smugi otoczenia przy dużej prędkości, bolidy zostają ostre',
            }}
            on={prefs.blur && s.graphics.blur > 0}
            set={(blur) => {
              set({ blur });
              // profil Niski nie ma rozmycia, więc włączenie go tworzy profil własny
              if (blur && !s.graphics.blur) game.setGraphics({ blur: 1 });
            }}
          />
          <h2 className="next">Jazda i kamera</h2>
          <Check
            {...{
              id: 'show',
              name: 'Prezentacja i podium',
              note: 'Krótki przegląd toru przed wyścigiem i podium po mecie. Każde można pominąć.',
            }}
            on={prefs.show}
            set={(show) => set({ show })}
          />
          <Choose<DrsMode>
            {...{ id: 'pick-drs-mode', name: 'DRS otwiera', value: s.drsMode, set: (m) => game.setDrsMode(m) }}
            list={[
              ['auto', 'Kierowca sam'],
              ['manual', `Ja, klawiszem ${keyName(s.keys.drs)}`],
            ]}
          />
          <Choose<Prefs['shot']>
            {...{ id: 'pick-shot', name: 'Widok na starcie', value: prefs.shot, set: (shot) => set({ shot }) }}
            list={[
              ['own', 'Mój bolid'],
              ['full', 'Cały tor'],
            ]}
          />
          <Choose<'film' | 'gora'>
            {...{ id: 'pick-film', name: 'Ujęcia filmowe', value: s.pitFilm ? 'film' : 'gora' }}
            set={(v) => game.setPitFilm(v === 'film')}
            list={[
              ['film', 'Boks i wypadek'],
              ['gora', 'Zostaje z góry'],
            ]}
          />
        </section>
        <section className="card">
          <h2>Dźwięk</h2>
          <Check {...{ id: 'son', name: 'Dźwięk włączony', on: sound.on, set: (on) => game.setSound({ on }) }} />
          {SLIDERS.map(([key, name]) => (
            <Range
              key={key}
              {...{ id: `s-${key}`, name, value: Math.round(sound[key] * 100), disabled: !sound.on }}
              set={(v) => game.setSound({ [key]: v / 100 })}
            />
          ))}
          <Choose<ProfileId>
            {...{ id: 'eng', name: 'Silniki', value: sound.profile, set: (profile) => game.setSound({ profile }) }}
            list={[
              ['v10', 'V10 Hybrid'],
              ['v6', 'V6 Turbo'],
            ]}
          />
          <Choose<RadioMode>
            {...{ id: 'talk', name: 'Rozmowy', value: sound.talk, set: (talk) => game.setSound({ talk }) }}
            list={[
              ['important', 'Tylko ważne'],
              ['standard', 'Standard'],
              ['full', 'Pełne'],
              ['captions', 'Same napisy'],
            ]}
          />
          <Check
            {...{ id: 'nt', name: 'Napisy do komunikatów', note: 'Radio czytelne przy wyciszonej grze' }}
            on={prefs.captions}
            set={(captions) => set({ captions })}
          />
        </section>
        <Shortcuts game={game} s={s} />
      </div>
    </div>
  );
}

/** Zmiana skrótu: przycisk czeka na klawisz, a wyścig go wtedy nie dostaje. */
function Shortcuts({ game, s }: { game: Game; s: Snapshot }) {
  const [waiting, setWaiting] = useState<Action | null>(null);
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!waiting) return;
    const key = (e: KeyboardEvent): void => {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.repeat) return;
      if (e.code === 'Escape') return setWaiting(null);
      if (!keyName(e.code)) return setNote('Tego klawisza nie można przypisać. Wybierz literę, cyfrę albo spację.');
      const next = assign(s.keys, waiting, e.code);
      const other = ACTIONS.find((a) => a !== waiting && next[a] !== s.keys[a]);
      game.setKeys(next);
      setNote(other ? `${ACTION_NAMES[other]} ma teraz klawisz ${keyName(next[other])}.` : '');
      setWaiting(null);
    };
    addEventListener('keydown', key, true);
    return () => removeEventListener('keydown', key, true);
  }, [waiting, game, s.keys]);
  const changed = ACTIONS.some((a) => s.keys[a] !== DEFAULT_KEYS[a]);
  return (
    <section className="card">
      <h2>Skróty</h2>
      <ul className="skroty">
        {ACTIONS.map((a) => (
          <li key={a}>
            {ACTION_NAMES[a]}
            <button
              type="button"
              data-key={a}
              aria-label={`${ACTION_NAMES[a]}: ${keyName(s.keys[a])}. Zmień klawisz`}
              aria-pressed={waiting === a}
              onClick={() => {
                setNote('');
                setWaiting(waiting === a ? null : a);
              }}
              onBlur={() => setWaiting((w) => (w === a ? null : w))}
            >
              <kbd>{waiting === a ? 'Naciśnij klawisz' : keyName(s.keys[a])}</kbd>
            </button>
          </li>
        ))}
        <li>
          Pauza i zamknięcie okna <kbd>Esc</kbd>
        </li>
      </ul>
      <p className="hint" role="status">
        {note || 'Kliknij klawisz, żeby go zmienić.'}
      </p>
      <div className="row">
        <button type="button" className="lnk" disabled={!changed} onClick={() => game.setKeys(DEFAULT_KEYS)}>
          Przywróć skróty
        </button>
        <button type="button" className="lnk" onClick={() => game.toggleDiagnostics()}>
          Diagnostyka (F2)
        </button>
        <button type="button" className="lnk" onClick={() => game.reportBug()}>
          Zgłoś błąd (F8)
        </button>
      </div>
    </section>
  );
}

export const Options = ({ game, s }: { game: Game; s: Snapshot }) => (
  <Screen name="ustawienia" scale={s.prefs.scale} picture={picture}>
    <OptionsBody game={game} s={s} />
    <Foot>
      {s.forgetful && <p role="status">Przeglądarka nie pozwala zapisać ustawień, więc działają do zamknięcia gry</p>}
      <a href={s.net ? '#lobby' : '#menu'}>Wstecz</a>
    </Foot>
  </Screen>
);

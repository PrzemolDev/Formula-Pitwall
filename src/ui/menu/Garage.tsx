import { useEffect, useRef, useState } from 'react';
import type { Game, Snapshot } from '../../app/game.ts';
import { MOST_LIVERIES } from '../../app/garage.ts';
import { FLAGS, PATTERNS, SPONSOR_LENGTH, cleanText, type Flag, type Look, type Pattern } from '../../look/look.ts';
import { NAME_LENGTH } from '../../net/protocol.ts';
import { colorsOf, FLAG_NAMES, Foot, Screen } from './parts.tsx';
import { Sponsors } from './Sponsors.tsx';
import { StatsTable } from './Stats.tsx';

const PATTERN_NAMES: Readonly<Record<Pattern, string>> = {
  comet: 'Kometa',
  chevron: 'Jodełka',
  split: 'Połowa',
  waves: 'Fala',
  ring: 'Orbita',
  stripe: 'Pas',
  solid: 'Gładki',
};
const SWATCHES = [
  ...['#e5402a', '#f5d327', '#1a73a8', '#0f9a8f', '#6d49c9'],
  ...['#1e5a3a', '#f08fb0', '#f6efe2', '#1d1e22', '#ff7a2f'],
];
const COLOR_NAMES = [
  ...['czerwony', 'żółty', 'niebieski', 'morski', 'fioletowy'],
  ...['zielony', 'różowy', 'kremowy', 'czarny', 'pomarańczowy'],
];

/** Profil i garaż. Wszystko, co się tu zmienia, widać od razu na bolidzie, a obowiązuje dopiero po zapisaniu. */
export function Garage({ game, s }: { game: Game; s: Snapshot }) {
  const draft = s.draft;
  if (!draft) return null;
  const { look, nick } = draft;
  const change = (part: Partial<Look>): void => game.tryOut({ look: part });
  const back = s.net ? 'lobby' : 'menu';
  const save = (then?: () => void): void => {
    game.saveDraft();
    then?.();
  };
  const swatch = (label: string, value: string, set: (c: string) => void) => (
    <Swatches key={label} {...{ label, value, set }} />
  );
  return (
    <Screen name="garaz" scale={s.prefs.scale} live>
      <div className="gar">
        <header>
          <h1>Garaż</h1>
          <p>Przeciągnij, żeby obrócić bolid</p>
        </header>
        <section className="card gf" aria-label="Profil i wygląd">
          <div className="two">
            <label htmlFor="gn">
              Nick
              <input
                id="gn"
                value={nick}
                maxLength={NAME_LENGTH}
                autoComplete="off"
                onChange={(e) => game.tryOut({ nick: e.target.value })}
              />
            </label>
            <NumberField value={look.number ?? 0} set={(number) => change({ number })} />
          </div>
          <div className="two">
            <label htmlFor="gt">
              Zespół
              <input
                id="gt"
                value={look.team ?? ''}
                maxLength={SPONSOR_LENGTH}
                autoComplete="off"
                onChange={(e) => change({ team: cleanText(e.target.value) })}
              />
            </label>
            <label htmlFor="gk">
              Flaga
              <select
                id="gk"
                value={look.flag ?? ''}
                onChange={(e) => change({ flag: (e.target.value || undefined) as Flag })}
              >
                <option value="">Bez flagi</option>
                {FLAGS.map((f) => (
                  <option key={f} value={f}>
                    {FLAG_NAMES[f]}
                  </option>
                ))}
              </select>
            </label>
          </div>
          <fieldset className="pat">
            <legend>Malowanie</legend>
            {PATTERNS.map((p) => (
              <button
                key={p}
                type="button"
                data-pattern={p}
                className={look.p === p ? 'on' : ''}
                aria-pressed={look.p === p}
                onClick={() => change({ p })}
              >
                {PATTERN_NAMES[p]}
              </button>
            ))}
          </fieldset>
          {swatch('Kolor główny', look.c1, (c1) => change({ c1 }))}
          {swatch('Kolor dodatkowy', look.c2, (c2) => change({ c2 }))}
          {swatch('Dodatki', look.c3, (c3) => change({ c3 }))}
          {swatch('Kask', look.helmet[0], (c) => change({ helmet: [c, look.helmet[1]] }))}
          {swatch('Pas na kasku', look.helmet[1], (c) => change({ helmet: [look.helmet[0], c] }))}
          <div className="ava">
            <span className="lg" style={colorsOf(look.c1, look.c2)}>
              {(look.team || '?').slice(0, 2).toLocaleUpperCase('pl')}
            </span>
            <p>
              <b>Znak zespołu</b>
              <small>Powstaje z nazwy i kolorów. Własny obrazek dodasz niżej, w sponsorach.</small>
            </p>
          </div>
          <Sponsors game={game} look={look} change={(sponsors) => change({ sponsors })} />
          <Shelf game={game} s={s} />
          <details>
            <summary>Statystyki</summary>
            <StatsTable s={s} />
          </details>
          <ProfileFile game={game} />
          <button
            type="button"
            className="lnk"
            onClick={() => game.tryLook(null)}
            disabled={!s.look && !s.unsaved}
            id="factory"
          >
            Przywróć barwy drużyny
          </button>
          <small className="credit">
            Model bolidu: „2026 Redbull RB22 3D Model”, Tyler_Dave, Sketchfab, licencja CC BY 4.0. Uproszczony,
            podzielony na części i przemalowany.
          </small>
        </section>
      </div>
      <Foot>
        <p role="status">
          {s.forgetful ? 'Przeglądarka nie pozwala zapisać zmian' : s.unsaved ? 'Masz niezapisane zmiany' : ''}
        </p>
        {s.unsaved ? (
          <>
            <button
              onClick={() => {
                game.dropDraft();
                game.go(back);
              }}
            >
              Anuluj
            </button>
            <button className="keep" onClick={() => save()}>
              Zapisz
            </button>
          </>
        ) : (
          <a href={`#${back}`}>Wstecz</a>
        )}
        <button className="pri go" onClick={() => save(() => game.go(s.net ? 'lobby' : 'gp'))}>
          {s.net ? (s.unsaved ? 'Zapisz i wróć' : 'Wróć do pokoju') : s.unsaved ? 'Zapisz i graj' : 'Graj'}
        </button>
      </Foot>
    </Screen>
  );
}

/** Pole numeru może być przez chwilę puste, a bolid zostaje wtedy przy poprzednim. */
function NumberField({ value, set }: { value: number; set: (n: number) => void }) {
  const [text, setText] = useState(String(value));
  useEffect(() => setText((t) => (Number(t) === value && t !== '' ? t : String(value))), [value]);
  return (
    <label htmlFor="gx">
      Numer 0–99
      <input
        id="gx"
        value={text}
        inputMode="numeric"
        maxLength={2}
        autoComplete="off"
        onChange={(e) => {
          const clean = e.target.value.replace(/\D/g, '');
          setText(clean);
          if (clean) set(Number(clean));
        }}
        onBlur={() => setText(String(value))}
      />
    </label>
  );
}

function Swatches({ label, value, set }: { label: string; value: string; set: (c: string) => void }) {
  const own = !SWATCHES.includes(value);
  return (
    <fieldset className="sw">
      <legend>{label}</legend>
      {SWATCHES.map((c, i) => (
        <button
          key={c}
          type="button"
          style={{ background: c }}
          aria-label={`${label}: ${COLOR_NAMES[i]}`}
          aria-pressed={value === c}
          className={value === c ? 'on' : ''}
          onClick={() => set(c)}
        />
      ))}
      <label className={own ? 'on' : ''} title="Dowolny kolor" style={own ? { background: value } : undefined}>
        <input type="color" value={value} aria-label={`${label}: dowolny`} onChange={(e) => set(e.target.value)} />
      </label>
    </fieldset>
  );
}

/** Półka z malowaniami. Wzięcie malowania z półki to jeszcze nie zapis: można je najpierw obejrzeć. */
function Shelf({ game, s }: { game: Game; s: Snapshot }) {
  const [name, setName] = useState('');
  const [sure, setSure] = useState<string | null>(null);
  const full = s.liveries.length >= MOST_LIVERIES;
  const team = s.draft!.look.team ?? '';
  return (
    <details className="shelf">
      <summary>Zapisane malowania ({s.liveries.length})</summary>
      {s.liveries.length > 0 && (
        <ul>
          {s.liveries.map(({ id, name: title, look }) => (
            <li key={id}>
              <i className="num" style={colorsOf(look.c1, look.c2)}>
                {look.number ?? ''}
              </i>
              <button type="button" className="take" onClick={() => game.tryLook(look)}>
                <b>{title}</b>
                <small>{PATTERN_NAMES[look.p]}</small>
              </button>
              <button
                type="button"
                className="lnk"
                onClick={() => (sure === id ? game.dropLivery(id) : setSure(id))}
                onBlur={() => setSure(null)}
              >
                {sure === id ? 'Na pewno usuń' : 'Usuń'}
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="line"
        onSubmit={(e) => {
          e.preventDefault();
          if (game.keepLivery(name || team)) setName('');
        }}
      >
        <label htmlFor="gs">
          Nazwa malowania
          <input
            id="gs"
            value={name}
            maxLength={NAME_LENGTH}
            placeholder={team.slice(0, NAME_LENGTH)}
            autoComplete="off"
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <button className="sec" disabled={full}>
          Dodaj obecne
        </button>
      </form>
      {full && <p className="hint">Półka mieści {MOST_LIVERIES} malowań. Usuń któreś, żeby dodać nowe.</p>}
    </details>
  );
}

/** Gra z dysku i gra z adresu gospodarza mają osobną pamięć, więc profil można przenieść plikiem. */
function ProfileFile({ game }: { game: Game }) {
  const file = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState('');
  const store = (): void => {
    const url = URL.createObjectURL(new Blob([game.profileText()], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Formula-Pitwall-profil.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
  const read = async (found: File | undefined): Promise<void> => {
    if (!found) return;
    const ok = game.loadProfile(await found.text());
    setNote(ok ? 'Profil wczytany.' : 'To nie jest plik profilu tej gry. Nic się nie zmieniło.');
  };
  return (
    <details>
      <summary>Profil w pliku</summary>
      <p className="hint">
        Gra otwarta z dysku i gra z linku gospodarza mają osobną pamięć. Plik przenosi między nimi nick, malowania,
        wyniki, sezon i ustawienia. Wczytanie zastępuje obecny profil.
      </p>
      <div className="row">
        <button type="button" className="sec" onClick={store}>
          Zapisz do pliku
        </button>
        <button type="button" className="sec" onClick={() => file.current?.click()}>
          Wczytaj z pliku
        </button>
      </div>
      <input
        ref={file}
        id="profile-file"
        type="file"
        accept=".json,application/json"
        hidden
        onChange={(e) => {
          void read(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {note && <p role="status">{note}</p>}
    </details>
  );
}

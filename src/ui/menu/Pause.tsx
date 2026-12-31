import { useState } from 'react';
import type { Game, Snapshot } from '../../app/game.ts';
import { OptionsBody } from './Options.tsx';
import { Foot, Screen } from './parts.tsx';

/** Pauza albo ustawienia nad wyścigiem. W pokoju wyścig jedzie dalej, bo pozostali nie mogą czekać. */
export function Pause({ game, s }: { game: Game; s: Snapshot }) {
  if (s.panel === 'ustawienia')
    return (
      <Screen id="pauza" name="ustawienia" scale={s.prefs.scale} label="Ustawienia">
        <OptionsBody game={game} s={s} />
        <Foot>
          <p>{s.net ? 'Wyścig trwa dalej, a Twój bolid trzyma ostatnie polecenie' : ''}</p>
          <button onClick={() => game.open('pauza')}>Wstecz</button>
          <button className="pri go" onClick={() => game.open(null)}>
            Wróć do wyścigu
          </button>
        </Foot>
      </Screen>
    );
  const over = s.session
    ? !s.session.mine.active && s.session.kind === 'quali'
    : s.rows.some((r) => r.id === s.me && (r.finishTime !== null || r.out));
  const what = s.session ? 'Sesja' : 'Wyścig';
  const back = s.stage ? 'Wróć do programu weekendu' : s.round === null ? 'Wróć do menu' : 'Wróć do sezonu';
  return (
    <Screen id="pauza" name="pauza" scale={s.prefs.scale} label="Pauza">
      <div className="glowne">
        <h1>{s.net ? `${what} trwa` : 'Pauza'}</h1>
        <p className="lead">
          {s.net
            ? 'Twój bolid jedzie dalej i trzyma ostatnie polecenie.'
            : s.session
              ? `${s.track.name}, ${s.stage?.name ?? s.session.name}`
              : `${s.track.name}, okrążenie ${Math.max(1, s.rows.find((r) => r.id === s.me)!.lap)} z ${s.laps}`}
        </p>
        <nav aria-label="Pauza">
          <button className="m1" autoFocus onClick={() => game.open(null)}>
            {s.net ? 'Wróć do wyścigu' : 'Wznów'}
          </button>
          <button onClick={() => game.open('ustawienia')}>Ustawienia</button>
          {!s.net && !((s.round !== null || s.stage) && over) && (
            <Ask text={`${what} od nowa`} sure="Na pewno od nowa" act={() => game.restart()} />
          )}
          {s.net?.host && (
            <>
              <Ask
                text={s.stage ? 'Sesja od nowa dla wszystkich' : 'Rewanż dla wszystkich'}
                sure="Na pewno przerwij i zacznij od nowa"
                act={() => game.restart()}
              />
              <Ask text="Wszyscy do pokoju" sure="Na pewno przerwij wyścig" act={() => game.toStartScreen()} />
            </>
          )}
          {s.net ? (
            <Ask text="Opuść pokój" sure="Na pewno opuść pokój" act={() => game.leave()} />
          ) : over || s.trial ? (
            <button onClick={() => game.toStartScreen()}>{back}</button>
          ) : (
            <Ask
              text={back}
              sure={s.stage ? 'Na pewno wyjdź, tę sesję zaczniesz od nowa' : 'Na pewno wyjdź, wynik się nie zapisze'}
              act={() => game.toStartScreen()}
            />
          )}
        </nav>
      </div>
    </Screen>
  );
}

/** Polecenie, które przerywa wyścig, wymaga drugiego kliknięcia. */
function Ask({ text, sure, act }: { text: string; sure: string; act: () => void }) {
  const [asked, setAsked] = useState(false);
  return (
    <button
      className={asked ? 'sure' : ''}
      onClick={() => (asked ? act() : setAsked(true))}
      onBlur={() => setAsked(false)}
    >
      {asked ? sure : text}
    </button>
  );
}

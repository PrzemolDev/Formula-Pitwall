import type { Game, Snapshot } from '../../app/game.ts';
import { duelOf, type RaceRecord, type ResultRow } from '../../app/history.ts';
import { nextSession } from '../../weekend/weekend.ts';
import { GAME, versionText } from '../../version.ts';
import { JoinForm } from './Join.tsx';
import { Screen } from './parts.tsx';
import { seconds, when } from './words.ts';
import picture from './img/menu.jpg';

/** Menu główne. Kolejność pozycji i układ pochodzą z prototypu. */
export function Menu({ game, s }: { game: Game; s: Snapshot }) {
  // szybki wyścig i sezon toczą się na tym komputerze, więc wybranie ich kończy pobyt w pokoju
  const alone = (): void => {
    if (s.net) game.leave();
  };
  return (
    <Screen name="menu" scale={s.prefs.scale} picture={picture}>
      <div className="glowne">
        <h1>
          Formula
          <br />
          Pitwall
        </h1>
        <p className="wersja" title={GAME.commit && `Budowa ${GAME.commit}`}>
          {versionText}
        </p>
        <nav aria-label="Menu główne">
          <a href={s.net ? '#lobby' : '#pokoj'} className="m1">
            {s.net ? 'Wróć do pokoju' : 'Graj ze znajomymi'}
          </a>
          {s.weekend && !s.net && nextSession(s.weekend) ? (
            <a href="#weekend" id="go-weekend">
              Kontynuuj weekend
            </a>
          ) : null}
          <a href="#gp" onClick={() => (alone(), game.prepare({ format: 'race' }))}>
            Szybki wyścig
          </a>
          <a href="#gp" onClick={() => (alone(), game.prepare({ format: 'short' }))}>
            Weekend Grand Prix
          </a>
          <a href="#sezon" onClick={alone}>
            Mistrzostwa
          </a>
          <a href="#garaz">Profil i garaż</a>
          <a href="#ustawienia">Ustawienia</a>
        </nav>
        {s.net ? (
          <p className="stay">Nadal jesteś w pokoju. Szybki wyścig i Mistrzostwa oznaczają wyjście z niego.</p>
        ) : (
          <JoinForm game={game} s={s} short />
        )}
      </div>
      <LastDuel game={game} s={s} />
    </Screen>
  );
}

/** Kto był wyżej i o ile. */
export function duelText(record: RaceRecord, me: ResultRow, rival: ResultRow): string {
  const mine = record.rows.indexOf(me);
  const [first, second] = mine < record.rows.indexOf(rival) ? [me, rival] : [rival, me];
  if (second.out !== null)
    return `P${record.rows.indexOf(first) + 1} dla ${first.name}, a ${second.name} nie kończy wyścigu`;
  const gap =
    first.time !== null && second.time !== null
      ? `, różnica ${seconds(second.time - first.time, second.time - first.time < 0.1 ? 3 : 1)}`
      : '';
  return `${first.name} przed ${second.name}${gap}`;
}

function LastDuel({ game, s }: { game: Game; s: Snapshot }) {
  const last = s.history[0];
  const duel = last && duelOf(last, s.history);
  if (!last || !duel)
    return (
      <aside className="pojedynek">
        <small>Ostatni pojedynek</small>
        <span>Tutaj pojawi się wynik Twojego pierwszego wyścigu.</span>
        <a href="#gp">Wybierz tor</a>
      </aside>
    );
  const room = last.where === 'siec' ? s.lastRoom : null;
  return (
    <aside className="pojedynek">
      <small>Ostatni pojedynek</small>
      <p>
        <b>{duel.me.name}</b>
        <em>
          {duel.score[0]} : {duel.score[1]}
        </em>
        <b>{duel.rival.name}</b>
      </p>
      <span>
        {last.trackName}, {when(last.at)}: {duelText(last, duel.me, duel.rival)}
      </span>
      <a href="#wyniki" onClick={() => game.showRecord(last)}>
        Pełny wynik
      </a>
      {s.net ? null : room ? (
        <button onClick={() => game.connect(room)}>Wróć do tego pokoju</button>
      ) : (
        <button onClick={() => game.repeat(last)}>Rewanż na torze {last.trackName}</button>
      )}
    </aside>
  );
}

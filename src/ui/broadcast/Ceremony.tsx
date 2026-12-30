/** Napisy prezentacji przed startem i podium. Obie części gracz może pominąć jednym kliknięciem albo klawiszem. */
import type { Game, Snapshot } from '../../app/game.ts';
import { clock, gapText } from '../format.ts';
import { lapsWord } from '../menu/words.ts';
import { Icon } from '../Icon.tsx';
import './broadcast.css';

/** Prezentacja przed startem. W sieci przycisk skraca tylko własny obraz, bo czas wyścigu już płynie. */
export function Intro({ game, s }: { game: Game; s: Snapshot }) {
  const { stage, driver, live } = s.intro!;
  const person = driver ? s.people[driver] : null;
  const { track, mood } = s;
  return (
    <section id="oprawa" className={live ? 'na-zywo' : ''} role="status">
      {stage === 'track' ? (
        <div className="tytul">
          <small>Formula Pitwall</small>
          <b>{track.name}</b>
          <p>
            {[
              lapsWord(s.laps),
              `${(track.length / 1000).toFixed(3).replace('.', ',')} km`,
              mood.weather === 'rain' ? 'ulewa' : 'sucho',
              ...(mood.timeOfDay === 'night' ? ['noc'] : []),
            ].join(' · ')}
          </p>
        </div>
      ) : (
        person && (
          <div className="pole" key={driver}>
            <b>{s.grid[driver!]}</b>
            <i style={{ background: person.look.c1 }} />
            <p>
              <strong>
                {person.name} <sup>{person.number}</sup>
              </strong>
              <small>{person.team}</small>
            </p>
          </div>
        )
      )}
      <button onClick={() => game.skipIntro()}>
        Pomiń <Icon name="play" />
      </button>
    </section>
  );
}

export function Podium({ game, s }: { game: Game; s: Snapshot }) {
  const { rows } = s.podium!;
  return (
    <section id="oprawa" className="podium" aria-label="Podium">
      <div className="tytul">
        <small>{s.track.name}, wyniki końcowe</small>
        <b>Wygrywa {rows[0]!.name}</b>
      </div>
      <ol>
        {rows.map((r, i) => (
          <li key={r.id}>
            <b>{i + 1}</b>
            <i style={{ background: r.color }} />
            <p>
              <strong>{r.name}</strong>
              <small>{r.team}</small>
            </p>
            <em>{i ? gapText({ kind: 'time', seconds: r.time - rows[0]!.time }, 3, true) : clock(r.time)}</em>
          </li>
        ))}
      </ol>
      <button onClick={() => game.closePodium()}>
        Wyniki <Icon name="play" />
      </button>
    </section>
  );
}

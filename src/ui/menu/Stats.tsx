import type { Snapshot } from '../../app/game.ts';
import { statsOf } from '../../app/history.ts';
import { titles } from '../../app/season.ts';
import { clock } from '../format.ts';
import { when } from './words.ts';

/** Liczby z zapisanych wyścigów tej przeglądarki. */
export function StatsTable({ s }: { s: Snapshot }) {
  const stats = statsOf(s.history);
  const rows: ReadonlyArray<readonly [string, number]> = [
    ['Wyścigi', stats.races],
    ['Zwycięstwa', stats.wins],
    ['Podia', stats.podiums],
    ['Najszybsze okr.', stats.fastest],
    ['Tytuły', titles(s.career)],
  ];
  return (
    <>
      <dl className="kar">
        {rows.map(([name, n]) => (
          <div key={name}>
            <dd>{n}</dd>
            <dt>{name}</dt>
          </div>
        ))}
      </dl>
      {stats.best.map((b) => (
        <p key={b.track + b.weather}>
          Rekord: {b.name}
          {b.weather === 'rain' ? ' w ulewie' : b.weather === 'dynamic' ? ' przy zmiennej pogodzie' : ''}{' '}
          <b>{clock(b.lap)}</b>, {when(b.at)}.
        </p>
      ))}
      {!stats.races && <p className="hint">Pierwszy ukończony wyścig pojawi się tutaj.</p>}
    </>
  );
}
